import test from 'node:test';
import assert from 'node:assert/strict';
import { initCupRules, applyCupRules, canStartCupRound, cupRulesSnapshot } from '../server/cup-rules.mjs';

const owner = { id: 'owner', displayName: '举办方' };
const referee = { id: 'referee', displayName: '裁判' };
const p = (id) => ({ id, displayName: id });
function fixture() {
  let now = 1800000000000;
  const event = { format: 'muye_cup', status: 'lobby', paused: false, ownerId: owner.id,
    members: { owner: 'owner', referee: 'referee', a1: 'player', a2: 'player', b1: 'player', b2: 'player', c1: 'player' },
    players: ['a1', 'a2', 'b1', 'b2', 'c1'].map((id) => ({ id, name: id })),
    matches: [], currentMatchId: null, round: null, cupRules: initCupRules(),
    cup: { teams: [{ id: 'a', name: '甲队', captainId: 'a2', playerIds: ['a1', 'a2'] }, { id: 'b', name: '乙队', captainId: 'b2', playerIds: ['b1', 'b2'] }] } };
  const act = (user, type, input = {}) => applyCupRules(event, user, { type, ...input }, now);
  const snap = (user) => cupRulesSnapshot(event, user, now);
  const fail = (user, type, input = {}, status = 409) => assert.throws(() => act(user, type, input), (error) => error.status === status);
  function start() {
    event.status = 'active'; event.currentMatchId = 'duel';
    event.matches = [{ id: 'duel', players: ['a1', 'b1'], teamIds: ['a', 'b'] }];
    event.round = { id: 'round', status: 'waiting_ready', startedAt: null, seatedConfirmed: false };
  }
  return { event, act, snap, fail, start, tick: (ms) => { now += ms; } };
}
function lockedFixture() {
  const f = fixture();
  f.act(owner, 'rules-lock-manual', { names: ['公禁1', '公禁2', '公禁3', '公禁4'], reason: '线下投票前四名已核对，记录编号001' });
  f.act(referee, 'rules-technical-bans', { names: ['技术禁1'], reason: '本届已公告的异常忍者' });
  f.start(); return f;
}
const lineup = (teamId, extra = {}) => ({ teamId, ninjas: ['允许1', '允许2', '允许3'], scroll: '秘卷一、秘卷二', summon: '通灵一、通灵二', ...extra });
function bans(f) {
  f.act(p('a1'), 'rules-submit-bans', { teamId: 'a', names: ['单禁A1', '单禁A2'] });
  f.act(p('b2'), 'rules-submit-bans', { teamId: 'b', names: ['单禁B1', '单禁B2'] });
  f.act(referee, 'rules-confirm-bans');
}

test('公共提名、投票截止与改单覆盖；第四名并列须有裁判依据', () => {
  const f = fixture();
  f.fail(p('a1'), 'rules-open-nominations', { minutes: 1 }, 403);
  f.act(owner, 'rules-open-nominations', { minutes: 1 });
  f.fail(referee, 'rules-nominate', { name: '非选手提名' }, 403);
  for (let n = 0; n < 6; n++) f.act(p('a1'), 'rules-nominate', { name: `忍者${n}【形态】` });
  f.fail(p('a2'), 'rules-nominate', { name: '忍者0【形态】' });
  f.tick(60000);
  f.fail(p('a1'), 'rules-nominate', { name: '超时忍者' });
  const ids = f.event.cupRules.candidates.map((candidate) => candidate.id);
  f.act(referee, 'rules-edit-candidate', { candidateId: ids[5], name: '校正完整名称【形态】', reason: '核对官方客户端形态' });
  f.act(referee, 'rules-open-vote', { minutes: 1 });
  f.fail(referee, 'rules-edit-candidate', { candidateId: ids[5], name: '更改', reason: '投票后不允许' });
  f.fail(p('a1'), 'rules-vote', { candidateIds: [ids[0], ids[0]] }, 400);
  f.fail(p('a1'), 'rules-vote', { candidateIds: ids }, 400);
  f.act(p('a1'), 'rules-vote', { candidateIds: [ids[5]] });
  f.act(p('a1'), 'rules-vote', { candidateIds: ids.slice(0, 4) });
  f.act(p('b1'), 'rules-vote', { candidateIds: [ids[0], ids[1], ids[2], ids[4]] });
  assert.deepEqual(f.snap(p('a1')).cupRules.myVote, ids.slice(0, 4));
  assert.deepEqual(f.snap(p('c1')).cupRules.myVote, []);
  assert.equal(f.snap(referee).cupRules.candidates[0].votes, undefined);
  f.tick(60000);
  f.fail(p('a1'), 'rules-vote', { candidateIds: [] });
  assert.equal(f.snap(referee).cupRules.candidates[5].votes, 0);
  assert.equal(f.snap(referee).cupRules.ballotCount, 2);
  f.fail(referee, 'rules-lock-public', { candidateIds: [ids[0], ids[1], ids[2], ids[5]], reason: '不能越过高票者' });
  f.fail(referee, 'rules-lock-public', { candidateIds: ids.slice(0, 4) }, 400);
  f.act(referee, 'rules-lock-public', { candidateIds: ids.slice(0, 4), reason: '并列候选经队长公开抽签确定，录像索引001' });
  assert.equal(f.event.cupRules.lockRecord.tied, true);
  assert.equal(f.event.cupRules.phase, 'locked');
  assert.equal(f.event.cupRules.publicBans.length, 4);
  f.fail(owner, 'rules-lock-manual', { names: ['甲', '乙', '丙', '丁'], reason: '不能覆写已经锁定的四禁' });
});

test('线下记录必须有四个不同名称和说明；技术禁用独立', () => {
  const f = fixture();
  f.fail(p('a1'), 'rules-lock-manual', { names: ['甲', '乙', '丙', '丁'], reason: '无权直接锁定' }, 403);
  f.fail(referee, 'rules-lock-manual', { names: ['甲', '乙', '丙', '甲'], reason: '重复不能锁定' }, 400);
  f.fail(referee, 'rules-lock-manual', { names: ['甲', '乙', '丙', '丁'] }, 400);
  f.act(referee, 'rules-lock-manual', { names: ['甲', '乙', '丙', '丁'], reason: '线下投票已核对，公示记录002' });
  f.act(referee, 'rules-technical-bans', { names: ['戊'], reason: '公告技术异常' });
  assert.deepEqual(f.snap(p('a1')).cupRules.publicBans, ['甲', '乙', '丙', '丁']);
  assert.deepEqual(f.snap(p('a1')).cupRules.technicalBans, ['戊']);
  assert.equal(f.snap(p('a1')).cupRules.lockRecord.source, 'offline_record');
  f.start(); f.fail(owner, 'rules-open-nominations', { minutes: 1 });
});

test('双方禁用及阵容分别双盲、锁定；裁判确认后才可开赛', () => {
  const f = lockedFixture();
  assert.equal(canStartCupRound(f.event), false);
  f.fail(p('b1'), 'rules-submit-bans', { teamId: 'a', names: ['A', 'B'] }, 403);
  f.fail(referee, 'rules-submit-bans', { teamId: 'a', names: ['A', 'B'] }, 400);
  f.fail(p('a1'), 'rules-submit-bans', { teamId: 'a', names: ['公禁1', 'A'] });
  const message = f.act(p('a1'), 'rules-submit-bans', { teamId: 'a', names: ['单禁A1', '单禁A2'] });
  assert.ok(!message.includes('单禁A1'));
  assert.equal(f.snap(p('b1')).roundPreparation.sides[0].bans, null);
  assert.equal(f.snap(p('c1')).roundPreparation.sides[0].bans, null);
  assert.deepEqual(f.snap(p('a2')).roundPreparation.sides[0].bans, ['单禁A1', '单禁A2']);
  f.fail(p('a1'), 'rules-submit-bans', { teamId: 'a', names: ['改A', '改B'] });
  f.fail(referee, 'rules-confirm-bans');
  f.act(referee, 'rules-submit-bans', { teamId: 'b', names: ['单禁B1', '单禁B2'], reason: '乙队队长电话确认' });
  assert.deepEqual(f.snap(p('a1')).roundPreparation.sides[1].bans, ['单禁B1', '单禁B2']);
  f.fail(p('a1'), 'rules-submit-lineup', lineup('a'));
  f.act(referee, 'rules-confirm-bans');
  for (const banned of ['公禁1', '技术禁1', '单禁A1', '单禁B2']) {
    f.fail(p('a1'), 'rules-submit-lineup', lineup('a', { ninjas: [banned, '允许2', '允许3'] }));
  }
  f.fail(p('a1'), 'rules-submit-lineup', lineup('a', { ninjas: ['允许1', '允许1', '允许3'] }), 400);
  f.fail(p('a1'), 'rules-submit-lineup', lineup('a', { summon: '' }), 400);
  f.act(p('a1'), 'rules-submit-lineup', lineup('a'));
  assert.equal(f.snap(p('b1')).roundPreparation.sides[0].lineup, null);
  assert.equal(f.snap(p('c1')).roundPreparation.sides[0].lineup, null);
  const hiddenLineup = { ninjas: ['允许1', '允许2', '允许3'], scroll: '', summon: '' };
  assert.deepEqual(f.snap(referee).roundPreparation.sides[0].lineup, hiddenLineup);
  assert.deepEqual(f.snap(p('a2')).roundPreparation.sides[0].lineup, hiddenLineup);
  const { ninjas, scroll, summon } = lineup('a');
  assert.deepEqual(f.snap(p('a1')).roundPreparation.sides[0].lineup, { ninjas, scroll, summon });
  f.fail(referee, 'rules-technical-bans', { names: ['允许1'], reason: '不能改已锁定阵容' });
  f.fail(p('a1'), 'rules-submit-lineup', lineup('a', { ninjas: ['新1', '新2', '新3'] }));
  f.fail(referee, 'rules-confirm-lineups');
  f.act(p('b2'), 'rules-submit-lineup', lineup('b'));
  assert.deepEqual(f.snap(p('c1')).roundPreparation.sides[0].lineup, { ninjas, scroll, summon });
  assert.equal(canStartCupRound(f.event), false);
  f.fail(p('a1'), 'rules-confirm-lineups', {}, 403);
  f.act(referee, 'rules-confirm-lineups');
  assert.equal(canStartCupRound(f.event), true);
  const oldPrep = structuredClone(f.event.round.preparation);
  f.event.round = { id: 'replay', startedAt: null, seatedConfirmed: false, preparation: { ...oldPrep, replayed: true } };
  assert.equal(canStartCupRound(f.event), true);
  f.fail(p('a1'), 'rules-submit-bans', { teamId: 'a', names: ['重选1', '重选2'] });
  f.fail(p('a1'), 'rules-submit-lineup', lineup('a'));
  assert.equal(f.snap(p('a1')).roundPreparation.replayed, true);
});

test('暂停不能继续禁选；非木叶杯不会套用开赛限制', () => {
  const f = lockedFixture();
  bans(f);
  f.event.paused = true;
  f.fail(p('a1'), 'rules-submit-lineup', lineup('a'));
  assert.equal(applyCupRules(f.event, owner, { type: 'ready' }, Date.now()), null);
  assert.deepEqual(cupRulesSnapshot({ format: 'single_elimination' }, owner), {});
  assert.equal(canStartCupRound({ format: 'single_elimination' }), true);
});

test('兼任工作人员的本场队员不能看对手未公开内容或执裁本队', () => {
  const f = lockedFixture(); f.event.members.a1 = 'referee';
  f.act(p('b1'), 'rules-submit-bans', { teamId: 'b', names: ['乙禁1', '乙禁2'] });
  assert.equal(f.snap(p('a1')).roundPreparation.sides[1].bans, null);
  assert.equal(f.snap(p('a1')).roundPreparation.canReferee, false);
  f.fail(p('a1'), 'rules-submit-bans', { teamId: 'b', names: ['代录1', '代录2'], reason: '不能绕过队伍权限' }, 403);
  f.fail(p('a1'), 'rules-confirm-bans', {}, 403);
  f.fail(p('a1'), 'rules-confirm-lineups', {}, 403);
  f.fail(p('a1'), 'rules-technical-bans', { names: [], reason: '不能执裁自身' }, 403);
  f.act(p('a1'), 'rules-submit-bans', { teamId: 'a', names: ['甲禁1', '甲禁2'] });
  f.act(referee, 'rules-confirm-bans');
  f.act(p('b1'), 'rules-submit-lineup', lineup('b'));
  assert.equal(f.snap(p('a1')).roundPreparation.sides[1].lineup, null);
});
