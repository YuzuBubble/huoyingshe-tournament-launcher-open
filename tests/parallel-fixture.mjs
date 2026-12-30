import assert from 'node:assert/strict';
import { createApp } from '../server/app.mjs';
import { createEvent, applyAction, hash } from '../server/domain.mjs';

// Synthetic users in an isolated SQLite database. All live operations go through the old HTTP contract.
export async function setupRooms({ count = 9, size = 4, bpEnabled = true, thirdPlace = true,
  referees = ['referee'], entrantType = 'team',
  schedule = 'single', staticDir = '__none__', dbPath = ':memory:' } = {}) {
  let now = 1_800_000_000_000;
  const service = createApp({ dbPath, staticDir, clock: () => now, apiRateLimit: 20000 });
  const { db } = service;
  const user = id => ({ id, displayName: id });
  const owner = user('host');
  const e = createEvent({ name: '高校团队邀请赛', format: 'tournament', countdownSeconds: 3,
    tournament: { entrantType, schedule, matchMode: 'naruto', bpEnabled, thirdPlace,
      rosterSize: size, lineupSize: size, regularBestOf: 1, finalBestOf: 3 } }, owner, now);
  for (const referee of referees) e.members[referee] = 'referee';
  function setup(type, data) {
    applyAction(e, owner, { type, version: e.revision, ...data }, now, 55000);
    e.revision++;
  }
  if (bpEnabled) setup('bp-confirm-pool');
  for (let seed = 1; seed <= count; seed++) {
    const playerIds = [];
    for (let i = 1; i <= size; i++) {
      const id = 'p' + seed + '-' + i;
      e.members[id] = 'player';
      e.players.push({ id, name: '选手' + seed + '-' + i, seed: e.players.length + 1 });
      playerIds.push(id);
    }
    if (entrantType === 'team') setup('cup-save-team', { seed, name: '队伍' + seed, playerIds, captainId: playerIds[0] });
  }
  for (const id of new Set([...Object.keys(e.members), 'referee', 'late'])) {
    db.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run(id, id, id, 'test-only', now);
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(id), id, now + 86400000);
  }
  db.prepare('INSERT INTO events VALUES(?,?,?,?)').run(e.id, e.joinCode, e.refereeCode, JSON.stringify(e));
  const server = service.app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const A = e.id, B = A + '-B';
  async function req(path, who = 'host', body, status = 200) {
    const r = await fetch(base + '/api/' + path, { method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + who, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const value = await r.json();
    assert.equal(r.status, status, [path, who, body?.type, value.message].join(' '));
    return value;
  }
  const get = (id = A, who, status) => req('events/' + id, who, undefined, status);
  async function act(id, who, type, payload, status) {
    const state = await get(id, who);
    return req('events/' + id + '/actions', who, { type, roundId: state.round?.id, version: state.version, ...payload }, status);
  }
  async function assign(code) {
    const [info] = (await req('parallel')).events;
    const match = info.candidates.find(m => m.code === code);
    assert.ok(match, code + ' ' + info.reason);
    return (await req('events/' + A + '/parallel', 'host', { version: info.version, teamMatchId: match.id })).events[0];
  }
  const current = state => state.cup.teamMatches.find(m => m.id === state.cup.currentTeamMatchId);
  async function lineups(id) {
    const state = await get(id);
    const match = current(state);
    let result;
    for (const teamId of match.teams) {
      const team = state.cup.teams.find(t => t.id === teamId);
      result = await act(A, team.captainId, 'cup-submit-order', { teamMatchId: match.id, teamId, playerIds: team.playerIds });
    }
    return result;
  }
  async function close() { await new Promise(resolve => server.close(resolve)); service.close(); }
  const join = who => req('events/join', who, { code: e.refereeCode });
  return { A, B, base, db, close, req, get, act, assign, join, current, lineups, tick: ms => { now += ms; } };
}
