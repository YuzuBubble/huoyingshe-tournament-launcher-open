import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createApp } from '../server/app.mjs';

const invitation = (key) => `888:/火影忍者#【测试口令-${key}】,复制链接打开游戏,和我切磋吧`;

async function fixture(t, dbPath = ':memory:', options = {}) {
  let time = 1_800_000_000_000;
  const service = createApp({ dbPath, clock: () => time, staticDir: '__not_present__', publicRegistrationCode: '', ...options });
  const server = service.app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { await new Promise((resolve) => server.close(resolve)); service.close(); });
  async function request(path, auth, body, expected = 200) {
    const response = await fetch(`${base}/api${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth.token}` } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const value = await response.json();
    assert.equal(response.status, expected, `${path}: ${JSON.stringify(value)}`);
    return value;
  }
  async function account(username) { return request('/auth/register', null, { username, password: 'test-password-1', displayName: username }, 201); }
  async function get(eventId, auth) { return request(`/events/${eventId}`, auth); }
  async function action(eventId, auth, type, params = {}, expected = 200) {
    const state = await get(eventId, auth);
    return request(`/events/${eventId}/actions`, auth, { type, version: state.version, roundId: state.round?.id, ...params }, expected);
  }
  async function create(owner, options = {}) {
    return request('/events', owner, { name: '真实流程测试赛', format: 'single_elimination', bestOf: 1, countdownSeconds: 0, ...options }, 201);
  }
  async function joinPlayer(event, auth) { return request('/events/join', auth, { code: event.event.joinCode }); }
  async function readyBoth(eventId, accounts) {
    const state = await get(eventId, accounts[0]);
    for (const userId of state.currentMatch.players) await action(eventId, accounts.find((entry) => entry.user.id === userId), 'ready');
  }
  async function finishGame(eventId, owner, winnerId, clearFirst = false) {
    await action(eventId, owner, 'confirm-seated');
    await action(eventId, owner, 'manual-start');
    await action(eventId, owner, 'end-game');
    if (clearFirst) await action(eventId, owner, 'confirm-clear');
    await action(eventId, owner, 'record-result', { winnerId });
    if (!clearFirst) await action(eventId, owner, 'confirm-clear');
    return action(eventId, owner, 'advance');
  }
  return { base, request, account, get, action, create, joinPlayer, readyBoth, finishGame, tick: (ms) => { time += ms; }, now: () => time, db: service.db };
}

test('通用线下单败同一签表由不同裁判录分，并按实际录入顺序推进季军赛和决赛', async (t) => {
  const f = await fixture(t);
  const owner = await f.account('general-owner');
  const referee = await f.account('general-ref');
  const volunteer = await f.account('general-volunteer');
  const tournament = { entrantType: 'solo', schedule: 'single', matchMode: 'manual', thirdPlace: true, regularBestOf: 1, finalBestOf: 3 };
  const event = await f.create(owner, { format: 'tournament', tournament });
  const eventId = event.event.id;
  assert.equal(event.event.tournament.bpEnabled, false);
  assert.equal(event.bpConfig, undefined);
  const roster = ['甲', '乙', '丙', '丁'];
  for (const name of ['临时选手', ...roster]) await f.action(eventId, owner, 'tournament-add-participant', { name });
  let state = await f.get(eventId, owner);
  state = await f.action(eventId, owner, 'tournament-remove-participant', { playerId: state.players[0].id });
  assert.deepEqual(state.players.map(({ name, seed, offline }) => [name, seed, offline]), roster.map((name, i) => [name, i + 1, true]));
  await f.request('/events/join', referee, { code: event.event.refereeCode });
  await f.request('/events/join', volunteer, { code: event.event.refereeCode });
  state = await f.action(eventId, referee, 'start-event');
  assert.equal(state.round, null);
  assert.equal(state.currentMatch, null);
  assert.equal(state.cup.teamMatches.length, 4);
  await f.request(`/events/${eventId}/controller/heartbeat`, owner, { deviceId: 'disabled-owner' }, 409);
  const [semi1, semi2, bronze, final] = state.cup.teamMatches;
  const path = `/events/${eventId}/actions`;
  const report = (match, scores, version = state.version) => ({ type: 'cup-record-result', version, teamMatchId: match.id, expectedTeamIds: match.teams, scores });
  await f.request(path, referee, report(final, [2, 1]), 409);
  assert.equal((await f.request(path, referee, { ...report(semi1, [1, 0]), expectedTeamIds: [...semi1.teams].reverse() }, 409)).error.code, 'STALE_FIXTURE');
  await Promise.all([f.request(path, volunteer, report(semi2, [0, 1])), f.request(path, referee, report(semi1, [1, 0]))]);
  await f.request(path, referee, report(semi1, [0, 1]), 409);
  state = await f.get(eventId, owner);
  assert.deepEqual(state.cup.teamMatches.find((match) => match.id === final.id).teams, [semi1.teams[0], semi2.teams[1]]);
  state = await f.request(path, volunteer, report(state.cup.teamMatches.find((match) => match.id === final.id), [2, 1]));
  assert.equal(state.event.status, 'active');
  state = await f.request(path, referee, report(state.cup.teamMatches.find((match) => match.id === bronze.id), [0, 1]));
  assert.equal(state.event.status, 'finished');
  assert.equal(state.event.championId, semi1.teams[0]);
  assert.equal(state.cup.thirdPlaceTeamId, semi2.teams[0]);
  assert.deepEqual(state.cup.teamMatches.find((match) => match.id === final.id).reportedScores, [2, 1]);
  const list = await f.request('/events', owner);
  assert.deepEqual(list.events[0].tournament, state.event.tournament);
});

test('通用火影个人赛可关闭 BP，或设定公共禁用后正常进入个人 BP', async (t) => {
  const f = await fixture(t);
  const owner = await f.account('battle-owner');
  const players = await Promise.all(['battle-one', 'battle-two'].map(f.account));
  const options = { entrantType: 'solo', schedule: 'single', matchMode: 'naruto' };
  let event = await f.create(owner, { format: 'tournament', tournament: { ...options, bpEnabled: false } });
  for (const player of players) await f.joinPlayer(event, player);
  const noBpId = event.event.id;
  let state = await f.action(noBpId, owner, 'start-event');
  assert.equal(state.roundPreparation, undefined);
  assert.equal(state.cup.teamMatches[0].status, 'active');
  await f.readyBoth(noBpId, players);
  state = await f.finishGame(noBpId, owner, players[0].user.id);
  assert.equal(state.event.championId, players[0].user.id);
  assert.equal(state.cup.championTeamId, players[0].user.id);

  event = await f.create(owner, { format: 'tournament', tournament: options });
  const bpId = event.event.id;
  const banned = event.bpConfig.pool[0];
  assert.deepEqual(event.bpConfig.publicBans, []);
  await f.action(bpId, owner, 'bp-configure-public-bans', { names: [banned.name, banned.name] }, 400);
  state = await f.action(bpId, owner, 'bp-configure-public-bans', { names: [banned.name] });
  assert.deepEqual(state.bpConfig.publicBans, [banned.name]);
  assert.equal(state.bpConfig.availableCount, event.bpConfig.availableCount - 1);
  await f.action(bpId, owner, 'bp-confirm-pool');
  for (const player of players) await f.joinPlayer(event, player);
  await f.action(bpId, owner, 'start-event');
  await f.readyBoth(bpId, players);
  state = await f.get(bpId, owner);
  assert.equal(state.bp.status, 'banning');
  assert.equal(state.bp.unavailable[banned.id], '公共禁用');
  assert.equal(state.roundPreparation.canStart, false);
  await f.action(bpId, owner, 'confirm-seated', {}, 409);
});

test('账号、裁判权限与真实邀请隔离；单败三人含轮空，连续两场结束', async (t) => {
  const f = await fixture(t);
  const owner = await f.account('organizer');
  const players = await Promise.all(['player-a', 'player-b', 'player-c'].map(f.account));
  const outsider = await f.account('outsider');
  const referee = await f.account('referee');
  const event = await f.create(owner);
  const eventId = event.event.id;
  for (const player of players) {
    const joined = await f.joinPlayer(event, player);
    assert.equal(joined.role, 'player'); assert.equal(joined.event.refereeCode, undefined);
  }
  await f.request(`/events/${eventId}`, outsider, undefined, 403);
  await f.action(eventId, players[0], 'start-event', {}, 403);
  const refState = await f.request('/events/join', referee, { code: event.event.refereeCode });
  assert.equal(refState.role, 'referee'); assert.equal(refState.event.refereeCode, undefined);
  let state = await f.action(eventId, owner, 'start-event');
  assert.equal(state.matches.length, 3);
  assert.equal(state.matches.filter((match) => match.status === 'bye').length, 1);
  await f.readyBoth(eventId, players);
  state = await f.action(eventId, owner, 'submit-invite', { text: invitation('first'), ageSeconds: 4 });
  assert.equal(state.round.invite.expiresAt - f.now(), 51_000);
  const sittingOut = players.find((entry) => !state.currentMatch.players.includes(entry.user.id));
  const outsideSnapshot = await f.get(eventId, sittingOut);
  assert.equal(outsideSnapshot.round.invite.raw, undefined);
  const playing = players.find((entry) => state.currentMatch.players.includes(entry.user.id));
  assert.equal((await f.get(eventId, playing)).round.invite.raw, invitation('first'));
  await f.action(eventId, playing, 'confirm-seated', {}, 403);
  await f.request(`/events/${eventId}/controller/poll`, referee, { deviceId: 'referee-device' }, 403);
  const winner = state.currentMatch.players[0];
  state = await f.finishGame(eventId, owner, winner, true);
  assert.equal(state.event.status, 'active');
  assert.equal(state.currentMatch.stage, 2);
  await f.readyBoth(eventId, players);
  const champion = state.currentMatch.players[0];
  state = await f.finishGame(eventId, owner, champion);
  assert.equal(state.event.status, 'finished'); assert.equal(state.event.championId, champion);
  assert.equal(state.round, null);
  const audit = await f.request(`/events/${eventId}/audit`, owner);
  assert.ok(audit.audit.length > 15);
  assert.ok(!JSON.stringify(audit).includes('测试口令'));
});

test('BO3 两胜前保持同场；清场与录分双条件，过期后仍能裁判推进', async (t) => {
  const f = await fixture(t);
  const owner = await f.account('owner-bo3');
  const players = await Promise.all(['bo3-a', 'bo3-b'].map(f.account));
  const event = await f.create(owner, { bestOf: 3 });
  const eventId = event.event.id;
  for (const player of players) await f.joinPlayer(event, player);
  let state = await f.action(eventId, owner, 'start-event');
  const matchId = state.currentMatch.id;
  await f.readyBoth(eventId, players);
  await f.action(eventId, owner, 'submit-invite', { text: invitation('bo3'), ageSeconds: 0 });
  f.tick(56_000);
  state = await f.get(eventId, owner);
  assert.equal(state.round.invite.raw, undefined);
  await f.action(eventId, owner, 'confirm-seated');
  await f.action(eventId, owner, 'manual-start');
  await f.action(eventId, owner, 'end-game');
  await f.action(eventId, owner, 'record-result', { winnerId: players[0].user.id });
  await f.action(eventId, owner, 'advance', {}, 409);
  await f.action(eventId, owner, 'confirm-clear');
  state = await f.action(eventId, owner, 'advance');
  assert.equal(state.currentMatch.id, matchId); assert.equal(state.round.number, 2);
  assert.deepEqual(state.currentMatch.scores, [1, 0]);
  await f.readyBoth(eventId, players);
  state = await f.finishGame(eventId, owner, players[1].user.id);
  assert.equal(state.currentMatch.id, matchId); assert.equal(state.round.number, 3);
  assert.deepEqual(state.currentMatch.scores, [1, 1]);
  await f.readyBoth(eventId, players);
  state = await f.finishGame(eventId, owner, players[0].user.id);
  assert.equal(state.event.status, 'finished'); assert.equal(state.event.championId, players[0].user.id);
  assert.deepEqual(state.matches[0].scores, [2, 1]);
});

test('裁判锁名单；仅入席后向赛事其他成员开放观战，暂停/撤销/到期/结束均收回', async (t) => {
  const f = await fixture(t);
  const owner = await f.account('spectator-owner'); const referee = await f.account('spectator-ref');
  const players = await Promise.all(['spectator-p1', 'spectator-p2', 'spectator-p3'].map(f.account));
  const outsider = await f.account('spectator-outsider');
  const created = await f.create(owner, { bestOf: 3 }); const eventId = created.event.id;
  for (const player of players) await f.joinPlayer(created, player);
  await f.request('/events/join', referee, { code: created.event.refereeCode });
  let state = await f.action(eventId, referee, 'start-event');
  const observer = players.find(p => !state.currentMatch.players.includes(p.user.id));
  const participant = players.find(p => state.currentMatch.players.includes(p.user.id));
  await f.readyBoth(eventId, players);
  await f.action(eventId, referee, 'submit-invite', { text: invitation('spectator-first'), ageSeconds: 0 });
  state = await f.get(eventId, observer);
  assert.equal(state.capabilities.canSpectate, false); assert.equal(state.round.spectatorInvite, null);
  assert.equal(state.round.invite.raw, undefined);
  await f.action(eventId, observer, 'request-spectator-invite', {}, 403);
  await f.action(eventId, observer, 'submit-spectator-invite', { text: invitation('unauthorized'), ageSeconds: 0 }, 403);
  await f.action(eventId, referee, 'request-spectator-invite', {}, 409);
  await f.action(eventId, referee, 'confirm-seated');
  state = await f.get(eventId, observer);
  assert.equal(state.capabilities.canSpectate, true); assert.equal(state.round.spectatorInvite.raw, invitation('spectator-first'));
  assert.equal(state.round.invite.raw, undefined, '旁观者不能取得选手入口的原文');
  assert.equal((await f.get(eventId, participant)).capabilities.canSpectate, false);
  await f.request(`/events/${eventId}`, outsider, undefined, 403);
  await f.action(eventId, referee, 'pause');
  state = await f.get(eventId, observer);
  assert.equal(state.capabilities.canSpectate, false); assert.equal(state.round.spectatorInvite, null);
  await f.action(eventId, referee, 'resume');
  await f.action(eventId, referee, 'revoke-seated');
  state = await f.get(eventId, observer);
  assert.equal(state.capabilities.canSpectate, false); assert.equal(state.round.spectatorInvite, null);
  await f.action(eventId, referee, 'confirm-seated');
  f.tick(66_000);
  state = await f.get(eventId, observer);
  assert.equal(state.round.spectatorInvite.raw, undefined, '过期码不能继续作为观战码');
  await f.action(eventId, referee, 'request-spectator-invite');
  const poll = await f.request(`/events/${eventId}/controller/poll`, owner, { deviceId: 'spectator-device-1' });
  assert.equal(poll.command.type, 'capture_invite'); assert.equal(poll.command.purpose, 'spectator');
  const check = await f.request(`/events/${eventId}/controller/check`, owner, { deviceId: 'spectator-device-1', commandId: poll.command.id });
  assert.equal(check.allowed, true);
  await f.action(eventId, referee, 'authorize-start', {}, 409);
  await f.request(`/events/${eventId}/controller/ack`, owner, { deviceId: 'spectator-device-1', commandId: poll.command.id,
    success: true, inviteText: invitation('spectator-fresh'), ageSeconds: 0 });
  state = await f.get(eventId, observer);
  assert.equal(state.round.status, 'seated'); assert.equal(state.round.spectatorInvite.raw, invitation('spectator-fresh'));
  await f.action(eventId, referee, 'manual-start');
  state = await f.get(eventId, observer);
  assert.equal(state.capabilities.canSpectate, true); assert.ok(state.round.spectatorInvite.raw);
  await f.action(eventId, referee, 'request-spectator-invite', {}, 409);
  await f.action(eventId, referee, 'submit-spectator-invite', { text: invitation('spectator-manual-playing'), ageSeconds: 0 });
  assert.equal((await f.get(eventId, observer)).round.spectatorInvite.raw, invitation('spectator-manual-playing'));
  await f.action(eventId, referee, 'end-game');
  state = await f.get(eventId, observer);
  assert.equal(state.capabilities.canSpectate, false); assert.equal(state.round.spectatorInvite, null);
  await f.action(eventId, referee, 'submit-spectator-invite', { text: invitation('late'), ageSeconds: 0 }, 409);
  await f.action(eventId, referee, 'record-result', { winnerId: participant.user.id });
  await f.action(eventId, referee, 'confirm-clear');
  await f.action(eventId, referee, 'advance');
  state = await f.get(eventId, observer);
  assert.equal(state.round.invite, null); assert.equal(state.capabilities.canSpectate, false);
});

test('撤销入席使已领取观战取码失效，迟到回执不得重新开放观战', async (t) => {
  const f = await fixture(t); const owner = await f.account('revoke-owner');
  const players = await Promise.all(['revoke-a', 'revoke-b'].map(f.account));
  const created = await f.create(owner); const eventId = created.event.id;
  for (const player of players) await f.joinPlayer(created, player);
  await f.action(eventId, owner, 'start-event'); await f.readyBoth(eventId, players);
  await f.action(eventId, owner, 'confirm-seated');
  await f.action(eventId, owner, 'request-spectator-invite');
  const poll = await f.request(`/events/${eventId}/controller/poll`, owner, { deviceId: 'revoke-device' });
  await f.action(eventId, owner, 'revoke-seated');
  const check = await f.request(`/events/${eventId}/controller/check`, owner, { deviceId: 'revoke-device', commandId: poll.command.id });
  assert.equal(check.allowed, false);
  await f.request(`/events/${eventId}/controller/ack`, owner, { deviceId: 'revoke-device', commandId: poll.command.id,
    success: true, inviteText: invitation('revoked'), ageSeconds: 0 }, 409);
  assert.equal((await f.get(eventId, owner)).round.invite, null);
});

test('重复口令不续期、暂停不改变阶段、旧版本和跨小局命令拒绝', async (t) => {
  const f = await fixture(t);
  const owner = await f.account('owner-state');
  const players = await Promise.all(['state-a', 'state-b'].map(f.account));
  const event = await f.create(owner, { bestOf: 3 });
  const eventId = event.event.id;
  for (const player of players) await f.joinPlayer(event, player);
  await f.action(eventId, owner, 'start-event'); await f.readyBoth(eventId, players);
  const stale = await f.get(eventId, owner);
  await f.action(eventId, owner, 'submit-invite', { text: invitation('unchanged'), ageSeconds: 8 });
  await f.request(`/events/${eventId}/actions`, owner, { type: 'confirm-seated', version: stale.version, roundId: stale.round.id }, 409);
  const before = await f.get(eventId, owner);
  f.tick(10_000);
  const after = await f.action(eventId, owner, 'submit-invite', { text: invitation('unchanged'), ageSeconds: 0 });
  assert.equal(after.round.invite.firstCopiedAt, before.round.invite.firstCopiedAt);
  assert.equal(after.round.invite.expiresAt, before.round.invite.expiresAt);
  let state = await f.action(eventId, owner, 'pause');
  assert.equal(state.event.paused, true); assert.equal(state.round.status, 'waiting_seated');
  assert.equal(state.round.invite.raw, undefined);
  await f.action(eventId, owner, 'request-invite', {}, 409);
  state = await f.action(eventId, owner, 'resume');
  assert.equal(state.round.status, 'waiting_seated');
  f.tick(60_000);
  await f.action(eventId, owner, 'submit-invite', { text: invitation('unchanged'), ageSeconds: 0 }, 409);
  state = await f.action(eventId, owner, 'submit-invite', { text: invitation('new-code'), ageSeconds: 1 });
  assert.equal(state.round.invite.version, 2);
  await f.finishGame(eventId, owner, players[0].user.id);
  state = await f.get(eventId, owner);
  await f.request(`/events/${eventId}/actions`, owner, { type: 'pause', version: state.version, roundId: stale.round.id }, 409);
});

test('控制设备单次领取、租约、倒计时、过期指令及重复回执', async (t) => {
  const f = await fixture(t);
  const owner = await f.account('owner-device');
  const players = await Promise.all(['device-a', 'device-b'].map(f.account));
  const event = await f.create(owner, { countdownSeconds: 3 });
  const eventId = event.event.id;
  const path = `/events/${eventId}/controller`;
  for (const player of players) await f.joinPlayer(event, player);
  await f.action(eventId, owner, 'start-event'); await f.readyBoth(eventId, players);
  await f.action(eventId, owner, 'request-invite');
  let response = await f.request(`${path}/poll`, owner, { deviceId: 'controller-phone' });
  const capture = response.command;
  assert.equal(capture.type, 'capture_invite');
  assert.equal((await f.request(`${path}/poll`, owner, { deviceId: 'controller-phone' })).command, null);
  await f.request(`${path}/poll`, owner, { deviceId: 'different-phone' }, 409);
  await f.request(`${path}/ack`, owner, { deviceId: 'controller-phone', commandId: capture.id, success: true, inviteText: invitation('native'), ageSeconds: 1 });
  await f.action(eventId, owner, 'confirm-seated');
  await f.action(eventId, owner, 'authorize-start');
  response = await f.request(`${path}/poll`, owner, { deviceId: 'controller-phone' });
  assert.equal(response.command, null);
  f.tick(3000);
  response = await f.request(`${path}/poll`, owner, { deviceId: 'controller-phone' });
  const start = response.command;
  assert.equal(start.type, 'start_match');
  assert.equal((await f.request(`${path}/check`, owner, { deviceId: 'controller-phone', commandId: start.id })).allowed, true);
  await f.action(eventId, owner, 'pause');
  assert.equal((await f.request(`${path}/check`, owner, { deviceId: 'controller-phone', commandId: start.id })).allowed, false);
  await f.action(eventId, owner, 'resume');
  const ackInput = { deviceId: 'controller-phone', commandId: start.id, success: true };
  const acknowledged = await f.request(`${path}/ack`, owner, ackInput);
  assert.equal(acknowledged.round.status, 'playing');
  const repeated = await f.request(`${path}/ack`, owner, ackInput);
  assert.equal(repeated.version, acknowledged.version);
  assert.equal(repeated.round.startedAt, acknowledged.round.startedAt);
  assert.equal((await f.request(`${path}/check`, owner, { deviceId: 'controller-phone', commandId: start.id })).allowed, false);
  await f.action(eventId, owner, 'pause');
  assert.equal((await f.request(`${path}/poll`, owner, { deviceId: 'controller-phone' })).command, null);
  const resumed = await f.action(eventId, owner, 'resume');
  assert.equal(resumed.round.status, 'playing');
});

test('结果未知必须人工核实；旧指令不能重投或跨轮生效', async (t) => {
  const f = await fixture(t);
  const owner = await f.account('owner-unknown');
  const players = await Promise.all(['unknown-a', 'unknown-b'].map(f.account));
  const event = await f.create(owner);
  const eventId = event.event.id;
  const path = `/events/${eventId}/controller`;
  for (const player of players) await f.joinPlayer(event, player);
  await f.action(eventId, owner, 'start-event'); await f.readyBoth(eventId, players);
  await f.action(eventId, owner, 'confirm-seated'); await f.action(eventId, owner, 'authorize-start');
  const { command } = await f.request(`${path}/poll`, owner, { deviceId: 'unknown-phone' });
  f.tick(16_000);
  const state = await f.get(eventId, owner);
  assert.equal(state.round.status, 'start_uncertain');
  assert.equal((await f.request(`${path}/poll`, owner, { deviceId: 'unknown-phone' })).command, null);
  await f.request(`${path}/ack`, owner, { deviceId: 'unknown-phone', commandId: command.id, success: true }, 409);
  await f.action(eventId, owner, 'authorize-start', {}, 409);
  await f.action(eventId, owner, 'cancel-start', {}, 409);
  await f.action(eventId, owner, 'cancel-start', { acknowledgeUncertain: true });
  await f.action(eventId, owner, 'manual-start');
  await f.action(eventId, owner, 'end-game');
  await f.action(eventId, owner, 'confirm-clear');
  await f.action(eventId, owner, 'record-result', { winnerId: players[0].user.id });
  await f.action(eventId, owner, 'advance');
  await f.request(`${path}/ack`, owner, { deviceId: 'unknown-phone', commandId: command.id, success: true }, 409);
});

test('取码只由裁判请求：准备、过期、失败和超时均不自动取码', async (t) => {
  const f = await fixture(t);
  const owner = await f.account('owner-auto');
  const players = await Promise.all(['auto-a', 'auto-b'].map(f.account));
  const referee = await f.account('referee-capture');
  const event = await f.create(owner);
  const eventId = event.event.id;
  const path = `/events/${eventId}/controller`;
  const poll = () => f.request(`${path}/poll`, owner, { deviceId: 'auto-phone' });
  for (const player of players) await f.joinPlayer(event, player);
  await f.request('/events/join', referee, { code: event.event.refereeCode });
  await f.action(eventId, owner, 'start-event');
  assert.equal((await poll()).command, null);
  await f.action(eventId, referee, 'request-invite', {}, 409);
  await f.readyBoth(eventId, players);
  assert.equal((await poll()).command, null);
  assert.equal((await f.get(eventId, referee)).round.inviteRequest, null);
  await f.action(eventId, players[0], 'request-invite', {}, 403);
  const requested = await f.action(eventId, referee, 'request-invite');
  assert.equal(requested.round.inviteRequest.status, 'pending');
  await f.action(eventId, referee, 'request-invite', {}, 409);
  let reply = await poll();
  assert.equal(reply.command.type, 'capture_invite');
  const originalId = reply.command.id;
  assert.equal(originalId, requested.round.inviteRequest.id);
  assert.equal(reply.snapshot.round.inviteRequest.status, 'executing');
  await f.action(eventId, referee, 'request-invite', {}, 409);
  assert.equal((await poll()).command, null);
  const captured = await f.request(`${path}/ack`, owner, { deviceId: 'auto-phone', commandId: originalId, success: true, inviteText: invitation('auto-original'), ageSeconds: 0 });
  assert.equal(captured.round.inviteRequest.status, 'succeeded');
  f.tick(40_000);
  assert.equal((await poll()).command, null);
  f.tick(15_000);
  let waiting = await poll();
  assert.equal(waiting.command, null);
  assert.equal(waiting.snapshot.round.invite.raw, undefined);
  assert.equal(waiting.snapshot.round.invite.renewAfter - f.now(), 10_000);
  const tooEarly = await f.action(eventId, referee, 'request-invite', {}, 409);
  assert.equal(tooEarly.error.code, 'INVITE_RENEW_WAIT');
  assert.match(tooEarly.message, /10 秒/);
  f.tick(9_999);
  assert.equal((await poll()).command, null);
  f.tick(1);
  assert.equal((await poll()).command, null);
  await f.action(eventId, referee, 'request-invite');
  reply = await poll();
  assert.equal(reply.command.type, 'capture_invite');
  assert.notEqual(reply.command.id, originalId);
  assert.equal((await poll()).command, null);
  const failed = await f.request(`${path}/ack`, owner, { deviceId: 'auto-phone', commandId: reply.command.id, success: false, error: '游戏界面尚未就绪' });
  assert.equal(failed.round.inviteRequest.status, 'failed');
  assert.equal((await poll()).command, null);
  f.tick(60_000);
  assert.equal((await poll()).command, null);
  await f.action(eventId, referee, 'request-invite');
  reply = await poll();
  assert.equal(reply.command.type, 'capture_invite');
  f.tick(31_000);
  assert.equal((await poll()).command, null);
  assert.equal((await f.get(eventId, owner)).round.inviteRetryRequired, true);
  assert.equal((await f.get(eventId, referee)).round.inviteRequest.status, 'uncertain');
  await f.action(eventId, referee, 'request-invite');
  f.tick(31_000);
  assert.equal((await poll()).command, null);
  assert.equal((await f.get(eventId, referee)).round.inviteRequest.status, 'expired');
  // A manual submission supersedes an explicitly queued request.
  await f.action(eventId, referee, 'request-invite');
  await f.action(eventId, owner, 'submit-invite', { text: invitation('auto-recovered'), ageSeconds: 0 });
  assert.equal((await f.get(eventId, referee)).round.inviteRequest.status, 'cancelled');
  f.tick(55_000);
  assert.equal((await poll()).command, null);
  // A manually obtained different code may be submitted during the refresh wait.
  const manual = await f.action(eventId, owner, 'submit-invite', { text: invitation('manual-new-during-wait'), ageSeconds: 0 });
  assert.equal(manual.round.invite.raw, invitation('manual-new-during-wait'));
  await f.action(eventId, owner, 'confirm-seated');
  f.tick(56_000);
  assert.equal((await poll()).command, null);
});

test('循环赛每对只比赛一次；账号和赛事在服务重开后仍存在', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'ninja-service-test-'));
  // Cleanup is scoped to this fixture's unique temporary directory after server disposal.
  const f = await fixture(t, join(folder, 'test.sqlite'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const owner = await f.account('owner-robin');
  const players = await Promise.all(['robin-a', 'robin-b', 'robin-c'].map(f.account));
  const event = await f.create(owner, { format: 'round_robin' });
  const eventId = event.event.id;
  for (const player of players) await f.joinPlayer(event, player);
  let state = await f.action(eventId, owner, 'start-event');
  assert.equal(state.matches.length, 3);
  assert.equal(new Set(state.matches.map((match) => [...match.players].sort().join(':'))).size, 3);
  while (state.event.status === 'active') {
    await f.readyBoth(eventId, players);
    state = await f.finishGame(eventId, owner, state.currentMatch.players[0]);
  }
  assert.equal(state.event.status, 'finished');
  const reopened = createApp({ dbPath: join(folder, 'test.sqlite'), staticDir: '__not_present__' });
  assert.equal(reopened.db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 4);
  assert.equal(JSON.parse(reopened.db.prepare('SELECT body FROM events WHERE id = ?').get(eventId).body).status, 'finished');
  const storedUser = reopened.db.prepare('SELECT password_hash FROM users WHERE id = ?').get(owner.user.id);
  assert.ok(!storedUser.password_hash.includes('test-password'));
  assert.equal(reopened.db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE token_hash = ?').get(owner.token).n, 0);
  reopened.close();
  const login = await f.request('/auth/login', null, { username: 'owner-robin', password: 'test-password-1' });
  assert.equal(login.user.id, owner.user.id);
  await f.request('/auth/logout', login, {});
  await f.request('/auth/me', login, undefined, 401);
});

test('轻量前台轮询保留在线边缘、角色变更与邀请码到期；普通选手没有审计', async (t) => {
  const f = await fixture(t);
  const owner = await f.account('owner-light');
  const players = await Promise.all(['light-a', 'light-b'].map(f.account));
  const stranger = await f.account('light-stranger');
  const created = await f.create(owner);
  const eventId = created.event.id;
  for (const player of players) await f.joinPlayer(created, player);
  await f.action(eventId, owner, 'start-event');
  let full = await f.get(eventId, owner);
  assert.ok(full.audit.length > 0);
  const playerFull = await f.get(eventId, players[0]);
  assert.deepEqual(playerFull.audit, []);
  const lightPath = `/events/${eventId}?since=${full.version}&connection=ignored-client-stamp`;
  let light = await f.request(lightPath, owner);
  assert.equal(light.unchanged, true);
  assert.equal(light.controller.online, false);
  assert.equal(light.pollAfterMs, 5000);
  assert.equal(light.audit, undefined);
  assert.equal(light.event, undefined);
  await f.request(`/events/${eventId}/controller/poll`, owner, { deviceId: 'light-phone', compact: true });
  light = await f.request(lightPath, owner);
  assert.equal(light.unchanged, true);
  assert.equal(light.controller.online, true);
  f.tick(20_001);
  light = await f.request(lightPath, owner);
  assert.equal(light.controller.online, false);
  await f.request(lightPath, stranger, undefined, 403);
  await f.readyBoth(eventId, players);
  await f.action(eventId, owner, 'submit-invite', { text: invitation('light-expiry'), ageSeconds: 0 });
  full = await f.get(eventId, players[0]);
  assert.equal(full.round.invite.raw, invitation('light-expiry'));
  f.tick(55_000);
  const expired = await f.request(`/events/${eventId}?since=${full.version}`, players[0]);
  assert.equal(expired.unchanged, undefined);
  assert.ok(expired.version > full.version);
  assert.equal(expired.round.invite.raw, undefined);
  await f.request('/events/join', players[0], { code: created.event.refereeCode });
  const upgraded = await f.request(`/events/${eventId}?since=${expired.version}`, players[0]);
  assert.equal(upgraded.role, 'referee');
  assert.equal(upgraded.unchanged, undefined);
  assert.ok(upgraded.audit.length > 0);
});

test('房主启用即登记在线，65秒预热心跳可被其他端的轻量轮询看见且不重置倒计时', async (t) => {
  const f = await fixture(t);
  const owner = await f.account('warmup-owner');
  const referee = await f.account('warmup-referee');
  const created = await f.create(owner);
  const eventId = created.event.id;
  await f.request('/events/join', referee, { code: created.event.refereeCode });
  const initial = await f.get(eventId, referee);
  const path = `/events/${eventId}/controller`;
  const expectedWarmupUntil = f.now() + 65_000;
  const enabled = await f.request(`${path}/heartbeat`, owner, { deviceId: 'warmup-phone', warmupRemainingSeconds: 65 });
  assert.equal(enabled.ok, true);
  assert.equal(enabled.pollAfterMs, 5000);
  assert.equal(enabled.command, undefined);
  assert.equal(enabled.controller.online, true);
  assert.equal(enabled.controller.ready, false);
  assert.equal(enabled.controller.warmupUntil, expectedWarmupUntil);
  assert.equal(enabled.controller.warmupRemainingSeconds, 65);
  let seen = await f.request(`/events/${eventId}?since=${initial.version}`, referee);
  assert.equal(seen.unchanged, true);
  assert.equal(seen.controller.online, true);
  assert.equal(seen.controller.ready, false);
  const auditCount = f.db.prepare('SELECT count(*) AS n FROM audit').get().n;
  for (let remaining = 60; remaining >= 0; remaining -= 5) {
    f.tick(5000);
    const heartbeat = await f.request(`${path}/heartbeat`, owner, { deviceId: 'warmup-phone', warmupRemainingSeconds: remaining });
    assert.equal(heartbeat.controller.warmupUntil, remaining ? expectedWarmupUntil : 0);
    seen = await f.request(`/events/${eventId}?since=${initial.version}`, referee);
    assert.equal(seen.unchanged, true);
    assert.equal(seen.version, initial.version);
    assert.equal(seen.controller.online, true);
    assert.equal(seen.controller.ready, remaining === 0);
    assert.equal(seen.controller.warmupRemainingSeconds, remaining);
  }
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM audit').get().n, auditCount);
  f.tick(20_000);
  assert.equal((await f.get(eventId, referee)).controller.online, true);
  f.tick(1);
  const offline = await f.request(`/events/${eventId}?since=${initial.version}`, referee);
  assert.equal(offline.unchanged, true);
  assert.equal(offline.controller.online, false);
  assert.equal(offline.controller.ready, false);
  await f.request(`${path}/heartbeat`, owner, { deviceId: 'warmup-phone' });
  await f.request(`${path}/release`, owner, { deviceId: 'warmup-phone' });
  const released = await f.get(eventId, referee);
  assert.equal(released.controller.online, false);
  assert.equal(released.controller.ready, false);
  assert.equal(released.controller.warmupUntil, 0);
});

test('预热及执行中独立心跳只续租，不领取、创建或重放裁判取码指令', async (t) => {
  const f = await fixture(t);
  const owner = await f.account('heartbeat-owner');
  const players = await Promise.all(['heartbeat-a', 'heartbeat-b'].map(f.account));
  const created = await f.create(owner);
  const eventId = created.event.id;
  const path = `/events/${eventId}/controller`;
  for (const player of players) await f.joinPlayer(created, player);
  await f.action(eventId, owner, 'start-event');
  await f.readyBoth(eventId, players);
  await f.request(`${path}/heartbeat`, owner, { deviceId: 'heartbeat-phone', warmupRemainingSeconds: 10 });
  let state = await f.get(eventId, owner);
  assert.equal(state.round.inviteRequest, null);
  state = await f.action(eventId, owner, 'request-invite');
  const requested = state.round.inviteRequest;
  const readCommands = () => JSON.parse(f.db.prepare('SELECT body FROM events WHERE id = ?').get(eventId).body).commands;
  const pending = structuredClone(readCommands());
  for (const remaining of [5, 0]) {
    f.tick(5000);
    const beat = await f.request(`${path}/heartbeat`, owner, { deviceId: 'heartbeat-phone', warmupRemainingSeconds: remaining });
    assert.equal(beat.command, undefined);
    assert.deepEqual(readCommands(), pending);
    const seen = await f.request(`/events/${eventId}?since=${state.version}`, players[0]);
    assert.equal(seen.unchanged, true);
    assert.equal(seen.controller.online, true);
  }
  const claimed = await f.request(`${path}/poll`, owner, { deviceId: 'heartbeat-phone', compact: true });
  assert.equal(claimed.command.id, requested.id);
  assert.equal(claimed.command.type, 'capture_invite');
  const executing = structuredClone(readCommands());
  assert.equal(executing[0].status, 'executing');
  f.tick(5000);
  await f.request(`${path}/heartbeat`, owner, { deviceId: 'heartbeat-phone' });
  assert.deepEqual(readCommands(), executing);
  assert.equal((await f.get(eventId, owner)).controller.ready, true);
});

test('独立心跳限制举办方与设备租约，拒绝异常预热值且兼容旧poll', async (t) => {
  const f = await fixture(t);
  const owner = await f.account('heartbeat-auth-owner');
  const player = await f.account('heartbeat-auth-player');
  const referee = await f.account('heartbeat-auth-referee');
  const created = await f.create(owner);
  const eventId = created.event.id;
  const path = `/events/${eventId}/controller`;
  await f.joinPlayer(created, player);
  await f.request('/events/join', referee, { code: created.event.refereeCode });
  const before = await f.get(eventId, owner);
  await f.request(`${path}/heartbeat`, null, { deviceId: 'auth-phone' }, 401);
  for (const auth of [player, referee]) await f.request(`${path}/heartbeat`, auth, { deviceId: 'auth-phone' }, 403);
  for (const warmupRemainingSeconds of [-1, 66, 0.5, '65', null, false, {}]) {
    await f.request(`${path}/heartbeat`, owner, { deviceId: 'auth-phone', warmupRemainingSeconds }, 400);
  }
  await f.request(`${path}/heartbeat`, owner, { deviceId: 'short', warmupRemainingSeconds: 65 }, 400);
  assert.deepEqual((await f.get(eventId, owner)).controller, before.controller);
  const active = await f.request(`${path}/heartbeat`, owner, { deviceId: 'auth-phone', warmupRemainingSeconds: 65 });
  await f.request(`${path}/heartbeat`, owner, { deviceId: 'other-phone' }, 409);
  await f.request(`${path}/poll`, owner, { deviceId: 'other-phone' }, 409);
  assert.deepEqual((await f.get(eventId, owner)).controller, active.controller);
  // Existing APKs send only poll, which continues to register a ready device.
  const legacy = await f.request(`${path}/poll`, owner, { deviceId: 'auth-phone' });
  assert.equal(legacy.snapshot.controller.online, true);
  assert.equal(legacy.snapshot.controller.ready, true);
  assert.equal(legacy.snapshot.controller.warmupUntil, 0);
  f.tick(20_001);
  const replacement = await f.request(`${path}/heartbeat`, owner, { deviceId: 'other-phone', warmupRemainingSeconds: 40 });
  assert.equal(replacement.controller.deviceId, 'other-phone');
  assert.equal(replacement.controller.online, true);
  assert.equal(replacement.controller.ready, false);
  await f.request(`${path}/release`, owner, { deviceId: 'auth-phone' }, 409);
});

test('控制端 compact 协议节省实际响应字节，仍可领命令、回执和主动释放设备', async (t) => {
  const f = await fixture(t);
  const owner = await f.account('owner-compact');
  const players = await Promise.all(['compact-a', 'compact-b'].map(f.account));
  const event = await f.create(owner, { countdownSeconds: 4 });
  const eventId = event.event.id;
  const path = `/events/${eventId}/controller`;
  for (const player of players) await f.joinPlayer(event, player);
  await f.action(eventId, owner, 'start-event');
  const legacy = await f.request(`${path}/poll`, owner, { deviceId: 'compact-phone' });
  let compact = await f.request(`${path}/poll`, owner, { deviceId: 'compact-phone', compact: true });
  assert.equal(compact.snapshot, undefined);
  assert.equal(compact.audit, undefined);
  assert.equal(compact.pollAfterMs, 5000);
  const legacyBytes = Buffer.byteLength(JSON.stringify(legacy));
  const compactBytes = Buffer.byteLength(JSON.stringify(compact));
  assert.ok(compactBytes < legacyBytes * .2, `${compactBytes} / ${legacyBytes}`);
  t.diagnostic(`控制端空闲响应 ${legacyBytes} -> ${compactBytes} bytes`);
  await f.readyBoth(eventId, players);
  await f.action(eventId, owner, 'request-invite');
  compact = await f.request(`${path}/poll`, owner, { deviceId: 'compact-phone', compact: true });
  assert.equal(compact.command.type, 'capture_invite');
  f.tick(13_000);
  assert.equal((await f.request(`${path}/check`, owner, { deviceId: 'compact-phone', commandId: compact.command.id })).allowed, true);
  f.tick(9_000);
  // Valid tap checks keep the lease alive while a multi-step capture is running.
  await f.request(`${path}/poll`, owner, { deviceId: 'premature-takeover', compact: true }, 409);
  const ack = await f.request(`${path}/ack`, owner, { deviceId: 'compact-phone', commandId: compact.command.id,
    success: true, inviteText: invitation('compact-real-response'), ageSeconds: 0, compact: true });
  assert.deepEqual(Object.keys(ack).sort(), ['ok', 'serverTime']);
  assert.equal(ack.ok, true);
  await f.action(eventId, owner, 'confirm-seated');
  await f.action(eventId, owner, 'authorize-start');
  compact = await f.request(`${path}/poll`, owner, { deviceId: 'compact-phone', compact: true });
  assert.equal(compact.pollAfterMs, 1000);
  f.tick(4000);
  compact = await f.request(`${path}/poll`, owner, { deviceId: 'compact-phone', compact: true });
  assert.equal(compact.command.type, 'start_match');
  await f.request(`${path}/release`, owner, { deviceId: 'not-this-device', compact: true }, 409);
  await f.request(`${path}/release`, players[0], { deviceId: 'compact-phone' }, 403);
  await f.request(`${path}/release`, owner, { deviceId: 'compact-phone', compact: true });
  const stopped = await f.get(eventId, owner);
  assert.equal(stopped.controller.online, false);
  assert.equal(stopped.round.status, 'start_uncertain');
  const takeover = await f.request(`${path}/poll`, owner, { deviceId: 'replacement-phone', compact: true });
  assert.equal(takeover.command, null);
  assert.equal(takeover.pollAfterMs, 8000);
  await f.request(`${path}/ack`, owner, { deviceId: 'compact-phone', commandId: compact.command.id, success: true, compact: true }, 409);
});

test('大快照 gzip 与 unchanged 按字节减少流量，小响应及禁用 gzip 正确处理', async (t) => {
  const f = await fixture(t);
  const owner = await f.account('owner-compress');
  const players = await Promise.all(['compress-a', 'compress-b'].map(f.account));
  const event = await f.create(owner);
  const eventId = event.event.id;
  for (const player of players) await f.joinPlayer(event, player);
  await f.action(eventId, owner, 'start-event');
  const headers = { Authorization: `Bearer ${owner.token}` };
  const plainResponse = await fetch(`${f.base}/api/events/${eventId}`, { headers: { ...headers, 'Accept-Encoding': 'identity' } });
  const plainText = await plainResponse.text();
  const full = JSON.parse(plainText);
  assert.equal(plainResponse.headers.get('content-encoding'), null);
  const plainBytes = Number(plainResponse.headers.get('content-length'));
  assert.equal(plainBytes, Buffer.byteLength(plainText));
  const gzipResponse = await fetch(`${f.base}/api/events/${eventId}`, { headers: { ...headers, 'Accept-Encoding': 'gzip' } });
  const gzipValue = await gzipResponse.json();
  const compressedBytes = Number(gzipResponse.headers.get('content-length'));
  assert.equal(gzipResponse.headers.get('content-encoding'), 'gzip');
  assert.equal(gzipResponse.headers.get('cache-control'), 'no-store');
  assert.equal(gzipValue.version, full.version);
  assert.ok(compressedBytes < plainBytes * .6);
  const unchangedResponse = await fetch(`${f.base}/api/events/${eventId}?since=${full.version}`, { headers: { ...headers, 'Accept-Encoding': 'gzip' } });
  const unchanged = await unchangedResponse.json();
  const lightBytes = Number(unchangedResponse.headers.get('content-length'));
  assert.equal(unchanged.unchanged, true);
  assert.equal(unchangedResponse.headers.get('content-encoding'), null);
  assert.ok(lightBytes < plainBytes * .15);
  const disallowedResponse = await fetch(`${f.base}/api/events/${eventId}`, { headers: { ...headers, 'Accept-Encoding': 'gzip;q=0, identity' } });
  assert.equal(disallowedResponse.headers.get('content-encoding'), null);
  await disallowedResponse.text();
  t.diagnostic(`快照 ${plainBytes} bytes，gzip ${compressedBytes} bytes，unchanged ${lightBytes} bytes`);
});

test('可选注册邀请码与请求限额不影响已有账号登录，赛事容量限制可配置', async (t) => {
  const f = await fixture(t, ':memory:', { publicRegistrationCode: 'test-registration-access', maxEventsPerOwner: 1 });
  const health = await f.request('/health');
  assert.equal(health.registrationCodeRequired, true);
  const payload = { username: 'code-user', password: 'test-password-1', displayName: '受邀用户' };
  await f.request('/auth/register', null, payload, 403);
  await f.request('/auth/register', null, { ...payload, registrationCode: 'wrong' }, 403);
  const owner = await f.request('/auth/register', null, { ...payload, registrationCode: 'test-registration-access' }, 201);
  const logged = await f.request('/auth/login', null, { username: payload.username, password: payload.password });
  assert.equal(logged.user.id, owner.user.id);
  await f.create(owner);
  const limit = await f.request('/events', owner, { name: '容量之外', format: 'single_elimination', bestOf: 1 }, 409);
  assert.equal(limit.error.code, 'EVENT_LIMIT');
  const limited = await fixture(t, ':memory:', { apiRateLimit: 3 });
  for (let i = 0; i < 3; i += 1) await limited.request('/health');
  const throttled = await fetch(`${limited.base}/api/health`);
  assert.equal(throttled.status, 429);
  assert.equal(throttled.headers.get('retry-after'), '60');
  await throttled.json();
  limited.tick(60_000);
  assert.equal((await limited.request('/health')).ok, true);
});

test('CORS 预检只为允许来源缓存 600 秒', async (t) => {
  const f = await fixture(t);
  const preflight = (origin) => fetch(`${f.base}/api/events`, {
    method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' },
  });
  const allowed = await preflight('https://localhost');
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://localhost');
  assert.equal(allowed.headers.get('access-control-max-age'), '600');
  assert.match(allowed.headers.get('access-control-allow-headers'), /Authorization/i);
  const denied = await preflight('https://untrusted.invalid');
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
  assert.equal(denied.headers.get('access-control-max-age'), null);
});

test('前端静态文件按 br / gzip 压缩，指纹资源长期缓存，页面每次重新验证', async (t) => {
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const staticDir = mkdtempSync(join(tmpdir(), 'hys-static-'));
  t.after(() => rmSync(staticDir, { recursive: true, force: true }));
  mkdirSync(join(staticDir, 'assets'));
  const script = `export const rows = [${Array.from({ length: 400 }, (_, i) => `'第${i}行'`).join(',')}];\n`;
  const page = `<!doctype html><title>测试</title>${'<!-- 填充 -->'.repeat(120)}<div id="app"></div>`;
  writeFileSync(join(staticDir, 'assets', 'index-abc123.js'), script);
  writeFileSync(join(staticDir, 'index.html'), page);
  writeFileSync(join(staticDir, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
  writeFileSync(join(staticDir, 'outside.js'), 'never served from above the root');
  mkdirSync(join(staticDir, '.private'));
  writeFileSync(join(staticDir, '.private', 'settings.json'), JSON.stringify({ secret: 'private-fixture-'.repeat(150) }));
  writeFileSync(join(staticDir, '.config.json'), JSON.stringify({ secret: 'private-fixture-'.repeat(150) }));
  const service = createApp({ dbPath: ':memory:', staticDir, publicRegistrationCode: '' });
  const server = service.app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => { await new Promise((resolve) => server.close(resolve)); service.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const raw = (path, headers = {}) => fetch(`${base}${path}`, { headers });

  const br = await raw('/assets/index-abc123.js', { 'Accept-Encoding': 'br, gzip' });
  assert.equal(br.status, 200);
  assert.equal(br.headers.get('content-encoding'), 'br');
  assert.equal(br.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.match(br.headers.get('content-type'), /javascript/);
  assert.match(br.headers.get('vary'), /Accept-Encoding/);
  // fetch decodes the body itself; Content-Length is the compressed size on the wire.
  assert.ok(Number(br.headers.get('content-length')) < Buffer.byteLength(script) * .3);
  assert.equal(await br.text(), script);

  // fetch turns a conditional request into Cache-Control: no-cache, which always revalidates, so ask over plain http.
  const { get: httpGet } = await import('node:http');
  const again = await new Promise((resolve, reject) => httpGet(`${base}/assets/index-abc123.js`, { headers: { 'Accept-Encoding': 'br', 'If-None-Match': br.headers.get('etag') } },
    (response) => { response.resume(); resolve(response.statusCode); }).on('error', reject));
  assert.equal(again, 304);

  const gz = await raw('/', { 'Accept-Encoding': 'gzip' });
  assert.equal(gz.headers.get('content-encoding'), 'gzip');
  assert.equal(gz.headers.get('cache-control'), 'no-cache');
  assert.ok(Number(gz.headers.get('content-length')) < Buffer.byteLength(page) * .3);
  assert.equal(await gz.text(), page);

  const plain = await raw('/assets/index-abc123.js', { 'Accept-Encoding': 'identity' });
  assert.equal(plain.headers.get('content-encoding'), null);
  assert.equal(plain.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.equal(await plain.text(), script);

  const small = await raw('/robots.txt', { 'Accept-Encoding': 'br' });
  assert.equal(small.headers.get('content-encoding'), null);
  assert.equal(small.headers.get('cache-control'), 'no-cache');
  assert.match(await small.text(), /Disallow/);

  const deepLink = await raw('/some/deep/link', { 'Accept-Encoding': 'br' });
  assert.equal(deepLink.headers.get('cache-control'), 'no-cache');
  assert.match(await deepLink.text(), /id="app"/);

  const escape = await raw('/assets/..%2f..%2fpackage.json', { 'Accept-Encoding': 'br' });
  assert.doesNotMatch(await escape.text(), /"name"/);

  for (const encoding of ['identity', 'gzip', 'br']) {
    for (const path of ['/.private/settings.json', '/%2eprivate/settings.json', '/.config.json']) {
      const hidden = await raw(path, { 'Accept-Encoding': encoding });
      assert.doesNotMatch(await hidden.text(), /private-fixture/, `${encoding}: ${path}`);
    }
  }

  const api = await raw('/api/health', { 'Accept-Encoding': 'br' });
  assert.equal(api.headers.get('cache-control'), 'no-store');
  assert.equal((await api.json()).ok, true);
});
