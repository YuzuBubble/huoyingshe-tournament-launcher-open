// Recover only versioned build inputs from an already verified distribution.
import {createHash} from 'node:crypto';
import {copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
const [windows,x64,arm64] = process.argv.slice(2,5);
if(!arm64) throw Error('请依次指定已解包的 Windows、Linux x64、Linux ARM64 目录');
const work=resolve(process.argv[5]||'artifacts/private/offline-server');
const digest=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
function copy(from,to){
  const path=join(work,to);
  mkdirSync(join(path,'..'),{recursive:true});
  copyFileSync(from,path);
}
const manifest=JSON.parse(readFileSync(join(windows,'licenses/bp-sources.json'),'utf8'));
const files=join(windows,'dist/assets');
const images=new Map(readdirSync(files).filter(n=>/^(qq-ninja-|scroll-|summon-).*\.(png|webp)$/.test(n))
  .map(n=>[digest(join(files,n)),n]));
for(const entry of manifest){
  assert.match(entry.id,/^(qq-ninja-\d+|(?:summon|scroll)-[0-9a-f]+)$/);
  assert.ok(entry.file===entry.id+'.png'||entry.file===entry.id+'.webp');
  const original=images.get(entry.sha256);
  assert.ok(original?.startsWith(entry.id+'-'),entry.id);
  const dir=entry.id.startsWith('qq-ninja-')?'ninjas':'loadout';
  copy(join(files,original),join(dir,'images',entry.file));
}
for(const group of ['ninjas','loadout']){
  const list=manifest.filter(e=>e.id.startsWith('qq-ninja-')===(group==='ninjas'));
  writeFileSync(join(work,group,'manifest.json'),JSON.stringify(list,null,2));
}
for(const [input,output] of [['runtime/node.exe','node.exe'],['runtime/qrcode.mjs','qrcode.mjs']]){
  copy(join(windows,input),join('cache',output));
}
for(const [root,arch] of [[x64,'x64'],[arm64,'arm64']]){
 const base='cache/node-v24.24.0-linux-'+arch;
 copy(join(root,'runtime/node'),join(base,'bin/node'));
 copy(join(root,'licenses/node-LICENSE.txt'),join(base,'LICENSE'));
}
console.log('已导入 '+manifest.length+' 张 BP 素材及三个平台的运行环境');
