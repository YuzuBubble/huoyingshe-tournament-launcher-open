import test from 'node:test';
import assert from 'node:assert/strict';
import { setupRooms } from './parallel-fixture.mjs';

async function prepare(t) {
  const f = await setupRooms({ bpEnabled: false });
  t.after(f.close);
  await f.act(f.A, 'host', 'start-event');
  const seat = (r, user, operation = 'claim', status = 200) => f.req('events/' + r.eventId + '/referee-room', user,
    { operation, teamMatchId: r.teamMatchId, claimId: r.claimId }, status);
  return { ...f, seat };
}

test('同一赛事两位裁判并行认领，当前小局、设备和选手入口保持原样', async t => {
  const { A, B, get, req, seat, act, lineups, db } = await prepare(t);
  await lineups(A); await lineups(B);
  for (const user of ['p1-1','p3-1']) await act(A, user, 'ready');
  const before = JSON.parse(db.prepare('SELECT body FROM events').get().body);
  const [a,b] = (await get(A)).refereeRooms;
  assert.equal(a.code, 'M1'); assert.equal(b.code, 'M10');
  await seat(a, 'p1-1', 'claim', 403);
  const [x,y] = await Promise.all([seat(a, 'referee'), seat(b, 'host')]);
  assert.equal(x.event.id, A); assert.equal(y.event.id, B);
  assert.equal(x.refereeRooms[0].mine, true); assert.equal(y.refereeRooms[1].mine, true);
  const after = JSON.parse(db.prepare('SELECT body FROM events').get().body);
  for (const field of ['cup','players','matches','round','controller','commands']) assert.deepEqual(after[field], before[field]);
  assert.deepEqual(after.parallel.other, before.parallel.other);
  assert.equal((await get(A,'p3-1')).refereeRooms, undefined);
  assert.deepEqual((await req('events?combined=1','host')).events.map(e=>e.id), [B]);
  assert.deepEqual((await req('events?combined=1','referee')).events.map(e=>e.id), [A]);
  assert.deepEqual((await req('events','host')).events.map(e=>e.id), [A,B]);
  await act(A, 'p9-1', 'ready'); await act(A, 'p4-1', 'ready');
  assert.equal((await act(A, 'host', 'confirm-seated', {}, 409)).error.code, 'REFEREE_TAKEN');
  assert.equal((await act(B, 'referee', 'confirm-seated', {}, 409)).error.code, 'REFEREE_TAKEN');
  await act(A, 'referee', 'confirm-seated'); await act(B, 'host', 'confirm-seated');
  assert.equal((await get(A)).round.status, 'seated'); assert.equal((await get(B)).round.status, 'seated');
});

test('抢同一裁判席仅一人成功，同人不能兼领，旧释放不能撤销重新认领', async t => {
  const { A, get, seat } = await prepare(t);
  const [a,b] = (await get(A)).refereeRooms;
  const results = await Promise.allSettled([seat(a, 'referee'), seat(a, 'host')]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  const locked = (await get(A)).refereeRooms[0];
  const who = locked.mine ? 'host' : 'referee';
  if (locked.mine) await seat(locked, 'referee', 'release', 403);
  assert.equal((await seat(b, who, 'claim', 409)).error.code, 'REFEREE_BUSY');
  await seat(locked, 'host', 'release');
  await seat(a, 'referee');
  assert.equal((await seat(locked, 'host', 'release', 409)).error.code, 'STALE_REFEREE');
  assert.equal((await get(A)).refereeRooms[0].refereeName, 'referee');
});

test('旧端成功执裁自动认领，失败操作不占席，换人续任，整场结算释放', async t => {
  const { A, B, get, act, lineups, seat, current } = await prepare(t);
  const [a,b] = (await get(A)).refereeRooms;
  await lineups(A); await lineups(B);
  await act(A, 'host', 'confirm-seated', {}, 409);
  assert.ok((await get(A)).refereeRooms.every(r => r.canClaim));
  for (const user of ['p1-1','p9-1','p3-1','p4-1']) await act(A,user,'ready');
  await act(A,'referee','confirm-seated');
  await act(B,'host','confirm-seated');
  await act(A,'referee','manual-start'); await act(A,'referee','end-game');
  await act(A,'referee','record-result',{ winnerId:'p1-1' }); await act(A,'referee','confirm-clear');
  const next = await act(A,'referee','advance');
  assert.equal(next.refereeRooms[0].mine, true);
  assert.equal(next.currentMatch.duelNumber, 2);
  const m = current(next);
  await act(A,'referee','cup-forfeit-team',{loserTeamId:m.teams[1], clearConfirmed:true,reason:'演练结束'});
  for (const teamId of m.teams) {
    const team = next.cup.teams.find(item=>item.id===teamId);
    await act(A,team.captainId,'cup-confirm-result',{teamId,teamMatchId:m.id});
  }
  const rooms = (await get(A,'referee')).refereeRooms;
  assert.ok(rooms[0].canClaim && rooms[0].teamMatchId !== a.teamMatchId);
  assert.equal(rooms[1].teamMatchId,b.teamMatchId);
  assert.equal(rooms[1].refereeName,'host');
  await seat(a,'referee','claim',409);
});
