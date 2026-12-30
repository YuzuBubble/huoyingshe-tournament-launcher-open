import { currentRoom, emptyRoom } from './room-state.mjs';

// An optional timetable is saved separately from the live draw. Times label
// fixtures in China Standard Time. No clock or background job starts a game.
export function createRooms(revision) {
  return { inB: false, changed: { A: revision, B: revision }, other: emptyRoom() };
}

export function planMatchesRoster(event) {
  const plan = event.roomPlan;
  const t = event.tournament;
  if (!plan || t?.schedule !== 'single' || t.entrantType !== 'team' || t.matchMode !== 'naruto'
    || t.thirdPlace !== plan.thirdPlace || !Array.isArray(plan.seeds) || !Array.isArray(plan.slots)) return false;
  const seeds = event.cup.teams.map(team => team.seed).sort((a, b) => a - b);
  return seeds.length === plan.seeds.length && seeds.every((seed, i) => seed === plan.seeds[i]);
}

// Only bind a complete, topologically valid timetable. Never rewrite bracket
// sources, infer outcomes, add players, or reorder teams to fit a schedule.
export function bindRoomPlan(event) {
  if (!planMatchesRoster(event)) return false;
  const matches = event.cup.teamMatches.filter(m => m.status !== 'bye');
  const byCode = new Map(matches.map(m => [m.code, m]));
  const scheduled = new Map();
  let previous = 0;
  for (const slot of event.roomPlan.slots) {
    if (!Number.isSafeInteger(slot.scheduledAt) || slot.scheduledAt <= previous || !slot.A) return false;
    previous = slot.scheduledAt;
    for (const room of ['A', 'B']) {
      if (!slot[room]) continue;
      const match = byCode.get(slot[room]);
      if (!match || scheduled.has(match.id)) return false;
      scheduled.set(match.id, { scheduledAt: slot.scheduledAt, room });
    }
  }
  if (!matches.length || scheduled.size !== matches.length) return false;
  for (const match of matches) {
    if (match.sources.some(s => scheduled.get(s.matchId)?.scheduledAt >= scheduled.get(match.id).scheduledAt)) return false;
  }
  for (const match of matches) Object.assign(match, scheduled.get(match.id));
  event.parallel = { ...createRooms(event.revision), planned: true };
  return true;
}

// Both rooms wait for the current block to settle. The next pair is only
// queued for lineups, even when the last result arrives from B.
export function queuePlannedBlock(event) {
  const { cup, parallel } = event;
  if (cup.currentTeamMatchId || parallel.other.currentTeamMatchId) return;
  const remaining = cup.teamMatches.filter(m => !['complete', 'bye', 'skipped'].includes(m.status));
  const earliest = Math.min(...remaining.map(m => m.scheduledAt));
  for (const m of remaining) {
    if (m.scheduledAt !== earliest || m.status !== 'pending' || !m.teams.every(Boolean)) continue;
    m.status = 'lineups';
    const target = m.room === 'B' ? parallel.other : cup;
    target.currentTeamMatchId = m.id;
  }
}

export function timeLabel(at) {
  const iso = new Date(at + 8 * 3600000).toISOString();
  return iso.slice(5, 10).replace('-', '/') + ' ' + iso.slice(11, 16);
}

export function plannedTitle(event, userId, current, other) {
  const team = event.cup.teams.find(t => t.playerIds.includes(userId));
  const byes = new Set(event.cup.teamMatches.filter(m => m.status === 'bye' && m.winnerId === team?.id).map(m => m.id));
  const own = team && event.cup.teamMatches.filter(m => m.scheduledAt && (m.teams.includes(team.id)
    || m.sources.some(s => s.kind === 'winner' && byes.has(s.matchId)))
    && !['complete', 'external'].includes(m.status)).sort((a, b) => a.scheduledAt - b.scheduledAt)[0];
  const side = currentRoom(event);
  const here = side + ' 场 ' + (current ? current.code + ' · 预计 ' + timeLabel(current.scheduledAt) : '等待安排');
  const suffix = other ? ' ｜ ' + other.room + ' 场 ' + other.code : '';
  if (own && own !== current && event.members[userId] === 'player') {
    return '本队 ' + own.room + ' 场 ' + own.code + ' · 预计 ' + timeLabel(own.scheduledAt)
      + ' ｜ 当前查看 ' + side + ' 场 ' + (current?.code ?? '') + ' · ' + event.name;
  }
  return here + suffix + ' · ' + event.name;
}
