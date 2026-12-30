import { bpComplete } from './bp.mjs';
import { setReferee } from './referee-rooms.mjs';
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { dirname, resolve } from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { HttpError, fail, check, id, hash, text, createEvent, isStaff, heartbeatController, pollController, acknowledge, controllerStatus, pollAfterMs, compactControllerState, compactStoredCommands, captureInviteAllowed } from './domain.mjs';
import { assignRoomB, clientInterval, clientSnapshot, dispatchInfo, markChanged, masterId, onStaffJoin, roomAction, roomMessage, selectRoom, serializeEvent, staffEntries, tickRooms } from './parallel.mjs';
import { jsonCompression, requestLimiter, staticCacheHeaders, staticCompression } from './http.mjs';

const SESSION_LIFETIME = 30 * 24 * 60 * 60 * 1000;

export function createApp({ dbPath = resolve('data/ninja.sqlite'), clock = Date.now,
  inviteTtlMs = Math.max(5, Math.min(55, Number(process.env.INVITE_TTL_SECONDS) || 55)) * 1000,
  staticDir = resolve('dist'), allowedOrigins = process.env.ALLOWED_ORIGINS?.split(',') ?? [],
  publicRegistrationCode = process.env.PUBLIC_REGISTRATION_CODE || '',
  apiRateLimit = Math.max(60, Number(process.env.API_RATE_LIMIT_PER_MINUTE) || 1200),
  authRateLimit = Math.max(10, Number(process.env.AUTH_RATE_LIMIT_PER_MINUTE) || 60),
  registrationRateLimit = Math.max(10, Number(process.env.REGISTRATION_RATE_LIMIT_PER_HOUR) || 120),
  maxEventsPerOwner = Math.max(1, Number(process.env.MAX_EVENTS_PER_OWNER) || 50) } = {}) {
  if (dbPath !== ':memory:') mkdirSync(dirname(resolve(dbPath)), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, display_name TEXT NOT NULL, password_hash TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, join_code TEXT UNIQUE NOT NULL, referee_code TEXT UNIQUE NOT NULL, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL REFERENCES events(id), at INTEGER NOT NULL, actor_name TEXT NOT NULL, type TEXT NOT NULL, message TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS audit_event_id ON audit(event_id, id);
    CREATE INDEX IF NOT EXISTS sessions_expiration ON sessions(expires_at);
  `);
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  if (process.env.TRUST_PROXY === 'loopback') app.set('trust proxy', 'loopback');
  const originSet = new Set(['capacitor://localhost', 'http://localhost', 'https://localhost', 'http://localhost:5173', 'http://127.0.0.1:5173', ...allowedOrigins.map((value) => value.trim()).filter(Boolean)]);
  app.use((req, res, next) => {
    const origin = req.get('origin');
    if (origin && originSet.has(origin)) {
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Access-Control-Max-Age', '600');
      res.vary('Origin');
    }
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.set('X-Content-Type-Options', 'nosniff');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use('/api', jsonCompression);
  app.use('/api', requestLimiter({ limit: apiRateLimit, clock }));
  app.use(express.json({ limit: '192kb', strict: true }));
  app.use('/api', (req, _res, next) => {
    if (req.method === 'POST' && (!req.body || Array.isArray(req.body) || typeof req.body !== 'object')) {
      return next(new HttpError(400, 'INVALID_JSON', '请求内容必须为 JSON 对象'));
    }
    next();
  });

  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  function userPublic(row) { return { id: row.id, username: row.username, displayName: row.display_name }; }
  function save(event) {
    compactStoredCommands(event);
    const body = serializeEvent(event);
    check(Buffer.byteLength(body) <= 4 * 1024 * 1024, '本场赛事数据已达到容量上限，请结束并创建新赛事', 'EVENT_CAPACITY');
    db.prepare('UPDATE events SET body = ? WHERE id = ?').run(body, event.id);
  }
  function audit(event, actor, type, message) {
    if (message) db.prepare('INSERT INTO audit (event_id,at,actor_name,type,message) VALUES (?,?,?,?,?)')
      .run(event.id, clock(), actor, type, type.startsWith('parallel-') ? message : roomMessage(event, message));
  }
  function read(eventId, userId) {
    const row = db.prepare('SELECT body FROM events WHERE id = ?').get(masterId(eventId));
    if (!row) fail(404, 'NOT_FOUND', '赛事不存在');
    const event = JSON.parse(row.body);
    if (!event.members[userId]) fail(403, 'FORBIDDEN', '请先使用入场码加入赛事');
    if (tickRooms(event, clock(), message => audit(event, '系统', 'timer', message))) save(event);
    selectRoom(event, userId, eventId);
    return event;
  }
  function result(event, user, requestedId = event.id) {
    const auditRows = isStaff(event, user.id) ? db.prepare('SELECT id,at,actor_name AS actorName,type,message FROM audit WHERE event_id = ? ORDER BY id DESC LIMIT 30').all(event.id) : [];
    return clientSnapshot(event, user, clock(), auditRows, requestedId);
  }
  function issueSession(user) {
    const token = randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(clock());
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash NOT IN (SELECT token_hash FROM sessions WHERE user_id = ? ORDER BY expires_at DESC, rowid DESC LIMIT 9)').run(user.id, user.id);
    db.prepare('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').run(hash(token), user.id, clock() + SESSION_LIFETIME);
    return { token, user };
  }
  const authLimit = requestLimiter({ limit: 20, clock, key: (req) => `${req.ip}:${String(req.body?.username ?? '').toLowerCase().slice(0, 32)}` });
  const authIpLimit = requestLimiter({ limit: authRateLimit, clock });
  const registerLimit = requestLimiter({ limit: registrationRateLimit, windowMs: 60 * 60_000, clock });

  app.get('/api/health', (_req, res) => res.json({ ok: true, serverTime: clock(), inviteTtlSeconds: inviteTtlMs / 1000, registrationCodeRequired: Boolean(publicRegistrationCode) }));
  app.post('/api/auth/register', authIpLimit, registerLimit, authLimit, (req, res) => {
    if (publicRegistrationCode) {
      const provided = typeof req.body.registrationCode === 'string' ? req.body.registrationCode : '';
      check(timingSafeEqual(Buffer.from(hash(provided), 'hex'), Buffer.from(hash(publicRegistrationCode), 'hex')),
        '请输入举办方提供的注册邀请码', 'REGISTRATION_CODE_REQUIRED', 403);
    }
    const username = text(req.body.username, '用户名', 3, 32).toLowerCase();
    check(/^[a-z0-9_\-.]+$/.test(username), '用户名只能包含字母、数字、下划线、点或短横线', 'INVALID_INPUT', 400);
    const displayName = text(req.body.displayName, '显示名称', 1, 32);
    const password = req.body.password;
    check(typeof password === 'string' && password.length >= 8 && password.length <= 128, '密码长度应为 8–128 个字符', 'INVALID_INPUT', 400);
    check(!db.prepare('SELECT id FROM users WHERE username = ?').get(username), '用户名已被使用', 'USERNAME_EXISTS');
    const salt = randomBytes(16).toString('hex');
    const passwordHash = `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
    const user = { id: id(), username, displayName };
    db.prepare('INSERT INTO users VALUES (?,?,?,?,?)').run(user.id, username, displayName, passwordHash, clock());
    res.status(201).json(issueSession(user));
  });
  app.post('/api/auth/login', authIpLimit, authLimit, (req, res) => {
    const username = String(req.body.username ?? '').trim().toLowerCase();
    const password = req.body.password;
    check(typeof password === 'string' && password.length <= 128, '用户名或密码不正确', 'INVALID_CREDENTIALS', 401);
    const row = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    const [salt, expected] = (row?.password_hash ?? `${'0'.repeat(32)}:${'0'.repeat(128)}`).split(':');
    const actual = scryptSync(password, salt, 64);
    check(row && timingSafeEqual(actual, Buffer.from(expected, 'hex')), '用户名或密码不正确', 'INVALID_CREDENTIALS', 401);
    res.json(issueSession(userPublic(row)));
  });

  app.use('/api', (req, _res, next) => {
    const token = req.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return next(new HttpError(401, 'UNAUTHORIZED', '请先登录'));
    const row = db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?').get(hash(token), clock());
    if (!row) return next(new HttpError(401, 'UNAUTHORIZED', '登录已失效，请重新登录'));
    req.user = userPublic(row); req.tokenHash = hash(token); next();
  });
  app.get('/api/auth/me', (req, res) => res.json({ user: req.user }));
  app.post('/api/auth/logout', (req, res) => { db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.tokenHash); res.json({ ok: true }); });

  app.get('/api/events', (req, res) => {
    const events = db.prepare(`SELECT e.id, json_extract(e.body, '$.name') AS name,
      json_extract(e.body, '$.format') AS format, json_extract(e.body, '$.bestOf') AS bestOf,
      json_extract(e.body, '$.tournament') AS tournament, json_type(e.body, '$.parallel') AS parallel,
      json_extract(e.body, '$.parallel.referees') AS referees,
      json_extract(e.body, '$.cup.currentTeamMatchId') AS fixtureA,
      json_extract(e.body, '$.parallel.other.currentTeamMatchId') AS fixtureB,
      json_extract(e.body, '$.parallel.dynamic') AS dynamic,
      (SELECT json_group_object(r.key, json_extract(r.value, '$.currentTeamMatchId'))
        FROM json_each(e.body, '$.parallel.extra') r) AS extra,
      json_extract(e.body, '$.status') AS status, member.value AS role,
      json_array_length(e.body, '$.players') AS playerCount
      FROM events e, json_each(e.body, '$.members') member WHERE member.key = ? ORDER BY e.rowid DESC`).all(req.user.id)
      .map(({ tournament, ...event }) => tournament ? { ...event, tournament: JSON.parse(tournament) } : event)
      .flatMap(entry => staffEntries(entry, req.user.id, req.query.combined === '1'));
    res.json({ events, pollAfterMs: 15000 });
  });
  function dispatchList(user) {
    const events = db.prepare("SELECT body FROM events WHERE json_extract(body, '$.ownerId') = ? ORDER BY rowid DESC")
      .all(user.id).map(row => dispatchInfo(JSON.parse(row.body), clock())).filter(Boolean);
    return { events };
  }
  app.get('/api/parallel', (req, res) => res.json(dispatchList(req.user)));
  app.post('/api/events/:eventId/parallel', (req, res) => {
    transaction(() => {
      const event = read(req.params.eventId, req.user.id);
      check(event.id === req.params.eventId, '请从主赛事分配场次');
      const message = assignRoomB(event, req.user, req.body, clock());
      save(event); audit(event, req.user.displayName, req.body.operation === 'withdraw' ? 'parallel-withdraw' : 'parallel-assign', message);
    });
    res.json(dispatchList(req.user));
  });
  app.post('/api/events', (req, res) => {
    const event = createEvent(req.body, req.user, clock());
    transaction(() => {
      const ownedCount = db.prepare("SELECT COUNT(*) AS n FROM events WHERE json_extract(body, '$.ownerId') = ?").get(req.user.id).n;
      check(ownedCount < maxEventsPerOwner, `每位举办方最多保存 ${maxEventsPerOwner} 场赛事，请联系管理员归档`, 'EVENT_LIMIT');
      db.prepare('INSERT INTO events VALUES (?,?,?,?)').run(event.id, event.joinCode, event.refereeCode, JSON.stringify(event));
      audit(event, req.user.displayName, 'create', '举办方创建赛事，等待选手加入');
    });
    res.status(201).json(result(event, req.user));
  });
  app.post('/api/events/join', (req, res) => {
    const code = text(req.body.code, '入场码', 4, 40).toUpperCase();
    const event = transaction(() => {
      const row = db.prepare('SELECT body FROM events WHERE join_code = ? OR referee_code = ?').get(code, code);
      check(row, '入场码不正确', 'INVALID_JOIN_CODE', 404);
      const event = JSON.parse(row.body);
      const role = code === event.refereeCode ? 'referee' : 'player';
      const already = event.members[req.user.id];
      if (already && (role === 'referee' ? ['owner', 'referee'].includes(already) : event.players.some((player) => player.id === req.user.id))) return event;
      check(already || Object.keys(event.members).length < 80, '本场赛事成员已达到上限', 'EVENT_CAPACITY');
      if (role === 'player' && !event.players.some((player) => player.id === req.user.id)) {
        check(event.status === 'lobby', '赛事已锁定名单，无法新增选手');
        check(event.players.length < 64, '本场赛事最多 64 名选手');
        event.players.push({ id: req.user.id, name: req.user.displayName, seed: event.players.length + 1 });
      }
      if (already !== 'owner' && !(already === 'referee' && role === 'player')) event.members[req.user.id] = role;
      if (role === 'referee') onStaffJoin(event, clock());
      markChanged(event, true); save(event); audit(event, req.user.displayName, 'join', `${req.user.displayName} 以${role === 'referee' ? '裁判' : '选手'}身份加入`);
      return event;
    });
    res.json(result(event, req.user));
  });
  app.get('/api/events/:eventId', (req, res) => {
    const event = transaction(() => read(req.params.eventId, req.user.id));
    if (typeof req.query.since === 'string' && /^\d+$/.test(req.query.since) && Number(req.query.since) === event.revision) {
      res.json({ unchanged: true, serverTime: clock(), version: event.revision, controller: controllerStatus(event, clock()), pollAfterMs: clientInterval(event, req.user.id) });
    } else res.json(result(event, req.user, req.params.eventId));
  });
  app.post('/api/events/:eventId/referee-room', (req, res) => {
    const event = transaction(() => {
      const event = read(req.params.eventId, req.user.id);
      const message = setReferee(event, req.user, req.body, clock());
      markChanged(event);
      save(event);
      audit(event, req.user.displayName, 'referee-' + req.body.operation, message);
      return event;
    });
    res.json(result(event, req.user, req.params.eventId));
  });
  app.post('/api/events/:eventId/actions', (req, res) => {
    const event = transaction(() => {
      const event = read(req.params.eventId, req.user.id);
      const message = roomAction(event, req.user, req.body, clock(), inviteTtlMs);
      save(event); audit(event, req.user.displayName, req.body.type, message); return event;
    });
    res.json(result(event, req.user, req.params.eventId));
  });
  app.post('/api/events/:eventId/controller/heartbeat', (req, res) => {
    const event = transaction(() => {
      const event = read(req.params.eventId, req.user.id);
      heartbeatController(event, req.user.id, req.body.deviceId, clock(), req.body.warmupRemainingSeconds);
      // Heartbeats only keep the device visible. In particular, a warming or busy device cannot claim work.
      save(event); return event;
    });
    res.json({ ok: true, serverTime: clock(), pollAfterMs: 5000, controller: controllerStatus(event, clock()) });
  });
  app.post('/api/events/:eventId/controller/poll', (req, res) => {
    const { event, command } = transaction(() => {
      const event = read(req.params.eventId, req.user.id);
      const command = pollController(event, req.user.id, req.body.deviceId, clock());
      if (command) {
        markChanged(event);
        audit(event, req.user.displayName, 'command-claimed', `控制设备已领取${command.type === 'start_match' ? '开赛' : '取码'}指令`);
      }
      save(event); return { event, command };
    });
    const common = { serverTime: clock(), command, pollAfterMs: pollAfterMs(event, true) };
    res.json(req.body.compact === true ? { ...common, state: compactControllerState(event) } : { ...common, snapshot: result(event, req.user, req.params.eventId) });
  });
  app.post('/api/events/:eventId/controller/ack', (req, res) => {
    const event = transaction(() => {
      const event = read(req.params.eventId, req.user.id);
      const ack = acknowledge(event, req.user.id, req.body, clock(), inviteTtlMs);
      if (!ack.duplicate) { markChanged(event); save(event); audit(event, req.user.displayName, 'command-ack', ack.message); }
      return event;
    });
    res.json(req.body.compact === true ? { ok: true, serverTime: clock() } : result(event, req.user, req.params.eventId));
  });
  app.post('/api/events/:eventId/controller/release', (req, res) => {
    transaction(() => {
      const event = read(req.params.eventId, req.user.id);
      check(event.ownerId === req.user.id, '只有举办方可以释放控制设备', 'FORBIDDEN', 403);
      if (!event.controller.deviceId) return;
      check(event.controller.deviceId === req.body.deviceId, '不能释放另一台设备的控制权', 'CONTROLLER_MISMATCH');
      const round = event.round;
      for (const item of event.commands) {
        if (['pending', 'executing'].includes(item.status) && (!item.deviceId || item.deviceId === req.body.deviceId)) {
          if (item.roundId === round?.id) {
            if (item.type === 'capture_invite') round.inviteRetryRequired = true;
            else round.status = item.status === 'executing' ? 'start_uncertain' : 'seated';
            round.lastError = '房主设备已停止，请裁判核实当前游戏状态后继续';
          }
          item.status = 'cancelled'; item.finishedAt = clock(); item.error = '控制设备主动停止';
        }
      }
      if (round?.status === 'countdown') { round.status = 'seated'; round.startAt = null; }
      event.controller = { deviceId: null, lastSeen: 0 }; markChanged(event); save(event);
      audit(event, req.user.displayName, 'controller-release', '举办方停止房主设备并释放控制权');
    });
    res.json({ ok: true, serverTime: clock() });
  });
  app.post('/api/events/:eventId/controller/check', (req, res) => {
    const value = transaction(() => {
      const event = read(req.params.eventId, req.user.id);
      check(event.ownerId === req.user.id, '只有举办方可以检查控制指令', 'FORBIDDEN', 403);
      const command = event.commands.find((item) => item.id === req.body.commandId);
      const allowed = Boolean(command && command.status === 'executing' && command.expiresAt > clock()
        && command.deviceId === req.body.deviceId && event.controller.deviceId === req.body.deviceId
        && event.round?.id === command.roundId && !event.paused && bpComplete(event)
        && (command.type === 'start_match' ? event.round.status === 'starting' : captureInviteAllowed(event, command.purpose)));
      if (allowed) { event.controller.lastSeen = clock(); save(event); }
      return { allowed, reason: allowed ? '' : '指令已取消、暂停、过期或当前小局已变化', serverTime: clock() };
    });
    res.json(value);
  });
  app.get('/api/events/:eventId/audit', (req, res) => {
    const event = transaction(() => {
      const value = read(req.params.eventId, req.user.id);
      check(isStaff(value, req.user.id), '只有裁判可以导出操作记录', 'FORBIDDEN', 403);
      return value;
    });
    const rows = db.prepare('SELECT id,at,actor_name AS actorName,type,message FROM audit WHERE event_id = ? ORDER BY id').all(event.id);
    res.json({ eventId: event.id, name: event.name, audit: rows });
  });
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'NOT_FOUND', '接口不存在')));
  if (existsSync(staticDir)) {
    app.use(staticCompression(staticDir));
    app.use(express.static(staticDir, { setHeaders: staticCacheHeaders }));
    app.get('/{*path}', (_req, res) => res.sendFile(resolve(staticDir, 'index.html'), { headers: { 'Cache-Control': 'no-cache' } }));
  }
  app.use((error, _req, res, _next) => {
    const status = error instanceof HttpError ? error.status : error.type === 'entity.parse.failed' ? 400 : error.type === 'entity.too.large' ? 413 : 500;
    const code = error.code && error instanceof HttpError ? error.code : status === 400 ? 'INVALID_JSON' : 'INTERNAL_ERROR';
    const message = error instanceof HttpError ? error.message : status === 400 ? '请求数据格式不正确' : status === 413 ? '提交内容过大' : '服务处理失败，请重试';
    if (status === 500) console.error('[server]', error.message);
    res.status(status).json({ error: { code, message }, message });
  });
  return { app, db, close: () => db.close() };
}
