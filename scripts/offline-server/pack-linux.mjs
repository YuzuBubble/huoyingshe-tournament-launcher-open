import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, cpSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {execFileSync} from 'node:child_process';
const work = resolve(process.argv[2] || 'artifacts/private/offline-server');
const out = resolve(process.argv[3] || 'output/火影社赛事服务端-离线安装包');
const scripts = resolve('scripts/offline-server/linux');
mkdirSync(out,{recursive:true});
const source = readFileSync(join(scripts,'header.sh'),'utf8').replaceAll('\r\n','\n').trimEnd()+'\n';
for(const [arch,machine] of [['x64','x86_64'],['arm64','aarch64']]){
  const root=join(work,'linux-'+arch);
  mkdirSync(join(root,'runtime'),{recursive:true});
  copyFileSync(join(work,'cache','node-v24.24.0-linux-'+arch,'bin/node'),join(root,'runtime/node'));
  const tgz=join(root,'payload.tar.gz');
  execFileSync('C:/Windows/System32/tar.exe',['-czf',tgz,'-C',join(work,'payload'),'.','-C',root,'runtime'],{windowsHide:true,stdio:'inherit'});
  const data=readFileSync(tgz);
  const header=source.replaceAll('__MACHINE__',machine).replace('__PAYLOAD_SHA256__',createHash('sha256').update(data).digest('hex'));
  if(!header.endsWith('__HYS_ARCHIVE_BELOW__\n'))throw Error('Bad end marker');
  writeFileSync(join(out,'hys-linux-'+arch+'.run'),Buffer.concat([Buffer.from(header),data]));
  console.log(arch,data.length);
}
copyFileSync(join(scripts,'Linux-使用说明.txt'),join(out,'Linux-使用说明.txt'));
