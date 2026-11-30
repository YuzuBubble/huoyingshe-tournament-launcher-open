import test from 'node:test';
import assert from 'node:assert/strict';
import { AdbDevice, WindowsClipboard, validateConfig, gameDisplay } from '../host-controller/adb.mjs';
import { HostController, normalizeServer } from '../host-controller/controller.mjs';
import { createLocalApp } from '../host-controller/server.mjs';

const configuration = () => ({ serial: 'emulator-5554', gamePackage: 'com.tencent.KiHan', width: 1280, height: 720,
  displayId: 2, physicalDisplayId: '4619827767814508545',
  closeMode: 'tap',
  points: { invite: { x: .2, y: .2 }, copy: { x: .4, y: .4 }, start: { x: .9, y: .9 }, dismiss: { x: .8, y: .1 } } });
const invitation = '888:/火影忍者#【仅本地隔离测试】,复制链接打开游戏,和我切磋吧';

function fixture({ allowed = () => true, clipboardText = invitation, failAck = 0 } = {}) {
  let now = 1_800_000_000_000;
  const calls = [], taps = [], clipboardReads = [], waits = [];
  const device = { assertGame: async () => {}, tap: async (_config, key, signal, authorize) => {
    if (signal.aborted) throw new Error('stopped'); await authorize(); taps.push(key);
  } };
  const clipboard = { clear: async marker => calls.push({ marker }), read: async () => { clipboardReads.push(now); return clipboardText; } };
  const controller = new HostController({ device, clipboard, now: () => now,
    request: async (_server, path, _token, body) => {
      calls.push({ path, body });
      if (path.endsWith('/check')) return { allowed: allowed(), serverTime: now };
      if (path.endsWith('/ack') && failAck-- > 0) throw new Error('temporary unavailable');
      return { ok: true, serverTime: now, command: null, pollAfterMs: 5000 };
    }, sleep: async ms => { now += ms; waits.push(ms); }, deviceId: 'adb-test-device' });
  const session = { account: { server: 'https://test.invalid', token: 'test-token' }, eventId: 'event', config: configuration(),
    readyAt: now, abort: new AbortController(), pendingAck: null };
  controller.session = session;
  return { controller, session, calls, taps, clipboardReads, waits, now: () => now, tick: ms => { now += ms; } };
}

test('模拟器适配不接纳 USB 序列号，配置不包含任意 ADB 命令', () => {
  assert.throws(() => validateConfig({ ...configuration(), serial: 'USB-EXAMPLE' }), /本机模拟器/);
  assert.throws(() => validateConfig({ ...configuration(), gamePackage: 'com.tencent.KiHan;reboot' }), /包名/);
  assert.throws(() => validateConfig({ ...configuration(), points: {} }), /标记/);
  assert.deepEqual(validateConfig({ ...configuration(), shell: 'reboot' }), configuration());
  assert.equal(normalizeServer('https://192.0.2.10/'), 'https://192.0.2.10');
  assert.throws(() => normalizeServer('http://public.invalid'), /HTTPS/);
});

test('ADB 前台系统弹窗或分辨率变化时不注入点击，取消授权在设备校验后仍会再次检查', async () => {
  const commands = [];
  let focused = 'com.android.systemui', width = 1280;
  const png = Buffer.alloc(24); Buffer.from('89504e470d0a1a0a', 'hex').copy(png); png.writeUInt32BE(720, 20);
  const device = new AdbDevice({ execute: async (_binary, args) => {
    commands.push(args);
    if (args.includes('getprop')) return { stdout: '1\n' };
    if (args.includes('window')) return { stdout: `Display: mDisplayId=2 (organized)\n mCurrentFocus=Window{123 u0 ${focused}/.Activity}` };
    if (args.includes('display')) return { stdout: "mViewports=[DisplayViewport{valid=true, displayId=2, uniqueId='local:4619827767814508545'}]" };
    if (args.includes('screencap')) { png.writeUInt32BE(width, 16); return { stdout: png }; }
    return { stdout: '' };
  } });
  await assert.rejects(device.tap(configuration(), 'start'), /前台不是/);
  focused = 'com.tencent.KiHan'; width = 720;
  await assert.rejects(device.tap(configuration(), 'start'), /分辨率变化/);
  width = 1280;
  await assert.rejects(device.tap(configuration(), 'start', undefined, async () => { throw new Error('撤销'); }), /撤销/);
  assert.equal(commands.filter(args => args.includes('tap')).length, 0);
  await device.tap(configuration(), 'start');
  assert.deepEqual(commands.at(-1), ['-s', 'emulator-5554', 'shell', 'input', '-d', '2', 'tap', '1152', '648']);
  assert.ok(commands.some(args => args.includes('screencap') && args.includes('4619827767814508545')));
});

test('取码只执行邀请/复制/关闭，返回原文和保守年龄，每次点击前重验裁判授权', async () => {
  const f = fixture();
  const result = await f.controller.execute(f.session, { id: 'command', type: 'capture_invite' }, f.now() + 30000);
  assert.deepEqual(f.taps, ['invite', 'copy', 'dismiss']);
  assert.equal(result.inviteText, invitation);
  assert.ok(result.ageSeconds >= 1);
  assert.ok(f.calls.filter(item => item.path?.endsWith('/check')).length >= 6);
  assert.equal(f.clipboardReads.length, 1);
  assert.match(f.calls.find(item => item.marker).marker, /^HYS-/);
});

test('裁判撤销和过期指令不点击也不读取剪贴板', async () => {
  const denied = fixture({ allowed: () => false });
  await assert.rejects(denied.controller.execute(denied.session, { id: 'cmd', type: 'start_match' }, denied.now() + 30000), /取消/);
  assert.deepEqual(denied.taps, []); assert.deepEqual(denied.clipboardReads, []);
  const expired = fixture();
  await assert.rejects(expired.controller.execute(expired.session, { id: 'cmd', type: 'capture_invite' }, expired.now()), /超时/);
  assert.deepEqual(expired.taps, []); assert.equal(expired.calls.length, 0);
});

test('剪贴板不同步时超时回报失败，不把旧的其他文本当邀请码，不重复复制', async () => {
  const f = fixture({ clipboardText: 'unrelated clipboard value' });
  await assert.rejects(f.controller.execute(f.session, { id: 'cmd', type: 'capture_invite' }, f.now() + 30000), /未收到/);
  assert.deepEqual(f.taps, ['invite', 'copy']);
  assert.ok(f.clipboardReads.length > 1);
});

test('复制自动关闭是默认模式，不要求或执行多余关闭点击', async () => {
  const f = fixture();
  const config = { ...configuration(), closeMode: undefined, points: { ...configuration().points } };
  delete config.points.dismiss;
  f.session.config = validateConfig(config);
  assert.equal(f.session.config.closeMode, 'auto');
  await f.controller.execute(f.session, { id: 'command', type: 'capture_invite' }, f.now() + 30000);
  assert.deepEqual(f.taps, ['invite', 'copy']);
});

test('停止会中断尚未完成的设备操作，并向服务器释放原设备租约', async () => {
  const f = fixture();
  await f.controller.stop();
  assert.equal(f.session.abort.signal.aborted, true);
  assert.equal(f.controller.status().running, false);
  assert.ok(f.calls.some(item => item.path?.endsWith('/release')));
  await assert.rejects(f.controller.execute(f.session, { id: 'cmd', type: 'start_match' }, f.now() + 30000), /停止/);
  assert.deepEqual(f.taps, []);
});

test('回执失败只重传回执，连续失败停止控制，绝不再次点击游戏', async () => {
  const f = fixture({ failAck: 3 });
  f.session.pendingAck = { attempts: 0, payload: { commandId: 'already-executed', success: true } };
  await f.controller.loop(f.session);
  assert.equal(f.calls.filter(item => item.path?.endsWith('/ack')).length, 3);
  assert.deepEqual(f.taps, []);
  assert.equal(f.controller.session, null);
});

test('启用期间按停止会取消启用，不会在异步响应后悄悄开始控制', async () => {
  const f = fixture();
  f.controller.session = null;
  f.controller.account = f.session.account;
  let resolveState;
  f.controller.request = async () => new Promise(resolve => { resolveState = resolve; });
  const start = f.controller.start('event', configuration());
  await f.controller.stop();
  resolveState({ capabilities: { isOwner: true } });
  await assert.rejects(start, /取消/);
  assert.equal(f.controller.session, null);
});

test('启用立即登记65秒预热心跳，预热期间不领取命令', async () => {
  const calls = [];
  const host = new HostController({ device: { assertGame: async () => {} }, clipboard: {},
    now: () => 1800000000000, sleep: (_ms, signal) => new Promise(resolve => signal.addEventListener('abort', resolve, { once: true })),
    request: async (_server, path, _token, body) => {
      calls.push({ path, body });
      return path.endsWith('/heartbeat') || path.endsWith('/release') ? { ok: true } : { capabilities: { isOwner: true } };
    } });
  host.account = { server: 'https://test.invalid', token: 'fake' };
  await host.start('event', configuration());
  assert.equal(host.status().warmingSeconds, 65);
  assert.equal(host.status().connected, true);
  assert.equal(calls.find(call => call.path.endsWith('/heartbeat')).body.warmupRemainingSeconds, 65);
  assert.equal(calls.some(call => call.path.endsWith('/poll')), false);
  await host.stop();
});

test('本地 WebUI 只能使用本机 Host 与 CSRF 请求；不向页面暴露 token', async t => {
  const f = fixture(); f.controller.session = null;
  // Use an ephemeral server port, then pass it to a fresh app to enforce the real Host header.
  const { createServer } = await import('node:http');
  const server = createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  server.on('request', createLocalApp({ controller: f.controller, device: { devices: async () => [] }, port }));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${port}`;
  const bootstrap = await fetch(base + '/api/bootstrap').then(r => r.json());
  assert.equal(JSON.stringify(bootstrap).includes('test-token'), false);
  const post = headers => fetch(base + '/api/stop', { method: 'POST', headers });
  assert.equal((await post({})).status, 403);
  assert.equal((await post({ Origin: 'https://evil.invalid', 'X-Host-CSRF': bootstrap.csrf })).status, 403);
  assert.equal((await post({ 'X-Host-CSRF': bootstrap.csrf })).status, 200);
  // Node fetch normalizes Host, so send a raw HTTP header for DNS-rebinding coverage.
  const { get } = await import('node:http');
  const hostStatus = await new Promise((resolve, reject) => get(base + '/api/bootstrap', { headers: { Host: 'evil.invalid' } }, response => { response.resume(); resolve(response.statusCode); }).on('error', reject));
  assert.equal(hostStatus, 403);
  const page = await fetch(base + '/'); assert.equal(page.status, 200);
  assert.match(await page.text(), /模拟器房主/);
});

test('MuMu 多屏映射游戏到正确 logical/physical ID，不把 launcher 作为游戏截图', async () => {
  const windows = 'Display: mDisplayId=0 (organized)\n mCurrentFocus=null\n mFocusedApp=ActivityRecord{123 u0 app.lawnchair/.Launcher}\n' +
    'Display: mDisplayId=2 (organized)\n mCurrentFocus=Window{e4f u0 com.tencent.KiHan/com.tencent.KiHan.MainActivity}\n' +
    'Display: mDisplayId=3 (organized)\n mCurrentFocus=null\n';
  const displays = "mViewports=[DisplayViewport{valid=true, displayId=0, uniqueId='local:4619827820427265280'}, DisplayViewport{valid=true, displayId=2, uniqueId='local:4619827767814508545'}]";
  assert.deepEqual(gameDisplay(windows, displays, 'com.tencent.KiHan'), { displayId: 2, physicalDisplayId: '4619827767814508545' });
  assert.throws(() => gameDisplay(windows.replace('mCurrentFocus=Window{e4f u0 com.tencent.KiHan/com.tencent.KiHan.MainActivity}', 'mCurrentFocus=Window{e4f u0 com.android.systemui/.Dialog}'), displays, 'com.tencent.KiHan'), /前台不是/);
  const device = new AdbDevice({ execute: async (_file, args) => ({ stdout: args.includes('ro.kernel.qemu') ? '' : args.includes('ro.product.cpu.abi') ? 'x86_64' : 'displayName="mumuscreen001"' }) });
  await device.verify('127.0.0.1:16384');
  await assert.rejects(device.verify('USB-EXAMPLE'), /本机模拟器/);
});

test('Windows 剪贴板瞬时占用可有限重试，失败保留阶段和进程状态但不泄漏原文', async () => {
  let attempts = 0;
  const clipboard = new WindowsClipboard({ platform: 'win32', pause: async () => {}, execute: async (...args) => {
    assert.equal(args.length, 3, 'promisify(execFile) must not receive an extra undefined callback argument');
    if (++attempts === 1) throw Object.assign(new Error('contains private stdout'), { code: 1, killed: false, signal: null, stdout: 'private value' });
    return { stdout: Buffer.from(invitation).toString('base64') };
  } });
  assert.equal(await clipboard.read(), invitation);
  assert.equal(attempts, 2);
  assert.equal(clipboard.lastFailure, null);
  const failing = new WindowsClipboard({ platform: 'win32', pause: async () => {}, executeInput: async () => {
    throw Object.assign(new Error('private command text'), { code: 'ETIMEDOUT', killed: true, signal: 'SIGTERM', stdout: invitation });
  } });
  await assert.rejects(failing.clear('HYS-1234'), error => {
    assert.match(error.message, /写入标记.*ETIMEDOUT.*killed=true.*SIGTERM/);
    assert.doesNotMatch(JSON.stringify(error), /火影忍者|private command/);
    return true;
  });
});

test('写入标记使用Windows clip.exe标准输入，UTF16无BOM，无shell或PowerShell Set-Clipboard', async () => {
  const marker = 'HYS-12345678-1234-1234-1234-123456789012';
  let wrote = false;
  const clipboard = new WindowsClipboard({ platform: 'win32', execute: async () => { throw new Error('不应启动 PowerShell 写入'); },
    executeInput: async (file, args, options, input) => {
      assert.equal(file, 'clip.exe'); assert.deepEqual(args, []);
      assert.equal(input.toString('utf16le'), marker);
      assert.equal(options.windowsHide, true);
      assert.equal('shell' in options, false);
      wrote = true; return { stdout: '' };
    } });
  await clipboard.clear(marker);
  assert.equal(wrote, true);
});

test('Windows 剪贴板重试受原命令deadline和停止约束，不额外延长期限', async () => {
  let now = 1000, calls = 0;
  const timeouts = [];
  const clipboard = new WindowsClipboard({ platform: 'win32', now: () => now, pause: async ms => { now += ms; },
    execute: async (_file, _args, options) => {
      calls += 1; timeouts.push(options.timeout); now += options.timeout;
      throw Object.assign(new Error('timeout'), { killed: true, signal: 'SIGTERM' });
    } });
  await assert.rejects(clipboard.read(undefined, 1400), /killed=true/);
  assert.equal(calls, 1); assert.deepEqual(timeouts, [400]);
  const abort = new AbortController(); abort.abort();
  await assert.rejects(clipboard.read(abort.signal, 5000), /控制已停止/);
  assert.equal(calls, 1);
});
