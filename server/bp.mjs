import { check, hash, isStaff, requireStaff, text } from './domain.mjs';
import { PUBLIC_BANS, BAN_SEQUENCE, PICK_SEQUENCE, BAN_TURN_MS } from '../shared/bp-rules.mjs';
import defaultPool from '../shared/bp-default-pool.json' with { type: 'json' };
import loadoutCatalog from '../shared/loadout-catalog.json' with { type: 'json' };

export const isArena = (event) => event.bpConfig?.mode === 'arena-v1';
export const canonicalNinja = (value) => String(value).normalize('NFKC').replace(/[【「『]/g, '[').replace(/[】」』]/g, ']').replace(/[・•·]/g, '·').replace(/\s+/g, '').toLowerCase();
const matchOf = (event) => event.matches.find((match) => match.id === event.currentMatchId);
const storedEntry = ({ id, name, quality, aliases }) => ({ id, name, ...(quality ? { quality } : {}), ...(aliases?.length ? { aliases: [...aliases] } : {}) });
const entryNames = (entry) => [entry.name, ...(entry.aliases || [])].map(canonicalNinja);
const publicBanNames = event => event.tournament ? (event.cupRules?.publicBans ?? []) : PUBLIC_BANS;
const publicKeys = event => new Set(publicBanNames(event).map(canonicalNinja));
const technicalKeys = (event) => new Set((event.cupRules?.technicalBans || []).map(canonicalNinja));
const isForbidden = (entry, keys) => entryNames(entry).some((name) => keys.has(name));
// Release dates are calendar days in mainland China, independent of the server's OS timezone.
const chinaDay = now => new Date(now + 8 * 3600_000).toISOString().slice(0, 10);
function releasedPool(now) {
  const today = chinaDay(now);
  return defaultPool.filter(ninja => ninja.releaseDate <= today);
}
function additionsFor(config, now) {
  const known = new Set(config.pool.map(ninja => ninja.id));
  return releasedPool(now).filter(ninja => !known.has(ninja.id));
}
const sourceLabel = latest => latest ? `内置名单 · 最近上架日期 ${latest.releaseDate}` : '内置名单';
export function initBpConfig(now = Date.now()) {
  const released = releasedPool(now);
  return { mode: 'arena-v1', pool: released.map(storedEntry), confirmedAt: null, confirmedBy: null, loadoutCatalogVersion: loadoutCatalog.version,
    source: 'builtin', sourceCatalog: sourceLabel(released[0]) };
}
export function fixedCupRules(publicBans = PUBLIC_BANS) {
  return { phase: 'locked', candidates: [], votes: {}, nominationDeadline: null, votingDeadline: null,
    publicBans: [...publicBans], technicalBans: [], lockRecord: { source: 'fixed', at: null, actorId: null, reason: publicBans === PUBLIC_BANS ? '本届固定公共四禁' : '本届公共禁用规则', tied: false }, technicalRecord: null };
}
export function bpAvailableCount(event) {
  const forbidden = new Set([...publicKeys(event), ...technicalKeys(event)]);
  return event.bpConfig.pool.filter((entry) => !isForbidden(entry, forbidden)).length;
}
export function requireBpPool(event) {
  check(event.bpConfig?.confirmedAt && bpAvailableCount(event) >= minimumPoolSize(event), `请裁判核对并确认忍者池，跨局禁用至少需要 ${minimumPoolSize(event)} 名可用忍者`, 'BP_POOL_NOT_READY');
}
const minimumPoolSize = event => 4 + 6 * (event.tournament?.schedule === 'round_robin'
  ? event.cup.regularBestOf : Math.max(event.cup?.regularBestOf ?? 3, event.cup?.finalBestOf ?? 7));
const bothReady = (event) => matchOf(event)?.players.every((playerId) => event.round?.ready.includes(playerId));
const blueFirstPicks = PICK_SEQUENCE.map((step) => ({ ...step, side: step.side === 0 ? 1 : 0 }));
const scheduledPickSide = (round) => round.number % 2 === 0 ? 0 : 1;
function sequenceFor(round) {
  // Older drafts already used the red-first sequence. A saved cursor must keep its original meaning.
  const firstSide = round.bp ? (round.bp.pickFirstSide ?? 1) : scheduledPickSide(round);
  return [...(round.number === 1 ? BAN_SEQUENCE : []), ...(firstSide === 0 ? blueFirstPicks : PICK_SEQUENCE)];
}
function stepOf(round) {
  let cursor = round.bp?.cursor;
  if (!Number.isInteger(cursor) || cursor < 0) return null;
  // Each step consumes count actions in order. Skip finished steps to locate the live turn.
  for (const [stepIndex, { side, action, count }] of sequenceFor(round).entries()) {
    if (cursor < count) return { side, action, stepIndex, remainingInStep: count - cursor };
    cursor -= count;
  }
  return null;
}
function moveDeadline(round, now) {
  const step = stepOf(round);
  round.bp.deadlineAt = step ? now + BAN_TURN_MS : null;
}
export function startBpIfReady(event, now) {
  if (!isArena(event) || !event.round || event.round.bp || !bothReady(event)) return false;
  requireBpPool(event);
  event.round.bp = { cursor: 0, deadlineAt: null, pickFirstSide: scheduledPickSide(event.round),
    sides: [0, 1].map(() => ({ bans: [], picks: [], scroll: '', summon: '', loadoutSubmitted: false })), history: [], completedAt: null };
  moveDeadline(event.round, now);
  event.round.status = 'bp';
  return true;
}
export function advanceBpTime(event, now) {
  const messages = [];
  if (!isArena(event) || event.paused || !event.round || event.round.startedAt) return messages;
  const round = event.round;
  if (startBpIfReady(event, now)) messages.push('双方已准备，轮流 BP 开始');
  // Consume elapsed BAN turns against their original deadlines; a late read never grants extra time.
  let step = stepOf(round);
  while (step?.action === 'BAN' && round.bp.deadlineAt <= now) {
    const expiredAt = round.bp.deadlineAt;
    round.bp.history.push({ side: step.side, action: 'BAN', at: expiredAt, skipped: step.remainingInStep });
    round.bp.cursor += step.remainingInStep;
    moveDeadline(round, expiredAt);
    messages.push(`${step.side === 0 ? '蓝' : '红'}方禁用回合超时，放弃剩余 ${step.remainingInStep} 个禁位`);
    step = stepOf(round);
  }
  return messages;
}
export function resumeBp(event, duration) { if (event.round?.bp?.deadlineAt) event.round.bp.deadlineAt += duration; }
function currentForbidden(event) {
  const match = matchOf(event);
  const bans = match?.bpBans || [];
  const used = [...new Set((match?.games || []).filter((game) => game.result === 'win').flatMap((game) => (game.bp?.sides || []).flatMap((side) => side.picks)))];
  return { bans, used };
}
function unavailable(event) {
  const { bans, used } = currentForbidden(event);
  const picked = event.round?.bp?.sides.flatMap((side) => side.picks) || [];
  const keys = publicKeys(event); const tech = technicalKeys(event);
  const result = {};
  for (const entry of event.bpConfig.pool) {
    const reason = isForbidden(entry, keys) ? '公共禁用' : isForbidden(entry, tech) ? '技术禁用'
      : bans.includes(entry.id) ? '本场已禁用' : used.includes(entry.id) ? '本场此前小局已使用'
      : picked.includes(entry.id) ? '本小局已被选择' : '';
    if (reason) result[entry.id] = reason;
  }
  return result;
}
export function bpComplete(event) { return !isArena(event) || Boolean(event.round?.bp?.completedAt); }
function playerSide(event, userId) {
  const side = matchOf(event)?.players.indexOf(userId) ?? -1;
  check(side >= 0, '只有本小局两名选手可以自行 BP', 'FORBIDDEN', 403);
  return side;
}
function lockPreparation(event, now) {
  const round = event.round; const bp = round.bp;
  const name = (ninjaId) => event.bpConfig.pool.find((entry) => entry.id === ninjaId)?.name || ninjaId;
  bp.completedAt = now; round.status = 'waiting_invite';
  round.preparation = { bans: bp.sides.map((side) => ({ names: side.bans.map(name) })),
    lineups: bp.sides.map((side) => ({ ninjas: side.picks.map(name), scroll: side.scroll, summon: side.summon })),
    bansConfirmedAt: now, confirmedAt: now, confirmedBy: null, bansConfirmedBy: null, source: 'arena-v1' };
}
export function applyBpAction(event, user, input, now) {
  if (!input.type.startsWith('bp-')) return null;
  check(event.format === 'muye_cup' || event.tournament?.bpEnabled, '本赛事未启用忍者 BP');
  if (input.type === 'bp-configure-public-bans') {
    requireStaff(event, user.id);
    check(event.tournament?.bpEnabled && event.status === 'lobby' && !event.cup.locked, '公共禁用只允许在通用赛事封盘前修改');
    check(Array.isArray(input.names) && input.names.length <= 32, '最多可设 32 个公共禁用忍者', 'INVALID_INPUT', 400);
    const selected = input.names.map(value => {
      const key = canonicalNinja(text(value, '公共禁用忍者全名', 1, 80));
      const entries = event.bpConfig.pool.filter(entry => entryNames(entry).includes(key));
      check(entries.length === 1, '公共禁用须使用赛事忍者池中的唯一完整名称', 'INVALID_INPUT', 400);
      return entries[0].name;
    });
    check(new Set(selected).size === selected.length, '公共禁用不能重复', 'INVALID_INPUT', 400);
    event.cupRules.publicBans = selected;
    event.cupRules.lockRecord = { source: 'fixed', at: now, actorId: user.id, reason: '赛事裁判设置公共禁用', tied: false };
    event.bpConfig.confirmedAt = null; event.bpConfig.confirmedBy = null;
    return `裁判更新 ${selected.length} 项公共禁用，等待重新核对规则`;
  }
  if (['bp-configure-pool', 'bp-confirm-pool', 'bp-refresh-pool'].includes(input.type)) {
    requireStaff(event, user.id);
    check(event.status === 'lobby' && !event.cup.locked, '忍者池只允许在赛前封盘前修改');
    if (!isArena(event)) {
      event.bpConfig = initBpConfig(now);
      event.cupRules = fixedCupRules();
      if (input.type === 'bp-refresh-pool') return '已改用选手 BP，请重新核对内置忍者池';
    }
    if (input.type === 'bp-refresh-pool') {
      const config = event.bpConfig;
      check(config.source === 'builtin', '自定义忍者池请由裁判手动编辑', 'BP_CUSTOM_POOL');
      const additions = additionsFor(config, now);
      check(additions.length && Array.isArray(input.expectedIds) && input.expectedIds.length === additions.length
        && additions.every((ninja, i) => ninja.id === input.expectedIds[i]), '待补入名单已变化，请刷新后重新核对', 'BP_CATALOG_CHANGED');
      // Retain previous names and aliases, including the exact identities used by existing bans.
      config.pool.unshift(...additions.map(storedEntry));
      config.sourceCatalog = sourceLabel(releasedPool(now)[0]);
      config.confirmedAt = null; config.confirmedBy = null;
      return `裁判补入 ${additions.map(ninja => ninja.name).join('、')}，等待重新核对忍者池`;
    }
    if (input.type === 'bp-configure-pool') {
      check(Array.isArray(input.names) && input.names.length >= 1 && input.names.length <= 600, '忍者池须包含 1–600 个完整名称', 'INVALID_INPUT', 400);
      const names = input.names.map((name) => text(name, '忍者完整名称及形态', 1, 80).normalize('NFKC'));
      const keys = names.map(canonicalNinja);
      check(new Set(keys).size === keys.length, '忍者池存在重复名称或等价括号/空格写法', 'INVALID_INPUT', 400);
      const lookup = new Map();
      for (const entry of defaultPool) for (const name of entryNames(entry)) {
        const matches = lookup.get(name) || [];
        if (!matches.some((match) => match.id === entry.id)) matches.push(entry);
        lookup.set(name, matches);
      }
      const today = chinaDay(now);
      const pool = names.map((name) => {
        const matches = lookup.get(canonicalNinja(name)) || [];
        check(matches.length <= 1, `名称 ${name} 对应多个形态，请使用带完整形态的名称`, 'INVALID_INPUT', 400);
        const known = matches[0];
        if (known) check(known.releaseDate <= today, `${known.name} 将于 ${known.releaseDate} 开放`, 'BP_NOT_RELEASED', 400);
        // A recognized alias retains the official identity and full form name, including fixed-ban matching.
        return known ? storedEntry(known) : { id: `custom-${hash(canonicalNinja(name)).slice(0, 24)}`, name };
      });
      check(new Set(pool.map((entry) => entry.id)).size === names.length, '忍者池包含同一忍者的不同别名', 'INVALID_INPUT', 400);
      event.bpConfig.pool = pool;
      event.bpConfig.source = 'custom'; event.bpConfig.sourceCatalog = '裁判赛前导入并核对的本届忍者池';
      event.bpConfig.confirmedAt = null; event.bpConfig.confirmedBy = null;
      return `裁判更新 ${names.length} 名忍者，等待重新核对确认`;
    }
    check(bpAvailableCount(event) >= minimumPoolSize(event), `跨局禁用至少需要 ${minimumPoolSize(event)} 名可用忍者，请补全忍者池`, 'BP_POOL_TOO_SMALL');
    event.bpConfig.confirmedAt = now; event.bpConfig.confirmedBy = user.id;
    return event.tournament ? '裁判已核对并确认本届忍者池及公共禁用' : '裁判已核对并确认本届忍者池及固定公共四禁';
  }
  check(isArena(event), '本赛事仍使用旧禁选流程，请在新赛事使用轮流 BP');
  check(!event.paused, '赛事已暂停，请先恢复', 'PAUSED');
  check(event.status === 'active' && event.round && !event.round.startedAt && !event.round.seatedConfirmed, '当前小局不能继续 BP');
  check(bothReady(event) && event.round.bp, '等待双方准备后开始 BP');
  const side = playerSide(event, user.id); const round = event.round; const bp = round.bp;
  if (input.type === 'bp-select') {
    const step = stepOf(round);
    check(step && step.side === side, '当前尚未轮到你选择', 'BP_NOT_YOUR_TURN');
    check(!(step.action === 'BAN' && bp.deadlineAt <= now), '本次禁用回合已经超时', 'BP_TURN_EXPIRED');
    const entry = event.bpConfig.pool.find((entry) => entry.id === input.ninjaId);
    check(entry, '请选择忍者池中的有效忍者', 'INVALID_INPUT', 400);
    check(!unavailable(event)[entry.id], unavailable(event)[entry.id] || '该忍者不可用', 'BP_UNAVAILABLE');
    bp.sides[side][step.action === 'BAN' ? 'bans' : 'picks'].push(entry.id);
    if (step.action === 'BAN') { const match = matchOf(event); (match.bpBans ??= []).push(entry.id); }
    bp.history.push({ side, action: step.action, ninjaId: entry.id, at: now });
    bp.cursor += 1;
    if (stepOf(round)?.stepIndex !== step.stepIndex) moveDeadline(round, now);
    return `${user.displayName} ${step.action === 'BAN' ? '禁用' : '选择'} ${entry.name}`;
  }
  if (input.type === 'bp-submit-loadout') {
    check(!stepOf(round) && !bp.completedAt, '请先完成全部忍者 BP');
    check(!bp.sides[side].loadoutSubmitted, '本方秘卷和通灵已经锁定');
    const select = (ids, entries, label) => {
      check(Array.isArray(ids) && ids.length === 3 && ids.every(id => typeof id === 'string'), `请按顺序选择 3 项${label}；旧版请刷新或升级后选择`, 'INVALID_INPUT', 400);
      check(new Set(ids).size === 3, `本方三个${label}不能重复`, 'INVALID_INPUT', 400);
      const selected = ids.map(id => entries.find(entry => entry.id === id));
      check(selected.every(Boolean), `包含无效${label}，请从当前目录重新选择`, 'INVALID_INPUT', 400);
      return selected;
    };
    // Validate both lists before mutating either, so a rejected submission cannot partly lock a loadout.
    const scrolls = select(input.scrollIds, loadoutCatalog.scrolls, '秘卷');
    const summons = select(input.summonIds, loadoutCatalog.summons, '通灵');
    Object.assign(bp.sides[side], {
      scrollIds: scrolls.map(entry => entry.id), summonIds: summons.map(entry => entry.id),
      scroll: scrolls.map(entry => entry.name).join(' → '), summon: summons.map(entry => entry.name).join(' → '),
    });
    bp.sides[side].loadoutSubmitted = true;
    if (bp.sides.every((entry) => entry.loadoutSubmitted)) lockPreparation(event, now);
    return `${user.displayName} 已锁定秘卷和通灵${bp.completedAt ? '；双方 BP 完成，等待裁判取码' : ''}`;
  }
  check(false, '不支持的 BP 操作', 'UNKNOWN_ACTION', 400);
}
export function bpSnapshot(event, user, now = Date.now()) {
  if (!isArena(event)) return {};
  const config = event.bpConfig; const round = event.round; const match = matchOf(event);
  const bpConfig = { ...config, pool: config.pool.map(({ id, name, quality }) => ({ id, name, ...(quality ? { quality } : {}) })), publicBans: [...publicBanNames(event)], canConfigure: isStaff(event, user.id) && event.status === 'lobby' && !event.cup.locked,
    minimumPoolSize: minimumPoolSize(event), availableCount: bpAvailableCount(event), loadoutCatalogVersion: loadoutCatalog.version, alternatingPicks: true };
  if (bpConfig.canConfigure && config.source === 'builtin') {
    bpConfig.poolAdditions = additionsFor(config, now).map(({ id, name, quality, releaseDate }) => ({ id, name, quality, releaseDate }));
  }
  if (!round || !match) return { bpConfig, bp: null };
  const state = round.bp; const step = stepOf(round); const mySide = match.players.indexOf(user.id); const { bans, used } = currentForbidden(event);
  const status = !state ? 'waiting_ready' : state.completedAt ? 'complete' : step?.action === 'BAN' ? 'banning' : step ? 'picking' : 'loadout';
  const bothSubmitted = state?.sides.length === 2 && state.sides.every((side) => side.loadoutSubmitted);
  const bp = { roundId: round.id, duelId: match.id, status, phaseKey: `${round.id}:${step?.stepIndex ?? status}`,
    side: step?.side ?? null, action: step?.action ?? null, stepIndex: step?.stepIndex ?? -1,
    remainingInStep: step?.remainingInStep ?? 0, deadlineAt: state?.deadlineAt ?? null,
    pausedRemainingMs: event.paused && state?.deadlineAt ? Math.max(0, state.deadlineAt - event.pausedAt) : null,
    canAct: !event.paused && !round.startedAt && Boolean(step && mySide === step.side), mySide: mySide < 0 ? null : mySide,
    persistentBans: [...bans], usedNinjaIds: used, sequence: sequenceFor(round), unavailable: unavailable(event),
    sides: match.players.map((playerId, side) => {
      const pick = state?.sides[side];
      const loadoutSubmitted = Boolean(pick?.loadoutSubmitted);
      const showLoadout = loadoutSubmitted && (bothSubmitted || side === mySide);
      return { playerId, name: event.players.find((player) => player.id === playerId)?.name || '选手',
        bans: [...(pick?.bans ?? [])], picks: [...(pick?.picks ?? [])], loadoutSubmitted,
        scroll: showLoadout ? pick.scroll : '', summon: showLoadout ? pick.summon : '',
        ...(showLoadout && pick.scrollIds ? { scrollIds: [...pick.scrollIds] } : {}),
        ...(showLoadout && pick.summonIds ? { summonIds: [...pick.summonIds] } : {}) };
    }),
    history: structuredClone(state?.history || []), replayed: Boolean(state?.replayed) };
  return { bpConfig, bp };
}
