import { randomUUID } from 'node:crypto';
import { validateConfig } from './adb.mjs';

const delay = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(new Error('控制已停止'));
  const timer = setTimeout(done, ms);
  function done() { signal?.removeEventListener('abort', abort); resolve(); }
  function abort() { clearTimeout(timer); signal?.removeEventListener('abort', abort); reject(new Error('控制已停止')); }
  signal?.addEventListener('abort', abort, { once: true });
});
export function normalizeServer(input) {
  const url = new URL(input);
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('请填写服务器根地址');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) throw new Error('公网服务器必须使用 HTTPS');
  return url.origin;
}
export async function api(server, path, token = '', body, signal) {
  const timeout = AbortSignal.timeout(7000);
  const response = await fetch(server + '/api' + path, { method: body === undefined ? 'GET' : 'POST', redirect: 'error',
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  const value = await response.json();
  if (!response.ok) {
    const error = new Error(value.message || value.error?.message || `服务器请求失败 (${response.status})`);
    error.status = response.status; error.code = value.error?.code;
    throw error;
  }
  return value;
}

export class HostController {
  constructor({ device, clipboard, request = api, sleep = delay, now = Date.now, deviceId = `adb-${randomUUID()}` }) {
    Object.assign(this, { device, clipboard, request, sleep, now, deviceId });
    this.account = null; this.session = null; this.task = null; this.error = ''; this.action = '尚未启用';
    this.lastContact = 0; this.heartbeatTask = null; this.busy = false; this.generation = 0;
  }
  async login(server, username, password) {
    if (this.session || this.busy) throw new Error('请先停止控制再切换账号');
    const base = normalizeServer(server);
    const value = await this.request(base, '/auth/login', '', { username, password });
    this.account = { server: base, token: value.token, user: value.user };
    return value.user;
  }
  async events() {
    if (!this.account) throw new Error('请先登录举办方账号');
    const { events } = await this.request(this.account.server, '/events', this.account.token);
    return events.filter(event => event.role === 'owner' && event.tournament?.matchMode !== 'manual');
  }
  status() {
    const session = this.session;
    return { running: !!session, starting: this.busy, connected: !!session && this.lastContact > this.now() - 20000,
      warmingSeconds: session ? Math.max(0, Math.ceil((session.readyAt - this.now()) / 1000)) : 0,
      action: this.action, error: this.error, eventId: session?.eventId || '', serial: session?.config.serial || '',
      user: this.account?.user || null, server: this.account?.server || '', lastContact: this.lastContact };
  }
  control(session, operation, body = {}, detached = false) {
    return this.request(session.account.server, `/events/${encodeURIComponent(session.eventId)}/controller/${operation}`, session.account.token,
      { deviceId: this.deviceId, compact: true, ...body }, detached ? undefined : session.abort.signal);
  }
  async start(eventId, config) {
    if (this.session || this.busy) throw new Error('控制已经启动或正在切换');
    if (!this.account) throw new Error('请先登录举办方账号');
    const selected = validateConfig(config);
    const generation = ++this.generation;
    const account = this.account;
    const current = () => { if (generation !== this.generation) throw new Error('启用已取消'); };
    this.busy = true;
    try {
      const state = await this.request(account.server, `/events/${encodeURIComponent(eventId)}`, account.token);
      current();
      if (!state.capabilities.isOwner) throw new Error('此账号不是该赛事举办方');
      await this.device.assertGame(selected);
      current();
      const session = { account, eventId, config: selected, readyAt: this.now() + 65000, abort: new AbortController(), pendingAck: null };
      this.lastContact = 0; this.error = ''; this.action = '正在连接服务器';
      await this.control(session, 'heartbeat', { warmupRemainingSeconds: 65 });
      if (generation !== this.generation) { await this.control(session, 'release', {}, true); throw new Error('启用已取消'); }
      this.session = session; this.lastContact = this.now();
      this.action = '已连接，等待 65 秒旧码失效';
      this.task = this.loop(session).catch(error => { if (this.session === session) { this.error = error.message; void this.stop(); } });
      this.heartbeatTask = this.heartbeatLoop(session);
    } finally { this.busy = false; }
  }
  alive(session) { if (this.session !== session || session.abort.signal.aborted) throw new Error('控制已停止'); }
  async heartbeatLoop(session) {
    while (this.session === session) {
      try {
        await this.sleep(5000, session.abort.signal); this.alive(session);
        await this.control(session, 'heartbeat', { warmupRemainingSeconds: Math.max(0, Math.ceil((session.readyAt - this.now()) / 1000)) });
        this.lastContact = this.now();
      } catch (error) {
        if (this.session !== session) return;
        this.error = error.message;
        if ([401, 403, 404].includes(error.status) || error.code === 'CONTROLLER_BUSY') { await this.stop(); return; }
      }
    }
  }
  async loop(session) {
    while (this.session === session) {
      try {
        if (this.now() < session.readyAt) { await this.sleep(1000, session.abort.signal); continue; }
        if (session.pendingAck) {
          const pending = session.pendingAck;
          try { await this.control(session, 'ack', pending.payload); this.lastContact = this.now(); session.pendingAck = null; }
          catch (error) {
            if (++pending.attempts >= 3 || [401, 403, 404].includes(error.status)) {
              this.error = '回执未被确认，控制已停止；不会重复点击。请裁判核对游戏状态。'; await this.stop(); return;
            }
            this.error = '回执传送失败，正在重试回执（不重复点击）';
            await this.sleep(1500, session.abort.signal);
          }
          continue;
        }
        const requestedAt = this.now();
        const response = await this.control(session, 'poll'); this.alive(session); this.lastContact = this.now();
        if (response.command) {
          const command = response.command;
          if (!['capture_invite', 'start_match'].includes(command.type) || !command.id || !Number.isFinite(response.serverTime) || !Number.isFinite(command.expiresAt)) throw new Error('服务器命令格式错误');
          const deadline = requestedAt + command.expiresAt - response.serverTime;
          this.error = '';
          let payload;
          try { payload = { success: true, ...await this.execute(session, command, deadline) }; }
          catch (error) { payload = { success: false, error: error.message.slice(0, 230) }; this.error = payload.error; }
          this.alive(session);
          session.pendingAck = { attempts: 0, payload: { commandId: command.id, ...payload } };
          continue;
        }
        this.action = '已连接，等待裁判请求取码或授权开赛';
        await this.sleep(Math.max(1000, Math.min(8000, response.pollAfterMs || 5000)), session.abort.signal);
      } catch (error) {
        if (this.session !== session) return;
        this.error = error.message;
        if ([401, 403, 404].includes(error.status) || error.code === 'CONTROLLER_BUSY') { await this.stop(); return; }
        await this.sleep(5000, session.abort.signal).catch(() => {});
      }
    }
  }
  async execute(session, command, deadline) {
    const check = async () => {
      this.alive(session);
      if (this.now() >= deadline) throw new Error('指令已超时，停止点击');
      const permission = await this.control(session, 'check', { commandId: command.id });
      this.alive(session);
      if (!permission.allowed || this.now() >= deadline) throw new Error('裁判授权已取消或过期，停止点击');
      this.lastContact = this.now();
    };
    const tap = async key => { await check(); await this.device.tap(session.config, key, session.abort.signal, check); };
    if (command.type === 'start_match') {
      this.action = '执行裁判授权的开始点击'; await tap('start');
      this.action = '已点击开始，实际开赛请裁判确认'; return {};
    }
    this.action = '打开邀请面板并读取新码';
    await check();
    await this.clipboard.clear(`HYS-${randomUUID()}`, session.abort.signal, deadline);
    // The invitation may be generated when its panel opens, before Copy is tapped.
    const copiedAt = this.now();
    await tap('invite'); await this.sleep(650, session.abort.signal);
    await tap('copy');
    const until = Math.min(deadline - 1500, this.now() + 7000);
    let invitation = '';
    while (this.now() < until) {
      await this.sleep(350, session.abort.signal); this.alive(session);
      const text = await this.clipboard.read(session.abort.signal, until);
      if (text.length <= 1500 && /888:\/火影忍者#【[^】]+】/.test(text)) { invitation = text; break; }
    }
    if (!invitation) throw new Error('未收到模拟器同步的新邀请码，请检查 MuMu 剪贴板同步和复制按钮位置；回到房间后重试');
    // Current MuMu/game closes this panel after copy. An extra tap would hit unrelated room controls.
    if (session.config.closeMode === 'tap') await tap('dismiss');
    this.action = '邀请码已读取，正在回传（原文不保存）';
    return { inviteText: invitation, ageSeconds: Math.ceil((this.now() - copiedAt) / 1000) };
  }
  async stop() {
    this.generation += 1;
    const session = this.session;
    this.session = null;
    if (!session) return;
    session.abort.abort(); this.action = '已停止本地控制'; this.lastContact = 0;
    try { await this.control(session, 'release', {}, true); }
    catch { this.error = '本地已停止；服务器释放请求未确认，请等待约 20 秒租约过期后切换设备'; }
  }
  async logout() { await this.stop(); this.account = null; }
}
