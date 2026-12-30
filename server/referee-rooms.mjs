import { check, id, isStaff, requireStaff } from './domain.mjs';
import { roomFixtures, roomId } from './room-state.mjs';

// Use fixture IDs, never a whole event or a temporary round ID. The same referee
// stays with one team match across BP, replays, substitutions and confirmations.
function rooms(event) {
  const p = event.parallel;
  if (!p || event.status !== 'active') return [];
  return Object.entries(roomFixtures(event)).flatMap(([room, key]) => {
    const match = key && event.cup.teamMatches.find(m => m.id === key);
    if (!match) return [];
    return [{ room, eventId: roomId(event.id, room), match,
      claim: p.referees?.[key], teams: match.teams.map(t => event.cup.teams.find(team => team.id === t)) }];
  });
}

export function refereeRooms(event, userId) {
  if (!event.parallel || !isStaff(event, userId)) return undefined;
  const active = rooms(event);
  const hasRoom = active.some(r => r.claim?.userId === userId);
  return active.map(({ room, eventId, match, claim, teams }) => {
    const mine = claim?.userId === userId;
    return { room, eventId, teamMatchId: match.id, code: match.code, status: match.status,
      teams: teams.map(t => t.name), refereeName: claim?.name ?? '', claimId: claim?.id ?? '', mine,
      canClaim: !claim && !hasRoom && !teams.some(t => t.playerIds.includes(userId)),
      canRelease: !!claim && (mine || event.ownerId === userId) };
  });
}

export function setReferee(event, user, input, now) {
  requireStaff(event, user.id);
  const active = rooms(event);
  const target = active.find(r => r.match.id === event.cup.currentTeamMatchId);
  check(target && input.teamMatchId === target.match.id, '本场对阵已变化，请刷新后重新选择', 'STALE_TEAM_MATCH');
  const { match, teams, claim } = target;
  if (input.operation === 'release') {
    check(claim && input.claimId === claim.id, '本场认领状态已变化，请刷新后重试', 'STALE_REFEREE');
    check(claim.userId === user.id || event.ownerId === user.id, '只有当场裁判或举办方可释放场次', 'FORBIDDEN', 403);
    delete event.parallel.referees[match.id];
    return user.displayName + ' 已释放 ' + match.code + ' 的裁判席，原裁判为 ' + claim.name;
  }
  check(input.operation === 'claim', '未知认领操作', 'INVALID_INPUT', 400);
  check(!teams.some(t => t.playerIds.includes(user.id)), '不能认领本队的比赛', 'FORBIDDEN', 403);
  check(!claim, match.code + ' 已由 ' + claim?.name + ' 认领', 'REFEREE_TAKEN');
  check(!active.some(r => r.claim?.userId === user.id), '请先释放你正在执裁的场次', 'REFEREE_BUSY');
  const refs = event.parallel.referees ??= {};
  refs[match.id] = { id: id(), userId: user.id, name: user.displayName, at: now };
  return user.displayName + ' 认领 ' + match.code + '，' + teams.map(t => t.name).join(' 对 ');
}

// Player/captain operations, device callbacks and the global pause are independent
// of the referee seat. Keep non-current fixture reporting separate as well.
export function guardReferee(event, user, input, now) {
  const p = event.parallel;
  if (!p || !isStaff(event, user.id) || ['ready', 'pause', 'resume', 'cup-set-times', 'cup-adjust-time', 'bp-select', 'bp-submit-loadout'].includes(input.type)) return;
  const matchId = event.cup.currentTeamMatchId;
  if (!matchId) return;
  if (['cup-record-result', 'cup-move-external'].includes(input.type) && input.teamMatchId !== matchId) return;
  if (['cup-submit-order', 'cup-confirm-result', 'cup-dispute-result'].includes(input.type)
    && event.cup.teams.some(t => t.id === input.teamId && t.captainId === user.id)) return;
  const held = p.referees?.[matchId];
  check(!held || held.userId === user.id, '本场已由 ' + held?.name + ' 认领，请由当场裁判操作', 'REFEREE_TAKEN');
  if (held) return;
  check(!rooms(event).some(r => r.claim?.userId === user.id), '你正在执裁另一场，请先释放原场次', 'REFEREE_BUSY');
  // Old APKs claim with the first successful referee action in automatic rooms.
  // The action and claim share the same transaction, including rollback on failure.
  if (p.autoReferee) return setReferee(event, user, { operation: 'claim', teamMatchId: matchId }, now);
}

export function clearFinishedReferees(event) {
  const p = event.parallel;
  if (!p?.referees) return;
  const current = new Set(Object.values(roomFixtures(event)));
  for (const key of Object.keys(p.referees)) {
    if (!current.has(key)) delete p.referees[key];
  }
}
