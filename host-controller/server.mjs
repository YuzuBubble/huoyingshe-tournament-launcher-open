import express from 'express';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AdbDevice, WindowsClipboard, validateConfig } from './adb.mjs';
import { HostController } from './controller.mjs';

export function createLocalApp({ controller, device, configFile, port = 8878 }) {
  const origin = `http://127.0.0.1:${port}`;
  const csrf = randomBytes(32).toString('hex');
  let settings = {};
  if (configFile && existsSync(configFile)) {
    try { settings = JSON.parse(readFileSync(configFile, 'utf8')); } catch { /* Recalibration is safer than guessing damaged data. */ }
  }
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    if (req.headers.host !== `127.0.0.1:${port}`) return res.sendStatus(403);
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" });
    const requestOrigin = req.headers.origin;
    if (requestOrigin && requestOrigin !== origin) return res.sendStatus(403);
    if (req.headers['sec-fetch-site'] === 'cross-site') return res.sendStatus(403);
    if (!['GET', 'HEAD'].includes(req.method)) {
      const given = Buffer.from(String(req.headers['x-host-csrf'] ?? ''));
      const wanted = Buffer.from(csrf);
      if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return res.sendStatus(403);
    }
    next();
  });
  app.use(express.json({ limit: '16kb' }));
  app.get('/api/bootstrap', (_req, res) => res.json({ csrf, settings, status: controller.status() }));
  app.get('/api/status', (_req, res) => res.json(controller.status()));
  app.get('/api/events', async (_req, res) => res.json({ events: await controller.events() }));
  app.get('/api/devices', async (_req, res) => res.json({ devices: await device.devices() }));
  app.post('/api/connect', async (req, res) => {
    if (controller.session || controller.busy) throw new Error('请先停止控制');
    res.json({ devices: await device.connect(Number(req.body.port)) });
  });
  app.post('/api/login', async (req, res) => res.json({ user: await controller.login(req.body.server, req.body.username, req.body.password) }));
  app.post('/api/logout', async (_req, res) => { await controller.logout(); res.json({ ok: true }); });
  app.post('/api/screenshot', async (req, res) => {
    if (controller.session || controller.busy) throw new Error('请先停止控制再读取校准截图');
    const frame = await device.screenshot(req.body.serial, undefined, req.body.gamePackage || 'com.tencent.KiHan');
    res.json({ width: frame.width, height: frame.height, displayId: frame.displayId, physicalDisplayId: frame.physicalDisplayId, png: frame.png.toString('base64') });
  });
  app.post('/api/settings', async (req, res) => {
    if (controller.session || controller.busy) throw new Error('请先停止控制再改校准');
    settings = validateConfig(req.body);
    if (configFile) {
      mkdirSync(dirname(configFile), { recursive: true });
      writeFileSync(configFile, JSON.stringify({ ...settings, deviceId: controller.deviceId }, null, 2));
    }
    res.json({ ok: true });
  });
  app.post('/api/start', async (req, res) => { await controller.start(req.body.eventId, settings); res.json(controller.status()); });
  app.post('/api/stop', async (_req, res) => { await controller.stop(); res.json(controller.status()); });
  app.use('/api', (_req, res) => res.status(404).json({ message: '接口不存在' }));
  app.use(express.static(fileURLToPath(new URL('./public', import.meta.url))));
  app.use((error, _req, res, _next) => {
    // No request bodies, remote auth tokens, invitation text, or raw subprocess errors are logged.
    res.status(error.type === 'entity.parse.failed' ? 400 : 409).json({ message: error.message || '操作失败' });
  });
  return app;
}

export function startLocalServer() {
  const port = Number(process.env.HYS_HOST_PORT || 8878);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('HYS_HOST_PORT 无效');
  const configFile = resolve('artifacts/private/emulator-host-settings.json');
  let deviceId = `adb-${randomUUID()}`;
  if (existsSync(configFile)) {
    try { const saved = JSON.parse(readFileSync(configFile, 'utf8')).deviceId; if (/^adb-[a-f0-9-]{36}$/.test(saved)) deviceId = saved; } catch { /* Start a new safe lease. */ }
  }
  const device = new AdbDevice();
  const controller = new HostController({ device, clipboard: new WindowsClipboard(), deviceId });
  const app = createLocalApp({ controller, device, configFile, port });
  const server = app.listen(port, '127.0.0.1', () => console.log(`模拟器房主控制：http://127.0.0.1:${port}（仅本机）`));
  let closing = false;
  async function shutdown() {
    if (closing) return;
    closing = true;
    await controller.stop();
    server.close(() => process.exit(0)); server.closeIdleConnections();
    setTimeout(() => process.exit(0), 1000).unref();
  }
  process.once('SIGINT', shutdown); process.once('SIGTERM', shutdown);
  server.on('error', error => { console.error(error.code === 'EADDRINUSE' ? '本地端口已占用，请关闭旧工具或更换 HYS_HOST_PORT' : '本地服务启动失败'); process.exitCode = 1; });
  return { server, controller };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) startLocalServer();
