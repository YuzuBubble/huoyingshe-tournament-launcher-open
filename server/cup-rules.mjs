import { isArena, bpComplete } from './bp.mjs';
import { check, id, isStaff, requireStaff, text } from './domain.mjs';

export function initCupRules() {
  return { phase: 'draft', candidates: [], votes: {}, nominationDeadline: null, votingDeadline: null,
    publicBans: [], technicalBans: [], lockRecord: null, technicalRecord: null };
}

const playerInEvent = (event, userId) => event.players.some((player) => player.id === userId);
function competingInCurrentMatch(event, userId) {
  const match = event.matches.find((item) => item.id === event.currentMatchId);
  const teamMatch = event.cup?.teamMatches?.find((item) => item.id === event.cup.currentTeamMatchId);
  const ids = match?.teamIds ?? teamMatch?.teams ?? [];
  return event.cup?.teams.some((team) => ids.includes(team.id) && team.playerIds.includes(userId));
}
const independentStaff = (event, userId) => isStaff(event, userId) && !competingInCurrentMatch(event, userId);
function requireIndependentStaff(event, userId) {
  requireStaff(event, userId);
  check(!competingInCurrentMatch(event, userId), '参赛工作人员不能执裁本队比赛，请由独立裁判操作', 'FORBIDDEN', 403);
}
const named = (value, label = '忍者完整名称及形态') => text(value, label, 1, 80).normalize('NFKC').replace(/\s+/g, ' ');
function names(value, count, label) {
  check(Array.isArray(value) && value.length === count, `${label}须填写 ${count} 项`, 'INVALID_INPUT', 400);
  const result = value.map((item) => named(item, label));
  check(new Set(result).size === result.length, `${label}不能重复`, 'INVALID_INPUT', 400);
  return result;
}
function deadline(input, now) {
  check(Number.isInteger(input.minutes) && input.minutes >= 1 && input.minutes <= 1440, '时限须为 1–1440 分钟', 'INVALID_INPUT', 400);
  return now + input.minutes * 60_000;
}
function requireLobby(event, rules) {
  check(event.status === 'lobby' && rules.phase !== 'locked', '公共四禁须在开赛前确定；锁定后本届赛事不再修改');
}
function voteCounts(rules) {
  const counts = new Map(rules.candidates.map((candidate) => [candidate.id, 0]));
  for (const ballot of Object.values(rules.votes)) for (const candidateId of ballot) {
    if (counts.has(candidateId)) counts.set(candidateId, counts.get(candidateId) + 1);
  }
  return counts;
}
function roundContext(event) {
  const round = event.round;
  const match = event.matches.find((item) => item.id === event.currentMatchId);
  check(event.status === 'active' && round && match?.teamIds?.length === 2, '当前没有可禁选的小局');
  const teams = match.teamIds.map((teamId) => event.cup.teams.find((team) => team.id === teamId));
  check(teams.every(Boolean), '当前队伍信息不完整');
  return { round, match, teams };
}
function preparation(round) {
  return round.preparation ??= { bans: [null, null], lineups: [null, null], bansConfirmedAt: null,
    bansConfirmedBy: null, confirmedAt: null, confirmedBy: null };
}
function sidePermission(event, user, input, ctx) {
  const side = ctx.match.teamIds.indexOf(input.teamId);
  check(side >= 0, '请选择当前对阵中的队伍', 'INVALID_INPUT', 400);
  const own = ctx.match.players[side] === user.id || ctx.teams[side].captainId === user.id;
  check(own || independentStaff(event, user.id), '只有本方当前选手、队长或独立裁判可以提交', 'FORBIDDEN', 403);
  const reason = own ? '' : text(input.reason, '裁判代录原因', 2, 240);
  return { side, reason };
}
const publicForbidden = (rules) => new Set([...rules.publicBans, ...rules.technicalBans]);

export function applyCupRules(event, user, input, now) {
  if (!input.type?.startsWith('rules-')) return null;
  check(!isArena(event), '本赛事已改为选手轮流 BP，公共四禁固定，请使用新的 BP 操作', 'LEGACY_BP_DISABLED');
  check(event.format === 'muye_cup' && event.cup, '此操作仅用于木叶杯');
  check(!event.paused, '赛事已暂停，请先恢复后再处理禁选', 'PAUSED');
  const rules = event.cupRules ??= initCupRules();
  switch (input.type) {
    case 'rules-open-nominations':
      requireStaff(event, user.id); requireLobby(event, rules);
      check(rules.phase === 'draft', '提名阶段已经开启');
      rules.nominationDeadline = deadline(input, now); rules.phase = 'nominating';
      return '裁判开启公共禁用提名，请填写游戏内完整忍者名称及形态';
    case 'rules-nominate': {
      check(playerInEvent(event, user.id), '只有本届参赛选手可以提名', 'FORBIDDEN', 403);
      requireLobby(event, rules);
      check(rules.phase === 'nominating' && now < rules.nominationDeadline, '提名未开启或已经截止');
      const name = named(input.name);
      check(rules.candidates.length < 256, '提名池已满，请裁判先合并重复项');
      check(!rules.candidates.some((candidate) => candidate.name === name), '该忍者已经在提名池中，无需重复提名');
      rules.candidates.push({ id: id(), name });
      return `${user.displayName} 提名公共禁用候选：${name}`;
    }
    case 'rules-edit-candidate': {
      requireStaff(event, user.id); requireLobby(event, rules);
      check(['draft', 'nominating'].includes(rules.phase), '开始投票后不可更改候选');
      const reason = text(input.reason, '校正说明', 2, 240);
      const candidate = input.candidateId ? rules.candidates.find((item) => item.id === input.candidateId) : null;
      check(!input.candidateId || candidate, '候选不存在', 'INVALID_INPUT', 400);
      if (input.remove === true) {
        check(candidate, '请选择要移除的候选', 'INVALID_INPUT', 400);
        rules.candidates = rules.candidates.filter((item) => item.id !== candidate.id);
        return `裁判移除候选 ${candidate.name}：${reason}`;
      }
      const name = named(input.name);
      check(!rules.candidates.some((item) => item.id !== candidate?.id && item.name === name), '候选名称重复');
      check(candidate || rules.candidates.length < 256, '候选已达到上限');
      if (candidate) candidate.name = name; else rules.candidates.push({ id: id(), name });
      return `裁判校正公共禁用候选 ${name}：${reason}`;
    }
    case 'rules-open-vote':
      requireStaff(event, user.id); requireLobby(event, rules);
      check(['draft', 'nominating'].includes(rules.phase) && rules.candidates.length >= 4, '至少核对四名候选后才能开启投票');
      rules.votingDeadline = deadline(input, now); rules.phase = 'voting';
      return '裁判截止提名并开启公共四禁投票，每人最多选四项，改票覆盖原票';
    case 'rules-vote': {
      check(playerInEvent(event, user.id), '只有本届参赛选手可以投票', 'FORBIDDEN', 403);
      requireLobby(event, rules);
      check(rules.phase === 'voting' && now < rules.votingDeadline, '投票未开启或已经截止');
      check(Array.isArray(input.candidateIds) && input.candidateIds.length <= 4
        && new Set(input.candidateIds).size === input.candidateIds.length, '每张选票最多四个不同候选', 'INVALID_INPUT', 400);
      check(input.candidateIds.every((candidateId) => rules.candidates.some((candidate) => candidate.id === candidateId)), '选票包含无效候选', 'INVALID_INPUT', 400);
      rules.votes[user.id] = [...input.candidateIds];
      return `${user.displayName} 已提交公共禁用选票（覆盖该选手原票）`;
    }
    case 'rules-close-vote':
      requireStaff(event, user.id); requireLobby(event, rules);
      check(rules.phase === 'voting', '当前不在投票阶段');
      rules.phase = 'review'; rules.votingDeadline = Math.min(rules.votingDeadline, now);
      return '裁判截止公共禁用投票，等待复核票数和四禁名单';
    case 'rules-lock-public': {
      requireStaff(event, user.id); requireLobby(event, rules);
      check(rules.phase === 'review' || (rules.phase === 'voting' && now >= rules.votingDeadline), '请先截止投票');
      check(Array.isArray(input.candidateIds) && input.candidateIds.length === 4 && new Set(input.candidateIds).size === 4
        && input.candidateIds.every((candidateId) => rules.candidates.some((candidate) => candidate.id === candidateId)), '须选择四个不同的有效候选', 'INVALID_INPUT', 400);
      const counts = voteCounts(rules);
      const selected = new Set(input.candidateIds);
      const minSelected = Math.min(...input.candidateIds.map((candidateId) => counts.get(candidateId)));
      const outside = rules.candidates.filter((candidate) => !selected.has(candidate.id));
      check(outside.every((candidate) => counts.get(candidate.id) <= minSelected), '须按得票前四名确定，不可跳过票数更高的候选');
      const tied = outside.some((candidate) => counts.get(candidate.id) === minSelected);
      const reason = tied ? text(input.reason, '第四名并列处理依据', 2, 240) : (input.reason ? text(input.reason, '复核说明', 2, 240) : '按投票前四名确定');
      rules.publicBans = input.candidateIds.map((candidateId) => rules.candidates.find((candidate) => candidate.id === candidateId).name);
      rules.phase = 'locked'; rules.lockRecord = { source: 'online_vote', actorId: user.id, at: now, reason, tied };
      return `裁判锁定公共四禁：${rules.publicBans.join('、')}；${reason}`;
    }
    case 'rules-lock-manual': {
      requireStaff(event, user.id); requireLobby(event, rules);
      const bans = names(input.names, 4, '公共四禁');
      const reason = text(input.reason, '线下投票结果及复核说明', 5, 500);
      rules.publicBans = bans; rules.phase = 'locked';
      rules.lockRecord = { source: 'offline_record', actorId: user.id, at: now, reason, tied: false };
      return `裁判录入并锁定线下公共四禁：${bans.join('、')}；${reason}`;
    }
    case 'rules-technical-bans': {
      requireIndependentStaff(event, user.id);
      check(event.status !== 'finished', '赛事已经结束');
      check(!event.round?.startedAt && !event.round?.preparation?.lineups.some(Boolean), '当前小局已有锁定阵容，请在下一小局选人前调整技术禁用');
      check(Array.isArray(input.names) && input.names.length <= 40, '技术禁用最多四十项', 'INVALID_INPUT', 400);
      const bans = names(input.names, input.names.length, '技术禁用');
      const reason = text(input.reason, '技术禁用变更说明', 2, 500);
      rules.technicalBans = bans; rules.technicalRecord = { actorId: user.id, at: now, reason };
      return `裁判更新独立技术禁用名单：${bans.join('、') || '无'}；${reason}`;
    }
    case 'rules-submit-bans': {
      const ctx = roundContext(event);
      check(rules.phase === 'locked', '请先公示并锁定全赛公共四禁');
      check(!ctx.round.startedAt && !ctx.round.seatedConfirmed, '本局已经确认入席或开赛');
      const { side, reason } = sidePermission(event, user, input, ctx);
      const prep = preparation(ctx.round);
      check(!prep.bans[side] && !prep.replayed, '本方禁用已经提交并锁定');
      const bans = names(input.names, 2, '本方单局禁用');
      const forbidden = publicForbidden(rules);
      check(bans.every((name) => !forbidden.has(name)), '单局禁用不得重复公共或技术禁用');
      prep.bans[side] = { names: bans, actorId: user.id, submittedAt: now, reason };
      // Do not put still-private names into the shared audit feed.
      return `${ctx.teams[side].name} 已锁定本局两项禁用${reason ? `（裁判代录：${reason}）` : ''}`;
    }
    case 'rules-confirm-bans': {
      requireIndependentStaff(event, user.id);
      const { round } = roundContext(event); const prep = preparation(round);
      check(!round.startedAt && prep.bans.every(Boolean), '等待双方提交单局禁用');
      check(!prep.bansConfirmedAt, '单局禁用已经确认');
      prep.bansConfirmedAt = now; prep.bansConfirmedBy = user.id;
      return '裁判已核对双方单局禁用，可以提交阵容';
    }
    case 'rules-submit-lineup': {
      const ctx = roundContext(event); const prep = preparation(ctx.round);
      check(!ctx.round.startedAt && !ctx.round.seatedConfirmed && prep.bansConfirmedAt, '请先由裁判确认双方单局禁用');
      const { side, reason } = sidePermission(event, user, input, ctx);
      check(!prep.lineups[side] && !prep.replayed, '本方阵容已经提交并锁定');
      const ninjas = names(input.ninjas, 3, '忍者出场顺序');
      const forbidden = new Set([...publicForbidden(rules), ...prep.bans.flatMap((ban) => ban.names)]);
      check(ninjas.every((name) => !forbidden.has(name)), '阵容包含公共、技术或本小局禁用忍者');
      const scroll = text(input.scroll, '秘卷及顺序', 1, 120);
      const summon = text(input.summon, '通灵及顺序', 1, 120);
      prep.lineups[side] = { ninjas, scroll, summon, actorId: user.id, submittedAt: now, reason };
      return `${ctx.teams[side].name} 已锁定三名忍者、秘卷和通灵${reason ? `（裁判代录：${reason}）` : ''}`;
    }
    case 'rules-confirm-lineups': {
      requireIndependentStaff(event, user.id);
      const { round } = roundContext(event); const prep = preparation(round);
      check(!round.startedAt && prep.bansConfirmedAt && prep.lineups.every(Boolean), '等待双方提交完整阵容');
      check(!prep.confirmedAt, '阵容已经确认');
      prep.confirmedAt = now; prep.confirmedBy = user.id;
      return '裁判确认本局禁选和阵容；可以确认入席并授权开赛';
    }
    default: check(false, '不支持的禁选操作', 'UNKNOWN_ACTION', 400);
  }
}

export function canStartCupRound(event) {
  if (isArena(event)) return bpComplete(event);
  if (event.format !== 'muye_cup') return true;
  const prep = event.round?.preparation;
  return Boolean(event.cupRules?.phase === 'locked' && prep?.bansConfirmedAt && prep?.confirmedAt
    && prep.bans.every(Boolean) && prep.lineups.every(Boolean));
}

export function cupRulesSnapshot(event, user, now = Date.now()) {
  if (event.format !== 'muye_cup' && !isArena(event)) return {};
  const rules = event.cupRules ?? initCupRules();
  const countsVisible = ['review', 'locked'].includes(rules.phase) || (rules.phase === 'voting' && now >= rules.votingDeadline);
  const counts = voteCounts(rules);
  const cupRules = { phase: rules.phase, nominationDeadline: rules.nominationDeadline, votingDeadline: rules.votingDeadline,
    candidates: rules.candidates.map((candidate) => ({ ...candidate, ...(countsVisible ? { votes: counts.get(candidate.id) } : {}) })),
    myVote: rules.votes[user.id] ?? [], ballotCount: countsVisible ? Object.keys(rules.votes).length : null,
    publicBans: [...rules.publicBans], technicalBans: [...rules.technicalBans], lockRecord: rules.lockRecord, technicalRecord: rules.technicalRecord };
  let roundPreparation = null;
  const match = event.matches.find((item) => item.id === event.currentMatchId);
  if (event.round && match?.teamIds?.length === 2) {
    const prep = event.round.preparation ?? { bans: [null, null], lineups: [null, null], bansConfirmedAt: null, confirmedAt: null };
    const staff = independentStaff(event, user.id);
    const bothBans = prep.bans.every(Boolean); const bothLineups = prep.lineups.every(Boolean);
    roundPreparation = { bansConfirmedAt: prep.bansConfirmedAt, confirmedAt: prep.confirmedAt, replayed: Boolean(prep.replayed), canReferee: staff,
      canStart: canStartCupRound(event), sides: match.teamIds.map((teamId, side) => {
        const team = event.cup.teams.find((item) => item.id === teamId);
        const own = team?.playerIds.includes(user.id);
        const canSubmit = !isArena(event) && (staff || match.players[side] === user.id || team?.captainId === user.id);
        const ban = prep.bans[side]; const lineup = prep.lineups[side];
        const showLoadout = bothLineups || match.players[side] === user.id;
        return { teamId, teamName: team?.name ?? '队伍', playerId: match.players[side], canSubmit,
          banSubmitted: Boolean(ban), lineupSubmitted: Boolean(lineup),
          bans: ban && (staff || own || bothBans) ? [...ban.names] : null,
          lineup: lineup && (staff || own || bothLineups)
            ? { ninjas: [...lineup.ninjas], scroll: showLoadout ? lineup.scroll : '', summon: showLoadout ? lineup.summon : '' } : null };
      }) };
  }
  return { cupRules, roundPreparation };
}
