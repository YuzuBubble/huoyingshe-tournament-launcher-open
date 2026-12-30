import { advanceTime, applyAction, check, controllerStatus, currentMatch, isStaff, pollAfterMs, requireOwner, snapshot } from './domain.mjs';
import { resumeBp } from './bp.mjs';
import { nextTeamMatch } from './cup.mjs';
import { createRooms, planMatchesRoster, plannedTitle, timeLabel } from './room-plan.mjs';
import { clearFinishedReferees, guardReferee, refereeRooms } from './referee-rooms.mjs';
import { currentRoom as room, inRoom, roomFixtures, roomId, switchRoom } from './room-state.mjs';

export function serializeEvent(event) {
  return inRoom(event, 'A', () => JSON.stringify(event));
}

const fixture = (event, id) => event.cup.teamMatches.find(match => match.id === id);
export const masterId = id => id.replace(/-[A-Z]+$/, '');

export function staffEntries({ parallel, referees, fixtureA, fixtureB, extra, dynamic, ...entry }, userId, combined = false) {
  if (!parallel || entry.status !== 'active' || !['owner', 'referee'].includes(entry.role)) return [entry];
  const claims = JSON.parse(referees || '{}');
  const rooms = Object.entries({ A: fixtureA, B: fixtureB, ...JSON.parse(extra || '{}') });
  if (combined) {
    const mine = rooms.find(([, key]) => claims[key]?.userId === userId);
    return [{ ...entry, id: roomId(entry.id, mine?.[0] ?? 'A') }];
  }
  return rooms.filter(([side, key]) => !dynamic || key || side === 'A').map(([side, key]) => {
    const judge = claims[key];
    const label = judge ? (judge.userId === userId ? '我执裁' : judge.name + ' 执裁') + ' · ' : '';
    return { ...entry, id: roomId(entry.id, side), name: label + side + ' 场 · ' + entry.name };
  });
}

export function selectRoom(event, userId, requestedId) {
  const staff = isStaff(event, userId);
  let side = 'A';
  if (requestedId !== event.id) {
    side = requestedId.slice(event.id.length + 1);
    check(event.parallel && staff && side !== 'A' && Object.hasOwn(roomFixtures(event), side),
      '该分场入口仅限本场工作人员', 'FORBIDDEN', 403);
  }
  if (!event.parallel) return;
  if (!staff) {
    const team = event.cup.teams.find(t => t.playerIds.includes(userId));
    const live = Object.entries(roomFixtures(event)).filter(([, key]) => key);
    const own = team && live.find(([, key]) => fixture(event, key).teams.includes(team.id));
    side = own?.[0] ?? live[0]?.[0] ?? 'A';
  }
  switchRoom(event, side);
}

export function clientSnapshot(event, user, now, audit, requestedId) {
  // The final confirmation may move this player to a new room in this very response.
  selectRoom(event, user.id, requestedId);
  const value = snapshot(event, user, now, audit);
  if (event.parallel) {
    value.event.id = requestedId;
    value.pollAfterMs = clientInterval(event, user.id);
    if (event.status === 'active') {
      const current = fixture(event, event.cup.currentTeamMatchId);
      const side = room(event);
      const time = current?.scheduledAt ? ' · ' + timeLabel(current.scheduledAt) : '';
      const here = side + ' 场 ' + (current?.code ?? '待安排') + time;
      const others = Object.entries(roomFixtures(event)).filter(([other, key]) => other !== side && key);
      const also = others.length > 1 ? ' ｜ 另有 ' + others.length + ' 场进行中'
        : others.length ? ' ｜ ' + others[0][0] + ' 场 ' + fixture(event, others[0][1]).code + ' 进行中' : '';
      value.event.name = event.parallel.planned
        ? plannedTitle(event, user.id, current, fixture(event, event.parallel.other.currentTeamMatchId))
        : here + also + ' · ' + event.name;
      if (isStaff(event, user.id)) {
        value.refereeRooms = refereeRooms(event, user.id);
        const active = value.refereeRooms.find(r => r.room === side);
        if (active?.refereeName) value.event.name = (active.mine ? '我执裁' : active.refereeName + ' 执裁') + ' · ' + value.event.name;
      }
    }
  }
  return value;
}

// Phones on the venue Wi-Fi may share one public IP. Only staff and the two
// active players in each room need the accelerated BP/countdown refresh.
export function clientInterval(event, userId) {
  const ms = pollAfterMs(event);
  if (ms >= 5000 || !event.parallel || isStaff(event, userId) || currentMatch(event)?.players.includes(userId)) return ms;
  return 5000;
}

export function roomMessage(event, message) {
  return event.parallel && message ? '【' + room(event) + ' 场】' + message : message;
}

// Polling uses the shared monotonic revision so both schedules stay current. For a
// room action, changes made exclusively in the other room do not stale the request.
export function markChanged(event, all = false) {
  event.revision++;
  if (!event.parallel) return;
  const sides = all ? Object.keys(roomFixtures(event)) : [room(event)];
  for (const side of sides) event.parallel.changed[side] = event.revision;
}

export function tickRooms(event, now, onMessage) {
  let dirty = false;
  function tick() {
    const messages = advanceTime(event, now);
    if (!messages.length) return;
    dirty = true;
    markChanged(event);
    for (const message of messages) onMessage(message);
  }
  if (!event.parallel) tick();
  else for (const [side, key] of Object.entries(roomFixtures(event))) {
    if (key) inRoom(event, side, tick);
  }
  return dirty;
}

export function onStaffJoin(event, now) {
  if (event.status !== 'active' || event.paused || event.tournament?.matchMode !== 'naruto') return;
  if (!event.parallel || event.parallel.dynamic) nextTeamMatch(event, now);
}

export function roomAction(event, user, input, now, ttlMs) {
  const p = event.parallel;
  const previous = p && roomFixtures(event);
  const pausedAt = event.pausedAt;
  const timeEdit = ['cup-set-times', 'cup-adjust-time'].includes(input.type);
  const global = timeEdit || ['pause', 'resume'].includes(input.type);
  const side = room(event);
  if (p) {
    if (['cup-record-result', 'cup-move-external'].includes(input.type)) {
      const here = input.teamMatchId === event.cup.currentTeamMatchId;
      check(here || (side === 'A' && !Object.values(previous).includes(input.teamMatchId)),
        '请进入对应场次处理，其他待赛场次由 A 场管理', 'WRONG_ROOM');
    }
    if (!global && Number.isInteger(input.version) && input.version >= p.changed[side] && input.version < event.revision) {
      input = { ...input, version: event.revision };
    }
  }
  const claimed = guardReferee(event, user, input, now);
  const message = applyAction(event, user, input, now, ttlMs);
  if (input.type === 'resume') {
    for (const other of Object.keys(previous ?? {})) {
      if (other !== side) inRoom(event, other, () => {
        if (event.round?.status === 'countdown') event.round.startAt += now - pausedAt;
        resumeBp(event, now - pausedAt);
      });
    }
    inRoom(event, 'A', () => onStaffJoin(event, now));
  }
  if (side !== 'A' && !event.cup.currentTeamMatchId && !global) {
    inRoom(event, 'A', () => nextTeamMatch(event, now));
  }
  clearFinishedReferees(event);
  // A label change alone must not invalidate an ongoing BP or room command.
  if (timeEdit && p) event.revision++;
  else markChanged(event, global || !p || event.pausedAt !== pausedAt);
  if (p) {
    for (const [key, id] of Object.entries(roomFixtures(event))) {
      if (previous[key] !== id) p.changed[key] = event.revision;
    }
  }
  return claimed ? claimed + '。' + message : message;
}

function supported(event) {
  const t = event.tournament;
  return t?.entrantType === 'team' && t.matchMode === 'naruto' && ['single', 'double'].includes(t.schedule);
}

export function dispatchInfo(event, now) {
  if (!supported(event)) return null;
  const other = event.parallel?.other;
  const { teamMatches, teams, currentTeamMatchId } = event.cup;
  const plan = event.parallel?.planned || (event.status === 'lobby' && planMatchesRoster(event)) ? event.roomPlan : null;
  const describe = m => m ? { id: m.id, code: m.code, status: m.status,
    ...(m.scheduledAt ? { time: timeLabel(m.scheduledAt) } : {}),
    teams: m.teams.map(id => teams.find(t => t.id === id).name) } : null;
  const a = { match: describe(fixture(event, currentTeamMatchId)), online: controllerStatus(event, now).online };
  const secondary = fixture(event, other?.currentTeamMatchId);
  const b = { match: describe(secondary), online: !!other && controllerStatus(other, now).online,
    canWithdraw: !plan && !event.parallel?.dynamic && !event.parallel?.referees?.[secondary?.id] && !!a.match && !event.paused && secondary?.status === 'lineups' && !secondary.duelIds.length
      && !Object.keys(secondary.orders).length && !secondary.rulings.length };
  if (event.parallel?.dynamic) {
    return { id: event.id, name: event.name, version: event.revision, status: event.status, paused: event.paused,
      enabled: true, a, b, candidates: [], reason: '已按裁判人数自动分场，请到原赛事的裁判工作区认领。' };
  }
  if (plan) {
    const reason = event.status === 'lobby' ? '预排已保存。正式生成签表时，A、B 场会按下表分配。'
      : event.status === 'finished' ? '赛事已结束' : event.paused ? '赛事已暂停'
      : '同一时段的比赛全部结算后，下一时段自动进入排阵。时间仅供参考，游戏仍由裁判确认开赛。';
    const slots = plan.slots.map(slot => ({ time: timeLabel(slot.scheduledAt), A: slot.A, B: slot.B ?? '' }));
    return { id: event.id, name: event.name, version: event.revision, status: event.status, paused: event.paused,
      enabled: !!other, a, b, candidates: [], reason, slots };
  }
  const busy = new Set(teamMatches.filter(m => m.id === currentTeamMatchId || m.id === other?.currentTeamMatchId
    || m.status === 'external').flatMap(m => m.teams));
  const candidates = teamMatches.filter(m => m.status === 'pending' && m.teams.every(id => id && !busy.has(id))).map(describe);
  const reason = event.status === 'lobby' ? (event.roomPlan ? '签位或赛制已变化，请在生成签表前核对预排' : '请先在原赛事锁定名单并开赛') : event.status !== 'active' ? '赛事已结束'
    : event.paused ? '赛事已暂停' : b.match ? 'B 场正在进行，请待双方确认赛果'
    : !a.match || !candidates.length ? '暂无双方已确定且可并行的对阵' : '';
  return { id: event.id, name: event.name, version: event.revision, status: event.status, paused: event.paused,
    enabled: !!other, a, b, candidates, reason };
}

export function assignRoomB(event, user, input, now) {
  requireOwner(event, user.id);
  const info = dispatchInfo(event, now);
  check(info, '仅火影团队单败或双败赛可分场');
  const withdrawing = input.operation === 'withdraw';
  check(withdrawing || input.operation === undefined || input.operation === 'assign', '未知调度操作', 'INVALID_INPUT', 400);
  // A's BP may change while the confirmation dialog is open. Require the same
  // locked A fixture and no intervening dispatch, then revalidate B below.
  const sameA = input.expectedAId && input.expectedAId === info.a.match?.id
    && Number.isInteger(input.version) && input.version >= (event.parallel?.dispatchVersion ?? 1) && input.version < event.revision;
  check(input.version === event.revision || sameA, '赛程已更新，请刷新后重试', 'STALE_VERSION');
  if (withdrawing) {
    check(info.b.canWithdraw && info.b.match.id === input.teamMatchId,
      'B 场已变化或已有出场记录，不能撤回分配', 'ROOM_UNAVAILABLE');
    const match = fixture(event, input.teamMatchId);
    match.status = 'pending';
    delete match.room;
    event.parallel.other.currentTeamMatchId = null;
    inRoom(event, 'B', () => markChanged(event));
    event.parallel.dispatchVersion = event.revision;
    return '举办方撤回 B 场 ' + match.code + ' 的分配，已恢复待赛';
  }
  check(!info.reason, info.reason, 'ROOM_UNAVAILABLE');
  check(info.candidates.some(m => m.id === input.teamMatchId), '该对阵无法分配到 B 场', 'FIXTURE_NOT_AVAILABLE');
  const match = fixture(event, input.teamMatchId);
  event.parallel ??= createRooms(event.revision);
  fixture(event, event.cup.currentTeamMatchId).room = 'A';
  event.parallel.other.currentTeamMatchId = match.id;
  match.status = 'lineups';
  match.room = 'B';
  inRoom(event, 'B', () => markChanged(event));
  event.parallel.dispatchVersion = event.revision;
  return '举办方将 ' + match.code + ' 分配至 B 场，等待双方提交出场顺序';
}
