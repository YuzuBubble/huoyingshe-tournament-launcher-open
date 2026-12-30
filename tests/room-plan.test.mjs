import test from 'node:test';
import assert from 'node:assert/strict';
import { setupRooms } from './parallel-fixture.mjs';

const times = ['19T14:00', '19T16:00', '19T17:45', '20T14:00', '20T16:00'];
const pairs = [['M1', 'M10'], ['M9', 'M11'], ['M12'], ['M13', 'M14'], ['M15', 'M16']];
function schedule() {
  return { seeds: [1,2,3,4,5,6,7,8,9], thirdPlace: true,
    slots: pairs.map(([A, B], i) => ({ A, B, scheduledAt: Date.parse('2026-12-' + times[i] + ':00+08:00') })) };
}
async function fixture(t, plan) {
  const f = await setupRooms();
  t.after(f.close);
  f.db.prepare("UPDATE events SET body = json_set(body, '$.roomPlan', json(?)) WHERE id=?").run(JSON.stringify(plan), f.A);
  return f;
}

for (const first of ['A', 'B']) test('预排九队双场，' + first + ' 先结束，各时段按表衔接且不定时开赛', async t => {
  const { A, B, req, act, current, get, tick, db } = await fixture(t, schedule());
  const lobby = await get(A);
  assert.equal(lobby.event.status, 'lobby');
  assert.equal(lobby.cup.locked, false);
  assert.deepEqual(lobby.cup.teamMatches, []);
  assert.equal((await req('events')).events.length, 1);
  const info = (await req('parallel')).events[0];
  assert.deepEqual(info.slots.map(s => s.time), ['12/19 14:00','12/19 16:00','12/19 17:45','12/20 14:00','12/20 16:00']);
  assert.equal(info.b.match, null);
  const locked = await act(A, 'host', 'start-event');
  assert.equal(current(locked).code, 'M1');
  assert.equal(locked.cup.teamMatches.filter(m => m.status === 'bye').length, 7);
  assert.equal(locked.cup.teamMatches.filter(m => m.scheduledAt).length, 9);
  assert.deepEqual((await req('events')).events.map(e => e.id), [A, B]);
  assert.match((await get(A, 'p2-3')).event.name, /本队 A 场 M9 · 预计 12\/19 16:00/);
  assert.match((await get(A, 'p3-2')).event.name, /B 场 M10 · 预计 12\/19 14:00/);
  assert.match((await get(A, 'p7-4')).event.name, /本队 A 场 M12 · 预计 12\/19 17:45/);
  assert.equal((await get(A, 'p3-2')).event.id, A);
  const state = (await req('parallel')).events[0];
  assert.equal(state.b.canWithdraw, false);
  await req('events/' + A + '/parallel', 'host', { operation: 'withdraw', teamMatchId: state.b.match.id, version: state.version }, 409);
  for (const [i, slot] of pairs.entries()) {
    tick(2 * 3600_000);
    const a = await get(A);
    const b = await get(B);
    assert.deepEqual([current(a)?.code, current(b)?.code], [slot[0], slot[1]]);
    assert.equal(a.round, null);
    assert.equal(b.round, null);
    const ids = slot.length === 1 ? [A] : first === 'A' ? [A, B] : [B, A];
    for (const [index, id] of ids.entries()) {
      const match = current(await get(id));
      assert.equal(match.room, id === A ? 'A' : 'B');
      assert.equal(match.scheduledAt, schedule().slots[i].scheduledAt);
      assert.equal(match.bestOf, match.code === 'M16' ? 3 : 1);
      assert.equal(match.status, 'lineups');
      assert.ok(match.teams.every(Boolean));
      await act(id, 'referee', 'cup-record-result', { teamMatchId: match.id, expectedTeamIds: match.teams, scores: [4, 0] });
      if (!index && ids.length === 2) {
        assert.equal((await get(id)).cup.currentTeamMatchId, null);
        assert.equal(current(await get(ids[1])).code, slot[ids[1] === A ? 0 : 1]);
      }
    }
  }
  const result = await get(A);
  assert.equal(result.event.status, 'finished');
  const seed = id => result.cup.teams.find(team => team.id === id).seed;
  assert.deepEqual([result.cup.championTeamId, result.cup.runnerUpTeamId, result.cup.thirdPlaceTeamId].map(seed), [1,5,3]);
  const stored = JSON.parse(db.prepare('SELECT body FROM events').get().body);
  assert.equal(stored.parallel.inB, false);
  assert.equal(stored.parallel.other.currentTeamMatchId, null);
  assert.equal(stored.commands.length + stored.parallel.other.commands.length, 0);
});

test('签位与预排不匹配时不套用双场计划，也不改队伍', async t => {
  const plan = schedule();
  plan.seeds.pop();
  const { A, act, get, req } = await fixture(t, plan);
  const original = await get(A);
  const locked = await act(A, 'host', 'start-event');
  assert.deepEqual(locked.cup.teams, original.cup.teams);
  assert.equal(locked.cup.teamMatches.some(m => m.scheduledAt), false);
  assert.equal((await req('events?combined=1')).events.length, 1);
  assert.deepEqual(locked.refereeRooms.map(r => r.code), ['M1', 'M10']);
});
