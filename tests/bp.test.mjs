import test from 'node:test';
import assert from 'node:assert/strict';
import { createEvent, applyAction, advanceTime, snapshot, pollController, acknowledge } from '../server/domain.mjs';
import { bpSnapshot, canonicalNinja, fixedCupRules } from '../server/bp.mjs';
import { createApp } from '../server/app.mjs';
import { PUBLIC_BANS } from '../shared/bp-rules.mjs';
import officialPool from '../shared/bp-default-pool.json' with { type: 'json' };
import loadoutCatalog from '../shared/loadout-catalog.json' with { type: 'json' };
const validLoadout = () => ({ scrollIds: loadoutCatalog.scrolls.slice(0, 3).map(entry => entry.id), summonIds: loadoutCatalog.summons.slice(0, 3).map(entry => entry.id) });
const owner = { id: 'owner', displayName: '裁判' };
const players = ['a1', 'a2', 'b1', 'b2'].map((id) => ({ id, displayName: id }));
const names = [...PUBLIC_BANS, ...Array.from({ length: 60 }, (_, i) => `测试忍者${i}[形态]`)];
const tournament = { entrantType: 'team', schedule: 'double', matchMode: 'naruto', rosterSize: 2, lineupSize: 2, regularBestOf: 1, finalBestOf: 3 };
function legacyCup(input, now) {
  const event = createEvent({ ...input, format: 'tournament', tournament }, owner, now);
  delete event.tournament;
  return Object.assign(event, { format: 'muye_cup', cupRules: fixedCupRules() });
}
function fixture({ legacy = false, bestOf = 1 } = {}) {
  let now = 1800000000000;
  const input = { name: '轮流BP', countdownSeconds: 0 };
  const event = legacy ? legacyCup(input, now) : createEvent({ ...input, format: 'tournament', tournament: {
    ...tournament, regularBestOf: bestOf, finalBestOf: Math.max(bestOf, tournament.finalBestOf),
  } }, owner, now);
  for (const p of players) { event.players.push({ id: p.id, name: p.displayName }); event.members[p.id] = 'player'; }
  const act = (user, type, input = {}) => { const message = applyAction(event, user, { type, version: event.revision, roundId: event.round?.id, ...input }, now, 55000); event.revision++; return message; };
  const fail = (user, type, input = {}, code = null) => assert.throws(() => act(user, type, input), code ? (error) => error.code === code : undefined);
  act(owner, 'bp-configure-pool', { names });
  if (!legacy) act(owner, 'bp-configure-public-bans', { names: PUBLIC_BANS });
  act(owner, 'bp-confirm-pool');
  for (let side = 0; side < 2; side++) act(owner, 'cup-save-team', { name: `队${side}`, playerIds: players.slice(side * 2, side * 2 + 2).map((p) => p.id), captainId: players[side * 2 + 1].id, seed: side + 1 });
  const snap = (user = owner) => bpSnapshot(event, user).bp;
  function start() {
    act(owner, 'start-event');
    const tm = event.cup.teamMatches.find((entry) => entry.id === event.cup.currentTeamMatchId);
    for (const team of event.cup.teams) act(owner, 'cup-submit-order', { teamMatchId: tm.id, teamId: team.id, playerIds: team.playerIds, reason: '双方队长确认' });
  }
  const combatants = () => event.matches.find((m) => m.id === event.currentMatchId).players.map((id) => players.find((p) => p.id === id));
  const ready = () => combatants().forEach((p) => act(p, 'ready'));
  const select = () => { const bp = snap(); const entry = event.bpConfig.pool.find((entry) => !bp.unavailable[entry.id]); act(combatants()[bp.side], 'bp-select', { ninjaId: entry.id }); return entry.id; };
  function complete() {
    while (['banning', 'picking'].includes(snap().status)) select();
    for (const p of combatants()) act(p, 'bp-submit-loadout', validLoadout());
  }
  const tick = (ms) => { now += ms; const messages = advanceTime(event, now); if (messages.length) event.revision++; return messages; };
  return { event, act, fail, start, ready, select, complete, snap, combatants, tick, now: () => now };
}

test('历史木叶杯固定四公ban；池需核对，别名及括号空格不能绕过公ban', () => {
  const event = legacyCup({ name: '固定四禁' }, 1800000000000);
  assert.deepEqual(event.cupRules.publicBans, PUBLIC_BANS);
  assert.equal(event.cupRules.phase, 'locked');
  assert.equal(event.bpConfig.confirmedAt, null);
  const f = fixture({ legacy: true });
  f.fail(owner, 'rules-lock-manual', { names: ['甲', '乙', '丙', '丁'], reason: '不能覆写' }, 'LEGACY_BP_DISABLED');
  const officialBan = officialPool.find((entry) => entry.name === PUBLIC_BANS[0]);
  assert.ok(officialBan.aliases.length);
  f.act(owner, 'bp-configure-pool', { names: [officialBan.aliases[0], ...names.slice(4)] });
  assert.equal(f.event.bpConfig.pool[0].id, officialBan.id);
  assert.equal(f.event.bpConfig.pool[0].name, officialBan.name);
  assert.equal(bpSnapshot(f.event, owner).bpConfig.availableCount, 60);
  f.act(owner, 'bp-configure-pool', { names: ['千手柱间【侠隐江湖】', ...names.slice(4)] });
  assert.equal(bpSnapshot(f.event, owner).bpConfig.availableCount, 60);
  f.act(owner, 'bp-confirm-pool'); f.start(); f.ready();
  const forbidden = f.event.bpConfig.pool.find((p) => canonicalNinja(p.name) === canonicalNinja(PUBLIC_BANS[0]));
  f.fail(f.combatants()[0], 'bp-select', { ninjaId: forbidden.id }, 'BP_UNAVAILABLE');
  f.fail(owner, 'bp-select', { ninjaId: f.event.bpConfig.pool.at(-1).id }, 'FORBIDDEN');
  f.fail(players[1], 'bp-select', { ninjaId: f.event.bpConfig.pool.at(-1).id }, 'FORBIDDEN');
});

test('轮流顺序、同步骤共用60秒、提前完成推进且对手不能重复选', () => {
  const f = fixture(); f.start(); f.ready();
  assert.equal(f.snap().side, 0); assert.equal(f.snap().deadlineAt, f.now() + 60000);
  f.fail(f.combatants()[1], 'bp-select', { ninjaId: f.event.bpConfig.pool.at(-1).id }, 'BP_NOT_YOUR_TURN');
  f.tick(10000); f.select();
  assert.equal(f.snap().side, 1); const deadline = f.snap().deadlineAt;
  f.tick(59000); f.select();
  assert.equal(f.snap().deadlineAt, deadline); assert.equal(f.snap().remainingInStep, 1);
  f.tick(1000);
  assert.equal(f.snap().side, 0); assert.equal(f.snap().history.at(-1).skipped, 1);
  f.select();
  assert.equal(f.snap().status, 'picking'); assert.equal(f.snap().side, 1);
  const picked = f.select();
  assert.equal(f.snap().side, 0);
  f.fail(f.combatants()[0], 'bp-select', { ninjaId: picked }, 'BP_UNAVAILABLE');
  f.complete(); assert.equal(f.snap().status, 'complete');
  assert.deepEqual(f.snap().sides.map((side) => side.picks.length), [3, 3]);
});

test('断线超时跳过剩余Ban、选人超时不代选；重读持久化不重置时间', () => {
  const f = fixture(); f.start(); f.ready();
  const restored = JSON.parse(JSON.stringify(f.event));
  const messages = advanceTime(restored, f.now() + 181000);
  assert.equal(messages.length, 3);
  assert.equal(bpSnapshot(restored, owner).bp.status, 'picking');
  assert.deepEqual(bpSnapshot(restored, owner).bp.history.map((item) => item.skipped), [1, 2, 1]);
  const deadline = restored.round.bp.deadlineAt;
  assert.deepEqual(advanceTime(restored, f.now() + 500000), []);
  assert.equal(restored.round.bp.deadlineAt, deadline);
  assert.deepEqual(restored.round.bp.sides.map((side) => side.picks), [[], []]);
});

test('暂停冻结BP倒计时；恢复保留剩余时间；禁止暂停时提交', () => {
  const f = fixture(); f.start(); f.ready(); f.tick(45000);
  f.act(owner, 'pause'); const deadline = f.snap().deadlineAt;
  f.tick(90000); assert.equal(f.snap().side, 0);
  f.fail(f.combatants()[0], 'bp-select', { ninjaId: f.event.bpConfig.pool.at(-1).id }, 'PAUSED');
  f.act(owner, 'resume'); assert.equal(f.snap().deadlineAt, deadline + 90000);
  f.tick(14999); assert.equal(f.snap().side, 0);
  f.tick(1); assert.equal(f.snap().side, 1);
});

test('秘卷通灵双提交后同时公开并允许取码，旧控制指令不能提前取码', () => {
  const f = fixture(); f.start(); f.ready();
  f.fail(owner, 'request-invite', {}, 'BP_NOT_COMPLETE');
  f.fail(owner, 'submit-invite', { text: '888:/火影忍者#【测试邀请码】', ageSeconds: 0 }, 'BP_NOT_COMPLETE');
  f.event.commands.push({ id: 'old-command', status: 'pending', type: 'capture_invite', roundId: f.event.round.id, expiresAt: f.now() + 30000 });
  assert.equal(pollController(f.event, owner.id, 'test-device-0001', f.now()), null);
  f.event.commands[0].status = 'executing'; f.event.commands[0].deviceId = 'test-device-0001';
  assert.throws(() => acknowledge(f.event, owner.id, { commandId: 'old-command', deviceId: 'test-device-0001', success: true, inviteText: '888:/火影忍者#【测试邀请码】', ageSeconds: 0 }, f.now(), 55000), (e) => e.code === 'BP_NOT_COMPLETE');
  f.event.commands = [];
  while (['banning', 'picking'].includes(f.snap().status)) f.select();
  const [first, second] = f.combatants();
  const firstLoadout = validLoadout();
  const secondLoadout = { scrollIds: [...firstLoadout.scrollIds].reverse(), summonIds: [...firstLoadout.summonIds].reverse() };
  const referee = { id: 'referee' };
  f.event.members[referee.id] = 'referee';
  f.act(first, 'bp-submit-loadout', firstLoadout);
  const persisted = JSON.parse(JSON.stringify(f.event));
  assert.deepEqual(bpSnapshot(persisted, first).bp.sides[0].scrollIds, firstLoadout.scrollIds);
  assert.deepEqual(bpSnapshot(persisted, first).bp.sides[0].summonIds, firstLoadout.summonIds);
  for (const viewer of [second, owner, referee, ...players.filter(player => player !== first && player !== second)]) {
    const state = snapshot(persisted, viewer, f.now());
    assert.equal(state.bp.status, 'loadout');
    const side = state.bp.sides[0];
    assert.equal(side.loadoutSubmitted, true);
    assert.equal(side.picks.length, 3);
    assert.equal(side.scroll, '');
    assert.equal(side.summon, '');
    assert.equal(Object.hasOwn(side, 'scrollIds'), false);
    assert.equal(Object.hasOwn(side, 'summonIds'), false);
    assert.ok(state.roundPreparation.sides.every(entry => !entry.lineup));
  }
  f.fail(owner, 'request-invite', {}, 'BP_NOT_COMPLETE');
  f.act(second, 'bp-submit-loadout', secondLoadout);
  for (const viewer of [first, second, referee]) {
    const state = snapshot(f.event, viewer, f.now());
    for (const [index, chosen] of [firstLoadout, secondLoadout].entries()) {
      assert.deepEqual(state.bp.sides[index].scrollIds, chosen.scrollIds);
      assert.deepEqual(state.bp.sides[index].summonIds, chosen.summonIds);
      assert.ok(state.roundPreparation.sides[index].lineup?.scroll);
    }
  }
  assert.equal(f.event.commands.length, 0);
  f.act(owner, 'request-invite'); assert.equal(f.event.commands.length, 1);
});

function finish(f, winnerId) {
  f.act(owner, 'confirm-seated'); f.act(owner, 'manual-start'); f.act(owner, 'end-game');
  f.act(owner, 'record-result', { winnerId }); f.act(owner, 'confirm-clear'); f.act(owner, 'advance');
}
const pickPattern = (bp) => bp.sequence.filter((step) => step.action === 'PICK').map(({ side, count }) => [side, count]);
const redFirst = [[1, 1], [0, 2], [1, 2], [0, 1]];
const blueFirst = [[0, 1], [1, 2], [0, 2], [1, 1]];
test('BO3 奇数小局红先选，偶数小局蓝先选；跨局锁定和 KOF 换对手仍按个人对决计算', () => {
  const f = fixture({ bestOf: 3 }); f.start(); f.ready();
  assert.equal(bpSnapshot(f.event, owner).bpConfig.alternatingPicks, true);
  assert.equal(f.event.round.bp.pickFirstSide, 1);
  assert.deepEqual(pickPattern(f.snap()), redFirst);
  assert.deepEqual(f.snap().sequence.filter(step => step.action === 'BAN').map(({ side, count }) => [side, count]), [[0, 1], [1, 2], [0, 1]]);
  f.complete();
  const first = f.snap(); const [blue, red] = f.combatants();
  const duelId = f.event.currentMatchId;
  finish(f, blue.id);
  assert.deepEqual(pickPattern(f.snap()), blueFirst);
  f.ready();
  assert.equal(f.event.round.bp.pickFirstSide, 0);
  assert.equal(f.snap().status, 'picking'); assert.equal(f.snap().side, 0);
  assert.deepEqual(pickPattern(f.snap()), blueFirst);
  assert.deepEqual(f.snap().persistentBans, first.persistentBans);
  for (const id of first.sides.flatMap((side) => side.picks)) assert.equal(f.snap().unavailable[id], '本场此前小局已使用');
  f.fail(red, 'bp-select', { ninjaId: f.event.bpConfig.pool.at(-1).id }, 'BP_NOT_YOUR_TURN');
  f.complete();
  assert.deepEqual(f.snap().history.map((step) => step.side), [0, 1, 1, 0, 0, 1]);
  finish(f, red.id); f.ready();
  assert.equal(f.event.round.number, 3); assert.equal(f.event.round.bp.pickFirstSide, 1);
  assert.equal(f.snap().side, 1); assert.deepEqual(pickPattern(f.snap()), redFirst);
  assert.equal(f.snap().usedNinjaIds.length, 12);
  f.complete(); finish(f, blue.id); f.ready();
  assert.notEqual(f.event.currentMatchId, duelId);
  assert.equal(f.event.round.number, 1); assert.equal(f.event.round.bp.pickFirstSide, 1);
  assert.equal(f.snap().status, 'banning'); assert.deepEqual(pickPattern(f.snap()), redFirst);
  assert.deepEqual(f.snap().usedNinjaIds, []); assert.deepEqual(f.snap().persistentBans, []);
});

test('缺少先选字段的已开始偶数小局沿用红方先选，历史游标仍指向原回合', () => {
  const f = fixture({ bestOf: 3 }); f.start(); f.ready(); f.complete();
  finish(f, f.combatants()[0].id); f.ready();
  f.event.round.bp.pickFirstSide = 1;
  f.select(); f.select();
  const before = f.snap();
  const persisted = JSON.parse(JSON.stringify(f.event));
  delete persisted.round.bp.pickFirstSide;
  assert.deepEqual(bpSnapshot(persisted, owner).bp, before);
  f.event.round.bp = persisted.round.bp;
  assert.equal(f.snap().side, 0); assert.equal(f.snap().remainingInStep, 1);
  assert.deepEqual(pickPattern(f.snap()), redFirst);
  f.select();
  assert.deepEqual(f.snap().history.map((step) => step.side), [1, 0, 0]);
  assert.equal(f.snap().side, 1);
});

test('选择目录校验数量、重复、伪造ID和旧字符串；双方可同选且拒绝不产生部分写入', () => {
  const f = fixture(); f.start(); f.ready();
  while (['banning', 'picking'].includes(f.snap().status)) f.select();
  const [first, second] = f.combatants();
  const untouched = structuredClone(f.snap().sides[0]);
  f.fail(first, 'bp-submit-loadout', { scroll: '任意文字', summon: '任意文字' }, 'INVALID_INPUT');
  f.fail(first, 'bp-submit-loadout', { ...validLoadout(), scrollIds: validLoadout().scrollIds.slice(0, 2) }, 'INVALID_INPUT');
  f.fail(first, 'bp-submit-loadout', { ...validLoadout(), scrollIds: [validLoadout().scrollIds[0], validLoadout().scrollIds[0], validLoadout().scrollIds[2]] }, 'INVALID_INPUT');
  f.fail(first, 'bp-submit-loadout', { ...validLoadout(), summonIds: ['invented', ...validLoadout().summonIds.slice(1)] }, 'INVALID_INPUT');
  assert.deepEqual(f.snap().sides[0], untouched);
  const selected = { scrollIds: validLoadout().scrollIds.reverse(), summonIds: validLoadout().summonIds.reverse() };
  f.act(first, 'bp-submit-loadout', selected);
  f.act(second, 'bp-submit-loadout', selected);
  const done = f.snap();
  assert.equal(done.status, 'complete');
  for (const side of done.sides) {
    assert.deepEqual(side.scrollIds, selected.scrollIds); assert.deepEqual(side.summonIds, selected.summonIds);
    assert.equal(side.scroll, loadoutCatalog.scrolls.slice(0, 3).reverse().map(entry => entry.name).join(' → '));
  }
  f.fail(first, 'bp-submit-loadout', validLoadout());
});

test('本届BO3目录容量22，旧BO7杯赛仍要求46，不降低历史赛事校验', () => {
  const f = fixture({ legacy: true });
  assert.equal(bpSnapshot(f.event, owner).bpConfig.minimumPoolSize, 22);
  f.act(owner, 'bp-configure-pool', { names: names.slice(0, 26) }); f.act(owner, 'bp-confirm-pool');
  delete f.event.cup.regularBestOf; delete f.event.cup.finalBestOf;
  assert.equal(bpSnapshot(f.event, owner).bpConfig.minimumPoolSize, 46);
  f.fail(owner, 'bp-confirm-pool', {}, 'BP_POOL_TOO_SMALL');
});

test('BO7七小局保留跨局锁定且容量足够，不提前重置', () => {
  const f = fixture({ bestOf: 7 }); f.start();
  const match = f.event.matches.find((m) => m.id === f.event.currentMatchId);
  for (let game = 0; game < 7; game++) {
    f.ready();
    assert.equal(f.snap().usedNinjaIds.length, game * 6);
    assert.equal(f.snap().status, game ? 'picking' : 'banning');
    f.complete();
    if (game < 6) finish(f, f.combatants()[game % 2].id);
  }
  assert.deepEqual(match.scores, [3, 3]); assert.equal(f.snap().usedNinjaIds.length, 36);
});

test('偶数小局技术重赛沿用蓝先选序列和原阵容，不重复消耗已用忍者', () => {
  const f = fixture({ bestOf: 3 }); f.start(); f.ready(); f.complete();
  finish(f, f.combatants()[0].id); f.ready(); f.complete();
  const before = f.snap();
  f.act(owner, 'confirm-seated'); f.act(owner, 'manual-start'); f.act(owner, 'end-game');
  f.act(owner, 'cup-replay', { kind: 'server', reason: '服务中断经裁判核实', clearConfirmed: true });
  f.ready(); assert.equal(f.snap().status, 'complete'); assert.equal(f.snap().replayed, true);
  assert.equal(f.event.round.number, 2); assert.equal(f.event.round.bp.pickFirstSide, 0);
  assert.deepEqual(pickPattern(f.snap()), blueFirst);
  assert.deepEqual(f.snap().sides, before.sides); assert.deepEqual(f.snap().history, before.history);
  assert.deepEqual(f.snap().usedNinjaIds, before.usedNinjaIds); assert.equal(f.snap().usedNinjaIds.length, 6);
});

test('BP 事故可在开赛前重新禁选，也可在暂录后撤分并沿用本小局选择', () => {
  const f = fixture({ bestOf: 3 }); f.start(); f.ready();
  const match = f.event.matches.find(entry => entry.id === f.event.currentMatchId);
  const initial = f.event.round.id;
  const banned = f.select();
  const reason = '双方与裁判核实本小局使用了错误的 BP 流程';
  const replay = { kind: 'bp', reason, clearConfirmed: true };
  f.fail(owner, 'cup-replay', { ...replay, bpMode: 'keep' });
  f.act(owner, 'cup-replay', { ...replay, bpMode: 'redraft' });
  assert.notEqual(f.event.round.id, initial);
  assert.equal(f.event.round.replayOf, initial);
  assert.equal(match.games[0].result, 'bp'); assert.equal(match.games[0].bp, undefined);
  assert.equal(f.snap().unavailable[banned], undefined);
  f.ready(); assert.equal(f.snap().status, 'banning');
  f.complete(); finish(f, f.combatants()[0].id);

  f.ready(); f.complete();
  const draft = f.snap();
  f.act(owner, 'confirm-seated'); f.act(owner, 'manual-start');
  f.fail(owner, 'cup-replay', { ...replay, bpMode: 'keep' });
  f.act(owner, 'end-game'); f.act(owner, 'record-result', { winnerId: f.combatants()[1].id });
  assert.deepEqual(match.scores, [1, 1]);
  f.act(owner, 'cup-replay', { ...replay, bpMode: 'keep' });
  assert.deepEqual(match.scores, [1, 0]);
  assert.equal(match.games.at(-1).voidedWinnerId, f.combatants()[1].id);
  assert.equal(f.event.round.number, 2); assert.equal(f.event.round.resultRecorded, false);
  f.ready();
  assert.deepEqual(f.snap().sides, draft.sides); assert.deepEqual(f.snap().usedNinjaIds, draft.usedNinjaIds);
  const teamMatch = f.event.cup.teamMatches.find(entry => entry.id === f.event.cup.currentTeamMatchId);
  f.act(owner, 'cup-move-external', { teamMatchId: teamMatch.id, expectedTeamIds: teamMatch.teams, source: '备用房间', reason, clearConfirmed: true });
  assert.equal(match.games.at(-1).result, 'external');
  assert.deepEqual(match.games.at(-1).bp.sides.map(side => side.picks), draft.sides.map(side => side.picks));
  assert.deepEqual(match.scores, [1, 0]);
});

test('快照不重复发送原始头像/别名，旧赛事继续旧流程', () => {
  const f = fixture({ legacy: true });
  const state = snapshot(f.event, owner, f.now());
  assert.ok(state.bpConfig.pool.every((entry) => !('aliases' in entry) && !('avatar' in entry)));
  delete f.event.bpConfig;
  assert.deepEqual(bpSnapshot(f.event, owner), {});
});


test('HTTP计时权威持久化、旧版本与并发选择不重放，房主check在BP前拒绝', async (t) => {
  let now = 1800000000000;
  const service = createApp({ dbPath: ':memory:', clock: () => now, staticDir: '__not_present__', publicRegistrationCode: '' });
  const server = service.app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => { await new Promise((resolve) => server.close(resolve)); service.close(); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const request = async (path, account, body) => {
    const res = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...(account ? { Authorization: `Bearer ${account.token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { code: res.status, body: await res.json() };
  };
  const accounts = [];
  for (const username of ['bp-owner', 'bp-a', 'bp-b']) {
    const res = await request('/auth/register', null, { username, password: 'password2026', displayName: username });
    assert.equal(res.code, 201); accounts.push(res.body);
  }
  const [owner, blue, red] = accounts;
  let res = await request('/events', owner, { name: 'HTTP时间测试', format: 'tournament', countdownSeconds: 0,
    tournament: { ...tournament, rosterSize: 1, lineupSize: 1 } });
  assert.equal(res.code, 201); let state = res.body; const path = `/events/${state.event.id}`;
  const get = async (user = owner) => { const value = await request(path, user); assert.equal(value.code, 200); return value.body; };
  const action = async (user, type, data = {}) => {
    state = await get(user);
    const value = await request(path + '/actions', user, { type, version: state.version, roundId: state.round?.id, ...data });
    assert.equal(value.code, 200, JSON.stringify(value.body)); state = value.body; return state;
  };
  for (const user of [blue, red]) assert.equal((await request('/events/join', user, { code: state.event.joinCode })).code, 200);
  await action(owner, 'bp-confirm-pool');
  for (const [i, user] of [blue, red].entries()) await action(owner, 'cup-save-team', { name: `team${i}`, captainId: user.user.id, playerIds: [user.user.id], seed: i + 1 });
  await action(owner, 'start-event');
  for (const team of state.cup.teams) await action(owner, 'cup-submit-order', { teamMatchId: state.cup.currentTeamMatchId, teamId: team.id, playerIds: team.playerIds, reason: '队长确认代录' });
  await action(blue, 'ready'); await action(red, 'ready');
  const stale = state;
  const raw = JSON.parse(service.db.prepare('SELECT body FROM events WHERE id=?').get(state.event.id).body);
  raw.commands.push({ id: 'injected-old', type: 'capture_invite', status: 'executing', deviceId: 'bp-phone-0001', expiresAt: now + 120000, roundId: state.round.id });
  raw.controller = { deviceId: 'bp-phone-0001', lastSeen: now };
  service.db.prepare('UPDATE events SET body=? WHERE id=?').run(JSON.stringify(raw), state.event.id);
  const check = await request(path + '/controller/check', owner, { deviceId: 'bp-phone-0001', commandId: 'injected-old' });
  assert.equal(check.code, 200); assert.equal(check.body.allowed, false);
  now += 60000;
  const timed = await request(path + `?since=${stale.version}`, blue);
  assert.equal(timed.code, 200); assert.equal(timed.body.unchanged, undefined); assert.ok(timed.body.version > stale.version);
  assert.equal(timed.body.bp.side, 1); assert.equal(timed.body.bp.history[0].skipped, 1);
  const persisted = JSON.parse(service.db.prepare('SELECT body FROM events WHERE id=?').get(state.event.id).body);
  assert.equal(persisted.round.bp.cursor, 1);
  const chosen = timed.body.bpConfig.pool.find((entry) => !timed.body.bp.unavailable[entry.id]).id;
  res = await request(path + '/actions', blue, { type: 'bp-select', version: stale.version, roundId: stale.round.id, ninjaId: chosen });
  assert.equal(res.code, 409); assert.equal(res.body.error.code, 'STALE_VERSION');
  const command = { type: 'bp-select', version: timed.body.version, roundId: stale.round.id, ninjaId: chosen };
  const raced = await Promise.all([request(path + '/actions', red, command), request(path + '/actions', red, command)]);
  assert.deepEqual(raced.map((r) => r.code).sort(), [200, 409]);
  state = await get(); assert.equal(state.bp.sides[1].bans.length, 1); assert.equal(state.bp.remainingInStep, 1);
  assert.equal(state.bp.deadlineAt, now + 60000);
});
