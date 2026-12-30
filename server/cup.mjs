import { check, id, isStaff, requireOwner, requireStaff, text } from './domain.mjs';
import { bindRoomPlan, createRooms, queuePlannedBlock, timeLabel } from './room-plan.mjs';
import { currentRoom, emptyRoom, inRoom, roomFixtures, roomName } from './room-state.mjs';

export function createCup({ rosterSize = null, lineupSize = null, regularBestOf = 1, finalBestOf = 3 } = {}) {
  return { rosterSize, lineupSize, teams: [], teamMatches: [], currentTeamMatchId: null,
    championTeamId: null, runnerUpTeamId: null, locked: false, bracketSlots: [],
    preset: null, teamSizeMode: 'uniform', regularBestOf, finalBestOf };
}

export const lineupSizeFor = (cup, team) => cup.teamSizeMode === 'per-team' ? team.playerIds.length : cup.lineupSize;

export function newCupRound(match, number) {
  return { id: id(), number, status: 'waiting_ready', ready: [], invite: null, seatedConfirmed: false,
    startedAt: null, endedAt: null, resultWinnerId: null, resultRecorded: false, clearConfirmed: false,
    startAt: null, startCommandId: null, lastError: '', inviteRetryRequired: false, matchId: match.id };
}

const currentTeamMatch = (event) => event.cup.teamMatches.find((entry) => entry.id === event.cup.currentTeamMatchId);
const currentDuel = (event) => event.matches.find((entry) => entry.id === event.currentMatchId);
const teamById = (event, teamId) => event.cup.teams.find((entry) => entry.id === teamId);
const finished = (match) => ['complete', 'bye', 'skipped'].includes(match.status);
const solo = (event) => event.tournament?.entrantType === 'solo';
const manual = (event) => event.tournament?.matchMode === 'manual';
const custom = (event) => event.tournament?.schedule === 'custom';
const hasStandings = (event) => ['round_robin', 'custom'].includes(event.tournament?.schedule);
const isCaptain = (event, teamId, userId) => teamById(event, teamId)?.captainId === userId;
const reason = (input) => text(input.reason, '裁判依据或说明', 2, 800);
const requireCaptainOrStaff = (event, teamId, userId) => {
  check(isStaff(event, userId) || isCaptain(event, teamId, userId), '只有本队队长或裁判可执行此操作', 'FORBIDDEN', 403);
  if (isCaptain(event, teamId, userId)) return;
  requireIndependentReferee(event, userId);
};
function requireIndependentReferee(event, userId, match = currentTeamMatch(event)) {
  requireStaff(event, userId);
  check(!match?.teams.some((teamId) => teamById(event, teamId)?.playerIds.includes(userId)), '参赛工作人员不能执裁本队，请另一位裁判处理', 'FORBIDDEN', 403);
}
const archivedPreparation = (round) => round.preparation?.confirmedAt ? structuredClone(round.preparation) : null;

function lobby(event, user) {
  requireStaff(event, user.id);
  check(event.status === 'lobby' && !event.cup.locked, '赛事名单已封盘，不能再修改队伍');
}

function selectedMatch(event, input) {
  const match = currentTeamMatch(event);
  check(event.status === 'active' && match && match.id === input.teamMatchId, '队际场次已变化，请刷新', 'STALE_TEAM_MATCH');
  return match;
}

function cancelCurrentCommands(event, now, message) {
  for (const command of event.commands) {
    if (['pending', 'executing'].includes(command.status)) {
      command.status = 'cancelled'; command.error = message; command.finishedAt = now;
    }
  }
  if (event.round?.invite) delete event.round.invite.raw;
}

function makeTeamMatch(cup, number, bracket, stage, index, sources) {
  return { id: id(), code: `M${number}`, bracket, stage, index, sources,
    teams: [null, null], status: 'pending', bestOf: ['final', 'reset'].includes(bracket) ? (cup.finalBestOf ?? 7) : (cup.regularBestOf ?? 3),
    orders: {}, orderSubmitted: {}, eliminated: [[], []], duelIds: [], winnerId: null, loserId: null,
    confirmations: [], confirmationDetails: [], dispute: null, resolution: null, rulings: [], technicalRestarts: {} };
}

function buildBracket(cup, tournament) {
  const teams = [...cup.teams].sort((a, b) => a.seed - b.seed);
  const size = 2 ** Math.ceil(Math.log2(teams.length));
  let slots;
  if (teams.length === size) slots = teams;
  else {
    // One team per first-round pairing, then distribute genuine opponents across halves.
    slots = Array(size).fill(null);
    teams.slice(0, size / 2).forEach((team, index) => { slots[index * 2] = team; });
    const bits = Math.log2(size / 2);
    const pairOrder = Array.from({ length: size / 2 }, (_, i) => Number.parseInt(i.toString(2).padStart(bits, '0').split('').reverse().join(''), 2));
    teams.slice(size / 2).forEach((team, index) => { slots[pairOrder[index] * 2 + 1] = team; });
  }
  cup.bracketSlots = slots.map((team) => team?.id ?? null);
  const matches = [];
  const append = (bracket, stage, index, sources) => {
    const match = makeTeamMatch(cup, matches.length + 1, bracket, stage, index, sources);
    matches.push(match); return match;
  };
  const from = (kind, match) => ({ kind, matchId: match.id });
  const fromSlot = (team) => ({ kind: 'seed', seed: team?.seed ?? null });
  if (tournament?.schedule === 'single' && size === 2) {
    append('final', 1, 1, slots.map(fromSlot));
    cup.teamMatches = matches;
    return;
  }
  const upper = [];
  upper.push(Array.from({ length: size / 2 }, (_, i) => append('upper', 1, i + 1,
    [slots[i * 2], slots[i * 2 + 1]].map(fromSlot))));
  while (upper.at(-1).length > 1) {
    const previous = upper.at(-1);
    if (tournament?.schedule === 'single' && previous.length === 2) {
      if (tournament.thirdPlace) append('bronze', upper.length + 1, 1, previous.map((match) => from('loser', match)));
      append('final', upper.length + 1, 1, previous.map((match) => from('winner', match)));
      cup.teamMatches = matches;
      return;
    }
    upper.push(Array.from({ length: previous.length / 2 }, (_, i) => append('upper', upper.length + 1, i + 1,
      [from('winner', previous[i * 2]), from('winner', previous[i * 2 + 1])])));
  }
  let lowerWinnerSource;
  if (size === 2) lowerWinnerSource = from('loser', upper[0][0]);
  else {
    let lower = Array.from({ length: size / 4 }, (_, i) => append('lower', 1, i + 1,
      [from('loser', upper[0][i * 2]), from('loser', upper[0][i * 2 + 1])]));
    let stage = 2;
    for (let level = 1; level < upper.length; level += 1) {
      const dropping = [...upper[level]].reverse();
      lower = lower.map((previous, i) => append('lower', stage, i + 1,
        [from('winner', previous), from('loser', dropping[i])]));
      stage += 1;
      if (level < upper.length - 1) {
        const previous = lower;
        lower = Array.from({ length: previous.length / 2 }, (_, i) => append('lower', stage, i + 1,
          [from('winner', previous[i * 2]), from('winner', previous[i * 2 + 1])]));
        stage += 1;
      }
    }
    lowerWinnerSource = from('winner', lower[0]);
  }
  const final = append('final', upper.length + 1, 1, [from('winner', upper.at(-1)[0]), lowerWinnerSource]);
  append('reset', upper.length + 2, 1, [from('winner', final), from('loser', final)]);
  cup.teamMatches = matches;
}

function buildRoundRobin(cup) {
  const rotation = [...cup.teams].sort((a, b) => a.seed - b.seed).map((team) => team.seed);
  if (rotation.length % 2 !== 0) rotation.push(null);
  const matches = [];
  for (let stage = 1; stage < rotation.length; stage += 1) {
    let index = 0;
    for (let i = 0; i < rotation.length / 2; i += 1) {
      const pair = [rotation[i], rotation[rotation.length - 1 - i]];
      if (pair.includes(null)) continue;
      matches.push(makeTeamMatch(cup, matches.length + 1, 'league', stage, ++index,
        pair.map((seed) => ({ kind: 'seed', seed }))));
    }
    // Hold the first participant fixed and rotate the rest once per round.
    rotation.splice(1, 0, rotation.pop());
  }
  cup.teamMatches = matches;
}

function resolveSources(cup, match) {
  if (!match.sources.length) return match.teams;
  const values = [];
  for (const source of match.sources) {
    if (source.kind === 'seed') values.push(cup.teams.find((team) => team.seed === source.seed)?.id ?? null);
    else {
      const prior = cup.teamMatches.find((entry) => entry.id === source.matchId);
      if (!prior || !finished(prior)) return null;
      values.push(source.kind === 'winner' ? prior.winnerId : prior.loserId);
    }
  }
  return values;
}

function tournamentStandings(event) {
  const standings = event.cup.teams.map((team) => ({ teamId: team.id, played: 0, wins: 0, draws: 0,
    losses: 0, points: 0, scoreFor: 0, scoreAgainst: 0, rank: 0 }));
  const byId = new Map(standings.map((row) => [row.teamId, row]));
  const duelsById = solo(event) ? new Map(event.matches.map((match) => [match.id, match])) : null;
  for (const match of event.cup.teamMatches) {
    if (match.status !== 'complete') continue;
    const scores = match.reportedScores ?? (duelsById ? duelsById.get(match.duelIds[0])?.scores : null)
      ?? [match.eliminated[1].length, match.eliminated[0].length];
    match.teams.forEach((teamId, side) => {
      const row = byId.get(teamId);
      row.played += 1;
      row.scoreFor += scores[side]; row.scoreAgainst += scores[1 - side];
      if (match.winnerId === teamId) { row.wins += 1; row.points += 3; }
      else if (match.winnerId === null) { row.draws += 1; row.points += 1; }
      else row.losses += 1;
    });
  }
  const compare = (a, b) => b.points - a.points || (b.scoreFor - b.scoreAgainst) - (a.scoreFor - a.scoreAgainst)
    || b.scoreFor - a.scoreFor;
  standings.sort(compare);
  standings.forEach((row, index) => { row.rank = index > 0 && compare(standings[index - 1], row) === 0 ? standings[index - 1].rank : index + 1; });
  return standings;
}

function finishTournament(event) {
  const cup = event.cup;
  if (hasStandings(event)) {
    const standings = tournamentStandings(event);
    const uniqueAt = (rank) => {
      const placed = standings.filter((row) => row.rank === rank && row.played > 0);
      return placed.length === 1 ? placed[0].teamId : null;
    };
    cup.championTeamId = uniqueAt(1); cup.runnerUpTeamId = uniqueAt(2); cup.thirdPlaceTeamId = uniqueAt(3);
  } else {
    const last = cup.teamMatches.find((match) => match.bracket === 'reset' && match.status === 'complete')
      ?? cup.teamMatches.find((match) => match.bracket === 'final' && match.status === 'complete');
    check(last, event.tournament ? '淘汰赛尚有未解决的前置场次' : '双败表尚有未解决的前置场次');
    cup.championTeamId = last.winnerId; cup.runnerUpTeamId = last.loserId;
    if (event.tournament) cup.thirdPlaceTeamId = cup.teamMatches.find((match) => match.bracket === 'bronze')?.winnerId ?? null;
  }
  cup.currentTeamMatchId = null;
  event.status = 'finished'; event.championId = solo(event) ? cup.championTeamId : null;
}

function queueFixture(event, next, now, reservations) {
  next.status = 'lineups';
  event.cup.currentTeamMatchId = next.id;
  if (event.parallel) next.room = currentRoom(event);
  if (solo(event)) {
    const saved = reservations?.get(next.id);
    if (saved) {
      next.status = 'active';
      event.currentMatchId = saved.duel.id;
      event.round = saved.round;
      reservations.delete(next.id);
      return;
    }
    for (const teamId of next.teams) {
      next.orders[teamId] = [teamId]; next.orderSubmitted[teamId] = true;
    }
    beginDuel(event, next, now);
  }
}

// One desk per distinct staff account, never one per open browser or device.
// Existing manual allocations and saved timetables retain their scheduling rules.
function deskCount(event) {
  if (event.tournament?.matchMode !== 'naruto' || (event.parallel && !event.parallel.dynamic)) return 1;
  return Object.keys(event.members).filter(id => isStaff(event, id)).length;
}

export function nextTeamMatch(event, now, reservations) {
  // Resolve bracket sources and fill idle desks once, from the canonical view.
  if (currentRoom(event) !== 'A') return;
  const cup = event.cup;
  for (const match of cup.teamMatches) {
    if (match.status !== 'pending' || match.teams.every(Boolean)) continue;
    const teams = resolveSources(cup, match);
    if (!teams) continue;
    match.teams = teams;
    if (match.bracket === 'reset') {
      const final = cup.teamMatches.find((entry) => entry.bracket === 'final');
      if (final.winnerId === final.teams[0]) { match.status = 'skipped'; continue; }
    }
    if (teams.filter(Boolean).length < 2) {
      match.status = 'bye'; match.winnerId = teams.find(Boolean) ?? null; match.loserId = null;
    }
  }
  if (event.roomPlan && !event.parallel && !event.roomPlanIgnored) {
    if (!bindRoomPlan(event)) event.roomPlanIgnored = true;
  }
  if (event.parallel?.planned) {
    if (cup.teamMatches.every(finished)) finishTournament(event);
    else queuePlannedBlock(event);
    return;
  }
  const limit = deskCount(event);
  const active = new Set(Object.values(roomFixtures(event)).filter(Boolean));
  const busy = new Set(cup.teamMatches.filter(m => active.has(m.id) || m.status === 'external').flatMap(m => m.teams));
  const pending = cup.teamMatches.filter(m => m.status === 'pending' && m.teams.every(Boolean));
  if (!pending.length && !custom(event) && !busy.size) {
    check(cup.teamMatches.every(finished), '赛程尚有未解决的前置场次');
    finishTournament(event);
    return;
  }
  if (manual(event)) return;
  if (limit > 1 && !event.parallel) {
    event.parallel = { ...createRooms(event.revision), dynamic: true, autoReferee: true };
    if (cup.currentTeamMatchId) currentTeamMatch(event).room = 'A';
  }
  // Interleave upper and lower rounds so losing teams need not wait until the entire upper bracket ends.
  const priority = (match) => match.bracket === 'upper' ? match.stage * 2 - 1
    : match.bracket === 'lower' ? match.stage + 1 : 100 + match.stage;
  pending.sort((a, b) => (cup.fixedTimes ? a.scheduledAt - b.scheduledAt : 0)
    || priority(a) - priority(b) || Number(a.code.slice(1)) - Number(b.code.slice(1)));
  const occupied = roomFixtures(event);
  let cursor = 0;
  for (let index = 0; index < limit; index++) {
    const side = roomName(index);
    if (occupied[side]) continue;
    // Round-robin fixtures can name a team more than once. Reserve both
    // entrants immediately so the next desk cannot queue either one again.
    while (cursor < pending.length && pending[cursor].teams.some(id => busy.has(id))) cursor++;
    const next = pending[cursor++];
    if (!next) break;
    if (!(side in occupied)) (event.parallel.extra ??= {})[side] = emptyRoom();
    inRoom(event, side, () => queueFixture(event, next, now, reservations));
    for (const id of next.teams) busy.add(id);
  }
}

// A timetable only ranks eligible fixtures. It never starts a game or blocks
// an available desk while waiting for a clock or another room to finish.
function setFixtureTimes(event, user, input, now) {
  const cup = event.cup;
  const single = input.type === 'cup-adjust-time';
  requireStaff(event, user.id);
  if (!cup.fixedTimes || (!single && !input.times?.length)) requireOwner(event, user.id);
  check(event.status === 'active' && event.tournament?.matchMode === 'naruto' && !event.parallel?.planned,
    '只可为已生成常规签表的火影对局排期');
  const fixtures = cup.teamMatches.filter(m => !finished(m) && m.status !== 'external');
  const target = single && fixtures.find(m => m.id === input.teamMatchId);
  if (single) check(cup.fixedTimes && target, '尚未排期或该场已结束', 'STALE_TEAM_MATCH');
  const times = single ? fixtures.map(m => ({ teamMatchId: m.id, scheduledAt: m === target ? input.scheduledAt : m.scheduledAt })) : input.times;
  check(Array.isArray(times) && (!times.length || times.length === fixtures.length),
    '请填写每场比赛的时间，或清空全部时间', 'INVALID_INPUT', 400);
  const byId = new Map();
  for (const item of times) {
    check(Number.isSafeInteger(item?.scheduledAt) && item.scheduledAt > 0 && item.scheduledAt < 253402300800000,
      '开场时间无效', 'INVALID_INPUT', 400);
    byId.set(item.teamMatchId, item.scheduledAt);
  }
  if (times.length) for (const match of fixtures) {
    check(byId.has(match.id), '排期中有重复或已变更的场次', 'STALE_TEAM_MATCH');
    check(match.sources.every(s => !byId.has(s.matchId) || byId.get(s.matchId) <= byId.get(match.id)),
      match.code + ' 的时间不能早于前置对阵', 'INVALID_INPUT', 400);
  }
  for (const match of fixtures) {
    if (times.length) match.scheduledAt = byId.get(match.id);
    else delete match.scheduledAt;
  }
  cup.fixedTimes = times.length > 0;
  cup.timeRevision = event.revision + 1;
  // Keep all accepted assignments, orders, ready players, and game records.
  // Only untouched automatic reservations can be replaced by an earlier match.
  if (!event.parallel || event.parallel.dynamic) {
    const reservations = new Map();
    for (const [side, key] of Object.entries(roomFixtures(event))) {
      if (!key || event.parallel?.referees?.[key]) continue;
      inRoom(event, side, () => {
        const match = currentTeamMatch(event);
        if (match.rulings.length) return;
        if (solo(event)) {
          const duel = currentDuel(event);
          const round = event.round;
          if (match.status !== 'active' || match.duelIds.length !== 1 || duel?.games.length !== 0
            || round?.status !== 'waiting_ready' || round.ready.length || round.bp || round.preparation
            || round.invite || event.commands.some(c => c.roundId === round.id)) return;
          reservations.set(match.id, { match, duel, round });
          event.currentMatchId = null;
          event.round = null;
        } else if (match.status !== 'lineups' || Object.keys(match.orders).length || match.duelIds.length) return;
        match.status = 'pending';
        delete match.room;
        cup.currentTeamMatchId = null;
      });
    }
    nextTeamMatch(event, now, reservations);
    // Preserve the round ID of a solo match that remains in the new draw.
    // Discard only unused, pristine placeholder duels.
    for (const { match, duel } of reservations.values()) {
      event.matches = event.matches.filter(m => m !== duel);
      match.duelIds = [];
      match.orders = {};
      match.orderSubmitted = {};
    }
  }
  if (single) return target.code + ' 调整为 ' + timeLabel(target.scheduledAt);
  return times.length ? '更新了 ' + times.length + ' 场开赛时间' : '举办方已清空未完成场次的排期';
}

export function startCup(event, now) {
  const cup = event.cup;
  check(event.status === 'lobby' && !cup.locked, '赛事已经封盘');
  const entrants = solo(event) ? event.players.map((player, index) => ({ id: player.id,
    name: player.name, captainId: player.id, playerIds: [player.id], seed: index + 1, losses: 0 })) : cup.teams;
  check(cup.teamSizeMode === 'per-team' || (Number.isInteger(cup.rosterSize) && cup.rosterSize >= 1 && cup.rosterSize <= 8
    && Number.isInteger(cup.lineupSize) && cup.lineupSize >= 1 && cup.lineupSize <= cup.rosterSize), '请先确认每队登记人数和每场出场人数');
  check(entrants.length >= 2 && entrants.length <= (solo(event) ? 64 : 16), solo(event) ? '请先登记 2–64 名选手'
    : event.tournament ? '请先登记 2–16 支队伍' : '木叶杯支持 2–16 支队伍');
  if (cup.preset === 'muye-53') {
    check(cup.teams.length === 13 && event.players.length === 53, '本届须登记 13 队、53 名选手后锁定名单');
    check(cup.teams.filter(team => team.playerIds.length === 4).length === 12
      && cup.teams.filter(team => team.playerIds.length === 5).length === 1, '本届须为 12 队各 4 人、1 队 5 人，全部上场；抽签签位不限制五人队');
    check(cup.teams.every(team => team.seed >= 1 && team.seed <= 13), '本届队伍顺序须为 1–13');
  }
  const seen = new Set();
  for (const team of entrants) {
    if (cup.teamSizeMode !== 'per-team') check(team.playerIds.length === cup.rosterSize, `${team.name} 登记人数须为 ${cup.rosterSize} 人`);
    else check(team.playerIds.length >= 1 && team.playerIds.length <= 8, `${team.name} 登记人数须为 1–8 人`);
    check(team.playerIds.includes(team.captainId), `${team.name} 尚未指定本队队长`);
    for (const playerId of team.playerIds) {
      check(event.players.some((player) => player.id === playerId) && !seen.has(playerId), '队伍中存在未报名或跨队重复选手');
      seen.add(playerId);
    }
  }
  check(seen.size <= 64, '赛事最多支持 64 名选手');
  if (custom(event)) check(cup.teamMatches.every((match) => match.teams.every((teamId) => entrants.some((entry) => entry.id === teamId))),
    '请先移除参赛名单已变化的自定义对阵');
  if (solo(event)) cup.teams = entrants;
  if (event.tournament?.schedule === 'round_robin') buildRoundRobin(cup);
  else if (!custom(event)) buildBracket(cup, event.tournament);
  cup.locked = true; cup.lockedAt = now; event.status = 'active'; nextTeamMatch(event, now);
  if (event.parallel?.planned) return '裁判已锁定名单，签表已按预排时间与场地分组，等待双方提交出场顺序';
  if (event.roomPlanIgnored) return '签位或赛制与预排不符，已生成常规签表，请举办方核对分场';
  if (event.tournament) return manual(event) ? '裁判已锁定名单，可在赛程登记对阵比分'
    : '裁判已锁定名单，赛程已生成';
  return '木叶杯已封盘，双败签表已公开；等待首场双方提交出场顺序';
}

function beginDuel(event, teamMatch, now) {
  const players = teamMatch.teams.map((teamId, side) => teamMatch.orders[teamId].find((playerId) => !teamMatch.eliminated[side].includes(playerId)));
  check(players.every(Boolean), '本场已无可出场选手');
  const match = { id: id(), stage: teamMatch.stage, index: (event.matches.at(-1)?.index ?? 0) + 1,
    players, sources: [], scores: [0, 0], winnerId: null, status: 'active', bestOf: teamMatch.bestOf,
    teamMatchId: teamMatch.id, teamIds: [...teamMatch.teams], duelNumber: teamMatch.duelIds.length + 1,
    games: [], invalidStreak: 0, createdAt: now };
  event.matches.push(match); teamMatch.duelIds.push(match.id); teamMatch.status = 'active';
  event.currentMatchId = match.id; event.round = newCupRound(match, 1);
}

export function archiveCupGame(event, now) {
  const match = currentDuel(event);
  const round = event.round;
  check(match && round?.resultRecorded, '当前单局尚未录入结果');
  if (!match.games.some((game) => game.roundId === round.id)) match.games.push({ roundId: round.id, number: round.number,
    winnerId: round.resultWinnerId, result: 'win', endedAt: round.endedAt ?? now,
    preparation: archivedPreparation(round), ...(round.bp ? { bp: structuredClone(round.bp) } : {}) });
  match.invalidStreak = 0;
}

export function completeCupDuel(event, match, now) {
  const teamMatch = currentTeamMatch(event);
  check(teamMatch?.id === match.teamMatchId && match.winnerId && match.players.includes(match.winnerId), '个人对决与队际场次不匹配');
  match.status = 'complete'; match.completedAt = now;
  const losingSide = match.players[0] === match.winnerId ? 1 : 0;
  const loserId = match.players[losingSide];
  check(!teamMatch.eliminated[losingSide].includes(loserId), '该选手已在本场出局');
  teamMatch.eliminated[losingSide].push(loserId);
  if (teamMatch.eliminated[losingSide].length === teamMatch.orders[teamMatch.teams[losingSide]].length) {
    teamMatch.status = 'awaiting_confirmation'; teamMatch.winnerId = teamMatch.teams[1 - losingSide];
    teamMatch.loserId = teamMatch.teams[losingSide]; teamMatch.resultAt = now;
    event.currentMatchId = null; event.round = null;
    if (solo(event)) {
      commitTeamResult(event, teamMatch, now);
      return `${teamMatch.code}：${teamById(event, teamMatch.winnerId).name} 获胜，赛程已更新`;
    }
    return `${teamMatch.code}：${teamById(event, teamMatch.winnerId).name} 击败对方全部出场选手，等待双方队长确认队际赛果`;
  }
  beginDuel(event, teamMatch, now);
  return `${teamMatch.code}：个人对决结束，胜者留场、败方下一位选手接替；新个人对决比分归零`;
}

function commitTeamResult(event, teamMatch, now) {
  teamMatch.status = 'complete'; teamMatch.completedAt = now;
  if (teamMatch.loserId) teamById(event, teamMatch.loserId).losses += 1;
  if (event.cup.currentTeamMatchId === teamMatch.id) {
    event.cup.currentTeamMatchId = null; event.currentMatchId = null; event.round = null;
  }
  nextTeamMatch(event, now);
}

function addCustomFixture(event, user, input) {
  requireStaff(event, user.id);
  check(custom(event) && manual(event) && ['lobby', 'active'].includes(event.status), '只有未结束的自定义赛程可以添加场次');
  const cup = event.cup;
  const { teamIds, stage } = input;
  const entrants = solo(event) ? event.players : cup.teams;
  check(Array.isArray(teamIds) && teamIds.length === 2 && teamIds[0] !== teamIds[1]
    && teamIds.every((teamId) => entrants.some((entry) => entry.id === teamId)),
  '请选择两名不同且已登记的参赛单位', 'INVALID_INPUT', 400);
  check(Number.isInteger(stage) && stage >= 1 && stage <= 999, '轮次应为 1–999 的整数', 'INVALID_INPUT', 400);
  const number = (cup.lastCustomFixtureNumber ?? 0) + 1;
  const index = cup.teamMatches.reduce((last, match) => match.stage === stage ? Math.max(last, match.index) : last, 0) + 1;
  const match = makeTeamMatch(cup, number, 'custom', stage, index, []);
  match.teams = [...teamIds]; cup.lastCustomFixtureNumber = number; cup.teamMatches.push(match);
  return `裁判添加第 ${stage} 轮自定义对阵 ${match.code}`;
}

function requireFixtureTeams(match, expectedTeamIds) {
  check(Array.isArray(expectedTeamIds) && expectedTeamIds.length === 2
    && match.teams.every((id, side) => id === expectedTeamIds[side]), '对阵双方已变化，请核对场次后重试', 'STALE_FIXTURE');
}

function recordStandaloneResult(event, user, input, now) {
  requireStaff(event, user.id);
  const match = event.cup.teamMatches.find((entry) => entry.id === input.teamMatchId);
  const external = match?.status === 'external';
  check((event.tournament || external) && event.status === 'active', '只有已开赛的通用赛事或已转出的场次可以直接录分');
  const untouched = match?.status === 'lineups' && match.id === event.cup.currentTeamMatchId
    && !event.round && Object.keys(match.orders).length === 0;
  check(match?.teams.every(Boolean) && (external || match.status === 'pending' || untouched),
    '该场次尚未就绪、已经结算或已进入房间流程，不能直接录分', 'FIXTURE_NOT_RECORDABLE');
  if (external || input.expectedTeamIds !== undefined) requireFixtureTeams(match, input.expectedTeamIds);
  requireIndependentReferee(event, user.id, match);
  check(Array.isArray(input.scores) && input.scores.length === 2, '请提供双方比分', 'INVALID_INPUT', 400);
  const [first, second] = input.scores;
  check([first, second].every((score) => Number.isInteger(score) && score >= 0 && score <= 9999),
    '双方比分应为 0–9999 的整数', 'INVALID_INPUT', 400);
  check(first !== second || hasStandings(event), '淘汰赛必须分出胜负', 'INVALID_INPUT', 400);
  const note = external || (input.reason !== undefined && input.reason !== '') ? reason(input) : '';
  const winningSide = first === second ? null : first > second ? 0 : 1;
  match.reportedScores = [first, second];
  match.winnerId = winningSide === null ? null : match.teams[winningSide];
  match.loserId = winningSide === null ? null : match.teams[1 - winningSide];
  match.resultAt = now;
  match.rulings.push({ kind: external ? 'external-result' : 'recorded-result', winnerId: match.winnerId, actorId: user.id, at: now, reason: note });
  commitTeamResult(event, match, now);
  return `裁判录入 ${match.code} ${external ? '外部' : ''}赛果 ${first}:${second}${external ? `（来源：${match.external.source}）` : ''}${note ? `，${note}` : ''}`;
}

function moveFixtureExternal(event, user, input, now) {
  requireStaff(event, user.id);
  const cup = event.cup;
  const match = cup.teamMatches.find((entry) => entry.id === input.teamMatchId);
  const current = cup.currentTeamMatchId === match?.id;
  check(event.status === 'active' && !manual(event) && match?.teams.every(Boolean)
    && (match.status === 'pending' || (current && ['lineups', 'active'].includes(match.status))),
  '只有双方已确定且尚未结算的火影房间场次可以转出', 'FIXTURE_NOT_MOVABLE');
  requireIndependentReferee(event, user.id, match);
  requireFixtureTeams(match, input.expectedTeamIds);
  check(input.clearConfirmed === true, '请确认该场次尚未开打，或已停止对战并清空选手席');
  const round = current ? event.round : null;
  check(round?.startedAt == null || round.endedAt != null, '请先在裁判工作区确认当前小局结束');
  const active = new Set(Object.values(roomFixtures(event)));
  const busyFixtures = cup.teamMatches.filter(entry => entry !== match && (active.has(entry.id) || entry.status === 'external'));
  check(busyFixtures.every((entry) => !entry.teams.some((id) => match.teams.includes(id))), '有参赛方正在处理其他场次，请等待该场次结束', 'FIXTURE_TEAM_BUSY');
  const source = text(input.source, '外部赛事或房间来源', 2, 160);
  const note = reason(input);
  if (current) {
    cancelCurrentCommands(event, now, '本场已转出');
    const duel = currentDuel(event);
    if (duel) {
      if (round?.resultRecorded) archiveCupGame(event, now);
      else if (round?.endedAt != null || round?.bp?.completedAt || round?.preparation?.confirmedAt) duel.games.push({
        roundId: round.id, number: round.number, result: 'external', winnerId: null, endedAt: round.endedAt, reason: note, preparation: archivedPreparation(round),
        ...(round.bp?.completedAt ? { bp: structuredClone(round.bp) } : {}) });
      duel.status = 'interrupted';
      duel.interruption = 'external';
    }
    cup.currentTeamMatchId = null; event.currentMatchId = null; event.round = null;
  }
  match.external = { source, reason: note, actorId: user.id, at: now };
  match.status = 'external';
  match.rulings.push({ kind: 'moved-external', ...match.external });
  nextTeamMatch(event, now);
  return `裁判将 ${match.code} 转至 ${source}，等待回填正式赛果：${note}`;
}

function reopenOrders(event, user, input, now) {
  const match = selectedMatch(event, input);
  requireIndependentReferee(event, user.id, match);
  const duel = currentDuel(event); const round = event.round;
  const beforeFirstGame = match.status === 'active' && duel?.status === 'active' && round?.number === 1
    && round.startedAt == null && duel.scores.every((score) => score === 0) && !duel.games.some((game) => game.result === 'win');
  check(!solo(event) && (match.status === 'lineups' || beforeFirstGame)
    && Object.values(match.orderSubmitted).some(Boolean) && match.eliminated.every((side) => side.length === 0),
  '只有已锁定顺序且尚未开打首个有效小局的队际场次可以重交顺序', 'ORDERS_NOT_REOPENABLE');
  check(input.clearConfirmed === true, '请确认游戏内未开赛并清空选手席');
  const note = reason(input);
  match.rulings.push({ kind: 'orders-reopened', reason: note, actorId: user.id, at: now,
    priorOrders: match.orders, ordersWerePublic: match.teams.every((teamId) => match.orders[teamId]) });
  cancelCurrentCommands(event, now, '出场顺序已退回重交');
  if (duel) { duel.status = 'interrupted'; duel.interruption = 'orders-reopened'; }
  match.orders = {}; match.orderSubmitted = {}; match.status = 'lineups';
  event.currentMatchId = null; event.round = null;
  return `裁判退回 ${match.code} 出场顺序，等待两队重新提交：${note}`;
}

function replayCupRound(event, user, input, now) {
  requireIndependentReferee(event, user.id);
  const match = currentDuel(event); const teamMatch = currentTeamMatch(event); const old = event.round;
  check(event.status === 'active' && teamMatch?.status === 'active' && match?.status === 'active' && old,
    '当前没有可重开的个人小局');
  check(['draw', 'technical', 'server', 'bp'].includes(input.kind), '请选择有效的重开原因', 'INVALID_INPUT', 400);
  check(input.clearConfirmed === true, '请先确认选手席已清空');
  const bpIncident = input.kind === 'bp';
  const redraft = bpIncident && input.bpMode === 'redraft';
  const completedBp = Boolean(old.bp?.completedAt || old.preparation?.confirmedAt);
  if (bpIncident) {
    check(['keep', 'redraft'].includes(input.bpMode), '请选择沿用原阵容或重新 BP', 'INVALID_INPUT', 400);
    check((old.bp || old.preparation) && (old.startedAt == null || old.endedAt != null), '请先确认本小局已有 BP 且游戏已经停止');
    check(redraft || completedBp, '原阵容未完成，请选择重新 BP');
  } else {
    check(old.endedAt != null && !old.resultRecorded, '请先确认该单局已经结束，且尚未录入有效赛果');
  }
  const note = reason(input);
  if (input.kind === 'technical') {
    check(match.players.includes(input.playerId), '请选择当前故障选手');
    check(!teamMatch.technicalRestarts[input.playerId], '该选手本场队际已使用一次技术重开');
    teamMatch.technicalRestarts[input.playerId] = 1;
  }
  if (old.resultRecorded) {
    const side = match.players.indexOf(old.resultWinnerId);
    check(side >= 0 && match.scores[side] > 0, '已录比分与当前小局不一致，请核对');
    match.scores[side] -= 1;
  }
  cancelCurrentCommands(event, now, note);
  match.games.push({ roundId: old.id, number: old.number, result: input.kind, winnerId: null,
    endedAt: old.endedAt ?? now, reason: note, playerId: input.kind === 'technical' ? input.playerId : null,
    ...(old.resultRecorded ? { voidedWinnerId: old.resultWinnerId } : {}),
    ...(bpIncident ? { bpMode: input.bpMode } : {}), preparation: archivedPreparation(old),
    ...(old.bp?.completedAt ? { bp: structuredClone(old.bp) } : {}) });
  match.invalidStreak = input.kind === 'draw' ? (match.invalidStreak ?? 0) + 1 : 0;
  event.round = newCupRound(match, old.number);
  if (redraft) {
    if (old.bp && old.number === 1) match.bpBans = [];
  } else {
    if (old.preparation) { event.round.preparation = structuredClone(old.preparation); event.round.preparation.locked = true; event.round.preparation.replayed = true; }
    if (old.bp) { event.round.bp = structuredClone(old.bp); event.round.bp.replayed = true; }
  }
  event.round.replayOf = old.id;
  if (match.invalidStreak >= 2) { event.paused = true; event.pausedAt = now; event.pauseReason = '同一对决连续两次无有效结算，请主裁排查后恢复'; }
  const method = redraft ? '重新 BP' : '沿用原禁选阵容';
  const revoked = old.resultRecorded ? '并撤回本小局暂录比分' : '';
  return `裁判批准本单局不计分重开${revoked}，${method}：${note}${event.paused ? '；赛事已暂停' : ''}`;
}

export function applyCupAction(event, user, input, now) {
  if (!input.type.startsWith('cup-')) return null;
  check(event.cup, '当前赛事不支持此赛程操作');
  const cup = event.cup;
  if (event.paused) check(['cup-replay', 'cup-dispute-result', 'cup-resolve-dispute', 'cup-forfeit-duel', 'cup-forfeit-team',
    'cup-move-external', 'cup-reopen-orders', 'cup-set-times', 'cup-adjust-time'].includes(input.type), '赛事已暂停，请先恢复', 'PAUSED');
  switch (input.type) {
    case 'cup-set-times':
    case 'cup-adjust-time': return inRoom(event, 'A', () => setFixtureTimes(event, user, input, now));
    case 'cup-configure': {
      lobby(event, user);
      check(input.preset !== 'muye-53', '木叶杯预设已下架，请使用通用赛事模板', 'FORMAT_RETIRED', 400);
      const { rosterSize, lineupSize } = input;
      check(!solo(event), '个人赛事按个人报名');
      check(Number.isInteger(rosterSize) && rosterSize >= 1 && rosterSize <= 8 && Number.isInteger(lineupSize)
        && lineupSize >= 1 && lineupSize <= rosterSize, '每队登记人数应为 1–8，出场人数不得超过登记人数', 'INVALID_INPUT', 400);
      cup.rosterSize = rosterSize; cup.lineupSize = lineupSize; cup.teamSizeMode = 'uniform'; cup.preset = null;
      if (event.tournament) {
        Object.assign(event.tournament, { rosterSize, lineupSize });
        return `裁判更新人数设置：每队登记 ${rosterSize} 人，每场出场 ${lineupSize} 人`;
      }
      // Explicit lobby configuration changes only future matches; existing active brackets are immutable.
      cup.regularBestOf = 1; cup.finalBestOf = 3; event.bestOf = 1;
      return `木叶杯人数设置：每队登记 ${rosterSize} 人，每场出场 ${lineupSize} 人`;
    }
    case 'cup-save-team': {
      lobby(event, user);
      check(!solo(event), '个人赛事按个人报名');
      const existing = input.teamId ? teamById(event, input.teamId) : null;
      check(!input.teamId || existing, '要修改的队伍不存在');
      check(existing || cup.teams.length < 16, '最多登记 16 支队伍');
      const name = text(input.name, '队名', 1, 40);
      const players = input.playerIds;
      check(Array.isArray(players) && players.length >= 1 && players.length <= 8 && new Set(players).size === players.length, '请选择 1–8 名不同的队员', 'INVALID_INPUT', 400);
      check(players.every((playerId) => event.players.some((p) => p.id === playerId)), '只能选择已经报名的选手');
      check(players.includes(input.captainId), '队长必须是本队队员');
      check(Number.isInteger(input.seed) && input.seed >= 1 && input.seed <= 16, '签位顺序应为 1–16', 'INVALID_INPUT', 400);
      check(!cup.teams.some((team) => team !== existing && (team.seed === input.seed || team.name === name)), '队名或签位顺序已被占用');
      check(!cup.teams.some((team) => team !== existing && team.playerIds.some((playerId) => players.includes(playerId))), '同一选手不能跨队重复登记');
      const team = { id: existing?.id ?? id(), name, captainId: input.captainId, playerIds: [...players], seed: input.seed, losses: 0 };
      if (existing) cup.teams[cup.teams.indexOf(existing)] = team; else cup.teams.push(team);
      cup.teams.sort((a, b) => a.seed - b.seed);
      return `裁判已保存队伍 ${name}（${players.length} 人）`;
    }
    case 'cup-remove-team': {
      lobby(event, user); const team = teamById(event, input.teamId); check(team, '队伍不存在');
      check(!custom(event) || !cup.teamMatches.some((match) => match.teams.includes(team.id)), '请先移除包含这支队伍的自定义对阵');
      cup.teams = cup.teams.filter((entry) => entry.id !== team.id); return `裁判移除队伍 ${team.name}`;
    }
    case 'cup-add-fixture': return addCustomFixture(event, user, input);
    case 'cup-record-result': return recordStandaloneResult(event, user, input, now);
    case 'cup-move-external': return moveFixtureExternal(event, user, input, now);
    case 'cup-reopen-orders': return reopenOrders(event, user, input, now);
    case 'cup-remove-fixture': {
      requireStaff(event, user.id);
      check(custom(event) && manual(event) && ['lobby', 'active'].includes(event.status), '当前赛事不能删除场次');
      const match = cup.teamMatches.find((entry) => entry.id === input.teamMatchId);
      check(match?.status === 'pending', '只能移除尚未结算的自定义对阵');
      cup.teamMatches = cup.teamMatches.filter((entry) => entry !== match);
      return `裁判移除自定义对阵 ${match.code}`;
    }
    case 'cup-finish-custom': {
      requireStaff(event, user.id);
      check(custom(event) && manual(event) && event.status === 'active', '当前赛事不能手动结束');
      check(cup.teamMatches.length && cup.teamMatches.every(finished), '请先录完至少一场对阵的赛果并处理所有未完成场次');
      finishTournament(event);
      return '裁判确认所有对阵已完成，赛事结束';
    }
    case 'cup-submit-order': {
      const match = selectedMatch(event, input);
      check(match.status === 'lineups' && match.teams.includes(input.teamId), '当前不接受该队出场顺序');
      requireCaptainOrStaff(event, input.teamId, user.id);
      check(!match.orders[input.teamId], '本队出场顺序已提交并锁定');
      const players = input.playerIds;
      const size = lineupSizeFor(cup, teamById(event, input.teamId));
      check(Array.isArray(players) && players.length === size && new Set(players).size === players.length
        && players.every((playerId) => teamById(event, input.teamId).playerIds.includes(playerId)), `请按顺序选择本队 ${size} 名不同选手`, 'INVALID_INPUT', 400);
      match.orders[input.teamId] = [...players]; match.orderSubmitted[input.teamId] = true;
      if (match.teams.every((teamId) => match.orders[teamId])) beginDuel(event, match, now);
      return `${teamById(event, input.teamId).name} 已锁定出场顺序${match.status === 'active' ? '，双方顺序同时公开' : '，等待另一队提交'}`;
    }
    case 'cup-confirm-result': {
      const match = selectedMatch(event, input);
      check(match.status === 'awaiting_confirmation' && match.teams.includes(input.teamId), '当前队际结果不能确认');
      requireCaptainOrStaff(event, input.teamId, user.id);
      const note = isCaptain(event, input.teamId, user.id) ? '' : reason(input);
      if (!isCaptain(event, input.teamId, user.id)) requireIndependentReferee(event, user.id);
      check(!match.confirmations.includes(input.teamId), '本队已确认');
      match.confirmations.push(input.teamId); match.confirmationDetails.push({ teamId: input.teamId, actorId: user.id, at: now, reason: note });
      if (match.confirmations.length === 2) commitTeamResult(event, match, now);
      const updated = event.tournament ? '，赛程已更新' : '，双败表已更新';
      return `${teamById(event, input.teamId).name} 确认 ${match.code} 赛果${note ? `；裁判代确认：${note}` : ''}${match.status === 'complete' ? updated : ''}`;
    }
    case 'cup-dispute-result': {
      const match = selectedMatch(event, input);
      check(['awaiting_confirmation', 'disputed'].includes(match.status) && match.teams.includes(input.teamId), '当前没有可冻结的队际结果');
      requireCaptainOrStaff(event, input.teamId, user.id);
      const note = reason(input); match.dispute = note; match.status = 'disputed'; match.confirmations = [];
      match.rulings.push({ kind: 'dispute', reason: note, actorId: user.id, at: now });
      return `${match.code} 结果存在异议，冻结晋级：${note}`;
    }
    case 'cup-resolve-dispute': {
      requireIndependentReferee(event, user.id); const match = selectedMatch(event, input);
      check(match.status === 'disputed', '本场没有待处理异议'); const note = reason(input);
      if (input.winnerTeamId !== undefined) {
        check(match.teams.includes(input.winnerTeamId), '裁决胜者必须为本场队伍');
        match.winnerId = input.winnerTeamId; match.loserId = match.teams.find((teamId) => teamId !== input.winnerTeamId);
      }
      match.resolution = note; match.rulings.push({ kind: 'resolution', reason: note, winnerId: match.winnerId, actorId: user.id, at: now });
      match.status = 'awaiting_confirmation'; match.confirmations = [];
      return `${match.code} 裁判记录复核结论，等待双方重新确认：${note}`;
    }
    case 'cup-forfeit-duel': {
      requireIndependentReferee(event, user.id); const match = currentDuel(event); const teamMatch = currentTeamMatch(event);
      check(event.status === 'active' && teamMatch?.status === 'active' && match?.status === 'active', '当前没有进行中的个人对决');
      check(input.clearConfirmed === true, '请先确认游戏已停止且选手席已清空');
      check(match.players.includes(input.loserId), '弃权选手必须是当前对决选手');
      const note = reason(input); cancelCurrentCommands(event, now, note);
      if (event.round?.resultRecorded) archiveCupGame(event, now);
      match.winnerId = match.players.find((playerId) => playerId !== input.loserId);
      match.forfeit = { loserId: input.loserId, reason: note, at: now, actorId: user.id };
      completeCupDuel(event, match, now);
      return `裁判判当前个人对决负并确认清场：${note}`;
    }
    case 'cup-forfeit-team': {
      check(!solo(event), '个人赛事请使用个人判负');
      requireIndependentReferee(event, user.id); const match = currentTeamMatch(event);
      check(event.status === 'active' && match && ['lineups', 'active'].includes(match.status), '当前队际不能判弃权');
      check(match.teams.includes(input.loserTeamId), '弃权队伍必须为当前队伍');
      check(input.clearConfirmed === true, '请确认游戏已停止且选手席清空');
      const note = reason(input); cancelCurrentCommands(event, now, note);
      const duel = currentDuel(event);
      if (duel) { if (event.round?.resultRecorded) archiveCupGame(event, now); duel.status = 'interrupted'; }
      match.winnerId = match.teams.find((teamId) => teamId !== input.loserTeamId); match.loserId = input.loserTeamId;
      match.status = 'awaiting_confirmation'; match.resultAt = now;
      match.rulings.push({ kind: 'team-forfeit', loserId: input.loserTeamId, reason: note, at: now, actorId: user.id });
      event.currentMatchId = null; event.round = null;
      return `${match.code} 裁判判队际弃权，等待双方确认：${note}`;
    }
    case 'cup-replay': return replayCupRound(event, user, input, now);
    default: check(false, '不支持此赛程操作', 'UNKNOWN_ACTION', 400);
  }
}

export function snapshotCup(event, user) {
  if (!event.cup) return null;
  const cup = structuredClone(event.cup);
  if (event.parallel?.planned) cup.plannedRooms = true;
  if (hasStandings(event)) cup.standings = tournamentStandings(event);
  for (const match of cup.teamMatches) {
    for (const ruling of match.rulings ?? []) {
      if (ruling.kind === 'orders-reopened' && !ruling.ordersWerePublic) delete ruling.priorOrders;
    }
    if (match.teams.every((teamId) => match.orders[teamId])) continue;
    const independentStaff = isStaff(event, user.id) && !match.teams.some((teamId) => teamById(event, teamId)?.playerIds.includes(user.id));
    for (const teamId of Object.keys(match.orders)) {
      if (!independentStaff && !teamById(event, teamId)?.playerIds.includes(user.id)) delete match.orders[teamId];
    }
  }
  return cup;
}
