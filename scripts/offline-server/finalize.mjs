import {copyFileSync, existsSync, mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
const work = resolve(process.argv[2] || 'artifacts/private/offline-server');
const out = resolve(process.argv[3] || 'output/火影社赛事服务端-离线安装包');
const files = ['火影社赛事服务端-Windows-x64.exe','hys-linux-x64.run','hys-linux-arm64.run'];
const src=resolve('scripts/offline-server');
for(const input of ['先看这里.txt','linux/Linux-使用说明.txt']){
 const text=readFileSync(join(src,input),'utf8').replace(/\r?\n/g,'\r\n');
 writeFileSync(join(out,input.split('/').pop()),'\uFEFF'+text);
}
const previews=[['bp-pool','01-忍者禁选'],['bp-loadout','02-秘卷和通灵'],['bp-confirm-edge','03-双方锁定']];
if(previews.every(([name])=>existsSync(join(work,name+'.png')))){
 mkdirSync(join(out,'BP界面'),{recursive:true});
 for(const [input,output] of previews)copyFileSync(join(work,input+'.png'),join(out,'BP界面',output+'.png'));
}
const checks=files.map(file=>createHash('sha256').update(readFileSync(join(out,file))).digest('hex')+'  '+file);
writeFileSync(join(out,'SHA256SUMS.txt'),checks.join('\n')+'\n');
console.log(checks.join('\n'));
// Keep stable ASCII names for GitHub downloads and links in the online guide.
if(process.argv[4]){
 const release=resolve(process.argv[4]);
 if(release===out)throw Error('请另选发行目录');
 mkdirSync(release,{recursive:true});
 const win='hys-server-windows-x64.exe';
 for(const filename of files)copyFileSync(join(out,filename),join(release,filename===files[0]?win:filename));
 writeFileSync(join(release,'Quick-Start.txt'),readFileSync(join(out,'先看这里.txt'),'utf8').replaceAll(files[0],win).replaceAll('Linux-使用说明.txt','Linux-Guide.txt'));
 copyFileSync(join(out,'Linux-使用说明.txt'),join(release,'Linux-Guide.txt'));
 const names=[win,...files.slice(1),'Quick-Start.txt','Linux-Guide.txt'];
 writeFileSync(join(release,'SHA256SUMS.txt'),names.map(name=>createHash('sha256').update(readFileSync(join(release,name))).digest('hex')+'  '+name).join('\n')+'\n');
}
