import test from 'node:test';
import assert from 'node:assert/strict';
import { createEvent } from '../server/domain.mjs';
import { createCup, applyCupAction, startCup, completeCupDuel, snapshotCup, archiveCupGame, newCupRound, lineupSizeFor } from '../server/cup.mjs';
import { createApp } from '../server/app.mjs';
import loadoutCatalog from '../shared/loadout-catalog.json' with { type: 'json' };

const owner = { id: 'organizer', displayName: '举办方' };
const at = 1_800_000_000_000;
const act = (event, type, input = {}, user = owner) => applyCupAction(event, user, { type, ...input }, at);
const teamMatch = (event) => event.cup.teamMatches.find((match) => match.id === event.cup.currentTeamMatchId);
const duel = (event) => event.matches.find((match) => match.id === event.currentMatchId);

function restoreHistoricalPreset(event) {
  Object.assign(event.cup, { preset: 'muye-53', teamSizeMode: 'per-team', rosterSize: null, lineupSize: null });
}

function fixture(teamCount = 2, rosterSize = 3, lineupSize = rosterSize) {
  const event = createEvent({ name: '木叶杯测试', format: 'single_elimination', bestOf: 3, countdownSeconds: 0 }, owner, at);
  event.format = 'muye_cup'; event.cup = createCup();
  act(event, 'cup-configure', { rosterSize, lineupSize });
  for (let i = 0; i < teamCount; i += 1) {
    const players = Array.from({ length: rosterSize }, (_, j) => ({ id: `p${i}_${j}`, name: `队${i}选手${j}`, seed: i * rosterSize + j + 1 }));
    event.players.push(...players);
    for (const p of players) event.members[p.id] = 'player';
    act(event, 'cup-save-team', { name: `队伍${i + 1}`, captainId: players[0].id, playerIds: players.map((p) => p.id), seed: i + 1 });
  }
  return event;
}

function submitOrders(event) {
  const match = teamMatch(event);
  assert.equal(match.status, 'lineups');
  for (const teamId of match.teams) {
    const team = event.cup.teams.find((entry) => entry.id === teamId);
    act(event, 'cup-submit-order', { teamMatchId: match.id, teamId, playerIds: team.playerIds.slice(0, lineupSizeFor(event.cup, team)) }, { id: team.captainId });
  }
  assert.equal(match.status, 'active');
}

function winDuel(event, side) {
  const match = duel(event);
  const wins = Math.floor(match.bestOf / 2) + 1;
  for (let game = 0; game < wins; game += 1) {
    event.round.resultRecorded = true; event.round.resultWinnerId = match.players[side]; event.round.endedAt = at + game;
    match.scores[side] += 1;
    archiveCupGame(event, at + game);
    if (game < wins - 1) event.round = newCupRound(match, game + 2);
  }
  match.winnerId = match.players[side]; completeCupDuel(event, match, at);
}

function winTeam(event, side) {
  if (teamMatch(event).status === 'lineups') submitOrders(event);
  const match = teamMatch(event);
  while (match.status === 'active') winDuel(event, side);
  assert.equal(match.status, 'awaiting_confirmation');
  for (const teamId of match.teams) act(event, 'cup-confirm-result', { teamMatchId: match.id, teamId, reason: '双方队长已在语音中确认' });
  return match;
}

test('人数由封盘前配置；不齐队、重复成员、人数非法都不能启动', () => {
  const event = fixture(2, 4, 3);
  assert.equal(event.cup.rosterSize, 4); assert.equal(event.cup.lineupSize, 3);
  assert.throws(() => act(event, 'cup-configure', { rosterSize: 3, lineupSize: 4 }), /出场人数/);
  const team = event.cup.teams[1];
  assert.throws(() => act(event, 'cup-save-team', { ...team, teamId: team.id, playerIds: [event.cup.teams[0].playerIds[0]], captainId: event.cup.teams[0].captainId }), /跨队/);
  team.playerIds.pop();
  assert.throws(() => startCup(event, at), /登记人数/);
  assert.equal(event.cup.locked, false);
});

test('53人13队全部出场：五人队可抽到一号签，16签位三轮空，双败可完整结算', () => {
  const event = fixture(13, 4);
  const last = event.cup.teams[12];
  const fifth = { id: 'p12_4', name: '第十三队第五人', seed: 53 };
  event.players.push(fifth); event.members[fifth.id] = 'player';
  act(event, 'cup-save-team', { ...last, teamId: last.id, playerIds: [...last.playerIds, fifth.id] });
  event.cup.teams[0].seed = 13; event.cup.teams[12].seed = 1;
  event.members.referee = 'referee';
  assert.throws(() => act(event, 'cup-configure', { preset: 'muye-53' }, { id: 'referee' }), { code: 'FORMAT_RETIRED', status: 400 });
  restoreHistoricalPreset(event);
  assert.equal(event.cup.teamSizeMode, 'per-team');
  assert.equal(event.cup.teams.reduce((sum, team) => sum + team.playerIds.length, 0), 53);
  assert.throws(() => act(event, 'cup-configure', { preset: 'muye-53' }, { id: fifth.id }), /裁判/);
  startCup(event, at);
  assert.equal(event.cup.bracketSlots.length, 16);
  assert.equal(event.cup.teamMatches.filter(m => m.bracket === 'upper' && m.stage === 1 && m.status === 'bye').length, 3);
  assert.throws(() => act(event, 'cup-configure', { preset: 'muye-53' }), /封盘/);
  let played = 0;
  while (event.status !== 'finished' && played < 26) {
    // Give the fifth-person team opportunities to play its entire order on the losing side.
    winTeam(event, 0); played += 1;
  }
  assert.equal(event.status, 'finished'); assert.equal(played, 24);
  assert.ok(event.cup.teams.filter(t => t.id !== event.cup.championTeamId).every(t => t.losses === 2));
  assert.ok(event.cup.teamMatches.every(m => m.bestOf === (['final', 'reset'].includes(m.bracket) ? 3 : 1)));
  assert.ok(event.cup.teamMatches.filter(m => m.orders[last.id]).every(m => m.orders[last.id].length === 5));
});

test('五人队需淘汰第五人才判负，四人队仍按四人；不等人数最多八次个人对决', () => {
  const event = fixture(2, 4);
  event.cup.teamSizeMode = 'per-team';
  const fifth = { id: 'fifth', name: '第五人', seed: 9 };
  event.players.push(fifth); event.members[fifth.id] = 'player'; event.cup.teams[1].playerIds.push(fifth.id);
  startCup(event, at); submitOrders(event);
  const match = teamMatch(event);
  for (const side of [0, 1, 0, 1, 0, 1, 0]) winDuel(event, side);
  assert.equal(match.status, 'active');
  assert.deepEqual(match.eliminated.map(ids => ids.length), [3, 4]);
  assert.equal(duel(event).players[1], fifth.id);
  winDuel(event, 0);
  assert.equal(match.status, 'awaiting_confirmation'); assert.equal(match.duelIds.length, 8);
  assert.deepEqual(match.eliminated.map(ids => ids.length), [3, 5]);
});

test('已保存的53人预设拒绝错误分组；旧杯赛未明确配置时仍保留BO3/BO7', () => {
  const event = fixture(13, 4);
  restoreHistoricalPreset(event);
  assert.throws(() => startCup(event, at), /53/);
  const extra = { id: 'extra', name: '第五人', seed: 53 };
  event.players.push(extra); event.members[extra.id] = 'player'; event.cup.teams[0].playerIds.push(extra.id);
  event.cup.teams[0].playerIds.push(event.cup.teams[1].playerIds.pop());
  assert.throws(() => startCup(event, at), /12 队各 4 人/);
  const legacy = fixture(2, 1);
  delete legacy.cup.regularBestOf; delete legacy.cup.finalBestOf;
  startCup(legacy, at);
  assert.equal(teamMatch(legacy).bestOf, 3);
  assert.equal(legacy.cup.teamMatches.find(m => m.bracket === 'final').bestOf, 7);
});

for (const count of [2, 5, 6, 8, 10, 13, 16]) {
  for (const reset of [false, true]) {
    test(`${count}队双败${reset ? '重置' : '不重置'}：轮空无败场，冠军以外均二败，总场数正确`, () => {
      const event = fixture(count, 1);
      startCup(event, at);
      const size = 2 ** Math.ceil(Math.log2(count));
      assert.equal(event.cup.teamMatches.filter((match) => match.bracket === 'upper' && match.stage === 1 && match.status === 'bye').length, size - count);
      assert.ok(event.cup.teams.every((team) => team.losses === 0));
      let played = 0;
      while (event.status !== 'finished' && played < count * 3) {
        const current = teamMatch(event);
        winTeam(event, current.bracket === 'final' && reset ? 1 : 0); played += 1;
      }
      assert.equal(event.status, 'finished');
      assert.equal(played, count * 2 - (reset ? 1 : 2));
      for (const team of event.cup.teams) assert.equal(team.losses, team.id === event.cup.championTeamId ? (reset ? 1 : 0) : 2);
      assert.equal(event.cup.teamMatches.find((match) => match.bracket === 'reset').status, reset ? 'complete' : 'skipped');
      assert.equal(event.matches.length, played);
      assert.equal(event.matches.filter((match) => match.bestOf === 3).length, reset ? 2 : 1);
    });
  }
}

test('8队M1至M15败者流向与策划案一致，M14/M15个人BO3', () => {
  const event = fixture(8, 1); startCup(event, at);
  const matches = event.cup.teamMatches;
  const code = (matchId) => matches.find((match) => match.id === matchId).code;
  const sources = (name) => matches.find((match) => match.code === name).sources.map((source) => `${source.kind}:${code(source.matchId)}`);
  assert.deepEqual(sources('M8'), ['loser:M1', 'loser:M2']);
  assert.deepEqual(sources('M9'), ['loser:M3', 'loser:M4']);
  assert.deepEqual(sources('M10'), ['winner:M8', 'loser:M6']);
  assert.deepEqual(sources('M11'), ['winner:M9', 'loser:M5']);
  assert.deepEqual(sources('M12'), ['winner:M10', 'winner:M11']);
  assert.deepEqual(sources('M13'), ['winner:M12', 'loser:M7']);
  assert.deepEqual(sources('M14'), ['winner:M7', 'winner:M13']);
  assert.equal(matches.find((match) => match.code === 'M14').bestOf, 3);
  assert.equal(matches.find((match) => match.code === 'M15').bestOf, 3);
});

test('4人KOF：A1连续击败B1/B2后输B3，A2接替；旧对手不复活，个人分数清零', () => {
  const event = fixture(2, 4); startCup(event, at); submitOrders(event);
  const current = teamMatch(event);
  const [a, b] = current.teams.map((teamId) => current.orders[teamId]);
  assert.deepEqual(duel(event).players, [a[0], b[0]]);
  winDuel(event, 0); assert.deepEqual(duel(event).players, [a[0], b[1]]);
  winDuel(event, 0); assert.deepEqual(duel(event).players, [a[0], b[2]]);
  winDuel(event, 1); assert.deepEqual(duel(event).players, [a[1], b[2]]);
  assert.deepEqual(duel(event).scores, [0, 0]);
  assert.deepEqual(current.eliminated, [[a[0]], [b[0], b[1]]]);
  winDuel(event, 0); winDuel(event, 0);
  assert.equal(current.status, 'awaiting_confirmation');
  assert.equal(current.winnerId, current.teams[0]);
  assert.equal(current.duelIds.length, 5);
});

test('4人登记每场3人：第四人休息，本场顺序锁定；一方未提交不泄露对手顺序', () => {
  const event = fixture(2, 4, 3); startCup(event, at);
  const current = teamMatch(event); const [ta, tb] = current.teams.map((teamId) => event.cup.teams.find((team) => team.id === teamId));
  act(event, 'cup-submit-order', { teamMatchId: current.id, teamId: ta.id, playerIds: ta.playerIds.slice(0, 3) }, { id: ta.captainId });
  assert.deepEqual(snapshotCup(event, { id: tb.captainId }).teamMatches[0].orders, {});
  event.members[tb.captainId] = 'referee';
  assert.deepEqual(snapshotCup(event, { id: tb.captainId }).teamMatches[0].orders, {});
  event.members[tb.captainId] = 'player';
  assert.ok(snapshotCup(event, owner).teamMatches[0].orders[ta.id]);
  assert.throws(() => act(event, 'cup-submit-order', { teamMatchId: current.id, teamId: ta.id, playerIds: ta.playerIds.slice(1) }, { id: ta.captainId }), /已提交/);
  assert.throws(() => act(event, 'cup-submit-order', { teamMatchId: current.id, teamId: tb.id, playerIds: tb.playerIds.slice(0, 3) }, { id: ta.captainId }), /队长或裁判/);
  act(event, 'cup-submit-order', { teamMatchId: current.id, teamId: tb.id, playerIds: tb.playerIds.slice(0, 3) }, { id: tb.captainId });
  assert.equal(Object.keys(snapshotCup(event, { id: tb.captainId }).teamMatches[0].orders).length, 2);
  winDuel(event, 0); winDuel(event, 0); winDuel(event, 0);
  assert.equal(current.status, 'awaiting_confirmation');
  assert.equal(current.eliminated[1].length, 3); assert.equal(current.duelIds.length, 3);
});

test('4人全部出场耗尽最多7个个人对决，队伍失利不会按个人败场提前增加', () => {
  const event = fixture(2, 4); startCup(event, at); submitOrders(event);
  const current = teamMatch(event);
  for (const side of [0, 1, 0, 1, 0, 1, 0]) {
    winDuel(event, side);
    assert.ok(event.cup.teams.every((team) => team.losses === 0));
  }
  assert.equal(current.duelIds.length, 7);
  assert.deepEqual(current.eliminated.map((players) => players.length), [3, 4]);
  assert.equal(current.status, 'awaiting_confirmation');
});

test('队际赛果双确认后才进签表；争议冻结，裁判复核保留个人记录', () => {
  const event = fixture(2, 1); startCup(event, at); submitOrders(event); winDuel(event, 0);
  const current = teamMatch(event); const [ta, tb] = current.teams.map((teamId) => event.cup.teams.find((team) => team.id === teamId));
  act(event, 'cup-confirm-result', { teamMatchId: current.id, teamId: ta.id }, { id: ta.captainId });
  assert.equal(tb.losses, 0);
  act(event, 'cup-dispute-result', { teamMatchId: current.id, teamId: tb.id, reason: '结算截图有争议，提交完整录像' }, { id: tb.captainId });
  assert.equal(current.status, 'disputed'); assert.equal(current.confirmations.length, 0);
  assert.throws(() => act(event, 'cup-confirm-result', { teamMatchId: current.id, teamId: ta.id, reason: '代确认' }), /不能确认/);
  act(event, 'cup-resolve-dispute', { teamMatchId: current.id, winnerTeamId: tb.id, reason: '录像复核判原胜方违规，改判该队负' });
  for (const team of [ta, tb]) act(event, 'cup-confirm-result', { teamMatchId: current.id, teamId: team.id }, { id: team.captainId });
  assert.equal(current.winnerId, tb.id); assert.equal(ta.losses, 1);
  assert.equal(event.matches[0].winnerId, ta.playerIds[0]);
  assert.equal(current.rulings.length, 2);
});

test('总决赛重置是独立队际场：重新提交顺序、清空淘汰和技术重开次数', () => {
  const event = fixture(2, 3); startCup(event, at); winTeam(event, 0);
  const final = teamMatch(event); assert.equal(final.bracket, 'final'); assert.equal(final.bestOf, 3);
  submitOrders(event); final.technicalRestarts[duel(event).players[0]] = 1;
  winTeam(event, 1);
  const reset = teamMatch(event);
  assert.equal(reset.bracket, 'reset'); assert.equal(reset.status, 'lineups');
  assert.deepEqual(reset.orders, {}); assert.deepEqual(reset.eliminated, [[], []]); assert.deepEqual(reset.technicalRestarts, {});
  submitOrders(event); assert.equal(duel(event).bestOf, 3); assert.deepEqual(duel(event).scores, [0, 0]);
});

test('平局重赛不计分、沿用禁选、连续两次暂停；技术重开每人队际最多一次', () => {
  const event = fixture(2, 3); startCup(event, at); submitOrders(event);
  const match = duel(event); const playerId = match.players[0];
  event.round.preparation = { confirmedAt: at, lineups: [{ ninjas: ['甲', '乙', '丙'] }, { ninjas: ['丁', '戊', '己'] }] };
  const firstPreparation = structuredClone(event.round.preparation); const firstRound = event.round.id;
  event.round.endedAt = at;
  act(event, 'cup-replay', { kind: 'draw', reason: '游戏显示平局，无有效胜负', clearConfirmed: true });
  assert.notEqual(event.round.id, firstRound); assert.equal(event.round.number, 1); assert.equal(event.round.preparation.replayed, true);
  assert.deepEqual(event.round.preparation.lineups, firstPreparation.lineups); assert.deepEqual(match.scores, [0, 0]);
  event.round.endedAt = at;
  act(event, 'cup-replay', { kind: 'draw', reason: '再次无有效结算，请主裁核查', clearConfirmed: true });
  assert.equal(event.paused, true); assert.equal(match.games.length, 2);
  event.paused = false; event.round.endedAt = at;
  act(event, 'cup-replay', { kind: 'technical', playerId, reason: '录像证明客户端崩溃，无有效结算', clearConfirmed: true });
  event.round.endedAt = at;
  assert.throws(() => act(event, 'cup-replay', { kind: 'technical', playerId, reason: '第二次客户端崩溃', clearConfirmed: true }), /已使用一次/);
  assert.deepEqual(match.scores, [0, 0]);
});

test('个人与队际弃权必须明确清场和理由，保留已完成比分；本队工作人员不能裁判', () => {
  const event = fixture(2, 3); startCup(event, at); submitOrders(event);
  const current = teamMatch(event); const match = duel(event); const member = { id: match.players[0] };
  event.members[member.id] = 'referee';
  assert.throws(() => act(event, 'cup-forfeit-duel', { loserId: match.players[1], clearConfirmed: true, reason: '超时未到' }, member), /不能执裁本队/);
  assert.throws(() => act(event, 'cup-forfeit-duel', { loserId: match.players[1], reason: '超时未到' }), /清空/);
  match.scores[1] = 1;
  act(event, 'cup-forfeit-duel', { loserId: match.players[1], clearConfirmed: true, reason: '催告后超过五分钟未归，判本次个人对决负' });
  assert.deepEqual(match.scores, [0, 1]); assert.equal(match.winnerId, match.players[0]);
  act(event, 'cup-forfeit-team', { loserTeamId: current.teams[1], clearConfirmed: true, reason: '队长确认整队退赛，保留已完成结果' });
  assert.equal(current.status, 'awaiting_confirmation'); assert.equal(event.round, null);
  assert.equal(current.rulings.at(-1).kind, 'team-forfeit');
});

test('首局前可退回已锁定顺序，保留已公开原顺序，阻止私下顺序公开和开打后重交', () => {
  const event = fixture(2, 3); startCup(event, at);
  const match = teamMatch(event);
  const [team] = event.cup.teams;
  const data = { teamMatchId: match.id, reason: '裁判核实锁定顺序有误', clearConfirmed: true };
  act(event, 'cup-submit-order', { teamMatchId: match.id, teamId: team.id, playerIds: team.playerIds }, { id: team.captainId });
  assert.throws(() => act(event, 'cup-reopen-orders', { ...data, clearConfirmed: false }), /清空/);
  act(event, 'cup-reopen-orders', data);
  assert.deepEqual(match.rulings[0].priorOrders[team.id], team.playerIds);
  assert.equal(snapshotCup(event, { id: event.cup.teams[1].captainId }).teamMatches[0].rulings[0].priorOrders, undefined);
  submitOrders(event);
  const oldDuel = duel(event);
  const oldOrders = structuredClone(match.orders);
  event.commands.push({ status: 'pending', roundId: event.round.id });
  act(event, 'cup-reopen-orders', data);
  assert.equal(event.round, null);
  assert.equal(oldDuel.status, 'interrupted');
  assert.deepEqual(match.orders, {});
  assert.deepEqual(snapshotCup(event, owner).teamMatches[0].rulings[1].priorOrders, oldOrders);
  assert.equal(event.commands[0].status, 'cancelled');
  submitOrders(event);
  event.round.startedAt = at;
  assert.throws(() => act(event, 'cup-reopen-orders', data), { code: 'ORDERS_NOT_REOPENABLE' });
});

test('历史火影杯赛已锁定对阵可转外部，保留已录小局，再按真实比分推进', () => {
  const event = fixture(2, 3); startCup(event, at); submitOrders(event);
  const match = teamMatch(event); const personalMatch = duel(event);
  const data = { teamMatchId: match.id, expectedTeamIds: [...match.teams], source: '备用赛事 · M1',
    reason: '按现场裁判要求从备用房间继续比赛', clearConfirmed: true };
  event.round.startedAt = at;
  assert.throws(() => act(event, 'cup-move-external', data), /确认当前小局结束/);
  event.round.endedAt = at + 1000;
  event.round.resultRecorded = true; event.round.resultWinnerId = personalMatch.players[0]; personalMatch.scores[0] = 1;
  act(event, 'cup-move-external', data);
  assert.equal(event.round, null); assert.equal(event.status, 'active'); assert.equal(event.cup.currentTeamMatchId, null);
  assert.equal(match.status, 'external'); assert.equal(match.external.source, '备用赛事 · M1');
  assert.equal(personalMatch.status, 'interrupted'); assert.equal(personalMatch.games.length, 1); assert.equal(personalMatch.forfeit, undefined);
  const report = { teamMatchId: match.id, expectedTeamIds: [...match.teams], scores: [3, 2], reason: '已核对备用房间录像与双方总比分' };
  assert.throws(() => act(event, 'cup-record-result', { ...report, reason: '' }), /裁判依据/);
  assert.throws(() => act(event, 'cup-record-result', { ...report, expectedTeamIds: [...match.teams].reverse() }), { code: 'STALE_FIXTURE' });
  act(event, 'cup-record-result', report);
  assert.equal(match.status, 'complete'); assert.deepEqual(match.reportedScores, [3, 2]);
  assert.equal(match.rulings.at(-1).kind, 'external-result');
  assert.equal(teamMatch(event).bracket, 'final');
  assert.throws(() => act(event, 'cup-record-result', report));
});

test('HTTP通用团队擂台：选手轮流BP后裁判取码、BO1接替、双队长确认后进BO3', async (t) => {
  const service = createApp({ dbPath: ':memory:', clock: () => at, staticDir: '__not_present__', publicRegistrationCode: '' });
  const server = service.app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => { await new Promise((resolve) => server.close(resolve)); service.close(); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  async function request(path, auth, body, expected = 200) {
    const response = await fetch(`${base}${path}`, { method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth.token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await response.json();
    assert.equal(response.status, expected, `${path}: ${JSON.stringify(data)}`); return data;
  }
  const account = (username) => request('/auth/register', null, { username, password: 'test-password-2026', displayName: username }, 201);
  const organizer = await account('cup-organizer'); const ref = await account('cup-referee');
  const players = await Promise.all(Array.from({ length: 6 }, (_, i) => account(`cup-player-${i}`)));
  const retired = await request('/events', organizer, { name: 'HTTP 历史模板', format: 'muye_cup', countdownSeconds: 0 }, 400);
  assert.equal(retired.error.code, 'FORMAT_RETIRED');
  let state = await request('/events', organizer, { name: 'HTTP 团队擂台', format: 'tournament', countdownSeconds: 0,
    tournament: { entrantType: 'team', schedule: 'double', matchMode: 'naruto', rosterSize: 3, lineupSize: 3,
      regularBestOf: 1, finalBestOf: 3, bpEnabled: true } }, 201);
  const eventId = state.event.id; const path = `/events/${eventId}`;
  const get = (auth = organizer) => request(path, auth);
  const action = async (auth, type, input = {}, expected = 200) => {
    const latest = await get(auth);
    return request(`${path}/actions`, auth, { type, version: latest.version, roundId: latest.round?.id, ...input }, expected);
  };
  for (const player of players) await request('/events/join', player, { code: state.event.joinCode });
  await request('/events/join', ref, { code: state.event.refereeCode });
  await action(ref, 'cup-configure', { rosterSize: 3, lineupSize: 3 });
  for (let side = 0; side < 2; side += 1) state = await action(ref, 'cup-save-team', {
    name: `HTTP队伍${side}`, captainId: players[side * 3].user.id,
    playerIds: players.slice(side * 3, side * 3 + 3).map((player) => player.user.id), seed: side + 1,
  });
  await action(ref, 'bp-confirm-pool');
  state = await action(ref, 'start-event');
  const firstTeamMatchId = state.cup.currentTeamMatchId;
  for (const team of state.cup.teams) await action(players.find((player) => player.user.id === team.captainId), 'cup-submit-order', {
    teamMatchId: firstTeamMatchId, teamId: team.id, playerIds: team.playerIds,
  });
  const winnerId = players[0].user.id;
  for (let game = 0; game < 3; game += 1) {
    state = await get();
    assert.equal(state.currentMatch.players[0], winnerId);
    assert.equal(state.currentMatch.players[1], players[3 + game].user.id);
    assert.equal(state.currentMatch.bestOf, 1);
    assert.equal(state.round.number, 1);
    const combatants = state.currentMatch.players.map((playerId) => players.find((player) => player.user.id === playerId));
    for (const player of combatants) await action(player, 'ready');
    await action(ref, 'confirm-seated', {}, 409);
    await action(ref, 'request-invite', {}, 409);
    state = await get();
    while (['banning', 'picking'].includes(state.bp.status)) {
      const chosen = state.bpConfig.pool.find((entry) => !state.bp.unavailable[entry.id]);
      state = await action(combatants[state.bp.side], 'bp-select', { ninjaId: chosen.id });
    }
    for (const player of combatants) state = await action(player, 'bp-submit-loadout', {
      scrollIds: loadoutCatalog.scrolls.slice(0, 3).map(item => item.id), summonIds: loadoutCatalog.summons.slice(0, 3).map(item => item.id),
    });
    assert.equal(state.bp.status, 'complete');
    if (game === 0) {
      let poll = await request(`${path}/controller/poll`, organizer, { deviceId: 'cup-device-0001', compact: true });
      assert.equal(poll.command, null, '完成BP也不能自动取码');
      await action(ref, 'request-invite');
      poll = await request(`${path}/controller/poll`, organizer, { deviceId: 'cup-device-0001', compact: true });
      assert.equal(poll.command.type, 'capture_invite');
      await request(`${path}/controller/ack`, organizer, { deviceId: 'cup-device-0001', commandId: poll.command.id,
        success: true, inviteText: '888:/火影忍者#【HTTP木叶杯合成测试邀请码】,复制链接打开游戏,和我切磋吧', ageSeconds: 0 });
      assert.ok((await get(combatants[0])).round.invite.raw);
    }
    await action(ref, 'confirm-seated'); await action(ref, 'manual-start'); await action(ref, 'end-game');
    await action(ref, 'record-result', { winnerId }); await action(ref, 'confirm-clear');
    state = await action(ref, 'advance');
  }
  assert.equal(state.round, null);
  assert.equal(state.cup.teamMatches.find((match) => match.id === firstTeamMatchId).status, 'awaiting_confirmation');
  assert.ok(state.cup.teams.every((team) => team.losses === 0));
  for (const team of state.cup.teams) state = await action(players.find((player) => player.user.id === team.captainId), 'cup-confirm-result', {
    teamMatchId: firstTeamMatchId, teamId: team.id,
  });
  const final = state.cup.teamMatches.find((match) => match.id === state.cup.currentTeamMatchId);
  assert.equal(final.bracket, 'final'); assert.equal(final.bestOf, 3); assert.deepEqual(final.orders, {});
  assert.equal(state.matches.length, 3); assert.ok(state.matches.every((match) => match.games.length === 1));
});
