// Run manually between releases. The launcher never downloads a roster during a tournament.
import { readFile, writeFile } from 'node:fs/promises';
import { PUBLIC_BANS } from '../shared/bp-rules.mjs';

const url = 'https://hyrz.qq.com/act/a20240723fashion/ninja-data/prod/ninja_list.json';
const target = new URL('../shared/bp-default-pool.json', import.meta.url);
const previous = await readFile(target, 'utf8');
const old = new Map(JSON.parse(previous).map(n => [n.id, n]));
async function download() {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw Error(`官方目录请求失败 HTTP ${response.status}`);
  return response.text();
}
const raw = process.argv[2] ? await readFile(process.argv[2], 'utf8') : await download();
const match = /^getNinjaList\((.*)\);?$/s.exec(raw.trim());
if (!match) throw Error('官方目录格式变化，请核对资料站');
const { list } = JSON.parse(match[1]);
const clean = text => text.trim().normalize('NFKC');
const ids = new Set();
const names = new Set();
const pool = list.map(row => {
  const id = 'qq-ninja-' + row.rzwyID;
  const quality = row.rzzxd;
  const releaseDate = row.rzsxsj.slice(0, 10);
  const form = clean(row.rzfmc);
  let name = clean(row.rzzmc) + (form ? `[${form}]` : '');
  if (name === '佩恩[畜生道]') name += `（${row.rzxb}）`;
  const aliases = row.rzbm.split(/[,，]/).map(clean).filter(Boolean);
  if (id === 'qq-ninja-90140') aliases.push('托斯砧'); // 旧版名称沿用同一身份。
  if (!/^\d+$/.test(row.rzwyID) || !clean(row.rzzmc) || !['S', 'A', 'B', 'C'].includes(quality)
    || !/^\d{4}-\d\d-\d\d$/.test(releaseDate) || new Date(releaseDate).toISOString().slice(0, 10) !== releaseDate
    || ids.has(id) || names.has(name)) throw Error(`请检查重复或无效记录 ${id} ${name}`);
  ids.add(id);
  names.add(name);
  return { id, name, quality, releaseDate, aliases: [...new Set(aliases)] };
}).sort((a, b) => b.releaseDate.localeCompare(a.releaseDate) || b.id.localeCompare(a.id));
for (const id of old.keys()) if (!ids.has(id)) throw Error(`旧忍者 ${id} 缺失，已停止更新`);
for (const name of PUBLIC_BANS) {
  const entry = pool.find(n => n.name === name);
  if (!entry || old.get(entry.id)?.name !== name) throw Error(`固定禁用身份有变 ${name}`);
}
for (const n of pool) {
  const prior = old.get(n.id);
  if (!prior || prior.name !== n.name || prior.quality !== n.quality || (prior.releaseDate && prior.releaseDate !== n.releaseDate)) {
    console.log(n.id, n.name, n.quality, n.releaseDate);
  }
}
const json = JSON.stringify(pool, null, 2) + '\n';
await writeFile(target, previous.includes('\r\n') ? json.replaceAll('\n', '\r\n') : json);
console.log(`目录共 ${pool.length} 名，新增 ${pool.length - old.size} 名，含预告。请核对变更后发布。`);
