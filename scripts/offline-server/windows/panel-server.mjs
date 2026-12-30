// Child process of the Windows control panel. Its stdin is a private pipe.
// No management or backup routes are exposed to players.
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync, statSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { randomBytes } from 'node:crypto';
import { DatabaseSync, backup } from 'node:sqlite';
import { networkInterfaces } from 'node:os';
import qr from '../runtime/qrcode.mjs';
import { createApp } from './app.mjs';

const data = resolve(process.env.HYS_DATA);
mkdirSync(data, { recursive: true });
// A separate local process can restore only while the panel has stopped the server.
// Stage a checked SQLite snapshot before changing the live file. Never discard a WAL.
if (process.argv[2] === '--restore') {
  const file = readFileSync(0, 'utf8').trim();
  if (!/^[a-zA-Z0-9._-]+\.sqlite$/.test(file)) throw Error('备份文件名无效');
  const source = join(data, 'backups', file);
  const live = join(data, 'ninja.sqlite');
  const stamp = new Date().toISOString().replaceAll(/[:.]/g, '-') + '-' + randomBytes(4).toString('hex');
  const staged = join(data, 'restore-' + stamp + '.part');
  const safety = join(data, 'backups', 'pre-restore-' + stamp + '.sqlite');
  function check(db) {
    if (db.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw Error('备份完整性校验未通过');
    for (const sql of ['users(id,username,password_hash)','events(id,body)','sessions(token_hash,user_id)','audit(id,event_id)']) {
      const [table, columns] = sql.slice(0,-1).split('(');
      db.prepare('SELECT ' + columns + ' FROM ' + table + ' LIMIT 0');
    }
  }
  async function snapshot(file, dest, closeWal) {
    const db = new DatabaseSync(file, {readOnly: !closeWal});
    try {
      check(db);
      await backup(db, dest);
      if (closeWal && db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get().busy) throw Error('数据库正在使用中');
    } finally { db.close(); }
    const copy = new DatabaseSync(dest);
    try { check(copy); } finally { copy.close(); }
  }
  try {
    await snapshot(source, staged, false);
    if (existsSync(live)) await snapshot(live, safety, true);
    for (const ext of ['-wal','-shm','-journal']) {
      if (existsSync(live + ext) || existsSync(staged + ext)) throw Error('数据库尚未完全关闭');
    }
    renameSync(staged, live);
  } finally {
    for (const suffix of ['', '-wal', '-shm']) rmSync(staged + suffix, {force:true});
  }
  process.exit(0);
}
const codeFile = join(data, 'registration.txt');
if (!existsSync(codeFile)) writeFileSync(codeFile, randomBytes(5).toString('hex').toUpperCase(), { flag: 'wx' });
const secret = readFileSync(codeFile, 'utf8').trim();
if (!secret) throw Error('注册邀请码文件为空，请检查 registration.txt');
if (!/^[a-zA-Z0-9_-]{4,32}$/.test(secret)) throw Error('注册邀请码须为 4 至 32 位字母、数字、下划线或短横线');
const code = process.argv[3] === 'open' ? '' : secret;

const rawPort = process.argv[4];
const basePort = rawPort ? Number(rawPort) : 8787;
if (!Number.isInteger(basePort) || basePort < 1024 || basePort > 65535) {
  throw Error('端口应为 1024 到 65535 的整数');
}
const maxPort = Math.min(65535, basePort + 30);

const { app, db, close } = createApp({ dbPath: join(data, 'ninja.sqlite'), publicRegistrationCode: code });
const write = (...msg) => console.log(msg.join('\t'));
const address = process.argv[2];
const lan = address !== '127.0.0.1';
if (lan && (!/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address) ||
  !Object.values(networkInterfaces()).flat().some(i => i?.address === address && !i.internal))) {
  throw Error('所选网卡地址已变化或不可用，请刷新网卡后重新选择');
}

let servers = [];
function bind(host, port) {
  const s = createServer(app);
  return new Promise((ok, fail) => {
    s.once('error', fail);
    s.listen({ host, port, exclusive: true }, () => { s.off('error', fail); servers.push(s); ok(); });
  });
}
function stopListeners() {
  return Promise.all(servers.splice(0).map(s => new Promise(done => {
    s.close(done);
    s.closeIdleConnections();
    const t = setTimeout(() => s.closeAllConnections(), 3500);
    t.unref();
  })));
}

let port;
for (port = basePort; port <= maxPort; port++) {
  try {
    await bind('127.0.0.1', port);
    if (lan) await bind(address, port);
    break;
  } catch (e) {
    await stopListeners();
    if (!['EADDRINUSE', 'EACCES'].includes(e.code) || port === maxPort) throw e;
  }
}

const url = 'http://' + address + ':' + port + '/';
const symbol = qr(0, 'M');
symbol.addData(url);
symbol.make();
const qrBase64 = symbol.createDataURL(8, 24).split(',')[1];

const input = createInterface({ input: process.stdin, terminal: false });
process.on('SIGINT', () => input.close());
process.on('SIGTERM', () => input.close());

const health = await fetch('http://127.0.0.1:' + port + '/api/health', { redirect:'error', signal: AbortSignal.timeout(8000) });
if (!(await health.json()).ok) throw Error('启动自检失败');

function emitStats() {
  try {
    const users = db.prepare('SELECT COUNT(*) AS c FROM users').get()?.c ?? 0;
    const events = db.prepare('SELECT COUNT(*) AS c FROM events').get()?.c ?? 0;
    write('STATS', users, events);
  } catch {}
}

write('READY', port, code, qrBase64);
emitStats();

for await (const raw of input) {
  const msg = raw.trim();
  if (msg === 'stop') break;
  if (msg === 'stats') {
    emitStats();
    continue;
  }
  if (msg === 'backup') {
    const folder = join(data, 'backups');
    const name = 'ninja-' + new Date().toISOString().replaceAll(/[:.]/g, '-') + '.sqlite';
    const target = join(folder, name);
    const part = target + '.part';
    try {
      mkdirSync(folder, { recursive: true });
      await backup(db, part);
      const copy = new DatabaseSync(part, { readOnly: true });
      try {
        if (copy.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') {
          throw Error('备份完整性校验未通过');
        }
      } finally {
        copy.close();
      }
      for (const suffix of ['-wal','-shm']) rmSync(part + suffix, {force:true});
      renameSync(part, target);
      const size = statSync(target).size;
      write('BACKUP', name, size);
    } catch (e) {
      try { rmSync(part, { force: true }); } catch {}
      console.error(e.message);
      write('ERROR', '备份失败：' + (e.message || '请检查可用磁盘空间和写入权限'));
    }
  }
}

await stopListeners();
close();
// The parent process keeps the pipe open until the child exits on Windows.
process.stdin.destroy();
process.exit(0);
