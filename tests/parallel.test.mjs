import test from 'node:test';
import assert from 'node:assert/strict';
import { setupRooms } from './parallel-fixture.mjs';
import catalog from '../shared/loadout-catalog.json' with { type: 'json' };

const loadout = { scrollIds: catalog.scrolls.slice(0, 3).map(s => s.id), summonIds: catalog.summons.slice(0, 3).map(s => s.id) };
async function matchDay(t, options = {}) {
  // Exercise the legacy owner-dispatched rooms, before another referee joins.
  const f = await setupRooms({ ...options, referees: [] });
  t.after(f.close);
  await f.act(f.A, 'host', 'start-event');
  return { ...f, assign: async code => {
    const info = await f.assign(code);
    await f.join('referee');
    return info;
  } };
}

test('9 队共用原赛事入口，只有举办方能开 B，旧版选手与工作人员分别看到正确房间', async t => {
  const { A, B, req, get, act, assign, current } = await matchDay(t);
  const [info] = (await req('parallel')).events;
  assert.equal(info.enabled, false);
  assert.equal(info.a.match.code, 'M1');
  assert.deepEqual(info.candidates.map(m => m.code), ['M10', 'M11', 'M12']);
  assert.deepEqual((await req('parallel', 'referee')).events, []);
  await get(B, 'host', 403);
  const assignAs = (who, teamMatchId, version = info.version) =>
    req('events/' + A + '/parallel', who, { teamMatchId, version }, who === 'host' ? 409 : 403);
  await assignAs('referee', info.candidates[0].id);
  await assignAs('host', info.a.match.id);
  await assignAs('host', info.candidates[0].id, info.version - 1);
  const active = await assign('M10');
  await assignAs('host', info.candidates[1].id, active.version);
  for (const who of ['host', 'referee']) {
    assert.deepEqual((await req('events', who)).events.map(e => e.id), [A, B]);
    assert.equal((await get(B, who)).event.id, B);
  }
  assert.deepEqual((await req('events', 'p3-1')).events.map(e => e.id), [A]);
  await get(B, 'p3-1', 403);
  for (const who of ['p1-1', 'p9-4', 'p3-4', 'p4-1', 'p3-1', 'p5-1']) {
    const state = await get(A, who);
    assert.equal(state.event.id, A);
    assert.equal(current(state).code, /^p[34]-/.test(who) ? 'M10' : 'M1');
  }
  const b = await get(B);
  const match = current(b);
  const team = b.cup.teams.find(t => t.id === match.teams[0]);
  const score = { teamMatchId: match.id, expectedTeamIds: match.teams, scores: [4, 0] };
  assert.equal((await act(A, 'host', 'cup-record-result', score, 409)).error.code, 'WRONG_ROOM');
  await act(A, team.captainId, 'cup-submit-order', { teamId: team.id, teamMatchId: match.id, playerIds: team.playerIds });
  assert.deepEqual(current(await get(A, 'p4-1')).orders, {});
  assert.deepEqual(current(await get(A, 'p3-4')).orders[team.id], team.playerIds);
  assert.equal((await get(A + '?since=' + info.version, 'p3-1')).cup.currentTeamMatchId, match.id);
});

test('误分场可在提交顺序前撤回，陈旧的分配或撤回不会覆盖新安排', async t => {
  const { A, B, req, act, get, assign, current } = await matchDay(t);
  const info = await assign('M10');
  const path = 'events/' + A + '/parallel';
  const body = { operation: 'withdraw', teamMatchId: info.b.match.id, expectedAId: info.a.match.id, version: info.version };
  assert.equal(info.b.canWithdraw, true);
  const undone = (await req(path, 'host', body)).events[0];
  assert.equal(undone.b.match, null);
  assert.equal(current(await get(A, 'p3-1')).code, 'M1');
  assert.equal(undone.candidates[0].code, 'M10');
  await req(path, 'host', { ...body, operation: 'assign' }, 409);
  const second = await assign('M10');
  await req(path, 'host', body, 409);
  const state = await get(B);
  const team = state.cup.teams.find(t => t.captainId === 'p3-1');
  await act(A, team.captainId, 'cup-submit-order', { teamMatchId: current(state).id, teamId: team.id, playerIds: team.playerIds });
  await req(path, 'host', { ...body, version: second.version }, 409);
  assert.equal((await req('parallel')).events[0].b.canWithdraw, false);
  assert.deepEqual(current(await get(B)).orders[team.id], team.playerIds);
});

test('M1/M10 同时排阵、BP、设备取码、开赛和结算，另一场不会覆盖本场命令和版本', async t => {
  const { A, B, get, req, act, assign, lineups, tick, current, db } = await matchDay(t);
  await assign('M10');
  await Promise.all([lineups(A), lineups(B)]);
  const players = [['p1-1', 'p9-1'], ['p3-1', 'p4-1']];
  const rooms = [A, B];
  const both = fn => Promise.all(rooms.map(fn));
  const initial = await both(id => get(id));
  assert.notEqual(initial[0].round.id, initial[1].round.id);
  assert.deepEqual(initial.map(s => s.currentMatch.players), players);
  for (const side of [0, 1]) {
    const version = (await get(A)).version;
    await both((id, i) => act(A, players[i][side], 'ready', { version }));
    assert.equal((await act(A, players[0][0], 'ready', { version }, 409)).error.code, 'STALE_VERSION');
  }
  const before = await both(id => get(id));
  assert.equal((await get(A, 'p3-1')).pollAfterMs, 1500);
  const viewer = await get(A, 'p3-3');
  assert.equal(viewer.pollAfterMs, 5000);
  assert.equal((await get(A + '?since=' + viewer.version, 'p3-3')).pollAfterMs, 5000);
  await act(B, 'referee', 'pause', { reason: '测试暂停' });
  tick(75000);
  assert.equal((await get(A)).event.paused, true);
  await act(A, 'host', 'resume');
  await both(async (id, i) => {
    let state = await get(id);
    assert.equal(state.bp.deadlineAt, before[i].bp.deadlineAt + 75000);
    while (state.bp.action) {
      const ninja = state.bpConfig.pool.find(n => !state.bp.unavailable[n.id]);
      state = await act(A, players[i][state.bp.side], 'bp-select', { ninjaId: ninja.id });
    }
    for (const who of players[i]) state = await act(A, who, 'bp-submit-loadout', loadout);
    assert.equal(state.bp.status, 'complete');
    await act(id, 'referee', 'request-invite');
  });
  const devices = ['controller-a', 'controller-b'];
  const ctrl = (i, op, args, status) => req('events/' + rooms[i] + '/controller/' + op, 'host',
    { deviceId: devices[i], compact: true, ...args }, status);
  await ctrl(0, 'heartbeat');
  assert.equal((await ctrl(1, 'heartbeat', { deviceId: devices[0] }, 409)).error.code, 'CONTROLLER_BUSY');
  const commands = await both((id, i) => ctrl(i, 'poll').then(s => s.command));
  assert.notEqual(commands[0].id, commands[1].id);
  assert.equal((await ctrl(1, 'check', { commandId: commands[0].id })).allowed, false);
  await ctrl(1, 'ack', { commandId: commands[0].id, success: true }, 409);
  const invites = ['【演练火影忍者邀请码 A 场】', '【演练火影忍者邀请码 B 场】'];
  await both(async (id, i) => {
    assert.equal(commands[i].roundId, initial[i].round.id);
    assert.equal(commands[i].type, 'capture_invite');
    await ctrl(i, 'ack', { commandId: commands[i].id, success: true, ageSeconds: 0, inviteText: invites[i] });
    assert.equal((await get(A, players[i][1])).round.invite.raw, invites[i]);
    assert.equal((await get(A, i ? 'p4-3' : 'p9-3')).round.invite.raw, undefined);
    await act(id, 'referee', 'confirm-seated');
    await act(id, 'referee', 'authorize-start');
  });
  tick(3001);
  await both(async (id, i) => {
    const { command } = await ctrl(i, 'poll');
    assert.equal(command.type, 'start_match');
    assert.equal(command.roundId, initial[i].round.id);
    assert.equal((await ctrl(i, 'check', { commandId: command.id })).allowed, true);
    await ctrl(i, 'ack', { commandId: command.id, success: true });
  });
  await both(async (id, i) => {
    assert.equal((await get(id)).round.status, 'playing');
    await act(id, 'referee', 'end-game');
    await act(id, 'referee', 'record-result', { winnerId: players[i][0] });
    await act(id, 'referee', 'confirm-clear');
    const state = await act(id, 'referee', 'advance');
    assert.deepEqual(state.currentMatch.players, [players[i][0], players[i][1].replace(/-1$/, '-2')]);
    assert.equal(current(state).duelIds.length, 2);
    assert.equal(state.round.status, 'waiting_ready');
  });
  const saved = JSON.parse(db.prepare('SELECT body FROM events').get().body);
  assert.equal(saved.parallel.inB, false);
  assert.equal(saved.cup.currentTeamMatchId, current(initial[0]).id);
  assert.equal(saved.parallel.other.currentTeamMatchId, current(initial[1]).id);
  assert.equal(saved.matches.filter(m => m.games[0]?.bp).length, 2);
  await ctrl(1, 'release');
  assert.equal((await get(A)).controller.online, true);
  assert.equal((await get(B)).controller.online, false);
});

for (const first of ['A', 'B']) test(first + ' 先结算，另一场保持，季军与决赛并行后统一排名', async t => {
  const { A, B, act, get, current, lineups, assign, req } = await matchDay(t, { count: 4, size: 1, bpEnabled: false });
  const finish = async id => {
    const state = await lineups(id);
    const [winnerId, loserId] = state.currentMatch.players;
    await act(A, winnerId, 'ready');
    await act(A, loserId, 'ready');
    await act(id, 'host', 'confirm-seated');
    await act(id, 'host', 'manual-start');
    await act(id, 'host', 'end-game');
    await act(id, 'host', 'record-result', { winnerId });
    await act(id, 'host', 'confirm-clear');
    const match = current(await act(id, 'host', 'advance'));
    for (const teamId of match.teams) {
      const { captainId } = state.cup.teams.find(t => t.id === teamId);
      await act(A, captainId, 'cup-confirm-result', { teamMatchId: match.id, teamId });
    }
  };
  await assign('M2');
  const [one, two] = first === 'A' ? [A, B] : [B, A];
  await finish(one);
  assert.equal((await get(one)).cup.currentTeamMatchId, null);
  assert.equal(current(await get(two)).status, 'lineups');
  await finish(two);
  assert.equal(current(await get(A)).code, 'M3');
  assert.equal((await get(B)).cup.currentTeamMatchId, null);
  await assign('M4');
  for (const id of [one, two]) {
    const state = await get(id);
    const m = current(state);
    await act(id, 'host', 'cup-record-result', { teamMatchId: m.id, expectedTeamIds: m.teams, scores: [4, 1] });
  }
  const result = await get(A);
  assert.equal(result.event.status, 'finished');
  assert.ok(result.cup.teamMatches.every(m => m.status === 'complete'));
  const seed = id => result.cup.teams.find(t => t.id === id).seed;
  assert.deepEqual([result.cup.championTeamId, result.cup.runnerUpTeamId, result.cup.thirdPlaceTeamId].map(seed), [1, 3, 2]);
  assert.equal((await req('events')).events.length, 1);
});
