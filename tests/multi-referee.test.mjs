import assert from 'node:assert/strict';
import test from 'node:test';
import { setupRooms } from './parallel-fixture.mjs';

const staff = ['host', 'referee', 'third', 'fourth'];
async function start(t, opts) {
  const f = await setupRooms({ count: 8, size: 1, bpEnabled: false, referees: staff.slice(1), ...opts });
  t.after(f.close);
  const state = await f.act(f.A, 'host', 'start-event');
  const claim = (r, who, status) => f.req('events/' + r.eventId + '/referee-room', who,
    { operation: 'claim', teamMatchId: r.teamMatchId }, status);
  return { ...f, state, claim };
}

test('默认四场独立认领、重进、队长路由、冲突拦截及设备隔离', async t => {
  const { state, A, claim, req, get, db, act, current, lineups } = await start(t);
  const rooms = state.refereeRooms;
  assert.deepEqual(rooms.map(r => r.room), ['A', 'B', 'C', 'D']);
  assert.ok(state.cup.teamMatches.every(m => !m.scheduledAt));
  assert.deepEqual((await req('events')).events.map(e => e.id), rooms.map(r => r.eventId));
  await Promise.all(rooms.map((r,i) => claim(r,staff[i])));
  await get(A + '-E', 'host', 403);
  await get(A + '-C', 'p1-1', 403);
  for (const [i,r] of rooms.entries()) {
    assert.equal((await req('events?combined=1',staff[i])).events[0].id, r.eventId);
    const m = current(await get(r.eventId));
    assert.equal(m.room, r.room);
    for (const teamId of m.teams) {
      const who = state.cup.teams.find(t => t.id === teamId).captainId;
      const snapshot = await get(A, who);
      assert.equal(current(snapshot).id, m.id);
      assert.equal(snapshot.refereeRooms, undefined);
    }
  }
  const C = rooms[2].eventId, D = rooms[3].eventId;
  const score = { teamMatchId: rooms[3].teamMatchId, scores: [1,0] };
  assert.equal((await act(A, 'host', 'cup-record-result', score, 409)).error.code, 'WRONG_ROOM');
  assert.equal((await act(D, 'third', 'cup-record-result', score, 409)).error.code, 'REFEREE_TAKEN');
  const heartbeat = (id, deviceId, status) => req('events/' + id + '/controller/heartbeat', 'host', { deviceId }, status);
  await heartbeat(C, 'controller-c');
  for (const id of [D,A]) assert.equal((await heartbeat(id, 'controller-c', 409)).error.code, 'CONTROLLER_BUSY');
  await Promise.all(rooms.map(r => lineups(r.eventId)));
  const states = await Promise.all(rooms.map(r => get(r.eventId)));
  const version = states[0].version;
  await Promise.all(states.map(s => act(A, s.currentMatch.players[0], 'ready', { version })));
  const saved = JSON.parse(db.prepare('SELECT body FROM events').get().body);
  assert.equal(saved.parallel.selected, undefined);
  const stored = [saved, saved.parallel.other, saved.parallel.extra.C, saved.parallel.extra.D];
  assert.deepEqual(stored.map(s => s.round.id), states.map(s => s.round.id));
  assert.deepEqual(stored.map(s => s.round.ready), states.map(s => [s.currentMatch.players[0]]));
  assert.equal(new Set(stored.map(s => s.round.id)).size, 4);
});

test('开赛后追加裁判自动扩场，重复加入不加场，暂停期间等待恢复', async t => {
  const { state, A, join, get, act, claim } = await start(t, { referees: [] });
  assert.equal(state.cup.teamMatches.filter(m => m.status === 'lineups').length, 1);
  const first = await join('referee');
  await claim(first.refereeRooms[1], 'referee');
  assert.equal((await join('referee')).refereeRooms.length, 2);
  await act(A, 'host', 'pause');
  assert.equal((await join('late')).refereeRooms.length, 2);
  const resumed = await act(A, 'host', 'resume');
  assert.equal(resumed.refereeRooms.length, 3);
  assert.equal(resumed.refereeRooms[1].refereeName, 'referee');
  assert.equal((await get(A + '-C')).cup.currentTeamMatchId, resumed.refereeRooms[2].teamMatchId);
});

test('三场 BP 同时暂停、续时、超时推进，不漏 C 场', async t => {
  const { A, state, get, act, tick, lineups } = await start(t, { bpEnabled: true, referees: staff.slice(1,3) });
  const before = [];
  for (const r of state.refereeRooms) {
    const s = await lineups(r.eventId);
    for (const who of s.currentMatch.players) await act(A, who, 'ready');
    before.push(await get(r.eventId));
  }
  await act(A + '-C','third','pause');
  tick(50000);
  await act(A + '-B','referee','resume');
  for (const s of before) assert.equal((await get(s.event.id)).bp.deadlineAt, s.bp.deadlineAt + 50000);
  tick(60000);
  for (const s of before) assert.ok((await get(s.event.id)).bp.history.length > 0);
});

for (const schedule of ['single','double','round_robin']) test(schedule + ' 多场异步结算，队伍不撞场，空位继续分配直到结束', async t => {
  const { state, A, get, act, claim, req } = await start(t, { schedule, thirdPlace: schedule === 'single' });
  let live = state;
  const done = new Set();
  while (live.event.status !== 'finished') {
    const rooms = live.refereeRooms;
    assert.ok(rooms.length && rooms.length <= staff.length);
    assert.equal(new Set(rooms.flatMap(r => r.teams)).size, rooms.length * 2);
    assert.equal(live.cup.teamMatches.filter(m => m.status === 'lineups').length, rooms.length);
    const r = rooms.at(-1);
    const m = live.cup.teamMatches.find(m => m.id === r.teamMatchId);
    assert.ok(!done.has(m.id));
    done.add(m.id);
    await claim(r, 'third');
    await act(r.eventId, 'third', 'cup-record-result', { teamMatchId: m.id, scores: [1,0] });
    live = await get(A);
    assert.ok(!live.refereeRooms?.some(r => r.claimId));
  }
  assert.equal(done.size, schedule === 'single' ? 8 : schedule === 'double' ? 14 : 28);
  assert.equal((await req('events')).events.length, 1);
});

const future = Date.UTC(2030,11,20,6);
function timetable(s) {
  return s.cup.teamMatches.filter(m => !['skipped','complete','external','bye'].includes(m.status))
    .map((m,i) => ({ teamMatchId: m.id, scheduledAt: future + i * 3600000 }));
}

test('主办方全表排期，裁判单改并立即同步玩家，锁定执裁与已提交排阵，允许提前结算', async t => {
  const { state, A, B, act, get, claim, req, current } = await start(t, { referees: ['referee'] });
  const times = timetable(state);
  times[3].scheduledAt = future - 3600000;
  await act(A,'referee','cup-set-times',{times},403);
  await act(A,'host','cup-set-times',{times:times.slice(1)},400);
  await act(A,'host','cup-set-times',{times:times.map(() => times[0])},409);
  await act(A,'host','cup-set-times',{times:times.map((v,i) => i === 4 ? {...v,scheduledAt:future-1} : v)},400);
  const plan = await act(A, 'host','cup-set-times',{times});
  assert.deepEqual(plan.refereeRooms.map(r => r.code),['M4','M1']);
  assert.ok(plan.cup.fixedTimes);
  await claim(plan.refereeRooms[1], 'referee');
  const changed = {...times[2], scheduledAt:future-7200000};
  await act(A, 'p1-1','cup-adjust-time', changed,403);
  await act(B, 'referee','cup-set-times',{times:[]},403);
  const old = await get(A,'p1-1');
  const revised = await act(B,'referee','cup-adjust-time',{...changed,version:plan.version});
  assert.equal(current(revised).code,'M1');
  assert.deepEqual(revised.refereeRooms.map(r => r.code),['M3','M1']);
  assert.equal(revised.refereeRooms[1].mine,true);
  const player = await get(A+'?since='+old.version,'p1-1');
  assert.equal(player.cup.teamMatches[2].scheduledAt,changed.scheduledAt);
  await req('events/'+A+'/actions','host',{type:'cup-set-times',times,version:old.version},409);
  const m = current(await get(A));
  const team = state.cup.teams.find(t => t.id === m.teams[0]);
  await act(A, team.captainId,'cup-submit-order',{teamMatchId:m.id,teamId:team.id,playerIds:team.playerIds});
  const cleared = await act(A,'host','cup-set-times',{times:[]});
  assert.equal(current(cleared).id,m.id);
  assert.ok(cleared.cup.teamMatches.every(m => !m.scheduledAt));
  await act(B,'referee','cup-set-times',{times},403);
  await act(A,'host','cup-set-times',{times});
  const result = await act(B,'referee','cup-record-result',{ teamMatchId:times[0].teamMatchId,scores:[1,0] });
  assert.equal(result.cup.teamMatches[0].status,'complete');
  assert.ok(result.cup.teamMatches[0].completedAt < times[0].scheduledAt);
  assert.equal(current(await get(A)).id,m.id);
});

test('个人对局并行和改时保留准备中的小局，未准备对阵不留下重复记录', async t => {
  const { state, A, act, get, current } = await start(t, { entrantType:'solo', referees:['referee'] });
  const times = timetable(state);
  const who = state.currentMatch.players[0];
  await act(A, who, 'ready');
  times[2].scheduledAt = future - 3600000;
  const changed = await act(A, 'host','cup-set-times',{times});
  assert.equal(changed.round.id,state.round.id);
  assert.deepEqual(changed.round.ready,[who]);
  assert.equal(changed.matches.length,2);
  assert.equal(current(await get(A+'-B')).code,'M3');
  assert.equal(new Set(changed.matches.map(m=>m.index)).size,2);
  const other = await get(A+'-B');
  await act(A, 'referee', 'cup-adjust-time', { ...times[3], scheduledAt: future + 1000 });
  assert.equal((await get(A+'-B')).round.id,other.round.id);
  await act(A, other.currentMatch.players[0], 'ready', {version:other.version});
});
