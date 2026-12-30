// Child process of the Windows control panel. Its stdin is a private pipe.
// No management or backup routes are exposed to players.
import { createServer } from 'node:http';
import { mkdirSync,readFileSync,writeFileSync,renameSync,existsSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { randomBytes } from 'node:crypto';
import { backup } from 'node:sqlite';
import { networkInterfaces } from 'node:os';
import qr from '../runtime/qrcode.mjs';
import { createApp } from './app.mjs';

const data = resolve(process.env.HYS_DATA);
mkdirSync(data,{recursive:true});
const codeFile=join(data,'registration.txt');
if(!existsSync(codeFile)) writeFileSync(codeFile,randomBytes(5).toString('hex').toUpperCase(),{flag:'wx'});
const secret=readFileSync(codeFile,'utf8').trim();
if(!secret) throw Error('注册邀请码文件为空，请检查 registration.txt');
const code=process.argv[3]==='open'?'':secret;
const {app,db,close}=createApp({dbPath:join(data,'ninja.sqlite'),publicRegistrationCode:code});
const write=(...msg)=>console.log(msg.join('\t'));
const address=process.argv[2];
const lan=address!=='127.0.0.1';
if(lan&&(!/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address) ||
 !Object.values(networkInterfaces()).flat().some(i=>i?.address===address&&!i.internal)))throw Error('所选地址不可用，请重新选择网络');
let servers=[];
function bind(host,port){
 const s=createServer(app);
 return new Promise((ok,fail)=>{
  s.once('error',fail);
  s.listen({host,port,exclusive:true},()=>{s.off('error',fail);servers.push(s);ok();});
 });
}
function stopListeners(){
 return Promise.all(servers.splice(0).map(s=>new Promise(done=>{
    s.close(done);
    s.closeIdleConnections();
    const t=setTimeout(()=>s.closeAllConnections(),3500); t.unref();
 })));
}
let port;
for(port=8787;port<=8817;port++){
 try{
  await bind('127.0.0.1',port);
  if(lan)await bind(address,port);
  break;
 } catch(e){
  await stopListeners();
  if(!['EADDRINUSE','EACCES'].includes(e.code)||port===8817)throw e;
 }
}
const url='http://'+address+':'+port+'/';
const symbol=qr(0,'M');symbol.addData(url);symbol.make();
const input=createInterface({input:process.stdin,terminal:false});
process.on('SIGINT',()=>input.close());
process.on('SIGTERM',()=>input.close());
const health=await fetch('http://127.0.0.1:'+port+'/api/health',{signal:AbortSignal.timeout(8000)});
if(!(await health.json()).ok)throw Error('启动自检失败');
write('READY',port,code,symbol.createDataURL(4,16).split(',')[1]);
for await(const msg of input){
 if(msg==='stop')break;
 if(msg==='backup'){
   const folder=join(data,'backups');
   const name='ninja-'+new Date().toISOString().replaceAll(/[:.]/g,'-')+'.sqlite';
   try {
     mkdirSync(folder,{recursive:true});
     const target=join(folder,name);
     await backup(db,target+'.part');
     renameSync(target+'.part',target);
     write('BACKUP',name);
   } catch(e){console.error(e.message);write('ERROR','备份失败，请检查可用空间和写入权限');}
 }
}
await stopListeners();
close();
// The parent process keeps the pipe open until the child exits on Windows.
process.stdin.destroy();
process.exit(0);
