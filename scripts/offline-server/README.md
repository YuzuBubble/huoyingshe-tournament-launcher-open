# 服务端一键部署

[下载服务端 1.1.0](https://github.com/YuzuBubble/huoyingshe-tournament-launcher-open/releases/tag/server-v1.1.0) · [开服说明](先看这里.txt) · [Linux 管理说明](linux/Linux-使用说明.txt)

只需主办方开服。选手和裁判可用手机浏览器访问同一个比赛网址，无需安装服务端。两个不同的服务器各自保存赛事。

| 使用场景 | 下载文件 | 启动方式 |
| --- | --- | --- |
| 现场局域网，Windows 10/11 x64 | `hys-server-windows-x64.exe` | 双击，点击「一键安装并启动」。开服面板支持最小化到系统托盘防误关。 |
| Linux x86_64 服务器 | `hys-linux-x64.run` | `sudo bash hys-linux-x64.run`（或加 `--wizard` 交互引导） |
| Linux aarch64 服务器 | `hys-linux-arm64.run` | `sudo bash hys-linux-arm64.run`（或加 `--wizard` 交互引导） |

Windows 安装包使用系统内置 `.NET Framework 4.8` WPF 现代界面（支持高 DPI 缩放），提供一键复制发群通知、高清二维码投屏与导出、物理网卡智能推荐与刷新、自定义注册邀请码、备份列表导出/恢复及一键连通性自检；未做代码签名，可用 `Get-FileHash .\hys-server-windows-x64.exe` 核对发行版的 `SHA256SUMS.txt`。本地打包的中文文件名与发行页的英文文件名对应同一份程序。

Linux 使用 systemd、glibc 和常用 GNU 工具，提供 `sudo hys-server status / doctor / config / proxy-config / backup / restore / uninstall` 一体化管理。公网办赛建议在反向代理上配置 HTTPS，首次安装加 `--local` 或运行 `sudo hys-server config` 切至本机监听，再通过 `sudo hys-server proxy-config 域名` 获取 Caddy/Nginx 配置。注册邀请码、选手加入码和裁判加入码分别使用。

发行版包含 Node.js 24.24.0、SQLite、赛事网页及 577 张本地 BP 图片。开服不需要 npm 或图床。源码保留图片加载逻辑，素材按 ID 对应，映射和来源见安装目录中的 `licenses/bp-sources.json`。第三方素材由各自权利人保留权利。自定义条目如未配图，会显示文字。

升级时可以重复传入与现网一致的参数。若参数与现有配置冲突，程序会停止并保留原配置。Windows 升级前需退出托盘中的服务端。

## 从源码重新打包

以下步骤供维护者使用。发行用源码取自[公开仓库的服务端标签](https://github.com/YuzuBubble/huoyingshe-tournament-launcher-open/tree/server-v1.1.0)，在该仓库根目录操作。准备 Windows x64、PowerShell（5.1 或 7）、.NET Framework 4.8、Node.js 24、npm、系统 tar 和带 Bash 的 Git for Windows。

在仓库根目录新建 `artifacts/private/input`，放入同一版的三个安装包和 `SHA256SUMS.txt`。先按校验清单核对三个文件。下面的命令只解包，不安装，不启动服务。导入步骤复用随包分发的运行时、二维码库与图片，服务端程序和网页从源码重新构建。请使用全新的构建目录。

```powershell
$inputDir = 'artifacts/private/input'
$work = 'artifacts/private/offline-server'
$outDir = 'output/火影社赛事服务端-离线安装包'
$release = 'output/server-v1.1.0'
$bash = 'C:/Program Files/Git/bin/bash.exe'
$exe = Join-Path $inputDir 'hys-server-windows-x64.exe'
Start-Process -FilePath $exe -ArgumentList '--extract', "$inputDir/windows" -Wait -WindowStyle Hidden
& $bash "$inputDir/hys-linux-x64.run" --extract "$inputDir/x64"
& $bash "$inputDir/hys-linux-arm64.run" --extract "$inputDir/arm64"
node scripts/offline-server/import-inputs.mjs "$inputDir/windows" "$inputDir/x64" "$inputDir/arm64" $work

npm ci
New-Item -ItemType Directory -Path "$work/prod"
Copy-Item -LiteralPath package.json,package-lock.json -Destination "$work/prod"
npm ci --prefix "$work/prod" --omit=dev --ignore-scripts --no-audit --no-fund
node scripts/offline-server/prepare.mjs . $work
& ./scripts/offline-server/pack-windows.ps1 -Work $work -OutDir $outDir
node scripts/offline-server/pack-linux.mjs $work $outDir
node scripts/offline-server/finalize.mjs $work $outDir $release
```

每一步成功后再执行下一步。最后一条命令把三个安装包、两份中文说明和校验清单放入发行目录。请只上传该目录中的六个文件。每次发布使用新的 `server-v主版本.次版本.修订号` 注释标签，移动端标签独立维护。
