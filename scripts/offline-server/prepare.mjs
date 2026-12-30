import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, readdirSync } from 'node:fs';
import { resolve, join, dirname, basename } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const root = resolve(process.argv[2] || (existsSync('THIRD_PARTY_NOTICES.md') ? '.' : 'output/opensource/huoyingshe-tournament-launcher'));
const work = resolve(process.argv[3] || 'artifacts/private/offline-server');
const stage = join(work,'frontend');
const output = join(work, 'payload');
const file = p => readFileSync(p,'utf8');
const json = p => JSON.parse(file(p));
const sha = data => createHash('sha256').update(data).digest('hex');
const copy = (from,to) => { mkdirSync(dirname(to),{recursive:true});cpSync(from,to,{recursive:true,dereference:true}); };
const put = (to,data) => {mkdirSync(dirname(to),{recursive:true});writeFileSync(to,data);};
function run(file,args){
  const r=spawnSync(file,args,{cwd:stage,encoding:'utf8',windowsHide:true});
  if(r.status!==0)throw Error((r.error?.message||'')+r.stdout+'\n'+r.stderr);
}
const catalog=json(join(root,'shared/loadout-catalog.json'));
const roster=[...json(join(root,'shared/bp-default-pool.json')),...catalog.scrolls,...catalog.summons];
const icons=[];
for(const p of [stage, output]){
  if(existsSync(p) && readdirSync(p).length) throw Error('请指定新的构建目录，避免混入旧文件 '+p);
}
for (const group of ['ninjas','loadout']) {
 const dir=join(work,group);
 for(const entry of json(join(dir,'manifest.json'))){
   const {id,name,source,file:f,sha256}=entry;
   assert.ok(roster.some(x=>x.name===name && x.id===id),id+' not found');
   assert.ok(f===id+'.png'||f===id+'.webp');
   const data=readFileSync(join(dir,'images',f));
   assert.equal(sha(data),sha256);
   put(join(stage,'src/assets/bp',f),data);
   icons.push({id,name,source,file:f,sha256});
 }
}
assert.equal(new Set(icons.map(v=>v.id)).size,roster.length);
assert.equal(icons.length,roster.length);
console.log('Validated '+icons.length+' local icons.');
for(const f of ['package.json','tsconfig.json','vite.config.ts','index.html','capacitor.config.ts','public','src','shared'])copy(join(root,f),join(stage,f));
const modules=join(root,'node_modules');
run(process.execPath,[join(modules,'vue-tsc/bin/vue-tsc.js'),'--noEmit']);
run(process.execPath,[join(modules,'vite/bin/vite.js'),'build']);
for(const f of ['server','shared'])copy(join(root,f),join(output,f));
copy(join(stage,'dist'),join(output,'dist'));
for(const f of ['LICENSE','LICENSES','THIRD_PARTY_NOTICES.md'])copy(join(root,f),join(output,'licenses',f));
put(join(output,'licenses/bp-sources.json'), JSON.stringify(icons,null,2));
const lock=json(join(work,'prod/package-lock.json')).packages;
const used=new Set();
function include(key){
 if(used.has(key))return;
 assert.ok(lock[key],key);
 used.add(key);
 const pkg=lock[key];
 for(const dep of Object.keys(pkg.dependencies||{})){
    let parent=key;
    while(parent && !lock[parent+'/node_modules/'+dep])parent=parent.includes('/node_modules/')?parent.slice(0,parent.lastIndexOf('/node_modules/')):'';
    include((parent?parent+'/':'')+'node_modules/'+dep);
 }
}
include('node_modules/express');
const prodList={};
for(const key of used) {
 const p=join(work,'prod',key);
 assert.equal(json(join(p,'package.json')).version, lock[key].version);
 prodList[key]=lock[key].version;
 for(const name of readdirSync(p))if(name!=='node_modules')copy(join(p,name),join(output,key,name));
}
put(join(output,'licenses/runtime-dependencies.json'),JSON.stringify(prodList,null,2));
for(const name of ['vue','@vue/shared','@vue/runtime-core','@vue/runtime-dom','@vue/reactivity','@capacitor/core','@material/material-color-utilities']){
 const dir=join(modules,name);
 for(const p of readdirSync(dir).filter(f=>/^(license|notice)/i.test(f)))copy(join(dir,p),join(output,'licenses/web',name,p));
}
const nodeDir = join(work,'cache','node-v24.24.0-linux-x64');
copy(join(nodeDir,'LICENSE'),join(output,'licenses/node-LICENSE.txt'));
const avatar=readFileSync(join(root,'public/icons/icon-192.png'));
const header=Buffer.alloc(22);header[2]=1;header[4]=1;header[6]=192;header[7]=192;header[10]=1;header[12]=32;header.writeUInt32LE(avatar.length,14);header[18]=22;
put(join(work,'app.ico'),Buffer.concat([header,avatar]));
put(join(work,'app-icon.png'),avatar);
const built=readdirSync(join(output,'dist/assets')).filter(n=>/^(qq-ninja|scroll-|summon-)/.test(n));
assert.equal(built.length,roster.length);
console.log('Web app built, '+used.size+' server packages, '+built.length+' embedded images.');
