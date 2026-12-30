import test from 'node:test';
import assert from 'node:assert/strict';
import { createEvent, applyAction, snapshot } from '../server/domain.mjs';
import pool from '../shared/bp-default-pool.json' with { type: 'json' };
import { PUBLIC_BANS } from '../shared/bp-rules.mjs';

const owner = { id: 'organizer', displayName: '主办方' };
const player = { id: 'other', displayName: '选手' };
const launch = Date.parse('2026-12-18T00:00:00+08:00');
const tournament = { entrantType: 'team', schedule: 'single', matchMode: 'naruto', rosterSize: 1, lineupSize: 1 };
const create = now => createEvent({ name: '新忍验证赛', format: 'tournament', tournament }, owner, now);
function act(event, now, type, params = {}, user = owner) {
  applyAction(event, user, { type, version: event.revision, ...params }, now, 55000);
  event.revision++;
}
const ids = entries => entries.map(ninja => ninja.id);

test('官方目录保持 ID、形态、评级和固定禁用，神威连结按北京时间开放', () => {
  assert.equal(new Set(ids(pool)).size, pool.length);
  assert.equal(new Set(pool.map(n => n.name)).size, pool.length);
  assert.ok(pool.every((n, i) => ['S', 'A', 'B', 'C'].includes(n.quality) && (!i || pool[i - 1].releaseDate >= n.releaseDate)));
  assert.deepEqual(PUBLIC_BANS.map(name => pool.find(n => n.name === name).id),
    ['qq-ninja-90530', 'qq-ninja-90543', 'qq-ninja-90448', 'qq-ninja-90464']);
  const before = create(launch - 1).bpConfig.pool;
  assert.equal(before.length, 461);
  assert.deepEqual(before.slice(0, 2).map(n => [n.id, n.name, n.quality]), [
    ['qq-ninja-90553', '千手扉间[永夜逐光]', 'A'], ['qq-ninja-90556', '金角[尾兽状态]', 'S'],
  ]);
  const after = create(launch).bpConfig.pool;
  assert.deepEqual(after[0], { id: 'qq-ninja-90557', name: '旗木卡卡西·宇智波带土[神威连结]', quality: 'S', aliases: ['神威卡带'] });
  assert.deepEqual(after.slice(1), before);
});

test('旧大厅由裁判核对差异后补入，原有公禁与技禁保留，确认重置，不影响其他赛事', () => {
  const event = create(Date.parse('2026-11-12T12:00:00+08:00'));
  event.members[player.id] = 'player';
  act(event, launch - 1, 'bp-configure-public-bans', { names: ['川木[楔二]'] });
  event.cupRules.technicalBans = ['金角[尾兽状态]'];
  act(event, launch - 1, 'bp-confirm-pool');
  const prior = structuredClone(event.bpConfig);
  const additions = snapshot(event, owner, launch - 1).bpConfig.poolAdditions;
  const expectedIds = ids(additions);
  assert.deepEqual(expectedIds, ['qq-ninja-90553', 'qq-ninja-90556']);
  assert.equal(snapshot(event, player, launch - 1).bpConfig.poolAdditions, undefined);
  assert.throws(() => act(event, launch - 1, 'bp-refresh-pool', { expectedIds }, player), { code: 'FORBIDDEN' });
  assert.throws(() => act(event, launch, 'bp-refresh-pool', { expectedIds }), { code: 'BP_CATALOG_CHANGED' });
  assert.deepEqual(event.bpConfig, prior);
  act(event, launch - 1, 'bp-refresh-pool', { expectedIds });
  const refreshed = snapshot(event, owner, launch - 1).bpConfig;
  assert.equal(refreshed.confirmedAt, null);
  assert.equal(refreshed.confirmedBy, null);
  assert.equal(refreshed.availableCount, 459);
  assert.deepEqual(refreshed.publicBans, ['川木[楔二]']);
  assert.deepEqual(event.bpConfig.pool.slice(2), prior.pool);
  assert.deepEqual(refreshed.poolAdditions, []);
  assert.throws(() => act(event, launch - 1, 'bp-refresh-pool', { expectedIds }), { code: 'BP_CATALOG_CHANGED' });
  act(event, launch - 1, 'bp-confirm-pool');
  const locked = structuredClone(event.bpConfig);
  event.cup.locked = true;
  for (const status of ['lobby', 'active', 'finished']) {
    event.status = status;
    assert.equal(snapshot(event, owner, launch).bpConfig.poolAdditions, undefined);
    assert.throws(() => act(event, launch, 'bp-refresh-pool', { expectedIds: ['qq-ninja-90557'] }), /封盘/);
    assert.deepEqual(event.bpConfig, locked);
  }
});

test('手工导入沿用官方身份，预告全名和别名均不提前生效，自定义池不可自动补入', () => {
  const event = create(launch - 1);
  for (const name of ['旗木卡卡西·宇智波带土「神威连结」', '神威卡带']) {
    assert.throws(() => act(event, launch - 1, 'bp-configure-pool', { names: [name] }), { code: 'BP_NOT_RELEASED' });
  }
  act(event, launch, 'bp-configure-pool', { names: ['神威卡带', '托斯砧', '自定义'] });
  assert.deepEqual(ids(event.bpConfig.pool.slice(0, 2)), ['qq-ninja-90557', 'qq-ninja-90140']);
  assert.throws(() => act(event, launch, 'bp-configure-pool', { names: ['托斯·砧', '托斯砧'] }), /同一忍者/);
  assert.throws(() => act(event, launch, 'bp-refresh-pool'), { code: 'BP_CUSTOM_POOL' });
  assert.equal(snapshot(event, owner, launch).bpConfig.poolAdditions, undefined);
  assert.equal(event.bpConfig.pool.length, 3);
});
