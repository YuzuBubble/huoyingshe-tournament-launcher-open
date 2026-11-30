import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyCupAction, completeCupDuel, createCup, snapshotCup, startCup } from '../server/cup.mjs';

const organizer = { id: 'organizer' };
const makeTournament = (entrantType, schedule, matchMode, count, { rosterSize = entrantType === 'team' ? 4 : 1, thirdPlace = false } = {}) => {
  const tournament = { entrantType, schedule, matchMode, bpEnabled: false, rosterSize, lineupSize: rosterSize,
    regularBestOf: 1, finalBestOf: 3, thirdPlace };
  const players = Array.from({ length: count * rosterSize }, (_, i) => ({ id: `p${i + 1}`, name: `选手${i + 1}`, seed: i + 1,
    ...(matchMode === 'manual' ? { offline: true } : {}) }));
  const teams = entrantType === 'team' ? Array.from({ length: count }, (_, i) => ({ id: `team${i + 1}`, name: `队伍${i + 1}`,
    captainId: players[i * rosterSize].id, playerIds: players.slice(i * rosterSize, (i + 1) * rosterSize).map((player) => player.id),
    seed: i + 1, losses: 0 })) : [];
  const cup = { ...createCup(), preset: null, teamSizeMode: 'uniform', rosterSize, lineupSize: rosterSize, teams };
  const members = Object.fromEntries(players.map((player) => [player.id, 'player']));
  members[organizer.id] = 'owner';
  return { format: 'tournament', tournament, cup, status: 'lobby', players, matches: [], commands: [], members,
    currentMatchId: null, round: null, championId: null };
};

const fixture = (event, code) => event.cup.teamMatches.find((match) => match.code === code);
const report = (event, code, scores, actor = organizer) => applyCupAction(event, actor,
  { type: 'cup-record-result', teamMatchId: fixture(event, code).id, scores }, 100);

test('16 队手工单败允许并行录分，季军 M15 使用 BO1、总决赛 M16 使用 BO3', () => {
  const event = makeTournament('team', 'single', 'manual', 16, { thirdPlace: true });
  startCup(event, 0);
  assert.equal(event.cup.teamMatches.length, 16);
  assert.equal(event.round, null);
  assert.equal(event.cup.currentTeamMatchId, null);
  assert.equal(fixture(event, 'M15').bracket, 'bronze');
  assert.equal(fixture(event, 'M15').bestOf, 1);
  assert.equal(fixture(event, 'M16').bracket, 'final');
  assert.equal(fixture(event, 'M16').bestOf, 3);
  assert.throws(() => report(event, 'M16', [2, 1]), { code: 'FIXTURE_NOT_RECORDABLE' });
  assert.throws(() => report(event, 'M8', [2, 2]), { code: 'INVALID_INPUT' });
  assert.throws(() => report(event, 'M8', [10000, 0]), { code: 'INVALID_INPUT' });
  const playerStaff = event.cup.teams.at(-1).captainId;
  event.members[playerStaff] = 'referee';
  assert.throws(() => report(event, 'M8', [4, 1], { id: playerStaff }), { code: 'FORBIDDEN' });
  report(event, 'M8', [4, 1]);
  report(event, 'M7', [4, 0]);
  assert.deepEqual(fixture(event, 'M12').teams, ['team13', 'team15']);
  report(event, 'M12', [4, 0]);
  assert.deepEqual(fixture(event, 'M12').reportedScores, [4, 0]);
  for (const match of event.cup.teamMatches.filter((entry) => entry.status !== 'complete' && entry.bracket === 'upper')) {
    report(event, match.code, [4, 2]);
  }
  assert.deepEqual(fixture(event, 'M15').teams, ['team5', 'team13']);
  assert.deepEqual(fixture(event, 'M16').teams, ['team1', 'team9']);
  report(event, 'M16', [2, 0]);
  assert.equal(event.status, 'active');
  report(event, 'M15', [0, 4]);
  assert.equal(event.status, 'finished');
  assert.equal(event.cup.championTeamId, 'team1');
  assert.equal(event.cup.runnerUpTeamId, 'team9');
  assert.equal(event.cup.thirdPlaceTeamId, 'team13');
});

test('火影单人赛自动安排个人对决，外部赛果可登记非当前对阵而不干扰正在比赛的房间', () => {
  const event = makeTournament('solo', 'single', 'naruto', 4);
  startCup(event, 3);
  const active = fixture(event, 'M1');
  const round = event.round;
  assert.deepEqual(active.teams, ['p1', 'p2']);
  assert.equal(event.currentMatchId, active.duelIds[0]);
  assert.deepEqual(event.matches[0].players, ['p1', 'p2']);
  assert.throws(() => report(event, 'M1', [1, 0]), { code: 'FIXTURE_NOT_RECORDABLE' });
  report(event, 'M2', [1, 0]);
  assert.equal(event.round, round);
  assert.equal(event.cup.currentTeamMatchId, active.id);
  event.matches[0].winnerId = 'p1';
  completeCupDuel(event, event.matches[0], 10);
  assert.equal(active.status, 'complete');
  assert.deepEqual(fixture(event, 'M3').teams, ['p1', 'p3']);
  assert.equal(event.matches[1].bestOf, 3);
  event.matches[1].winnerId = 'p3';
  completeCupDuel(event, event.matches[1], 20);
  assert.equal(event.status, 'finished');
  assert.equal(event.championId, 'p3');
});

test('并行外部场次等待回填，已有房间继续比赛，依赖场次等回填再开', () => {
  const event = makeTournament('solo', 'single', 'naruto', 4);
  startCup(event, 3);
  const active = fixture(event, 'M1'); const external = fixture(event, 'M2');
  const round = event.round;
  const input = { teamMatchId: external.id, expectedTeamIds: [...external.teams], source: '预备赛 · M1',
    reason: '避开一支队伍的连续比赛，安排分房进行', clearConfirmed: true };
  applyCupAction(event, organizer, { type: 'cup-move-external', ...input }, 4);
  assert.equal(external.status, 'external');
  assert.equal(event.cup.currentTeamMatchId, active.id); assert.equal(event.round, round);
  event.matches[0].winnerId = active.teams[0]; completeCupDuel(event, event.matches[0], 10);
  assert.equal(event.cup.currentTeamMatchId, null); assert.equal(event.status, 'active');
  assert.equal(fixture(event, 'M3').status, 'pending');
  applyCupAction(event, organizer, { type: 'cup-record-result', teamMatchId: external.id, expectedTeamIds: external.teams,
    scores: [0, 1], reason: '已核对外部裁判录分' }, 20);
  assert.equal(event.cup.currentTeamMatchId, fixture(event, 'M3').id);
  assert.deepEqual(fixture(event, 'M3').teams, [active.teams[0], external.teams[1]]);
});

test('手工单循环处理奇数人与平局，人人每轮至多一场，积分全部相同保留并列', () => {
  const event = makeTournament('solo', 'round_robin', 'manual', 5);
  startCup(event, 0);
  const { teamMatches } = event.cup;
  const pairs = new Set();
  assert.equal(teamMatches.length, 10);
  for (const stage of [1, 2, 3, 4, 5]) {
    const fixtures = teamMatches.filter((match) => match.stage === stage);
    assert.equal(fixtures.length, 2);
    assert.equal(new Set(fixtures.flatMap((match) => match.teams)).size, 4);
    for (const match of fixtures) pairs.add([...match.teams].sort().join(':'));
  }
  assert.equal(pairs.size, 10);
  for (const match of [...teamMatches].reverse()) report(event, match.code, [2, 2]);
  assert.equal(event.status, 'finished');
  assert.equal(event.championId, null);
  assert.equal(event.cup.championTeamId, null);
  for (const row of snapshotCup(event, organizer).standings) {
    assert.deepEqual({ ...row, teamId: undefined }, { teamId: undefined, played: 4, wins: 0, draws: 4, losses: 0,
      points: 4, scoreFor: 8, scoreAgainst: 8, rank: 1 });
  }
});

test('自定义线下赛可以继续编排后续轮次，显式结束前保留可录状态', () => {
  const event = makeTournament('solo', 'custom', 'manual', 3);
  const action = (type, options = {}) => applyCupAction(event, organizer, { type, ...options }, 100);
  action('cup-add-fixture', { stage: 1, teamIds: ['p1', 'p2'] });
  startCup(event, 0);
  assert.throws(() => action('cup-finish-custom'));
  action('cup-add-fixture', { stage: 2, teamIds: ['p3', 'p1'] });
  action('cup-remove-fixture', { teamMatchId: fixture(event, 'M2').id });
  action('cup-add-fixture', { stage: 2, teamIds: ['p3', 'p2'] });
  assert.equal(fixture(event, 'M2'), undefined);
  report(event, 'M3', [1, 1]);
  report(event, 'M1', [5, 0]);
  assert.throws(() => report(event, 'M1', [5, 0]), { code: 'FIXTURE_NOT_RECORDABLE' });
  assert.throws(() => action('cup-remove-fixture', { teamMatchId: fixture(event, 'M3').id }));
  assert.equal(event.status, 'active');
  action('cup-finish-custom');
  assert.equal(event.status, 'finished');
  assert.equal(event.championId, 'p1');
  const standings = snapshotCup(event, organizer).standings;
  assert.deepEqual(standings.map(({ teamId, points, rank }) => [teamId, points, rank]), [['p1', 3, 1], ['p3', 1, 2], ['p2', 1, 3]]);
});

test('赛前自定义场次引用的队伍不能直接删除', () => {
  const event = makeTournament('team', 'custom', 'manual', 2);
  const action = (type, options = {}) => applyCupAction(event, organizer, { type, ...options }, 100);
  action('cup-add-fixture', { stage: 1, teamIds: ['team1', 'team2'] });
  assert.throws(() => action('cup-remove-team', { teamId: 'team1' }), /请先移除/);
  action('cup-remove-fixture', { teamMatchId: fixture(event, 'M1').id });
  action('cup-remove-team', { teamId: 'team1' });
  assert.equal(event.cup.teams.length, 1);
});
