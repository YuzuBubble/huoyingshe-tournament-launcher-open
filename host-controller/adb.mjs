import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const execInput = (file, args, options, input) => new Promise((resolve, reject) => {
  const child = execFile(file, args, options, (error, stdout, stderr) => error ? reject(error) : resolve({ stdout, stderr }));
  child.stdin.once('error', error => { child.kill(); reject(error); });
  child.stdin.end(input);
});
export const pointNames = ['invite', 'copy', 'start', 'dismiss'];
export function validateConfig(value) {
  if (!/^(?:emulator-\d+|127\.0\.0\.1:\d+|localhost:\d+)$/.test(value.serial ?? '')) throw new Error('只允许选取本机模拟器，不支持 USB 真机');
  if (!/^[a-zA-Z][\w]*(?:\.[\w]+)+$/.test(value.gamePackage ?? '')) throw new Error('游戏包名格式不正确');
  if (!Number.isInteger(value.width) || !Number.isInteger(value.height) || value.width < 100 || value.height < 100) throw new Error('请先读取模拟器截图');
  if (!Number.isInteger(value.displayId) || value.displayId < 0 || !/^\d{1,24}$/.test(value.physicalDisplayId ?? '')) throw new Error('请重新读取截图以确认游戏所在显示器');
  const closeMode = value.closeMode === 'tap' ? 'tap' : 'auto';
  const requiredPoints = pointNames.filter(key => key !== 'dismiss' || closeMode === 'tap');
  for (const key of requiredPoints) {
    const point = value.points?.[key];
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y) || point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1)
      throw new Error('请标记邀请、复制、开始位置；手动关面板模式还需标记关闭位置');
  }
  return { serial: value.serial, gamePackage: value.gamePackage, width: value.width, height: value.height,
    displayId: value.displayId, physicalDisplayId: value.physicalDisplayId, closeMode,
    points: Object.fromEntries(requiredPoints.map(key => [key, { x: value.points[key].x, y: value.points[key].y }])) };
}

/** MuMu uses several displays: input targets logical IDs while screencap requires the physical 64-bit string. */
export function gameDisplay(windowDump, displayDump, gamePackage) {
  const sections = windowDump.split(/(?:^|\n)\s*Display: mDisplayId=(\d+)[^\n]*\n/);
  const candidates = [];
  for (let index = 1; index < sections.length; index += 2) {
    const focus = sections[index + 1].match(/mCurrentFocus=Window\{[^\r\n]*?\s([A-Za-z][\w.]*)\//);
    if (focus?.[1] === gamePackage) candidates.push(Number(sections[index]));
  }
  if (sections.length === 1) {
    const focus = windowDump.match(/mCurrentFocus=Window\{[^\r\n]*?\s([A-Za-z][\w.]*)\//);
    if (focus?.[1] === gamePackage) candidates.push(0);
  }
  if (candidates.length !== 1) throw new Error(candidates.length ? '多个显示器同时运行该游戏，请只保留一个游戏窗口后校准' : '模拟器前台不是已配置游戏，已停止点击；请回到好友切磋房间');
  const displayId = candidates[0];
  const viewports = displayDump.match(/DisplayViewport\{[^}]+\}/g) || [];
  const viewport = viewports.find(value => new RegExp(`\\bdisplayId=${displayId}(?:,|\\s)`).test(value) && /valid=true/.test(value));
  const physicalDisplayId = viewport?.match(/uniqueId='local:(\d+)'/)?.[1];
  if (!physicalDisplayId) throw new Error('不能确认游戏显示器对应的截图设备，请检查 MuMu 版本与 ADB 设置');
  return { displayId, physicalDisplayId };
}

export class AdbDevice {
  constructor({ executable = process.env.HYS_ADB_PATH || 'adb', execute = exec } = {}) { this.executable = executable; this.execute = execute; }
  async run(args, signal, binary = false) {
    try {
      const { stdout } = await this.execute(this.executable, args, { windowsHide: true, timeout: 7000,
        signal, maxBuffer: 12 * 1024 * 1024, encoding: binary ? 'buffer' : 'utf8' });
      return stdout;
    } catch (error) {
      if (signal?.aborted) throw new Error('控制已停止');
      throw new Error(error.code === 'ENOENT' ? '未找到 adb，请设置 HYS_ADB_PATH 后重新启动本地工具' : 'ADB 操作失败或超时，请检查模拟器连接');
    }
  }
  async devices() {
    return (await this.run(['devices', '-l'])).split(/\r?\n/).flatMap(line => {
      const found = line.match(/^(emulator-\d+|127\.0\.0\.1:\d+|localhost:\d+)\s+device(?:\s|$)/);
      return found ? [{ serial: found[1], label: line.trim() }] : [];
    });
  }
  async connect(port) {
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('ADB 端口须为 1024–65535');
    await this.run(['connect', `127.0.0.1:${port}`]);
    return this.devices();
  }
  async verify(serial, signal) {
    if (!/^(?:emulator-\d+|127\.0\.0\.1:\d+|localhost:\d+)$/.test(serial ?? '')) throw new Error('请选择本机模拟器');
    const qemu = (await this.run(['-s', serial, 'shell', 'getprop', 'ro.kernel.qemu'], signal)).trim();
    if (qemu === '1') return;
    // MuMu Android 15 does not set ro.kernel.qemu; verify its compositor displays and emulator ABI instead.
    const abi = (await this.run(['-s', serial, 'shell', 'getprop', 'ro.product.cpu.abi'], signal)).trim();
    const displays = await this.run(['-s', serial, 'shell', 'dumpsys', 'SurfaceFlinger', '--display-id'], signal);
    if (!/^(?:x86|x86_64)$/.test(abi) || !/displayName="mumuscreen\d+"/.test(displays)) throw new Error('该设备没有标识为受支持的模拟器，已拒绝控制');
  }
  async display(serial, gamePackage, signal) {
    await this.verify(serial, signal);
    const windowDump = await this.run(['-s', serial, 'shell', 'dumpsys', 'window'], signal);
    const displayDump = await this.run(['-s', serial, 'shell', 'dumpsys', 'display'], signal);
    return gameDisplay(windowDump, displayDump, gamePackage);
  }
  async screenshot(serial, signal, gamePackage = 'com.tencent.KiHan') {
    const display = await this.display(serial, gamePackage, signal);
    const png = await this.run(['-s', serial, 'exec-out', 'screencap', '-d', display.physicalDisplayId, '-p'], signal, true);
    if (!Buffer.isBuffer(png) || png.length < 24 || png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('模拟器截图无效');
    return { ...display, png, width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
  }
  async assertGame(config, signal) {
    const frame = await this.screenshot(config.serial, signal, config.gamePackage);
    if (frame.displayId !== config.displayId || frame.physicalDisplayId !== config.physicalDisplayId) throw new Error('游戏所在显示器已变化，请停止控制并重新校准');
    if (frame.width !== config.width || frame.height !== config.height) throw new Error('模拟器方向或分辨率变化，请停止控制并重新校准');
  }
  async tap(config, key, signal, authorize = async () => {}) {
    await this.assertGame(config, signal);
    await authorize();
    const point = config.points[key];
    await this.run(['-s', config.serial, 'shell', 'input', '-d', String(config.displayId), 'tap', String(Math.min(config.width - 1, Math.round(point.x * config.width))),
      String(Math.min(config.height - 1, Math.round(point.y * config.height)))], signal);
  }
}

export class WindowsClipboard {
  constructor({ execute = exec, executeInput = execInput, platform = process.platform, now = Date.now, pause = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
    Object.assign(this, { execute, executeInput, platform, now, pause }); this.lastFailure = null;
  }
  async script(code, signal, deadline, operation) {
    // Clipboard can be briefly locked by MuMu/Safari automation. Retry inside the same STA process before
    // starting a second process; all attempts remain inside the controller command's original deadline.
    const script = "$ErrorActionPreference='Stop';for($hysAttempt=0;$hysAttempt -lt 3;$hysAttempt++){try{" + code +
      ";break}catch{if($hysAttempt -ge 2){throw};Start-Sleep -Milliseconds 100}}";
    return this.process('powershell.exe', ['-NoProfile', '-NonInteractive', '-Sta', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], signal, deadline, operation);
  }
  async process(file, args, signal, deadline, operation, input) {
    if (this.platform !== 'win32') throw new Error('当前剪贴板适配仅支持 Windows + MuMu 同步剪贴板');
    let failure;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (signal?.aborted) throw new Error('控制已停止');
      const remaining = deadline - this.now();
      if (remaining <= 0) break;
      const timeout = Math.max(1, Math.min(6000, Math.floor(remaining)));
      try {
        const options = { windowsHide: true, signal, timeout, maxBuffer: 64 * 1024, encoding: 'utf8' };
        // promisify(execFile) accepts only three input arguments. An extra undefined would swallow its callback.
        const { stdout } = await (input === undefined ? this.execute(file, args, options) : this.executeInput(file, args, options, input));
        this.lastFailure = null;
        return stdout.trim();
      } catch (error) {
        if (signal?.aborted) throw new Error('控制已停止');
        const code = typeof error.code === 'number' || /^[A-Z_\d-]{1,40}$/.test(String(error.code)) ? String(error.code) : 'UNKNOWN';
        this.lastFailure = { operation, code, killed: !!error.killed, signal: /^[A-Z\d]{1,20}$/.test(String(error.signal)) ? error.signal : null,
          timeoutMs: timeout, attempt: attempt + 1 };
        failure = new Error(`Windows 剪贴板${operation}失败（code=${code}, killed=${!!error.killed}, signal=${this.lastFailure.signal || 'none'}），请关闭占用剪贴板的软件后重试`);
        failure.details = this.lastFailure;
        if (attempt === 0 && deadline - this.now() > 150) await this.pause(120);
      }
    }
    throw failure || new Error(`Windows 剪贴板${operation}超过指令截止时间，已停止操作`);
  }
  async clear(marker, signal, deadline = this.now() + 12000) {
    if (!/^HYS-[a-f0-9-]+$/.test(marker)) throw new Error('内部剪贴板标记无效');
    // Windows PowerShell 5.1 Set-Clipboard throws ExternalException in this host; Windows clip.exe works.
    // UTF-16LE without BOM round-trips exactly (clip.exe preserves a BOM as an unwanted extra character).
    await this.process('clip.exe', [], signal, deadline, '写入标记', Buffer.from(marker, 'utf16le'));
  }
  async read(signal, deadline = this.now() + 12000) {
    const result = await this.script('[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string](Get-Clipboard -Raw)))', signal, deadline, '读取');
    return Buffer.from(result, 'base64').toString('utf8');
  }
}
