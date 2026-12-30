import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createCup, applyCupAction, startCup, completeCupDuel, snapshotCup, archiveCupGame, newCupRound } from './cup.mjs';
import { applyCupRules, cupRulesSnapshot, canStartCupRound } from './cup-rules.mjs';
import { initBpConfig, fixedCupRules, isArena, applyBpAction, advanceBpTime, startBpIfReady, resumeBp, bpComplete, bpSnapshot, requireBpPool } from './bp.mjs';
import { applyTournamentAction, tournamentConfig, usesRoomControl } from './tournament.mjs';
import { otherStates } from './room-state.mjs';

export class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
export const fail = (status, code, message) => { throw new HttpError(status, code, message); };
export const check = (condition, message, code = 'INVALID_STATE', status = 409) => { if (!condition) fail(status, code, message); };
export const id = () => randomUUID();
export const hash = (text) => createHash('sha256').update(text).digest('hex');
const INVITE_RENEW_DELAY_MS = 65_000;
const inviteRenewAfter = (invite) => invite.firstCopiedAt + INVITE_RENEW_DELAY_MS;
export const isStaff = (event, userId) => ['owner', 'referee'].includes(event.members[userId]);
export const requireStaff = (event, userId) => check(isStaff(event, userId), '只有举办方或裁判可以执行此操作', 'FORBIDDEN', 403);
export const requireOwner = (event, userId) => check(event.ownerId === userId, '只有举办方可以执行此操作', 'FORBIDDEN', 403);

export function controllerStatus(event, now) {
  const online = Boolean(event.controller.deviceId && now - event.controller.lastSeen <= 20_000);
  const warmupUntil = event.controller.warmupUntil || 0;
  const warmupRemainingSeconds = Math.max(0, Math.ceil((warmupUntil - now) / 1000));
  return { ...event.controller, online, warmupUntil, warmupRemainingSeconds, ready: online && warmupRemainingSeconds === 0 };
}

export function pollAfterMs(event, controller = false) {
  const status = event.round?.status;
  if (!event.paused && ['countdown', 'starting'].includes(status)) return 1000;
  if (!controller && !event.paused && event.round?.bp && !event.round.bp.completedAt) return 1500;
  if (controller) return !event.paused && status === 'waiting_ready' ? 5000 : 8000;
  if (event.status === 'finished') return 15000;
  if (event.paused || ['playing', 'awaiting_result', 'awaiting_clear', 'ready_advance'].includes(status)) return 10000;
  return 5000;
}

export function compactControllerState(event) {
  return { eventStatus: event.status, paused: event.paused, roundId: event.round?.id ?? null, roundStatus: event.round?.status ?? null };
}

export function compactStoredCommands(event) {
  // Detailed action history remains in SQLite audit; old terminal command payloads
  // need not be rewritten with every device heartbeat. Keep current uncertainty.
  const terminal = event.commands.filter((item) => !['pending', 'executing'].includes(item.status)
    && !(item.status === 'uncertain' && item.roundId === event.round?.id));
  const retained = new Set(terminal.slice(-128).map((item) => item.id));
  event.commands = event.commands.filter((item) => ['pending', 'executing'].includes(item.status)
    || (item.status === 'uncertain' && item.roundId === event.round?.id) || retained.has(item.id));
}

export function text(value, label, min = 1, max = 80) {
  check(typeof value === 'string' && value.trim().length >= min && value.length <= max, `${label}长度应为 ${min}–${max} 个字符`, 'INVALID_INPUT', 400);
  return value.trim();
}

export function createEvent(input, user, now) {
  const name = text(input.name, '赛事名称');
  check(input.format !== 'muye_cup', '木叶杯预设已下架，请更新客户端并使用通用赛事模板', 'FORMAT_RETIRED', 400);
  check(['tournament', 'single_elimination', 'round_robin'].includes(input.format), '请选择有效赛制', 'INVALID_INPUT', 400);
  const tournament = input.format === 'tournament' ? tournamentConfig(input.tournament) : null;
  check(tournament || [1, 3, 5].includes(input.bestOf), '历史赛制仅支持 BO1、BO3、BO5', 'INVALID_INPUT', 400);
  const countdownSeconds = input.countdownSeconds ?? 5;
  check(Number.isInteger(countdownSeconds) && countdownSeconds >= 0 && countdownSeconds <= 15, '倒计时应为 0–15 秒', 'INVALID_INPUT', 400);
  const cup = tournament ? createCup(tournament) : null;
  return {
    id: id(), name, format: input.format, bestOf: tournament?.regularBestOf ?? input.bestOf, countdownSeconds,
    ...(tournament ? { tournament } : {}), ...(cup ? { cup } : {}),
    ...(tournament?.bpEnabled ? { cupRules: fixedCupRules([]), bpConfig: initBpConfig(now) } : {}),
    status: 'lobby', paused: false, pauseReason: '', revision: 1, createdAt: now,
    ownerId: user.id, members: { [user.id]: 'owner' },
    joinCode: randomBytes(5).toString('hex').toUpperCase(), refereeCode: randomBytes(7).toString('hex').toUpperCase(),
    players: [], matches: [], currentMatchId: null, round: null,
    controller: { deviceId: null, lastSeen: 0 }, commands: [], inviteHistory: {}, championId: null,
  };
}

function newRound(match, number) {
  return { id: id(), number, status: 'waiting_ready', ready: [], invite: null, seatedConfirmed: false,
    startedAt: null, endedAt: null, resultWinnerId: null, resultRecorded: false, clearConfirmed: false,
    startAt: null, startCommandId: null, lastError: '', inviteRetryRequired: false, matchId: match.id };
}

function makeMatch(stage, index, players, sources = []) {
  return { id: id(), stage, index, players, sources, scores: [0, 0], winnerId: null, status: 'pending' };
}

function settleByes(event) {
  for (const match of event.matches) {
    if (match.status !== 'pending') continue;
    if (match.sources.length) {
      const sources = match.sources.map((sourceId) => event.matches.find((item) => item.id === sourceId));
      if (!sources.every((source) => ['complete', 'bye'].includes(source.status))) continue;
      match.players = sources.map((source) => source.winnerId);
    }
    const present = match.players.filter(Boolean);
    if (present.length < 2) { match.status = 'bye'; match.winnerId = present[0] ?? null; }
  }
}

function beginNextMatch(event) {
  if (event.format === 'single_elimination') settleByes(event);
  const match = event.matches.find((item) => item.status === 'pending' && item.players.every(Boolean));
  if (!match) {
    event.status = 'finished'; event.currentMatchId = null; event.round = null;
    if (event.format === 'single_elimination') event.championId = event.matches.at(-1)?.winnerId ?? null;
    return;
  }
  match.status = 'active'; event.currentMatchId = match.id; event.round = newRound(match, 1);
}

function generateMatches(event) {
  const players = event.players.map((player) => player.id);
  if (event.format === 'round_robin') {
    let index = 0;
    for (let i = 0; i < players.length; i += 1) {
      for (let j = i + 1; j < players.length; j += 1) event.matches.push(makeMatch(i + 1, ++index, [players[i], players[j]]));
    }
  } else {
    const size = 2 ** Math.ceil(Math.log2(players.length));
    const slots = Array.from({ length: size }, (_, i) => players[i] ?? null);
    let level = [];
    for (let i = 0; i < size / 2; i += 1) level.push(makeMatch(1, i + 1, [slots[i], slots[size - i - 1]]));
    event.matches.push(...level);
    let stage = 2;
    while (level.length > 1) {
      const next = [];
      for (let i = 0; i < level.length; i += 2) next.push(makeMatch(stage, i / 2 + 1, [null, null], [level[i].id, level[i + 1].id]));
      event.matches.push(...next); level = next; stage += 1;
    }
  }
  event.status = 'active'; beginNextMatch(event);
}

export function currentMatch(event) { return event.matches.find((match) => match.id === event.currentMatchId) ?? null; }
export function readyBoth(event) { return currentMatch(event)?.players.every((userId) => event.round.ready.includes(userId)); }

function command(event, type, now, purpose) {
  const item = { id: id(), type, roundId: event.round.id, createdAt: now,
    expiresAt: now + (type === 'capture_invite' ? 30_000 : 15_000), status: 'pending', deviceId: null,
    ...(purpose ? { purpose } : {}) };
  event.commands.push(item); return item;
}

export function spectatorRoomOpen(event) {
  const round = event.round;
  return Boolean(event.status === 'active' && !event.paused && round?.seatedConfirmed && !round.endedAt
    && !round.clearConfirmed && ['seated', 'countdown', 'starting', 'playing'].includes(round.status) && bpComplete(event));
}

/** Automated capture only clicks the waiting-room UI, never the battle/spectator screen. */
export function captureInviteAllowed(event, purpose) {
  if (event.paused || !event.round || !bpComplete(event)) return false;
  return purpose === 'spectator'
    ? spectatorRoomOpen(event) && event.round.status === 'seated' && !event.round.startedAt
    : ['waiting_invite', 'waiting_seated'].includes(event.round.status) && readyBoth(event);
}

function requestCapture(event, now, purpose) {
  const round = event.round;
  check(!round.invite || inviteRenewAfter(round.invite) <= now,
    `请再等待 ${Math.ceil(((round.invite ? inviteRenewAfter(round.invite) : now) - now) / 1000)} 秒，让游戏旧码实际失效后再取码`, 'INVITE_RENEW_WAIT');
  check(!event.commands.some(item => item.roundId === round.id && item.type === 'capture_invite' && ['pending', 'executing'].includes(item.status)), '取码指令正在执行');
  command(event, 'capture_invite', now, purpose); round.lastError = ''; round.inviteRetryRequired = false;
}

function cancelCommands(event, reason, now) {
  for (const item of event.commands) {
    if (['pending', 'executing'].includes(item.status)) { item.status = 'cancelled'; item.error = reason; item.finishedAt = now; }
  }
}

export function submitInvite(event, raw, ageSeconds, now, ttlMs) {
  check(typeof raw === 'string' && raw.length >= 12 && raw.length <= 4096 && raw.includes('火影忍者') && raw.includes('【') && raw.includes('】'), '请粘贴游戏复制的完整邀请码', 'INVALID_INVITE', 400);
  check(Number.isFinite(ageSeconds) && ageSeconds >= 0 && ageSeconds < ttlMs / 1000, '请填写首次复制至今的秒数；剩余时间不足时重新取码', 'INVALID_INVITE_AGE', 400);
  const fingerprint = hash(raw);
  const claimedFirst = now - Math.ceil(ageSeconds * 1000);
  const previous = event.inviteHistory[fingerprint];
  check(previous || Object.keys(event.inviteHistory).length < 10_000,
    '本场赛事已达到邀请码记录上限，请结束并创建新赛事', 'EVENT_CAPACITY');
  const firstCopiedAt = previous ? Math.min(previous.firstCopiedAt, claimedFirst) : claimedFirst;
  const expiresAt = firstCopiedAt + ttlMs;
  check(expiresAt > now, '同一个邀请码已经过期，重复复制不能续期，请取得新码', 'INVITE_EXPIRED');
  check(!previous || previous.roundId === event.round.id, '这是上一小局的邀请码，请等待其失效并取得新码', 'OLD_INVITE');
  event.inviteHistory[fingerprint] = { firstCopiedAt, expiresAt, roundId: event.round.id };
  const old = event.round.invite;
  event.round.invite = { raw, fingerprint, firstCopiedAt, expiresAt, renewAfter: firstCopiedAt + INVITE_RENEW_DELAY_MS,
    version: old?.fingerprint === fingerprint ? old.version : (old?.version ?? 0) + 1 };
  if (!event.round.seatedConfirmed) event.round.status = 'waiting_seated';
  event.round.lastError = ''; event.round.inviteRetryRequired = false;
}

export function advanceTime(event, now) {
  const messages = advanceBpTime(event, now);
  const round = event.round;
  if (!round) return messages;
  // Expired text is discarded, while its fingerprint stays to prevent renewal.
  if (round.invite?.raw && round.invite.expiresAt <= now) { delete round.invite.raw; messages.push('邀请码已过期，当前小局继续等待裁判处理'); }
  for (const item of event.commands) {
    if (['pending', 'executing'].includes(item.status) && item.expiresAt <= now) {
      const uncertain = item.status === 'executing';
      item.status = uncertain ? 'uncertain' : 'expired'; item.finishedAt = now;
      if (item.roundId === round.id) {
        round.lastError = uncertain ? '设备操作结果未确认，请裁判核实后处理' : '设备未及时领取指令，请检查控制端';
        if (item.type === 'start_match') round.status = 'start_uncertain';
        else if (!round.seatedConfirmed) { round.status = round.invite ? 'waiting_seated' : 'waiting_invite'; round.inviteRetryRequired = true; }
      }
      messages.push(round.lastError);
    }
  }
  if (!event.paused && round.status === 'countdown' && round.startAt <= now) {
    const item = command(event, 'start_match', now); round.startCommandId = item.id; round.status = 'starting';
    messages.push('倒计时结束，已下发一次开赛点击指令');
  }
  return messages;
}

export function applyAction(event, user, input, now, ttlMs) {
  check(typeof input.type === 'string' && input.type.length > 0 && input.type.length <= 80, '请提供有效操作类型', 'INVALID_INPUT', 400);
  // An external score belongs to the named fixture and its two entrants, independently of the live room.
  const fixtureScore = input.type === 'cup-record-result' && Array.isArray(input.expectedTeamIds);
  // Other rooms can change BP or claim a desk while the organizer is typing.
  // Validate all affected fixture IDs again and never overwrite a newer timetable.
  const timeEdit = input.type === 'cup-set-times' || input.type === 'cup-adjust-time';
  check(Number.isInteger(input.version) && (input.version === event.revision
    || (timeEdit && input.version >= (event.cup?.timeRevision ?? 1) && input.version < event.revision)
    || (fixtureScore && input.version > 0 && input.version < event.revision)), '赛事状态已经更新，请刷新后重试', 'STALE_VERSION');
  if (event.round && !fixtureScore && !timeEdit) check(input.roundId === event.round.id, '当前小局已变化，请刷新后重试', 'STALE_ROUND');
  const round = event.round;
  const match = currentMatch(event);
  const staff = isStaff(event, user.id);
  const tournamentAction = applyTournamentAction(event, user, input);
  if (tournamentAction !== null) return tournamentAction;
  const cupAction = applyCupAction(event, user, input, now);
  if (cupAction !== null) return cupAction;
  const bpAction = applyBpAction(event, user, input, now);
  if (bpAction !== null) return bpAction;
  const rulesAction = applyCupRules(event, user, input, now);
  if (rulesAction !== null) return rulesAction;
  if (input.type !== 'ready') requireStaff(event, user.id);
  if (event.cup && !['ready', 'pause', 'start-event'].includes(input.type)) {
    const teamMatch = event.cup.teamMatches.find((item) => item.id === event.cup.currentTeamMatchId);
    check(!teamMatch?.teams.some((teamId) => event.cup.teams.find((team) => team.id === teamId)?.playerIds.includes(user.id)),
      '参赛工作人员不能执裁本队，请另一位裁判处理', 'FORBIDDEN', 403);
  }
  if (event.paused) check(['resume', 'pause', 'end-game', 'record-result', 'confirm-clear', 'cancel-start'].includes(input.type), '赛事已暂停，请先恢复', 'PAUSED');
  if (!['start-event', 'pause', 'resume'].includes(input.type)) check(event.status === 'active' && round, '当前没有正在进行的小局');

  switch (input.type) {
    case 'start-event':
      check(event.status === 'lobby', '赛事已经开始');
      if (event.cup) {
        if (isArena(event)) requireBpPool(event);
        if (event.format === 'muye_cup') check(event.cupRules?.phase === 'locked', '请先在队伍与规则中锁定并公示公共四禁');
        return startCup(event, now);
      }
      check(event.players.length >= 2 && event.players.length <= 64, '请先让 2–64 名选手加入');
      generateMatches(event); return '裁判已锁定名单并生成对阵';
    case 'ready':
      check(match.players.includes(user.id), '当前不是你的对战', 'FORBIDDEN', 403);
      check(['waiting_ready', 'bp', 'waiting_invite', 'waiting_seated'].includes(round.status), '当前阶段不能修改准备状态');
      if (!round.ready.includes(user.id)) round.ready.push(user.id);
      if (readyBoth(event) && round.status === 'waiting_ready') {
        if (isArena(event)) {
          if (round.bp?.completedAt) round.status = 'waiting_invite';
          else startBpIfReady(event, now);
        } else round.status = 'waiting_invite';
      }
      return `${user.displayName} 已准备`;
    case 'request-invite':
      check(bpComplete(event), '请等待双方完成 BP 后再请求房间码', 'BP_NOT_COMPLETE');
      check(['waiting_invite', 'waiting_seated'].includes(round.status) && readyBoth(event), '等待双方准备后再获取邀请码');
      requestCapture(event, now); return '裁判已请求房主获取邀请码';
    case 'request-spectator-invite':
      check(captureInviteAllowed(event, 'spectator'), '请先确认选手席已满；自动观战取码仅在尚未开赛的房间中使用');
      requestCapture(event, now, 'spectator'); return '裁判已请求房主获取观战邀请码；取码完成后才能授权开赛';
    case 'submit-spectator-invite':
      check(spectatorRoomOpen(event), '观战邀请码仅在裁判确认双方入席后、本局结束前提交');
      submitInvite(event, input.text, input.ageSeconds, now, ttlMs);
      // A manual replacement must not invalidate an independently authorized start command.
      for (const item of event.commands) if (item.type === 'capture_invite' && ['pending', 'executing'].includes(item.status)) {
        item.status = 'cancelled'; item.error = '裁判已手动提交观战邀请码'; item.finishedAt = now;
      }
      return '裁判提交完整观战邀请码，仅向已加入本赛事的成员开放';
    case 'submit-invite':
      check(bpComplete(event), '请等待双方完成 BP 后再提交房间码', 'BP_NOT_COMPLETE');
      check(['waiting_invite', 'waiting_seated'].includes(round.status) && readyBoth(event), '当前阶段不能提交邀请码');
      submitInvite(event, input.text, input.ageSeconds, now, ttlMs);
      cancelCommands(event, '已由裁判手动提交邀请码', now); return '已提交完整邀请码，首次复制时间不会因重复提交而延后';
    case 'confirm-seated':
      check(!event.cup || canStartCupRound(event), '请先完成本局双方禁选和阵容，并由裁判确认');
      check(['waiting_invite', 'waiting_seated'].includes(round.status) && readyBoth(event), '请先让双方完成准备');
      // A referee may confirm entry through a manually shared or already expired invitation.
      round.seatedConfirmed = true; round.status = 'seated'; cancelCommands(event, '裁判已确认双方入席', now);
      return '裁判确认本轮双方身份、入席与游戏内开赛条件';
    case 'authorize-start':
      check(!event.cup || canStartCupRound(event), '请先完成本局双方禁选和阵容，并由裁判确认');
      check(round.status === 'seated' && round.seatedConfirmed, '请先确认双方入席；异常开赛须先核实并取消旧指令');
      check(!event.commands.some(item => item.roundId === round.id && item.type === 'capture_invite' && ['pending', 'executing'].includes(item.status)), '请等待观战取码完成后再授权开赛');
      round.status = 'countdown'; round.startAt = now + event.countdownSeconds * 1000; round.lastError = '';
      return `裁判已授权开赛，倒计时 ${event.countdownSeconds} 秒`;
    case 'revoke-seated':
      check(round.status === 'seated' && !round.startedAt, '请先取消开赛授权；已开赛时应确认本局结束');
      cancelCommands(event, '裁判撤销入席确认', now);
      round.seatedConfirmed = false; round.status = 'waiting_seated';
      if (round.invite) delete round.invite.raw;
      return '裁判撤销双方入席确认，观战入口已关闭';
    case 'cancel-start':
      check(['countdown', 'starting', 'start_uncertain'].includes(round.status), '当前没有可取消的开赛操作');
      check(!(round.status === 'start_uncertain' || event.commands.some((item) => item.roundId === round.id && item.type === 'start_match' && ['executing', 'uncertain'].includes(item.status))) || input.acknowledgeUncertain === true,
        '指令可能已经执行，请确认游戏尚未开赛后再取消', 'START_UNCERTAIN');
      cancelCommands(event, '裁判取消开赛', now); round.status = 'seated'; round.startAt = null; round.startCommandId = null; round.lastError = '';
      return '裁判取消开赛授权，需重新确认后授权';
    case 'manual-start':
      check(!event.cup || canStartCupRound(event), '请先完成本局双方禁选和阵容，并由裁判确认');
      check(round.seatedConfirmed && ['seated', 'countdown', 'starting', 'start_uncertain'].includes(round.status), '请先确认双方入席');
      cancelCommands(event, '裁判确认已手动开赛', now); round.status = 'playing'; round.startedAt = now; round.lastError = '';
      return '裁判确认已在游戏中手动开始切磋';
    case 'end-game':
      check(round.status === 'playing', '当前小局尚未开赛');
      cancelCommands(event, '本局已经结束', now);
      if (round.invite) delete round.invite.raw;
      round.endedAt = now; round.status = 'awaiting_result'; return '裁判确认本局对战已经结束';
    case 'record-result': {
      check(round.endedAt !== null && ['awaiting_result', 'awaiting_clear', 'ready_advance'].includes(round.status), '请先确认本局结束');
      check(match.players.includes(input.winnerId), '胜者必须是本轮选手', 'INVALID_INPUT', 400);
      if (round.resultRecorded) match.scores[match.players.indexOf(round.resultWinnerId)] -= 1;
      round.resultWinnerId = input.winnerId; round.resultRecorded = true; match.scores[match.players.indexOf(input.winnerId)] += 1;
      round.status = round.clearConfirmed ? 'ready_advance' : 'awaiting_clear';
      return `裁判录入本局胜者：${event.players.find((player) => player.id === input.winnerId).name}`;
    }
    case 'confirm-clear':
      check(round.endedAt !== null, '请先确认本局已经结束');
      round.clearConfirmed = true; round.status = round.resultRecorded ? 'ready_advance' : 'awaiting_result';
      return '裁判确认选手已自行退出，房间选手席已经清空';
    case 'advance': {
      check(round.resultRecorded && round.clearConfirmed, '必须同时录入结果并确认清场');
      cancelCommands(event, '本小局已经结束', now);
      if (round.invite) delete round.invite.raw;
      if (event.cup) archiveCupGame(event, now);
      const target = Math.floor((match.bestOf ?? event.bestOf) / 2) + 1;
      if (match.scores.some((score) => score >= target)) {
        match.winnerId = match.players[match.scores.findIndex((score) => score >= target)]; match.status = 'complete';
        if (event.cup) return completeCupDuel(event, match, now);
        beginNextMatch(event);
        return event.status === 'finished' ? '所有对阵已完成，赛事结束' : '本场已分出胜负，进入下一组对阵';
      }
      event.round = event.cup ? newCupRound(match, round.number + 1) : newRound(match, round.number + 1); return '本场尚未分出胜负，双方继续下一小局';
    }
    case 'pause':
      check(event.status === 'active', '只有进行中的赛事可以暂停');
      if (!event.paused) { event.pausedAt = now; event.paused = true; event.pauseReason = String(input.reason ?? '').slice(0, 200); }
      return '裁判暂停赛事，停止发码与开赛操作';
    case 'resume':
      check(event.paused, '赛事当前未暂停');
      if (round?.status === 'countdown') round.startAt += now - event.pausedAt;
      resumeBp(event, now - event.pausedAt);
      event.paused = false; event.pauseReason = ''; event.pausedAt = null; return '裁判恢复赛事，继续原小局';
    default: fail(400, 'UNKNOWN_ACTION', '不支持此操作');
  }
}

export function heartbeatController(event, userId, deviceId, now, warmupRemainingSeconds = 0) {
  requireOwner(event, userId);
  check(usesRoomControl(event), '手工录分赛事无需房主设备', 'CONTROLLER_DISABLED');
  const device = text(deviceId, '设备标识', 8, 100);
  check(!otherStates(event.parallel).some(other => other.controller.deviceId === device && controllerStatus(other, now).online),
    '同一台房主设备不能同时控制两场比赛，请使用另一台设备', 'CONTROLLER_BUSY');
  check(Number.isInteger(warmupRemainingSeconds) && warmupRemainingSeconds >= 0 && warmupRemainingSeconds <= 65,
    '预热剩余时间须为0至65的整数秒', 'INVALID_INPUT', 400);
  check(!event.controller.deviceId || event.controller.deviceId === device || now - event.controller.lastSeen > 20_000,
    '另一台设备正在控制此赛事，请先停止旧设备或等待其离线', 'CONTROLLER_BUSY');
  event.controller = { deviceId: device, lastSeen: now, warmupUntil: warmupRemainingSeconds ? now + warmupRemainingSeconds * 1000 : 0 };
}

export function pollController(event, userId, deviceId, now) {
  // Polling means the device is ready to accept work; older clients use this as their heartbeat.
  heartbeatController(event, userId, deviceId, now);
  const device = event.controller.deviceId;
  if (event.paused || !event.round || !bpComplete(event)) return null;
  // Readiness and expiry never authorize a capture. The device only consumes
  // commands explicitly requested by a referee through request-invite.
  const item = event.commands.find((entry) => entry.status === 'pending' && entry.roundId === event.round.id && entry.expiresAt > now);
  if (!item) return null;
  if (item.type === 'capture_invite' && !captureInviteAllowed(event, item.purpose)) return null;
  item.status = 'executing'; item.deviceId = device; item.claimedAt = now;
  return { id: item.id, type: item.type, roundId: item.roundId, expiresAt: item.expiresAt, ...(item.purpose ? { purpose: item.purpose } : {}) };
}

export function acknowledge(event, userId, input, now, ttlMs) {
  requireOwner(event, userId);
  const item = event.commands.find((entry) => entry.id === input.commandId);
  check(item && item.deviceId === input.deviceId && event.controller.deviceId === input.deviceId, '设备或指令不匹配', 'COMMAND_MISMATCH');
  if (['succeeded', 'failed'].includes(item.status)) return { message: null, duplicate: true };
  check(item.status === 'executing' && item.expiresAt > now && event.round?.id === item.roundId, '该指令已经失效，不能应用旧指令结果', 'STALE_COMMAND');
  check(typeof input.success === 'boolean', '请提供操作结果', 'INVALID_INPUT', 400);
  const round = event.round;
  if (event.paused && input.success) {
    item.status = 'uncertain'; item.finishedAt = now; item.error = '赛事暂停期间收到执行成功回执，需裁判核实';
    round.lastError = item.error;
    if (item.type === 'start_match') round.status = 'start_uncertain';
    else round.inviteRetryRequired = true;
    return { message: item.error };
  }
  if (!input.success) {
    item.status = 'failed'; item.finishedAt = now; item.error = String(input.error ?? '设备操作失败').slice(0, 240);
    round.lastError = item.error;
    if (item.type === 'start_match') round.status = 'start_uncertain';
    else round.inviteRetryRequired = true;
    return { message: `${item.type === 'start_match' ? '开赛' : '取码'}操作失败，请检查控制端并由裁判处理` };
  }
  check(bpComplete(event), '本小局 BP 尚未完成，不能应用控制指令', 'BP_NOT_COMPLETE');
  if (item.type === 'capture_invite') {
    check(captureInviteAllowed(event, item.purpose), '本轮已进入下一阶段', 'STALE_COMMAND');
    submitInvite(event, input.inviteText, input.ageSeconds, now, ttlMs);
  } else {
    check(round.status === 'starting', '当前开赛授权已失效', 'STALE_COMMAND');
    round.status = 'playing'; round.startedAt = now; round.lastError = '';
  }
  item.status = 'succeeded'; item.finishedAt = now;
  return { message: item.type === 'capture_invite' ? '控制端已上传真实邀请码' : '控制端报告已执行开赛点击；游戏结果仍由裁判确认' };
}

export function snapshot(event, user, now, audit = []) {
  const staff = isStaff(event, user.id);
  const match = currentMatch(event);
  const round = event.round ? structuredClone(event.round) : null;
  if (round) { delete round.preparation; delete round.bp; }
  const currentPlayer = Boolean(match?.players.includes(user.id));
  const canSpectate = Boolean(event.members[user.id] && !currentPlayer && spectatorRoomOpen(event));
  if (round) {
    const request = event.commands.findLast((entry) => entry.roundId === round.id && entry.type === 'capture_invite' && entry.purpose !== 'spectator');
    round.inviteRequest = request ? { id: request.id, status: request.status, createdAt: request.createdAt, expiresAt: request.expiresAt } : null;
    const spectatorRequest = event.commands.findLast(entry => entry.roundId === round.id && entry.type === 'capture_invite' && entry.purpose === 'spectator');
    round.spectatorInviteRequest = spectatorRequest ? { id: spectatorRequest.id, status: spectatorRequest.status, createdAt: spectatorRequest.createdAt, expiresAt: spectatorRequest.expiresAt } : null;
  }
  if (round?.invite) {
    delete round.invite.fingerprint;
    round.invite.renewAfter = inviteRenewAfter(round.invite);
    round.spectatorInvite = canSpectate ? { ...round.invite } : null;
    if (round.spectatorInvite?.expiresAt <= now) delete round.spectatorInvite.raw;
    if ((!staff && !currentPlayer) || event.paused || round.invite.expiresAt <= now) delete round.invite.raw;
  }
  return {
    serverTime: now, version: event.revision, pollAfterMs: pollAfterMs(event),
    ...(event.cup ? { cup: snapshotCup(event, user), ...cupRulesSnapshot(event, user, now), ...bpSnapshot(event, user, now) } : {}),
    event: { id: event.id, name: event.name, format: event.format, bestOf: event.bestOf, countdownSeconds: event.countdownSeconds,
      status: event.status, paused: event.paused, pauseReason: event.pauseReason, ownerId: event.ownerId, joinCode: event.joinCode,
      ...(event.tournament ? { tournament: event.tournament } : {}),
      ...(event.ownerId === user.id ? { refereeCode: event.refereeCode } : {}), championId: event.championId },
    role: event.members[user.id], players: event.players, matches: event.matches.map(({ sources, ...entry }) => entry),
    currentMatch: match ? { ...match, sources: undefined } : null, round,
    controller: controllerStatus(event, now),
    capabilities: { isStaff: staff, isOwner: event.ownerId === user.id, isCurrentPlayer: currentPlayer, canSpectate }, audit: staff ? audit : [],
    standings: event.players.map((player) => ({ playerId: player.id,
      matchWins: event.matches.filter((entry) => entry.status === 'complete' && entry.winnerId === player.id).length,
      gameWins: event.matches.reduce((sum, entry) => sum + (entry.players.includes(player.id) ? entry.scores[entry.players.indexOf(player.id)] : 0), 0),
      gameLosses: event.matches.reduce((sum, entry) => sum + (entry.players.includes(player.id) ? entry.scores[1 - entry.players.indexOf(player.id)] : 0), 0),
    })).sort((a, b) => b.matchWins - a.matchWins || b.gameWins - a.gameWins || a.gameLosses - b.gameLosses),
  };
}
