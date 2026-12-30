# 火影社赛事启动器

## 服务端一键部署

[下载服务端 1.1.0 · Windows 与 Linux 安装包](https://github.com/YuzuBubble/huoyingshe-tournament-launcher-open/releases/tag/server-v1.1.0) · [开服与备份指南](scripts/offline-server/README.md)

主办方在 Windows 电脑上双击安装，或在 Linux 服务器上运行一条命令。选手和裁判用浏览器打开同一个比赛网址。安装包内含运行环境、赛事网页、462 个忍者头像、57 个秘卷图标和 58 个通灵图标。

面向火影忍者手游比赛的自托管工具。举办方创建赛事，选手报名并准备对局，裁判安排赛程和录分。各端共用一套账号、签表和赛果，由服务器统一保存状态。

技术栈为 Vue 3、TypeScript、Capacitor 7、Node.js 和 SQLite。赛事可以直接用浏览器参加，也可从源码构建移动端 App。

## 功能与适用方式

| 需求 | 工作方式 |
| --- | --- |
| 个人赛或团队擂台 | 创建页提供个人单败、团队双败和四人团队单败模板，可调整参赛人数、BO1/3/5/7/9 和赛程。单败可安排季军赛，双败含败者组和按赛果触发的重置决赛。 |
| 循环赛或按现场编排 | 单循环自动生成对阵和积分。自定义赛程由裁判添加场次，适用于需要现场安排对阵的赛程。 |
| 同一签表多组线下并行 | 选择「线下独立录分」，可登记线下选手，并对双方已经确定的不同场次分别录分。淘汰赛按依赖推进，循环和自定义赛程允许平局。 |
| 火影房间联动 | 可启用选手自助忍者 BP，由裁判确认入席、请求取码、授权开赛、录分和清场。Android 房主无障碍服务或 Windows 模拟器房主工具可执行已经授权的取码与开赛点击。同一赛事由一台房主设备控制当前自动对局。 |
| 查看顺序和模拟对手 | 「赛程」显示当前和预计下一场，可按编号、队名查找。单败与双败签表生成后可在「模拟对阵」点选胜者，查看胜负两条路线。选择只存在本机，正式赛果优先。 |
| 调整赛程和补赛 | 火影对阵需要转到备用房间时，可在场次详情登记外部补赛的来源和原因。主签表保留原编号，独立裁判回填实际比分后才推进依赖该场的后续对阵。 |
| 对局异常 | 支持暂停、恢复、退回未打出有效赛果的已锁顺序、赛果异议与复核。BP 事故可沿用已确认阵容或重新 BP，当前小局有暂录比分时按重赛流程撤回。 |

团队擂台按提交的出场顺序进行，个人对决胜者留场、败者由本队下一人接替。两队锁定出场顺序后同时公开。线下直录保留整场比分、裁判和依据，需要逐局 BP 与个人对决归档时使用火影房间工作台。

## 本机运行

安装 **Node.js 22.13 或更高版本**及随附的 npm，推荐 Node 22 LTS 或 Node 24 LTS。使用 Git 获取源码。已下载源码压缩包时，解压并直接在包的根目录开始安装依赖。

```bash
git clone https://github.com/YuzuBubble/huoyingshe-tournament-launcher-open.git
cd huoyingshe-tournament-launcher-open
npm ci
npm run build
npm run server
```

在浏览器打开 `http://localhost:8787`，注册举办方账号并创建测试赛事。SQLite 在第一次启动时创建，默认数据库是 `data/ninja.sqlite`。默认监听 `127.0.0.1`，结束本机服务可在终端按 Ctrl+C。

健康检查地址为 `http://localhost:8787/api/health`。返回 `ok: true` 即可访问 API。网页资源由同一进程托管，访问网站根地址即可打开应用。

### 局域网联调

Windows 可在项目根目录运行下列 PowerShell 命令。脚本会显示本机 IPv4 地址，`-Port` 可指定端口，`-LocalOnly` 可切回仅本机监听。

```powershell
./scripts/start-local.ps1
```

由 Windows 管理策略限制脚本执行时，可在 PowerShell 手动设置 `$env:HOST = '0.0.0.0'`、`$env:PORT = '8787'`，然后运行 `npm run server`。

其他平台可在构建完成后运行：

```bash
HOST=0.0.0.0 PORT=8787 npm run server
```

手机和电脑连接同一局域网，访问电脑实际的局域网地址与端口，例如 `http://192.168.1.10:8787`。手机 App 在连接设置中填服务根地址，例如同一个 URL；`localhost` 表示手机自己。电脑防火墙应允许可信局域网访问该端口。

Android 调试包可用局域网 HTTP。浏览器自动访问剪贴板、iPhone 网页联调及正式对外比赛使用受信任的 HTTPS。缺少自动复制能力时，网页会提供手动复制选项。

### 前端开发

开两个终端，分别运行 `npm run server` 和 `npm run dev`。Vite 默认地址为 `http://127.0.0.1:5173`，将 `/api` 转发到 `127.0.0.1:8787`。避开本机已被占用的端口；更改后端开发端口时同步调整 [Vite 代理](vite.config.ts)。

## 第一次办赛

1. 举办方建赛，选择「火影房间」或「线下独立录分」，核对参赛单位、赛程、出场人数和 BO。向选手分享选手加入码，向工作人员单独分享裁判加入码。
2. 裁判确认报名名单和团队签位。线下录分模式可直接登记选手；火影房间启用 BP 时，裁判先核对自带或导入的忍者池及公共禁用，再封盘生成对阵。
3. 线下赛可以把已确定双方的不同场次分配到各组，裁判从「赛程」按场次录入结果。自定义赛程先添加对阵，全部已安排场次结算后由裁判明确结束赛事。
4. 火影团赛先提交两队出场顺序，当前两名选手准备后完成 BP。双方准备与 BP 完成后，由裁判主动请求房主取码，也可提交完整游戏邀请码并填写自首次复制经过的时间。
5. 房间内确认身份、阵容和入席，裁判授权开始。每局赛毕录分并确认清场后推进；团队场次在选手淘汰完毕后由双方队长确认，或由独立裁判按依据处理。

### BP 与保密

- 每次个人对决首小局轮流 Ban，顺序蓝 1 → 红 2 → 蓝 1。奇数小局 Pick 红 1 → 蓝 2 → 红 2 → 蓝 1，偶数小局交换先后手。每位选手提交 3 名忍者以及各 3 项秘卷、通灵。
- 同一人对决内跨小局锁定已 Ban 和此前有效小局双方已使用的忍者。KOF 更换对手时重开 BP。禁用回合到时放弃剩余禁位，选择回合到时等待选手继续操作。技术重赛可沿用阵容，BP 事故经裁判核对可重做 BP。
- 忍者 Ban/Pick 即时可见。双方均确认前，秘卷和通灵仅各自可见。双方确认后同时公开。出场顺序在两队锁定后同时公开。
- 邀请码以原文下发，默认自首次复制起最多分发 55 秒，同码再次提交不会续期。裁判请求自动换码还需等首次复制后满 65 秒。房主取码回执只确认设备动作，席位、开始状态和赛果由裁判核对。

场次操作和异常处理详见 [赛事操作指南](docs/tournament-guide.md)。需要集成客户端时参阅 [API](docs/api.md) 和 [赛事协议](docs/cup-api-contract.md)。

## Linux 自托管与 HTTPS

下面以带 systemd 的 Linux、域名 `tournament.example.com` 和同机 Caddy 为例。先安装 Node.js 22.13+、npm、SQLite CLI 和 Caddy。以普通用户解压源码和构建，再将构建产物安装到系统目录。同一主机运行 Caddy 与赛事服务时，公开 DNS 记录指向该主机的公开地址，开放 TCP 80 和 443。赛事进程保留回环监听端口 8787。

### 1. 安装服务文件

在 Linux 上的源码根目录执行：

```bash
node --version
npm ci
npm run build
npm prune --omit=dev
sudo install -d -m 0755 /opt/huoyingshe-tournament-launcher
sudo cp -a server shared dist node_modules package.json package-lock.json \
  /opt/huoyingshe-tournament-launcher/
sudo install -D -m 0644 deploy/huoyingshe-tournament-launcher.service \
  /etc/systemd/system/huoyingshe-tournament-launcher.service
sudo install -D -m 0600 deploy/app.env.example \
  /etc/huoyingshe-tournament-launcher/app.env
```

用 `command -v node` 查看系统 Node 路径。服务文件默认使用 `/usr/bin/node`；使用不同系统路径时，编辑 unit 的 `ExecStart` 为实际绝对路径。Node 应安装在 systemd 服务账号能访问的系统目录下。服务从 `EnvironmentFile` 加载设置，编辑 `app.env` 时可设独立的注册邀请码 `PUBLIC_REGISTRATION_CODE`，只向需要注册的人分享。

```bash
sudoedit /etc/huoyingshe-tournament-launcher/app.env
sudo systemctl daemon-reload
sudo systemctl enable --now huoyingshe-tournament-launcher
curl -fsS http://127.0.0.1:8787/api/health
```

动态服务账号由 systemd 管理，持久数据目录为 `/var/lib/huoyingshe-tournament-launcher/`。核对 `app.env` 的 `DB_PATH` 指向该目录中的 SQLite 文件。

### 2. 配置 Caddy

按你的 Linux 发行版安装 Caddy 的 systemd 服务。把 [反向代理模板](deploy/Caddyfile)的站点段并入 `/etc/caddy/Caddyfile`，把 `tournament.example.com` 换成自己的域名，保留已有其他站点。若改过赛事监听端口，修改模板的 `reverse_proxy` 上游端口，使其与 `app.env` 一致。[Caddy 安装指南](https://caddyserver.com/docs/install) · [Caddy HTTPS 指南](https://caddyserver.com/docs/quick-starts/https)

```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl enable --now caddy
sudo systemctl reload caddy
curl -fsS https://tournament.example.com/api/health
```

在另一台设备用浏览器打开 `https://tournament.example.com`，验证注册、创建测试赛事和裁判加入。移动 App 的「连接设置」也填写这个服务根地址，省略 `/api`。使用同域网页时 CORS 无需额外配置。

### 环境变量

| 变量 | 作用 |
| --- | --- |
| `HOST` / `PORT` | 赛事 HTTP 监听地址和端口。直接启动默认 `127.0.0.1:8787`。 |
| `DB_PATH` | SQLite 路径。本地默认 `data/ninja.sqlite`，systemd 示例使用持久目录下的 `ninja.sqlite`。 |
| `PUBLIC_REGISTRATION_CODE` | 选填的账号注册邀请码。留空允许公开注册。赛事加入码由各赛事单独生成。 |
| `ALLOWED_ORIGINS` | 逗号分隔的额外跨域来源，填写 `https://` 开头的来源地址，包含非默认端口时一并填写。默认支持 Capacitor 应用及本地开发来源。 |
| `TRUST_PROXY` | 同机 Caddy 反向代理示例设为 `loopback`。直接监听时可留空。 |
| `INVITE_TTL_SECONDS` | 新邀请码停止分发的秒数，默认 55，限制在 5–55 之间。 |
| `API_RATE_LIMIT_PER_MINUTE` / `AUTH_RATE_LIMIT_PER_MINUTE` | 每 IP 的 API 与认证调用上限，默认分别为 1200 与 60。 |
| `REGISTRATION_RATE_LIMIT_PER_HOUR` / `MAX_EVENTS_PER_OWNER` | 每 IP 每小时注册上限和每位举办方的赛事容量，默认分别为 120 与 50。 |
| `VITE_DEFAULT_SERVER` | 可选的构建期 App 首次连接地址。公开源码默认留空，客户端用户可在「连接设置」填写。设置后需要重建前端并同步原生工程。 |
| `HYS_ADB_PATH` / `HYS_HOST_PORT` | Windows 模拟器本地工具使用的 ADB 路径和监听端口，默认为 PATH 中的 `adb` 和 `8878`。 |

### 备份和升级

赛事、账户和裁判审计位于同一个 SQLite 数据库。运行中使用 SQLite 的备份命令取得一致快照。下面的命令在 Linux 部署示例上将副本放到受保护的目录：

```bash
sudo install -d -m 0700 /var/backups/huoyingshe-tournament-launcher
backup="/var/backups/huoyingshe-tournament-launcher/ninja-$(date +%Y%m%d-%H%M%S).sqlite"
sudo sqlite3 /var/lib/huoyingshe-tournament-launcher/ninja.sqlite ".backup $backup"
sudo chmod 0600 "$backup"
sudo sqlite3 "$backup" 'PRAGMA quick_check;'
```

升级前保留上一份构建目录和检查为 `ok` 的数据库备份，选择没有控制指令或进行中比赛的窗口停服更新。用新目录重新执行构建，安装对应的 `server/`、`shared/`、`dist/` 和依赖后启动服务。安装目录与数据目录分开，更新应用文件时保留持久数据库及环境文件。恢复前先停服，另存现有数据库及其 WAL/SHM 作为回退依据，使用已验证的备份恢复数据库并重新核对文件权限、服务状态和健康检查。

### 常见问题

| 现象 | 检查方法 |
| --- | --- |
| 网站打开报 502 或无法连接 | 先请求 `http://127.0.0.1:8787/api/health`，用 `systemctl status huoyingshe-tournament-launcher` 和 `journalctl -u huoyingshe-tournament-launcher -n 80` 检查 Node 路径、依赖、端口与数据目录权限。 |
| Caddy 未取得证书 | 核对域名的 A/AAAA 解析、公网 80/443 入站、系统时间和已有站点。用 `journalctl -u caddy -n 80` 查看实际错误。 |
| 手机连通网站但 App 报错 | 在 App 测试连接，检查根地址与证书信任。浏览器通过自定义跨域来源开发时，把实际来源加入 `ALLOWED_ORIGINS`。 |
| 点击封盘提示 BP 池不够 | 在队伍或报名页复核公共禁用后剩余的有效忍者数。需要更大池时导入名称并重新确认，页面提示当前 BO 所需容量。 |
| 房主在线但暂不能取码 | 检查 65 秒预热、BP 是否已完成、旧码冷却和房间前台状态。坐标或显示器变化时重新校准，设备结果未知时先在游戏里核实。 |

## 客户端使用与构建

### Web 与主屏幕 Web App

Android 浏览器、iPhone Safari 和电脑浏览器直接打开自托管的网站根地址。iPhone 可在 Safari 分享菜单中「添加到主屏幕」。Web App 访问同一线上赛事服务，选手复制邀请码后手动切回游戏入房。

### Windows 构建 Android APK

安装 [Android Studio](https://developer.android.com/studio)、JDK 21、Android SDK Platform 35、Build Tools 35.0.0 和 SDK Platform-Tools。确认 `JAVA_HOME` 指向 JDK 21，`android/local.properties` 的 `sdk.dir` 指向本机 Android SDK。使用示例路径前换成自己的目录：

```properties
sdk.dir=C:/Users/YourName/AppData/Local/Android/Sdk
```

在源码根目录运行：

```powershell
npm ci
npm run android:build
```

脚本构建 Web、执行 `cap sync android` 并使用 Gradle Wrapper 构建调试包，输出到 `artifacts/huoyingshe-launcher-debug.apk`。Gradle 版本由项目 Wrapper 指定。可用 `NINJA_GRADLE_BIN` 指定本机 Gradle；Google Maven 网络受限时，可按需在当前终端设置 `$env:NINJA_MAVEN_MIRROR = '1'` 再构建。调试包可通过文件传输到手机安装，或在 USB 调试开发设备上执行 `adb install -r artifacts/huoyingshe-launcher-debug.apk`。

发行版可在 Android Studio 的「Generate Signed Bundle / APK」中生成，也可运行 `npm run android:build:release`。该命令输出 `artifacts/huoyingshe-launcher-release-unsigned.apk`，交给 Android SDK 的 `apksigner` 使用自己的发行密钥签名。如果需要调整 ZIP 对齐，先运行 `zipalign` 再签名。签名后使用 `apksigner verify --verbose --print-certs` 核对 APK 和签名证书，再向参赛者分发。覆盖安装需要相同应用 ID、相同签名和合适的版本号；独立发行时按自己的应用 ID 和渠道配置。签名密钥库与密码保存在仓库之外。[Android 签名文档](https://developer.android.com/studio/publish/app-signing)

开启同包房主功能时，用举办方账号打开「房主」，选择游戏、启用系统无障碍，并在实际横屏截图中标记游戏的邀请、复制与开始位置。启用后保持正确房间在前台，等待服务器预热就绪。[Android 房主操作](docs/native-control.md)

### macOS 构建 iOS

安装 macOS 支持的 Xcode 16 或更新版本、Xcode Command Line Tools、Node.js 和 CocoaPods。项目的 iOS 工程已包含，依赖由 Capacitor 同步。连接真机后，需要在 Xcode 的 `Signing & Capabilities` 中填写自己可用的 Team 和唯一 Bundle Identifier，再选择真机并运行。

```bash
npm ci
npm run build
npx cap sync ios
npx cap open ios
```

真机 App 的连接设置填写受信任的 HTTPS 赛事地址。面向 TestFlight 或 App Store 分发时，按 Apple 开发者账号及目标渠道要求配置签名，在 Xcode 归档、验证并上传。iOS 端用于参赛和裁判操作，房主点击由 Android 或 Windows 模拟器承担。[Capacitor 7 环境要求](https://capacitorjs.com/docs/v7/getting-started/environment-setup) · [Apple 应用分发](https://developer.apple.com/documentation/xcode/distributing-your-app-for-beta-testing-and-releases)

### Windows 模拟器房主工具

将 SDK Platform-Tools 加入 PATH，或在终端设置 ADB 路径，再启动本机 WebUI。也可双击 `host-controller/start.cmd`。

```powershell
$env:HYS_ADB_PATH = Join-Path $env:LOCALAPPDATA 'Android/Sdk/platform-tools/adb.exe'
npm run host:web
```

在这台 Windows 电脑打开 `http://127.0.0.1:8878`，输入赛事服务地址，以举办方账号登录并选择赛事。MuMu 需开启本机 ADB 与剪贴板同步，游戏保持在好友切磋房间；按页面读取实际画面并校准按钮位置。该本地服务仅供操作本机模拟器，把少量赛程状态、命令和邀请码与赛事服务同步。房主租约由手机和模拟器选其一使用，切换前先停止并释放控制。[模拟器操作说明](docs/emulator-host.md)

## 目录和验证

| 目录 | 内容 |
| --- | --- |
| `src/` / `public/` | Vue 应用、公共 Web 资源和主屏幕配置。 |
| `server/` / `shared/` | 赛事引擎、API、SQLite、BP 规则和内置文字目录。 |
| `android/` / `ios/` | Capacitor 原生工程和 Android 房主无障碍代码。 |
| `host-controller/` | Windows 游戏截图、按钮校准和 ADB 点击的本地房主工具。 |
| `deploy/` | 可编辑的 systemd、环境变量和 Caddy 部署模板。 |
| `tests/` / `docs/` | 隔离回归测试、接口与办赛说明。 |

```bash
npm run build
npm test
npm run test:e2e
```

浏览器回归默认使用本机 Microsoft Edge；iOS 网页行为可安装 Playwright WebKit 后执行 `npm run test:ios-web`。测试使用隔离数据库、虚构赛事数据与模拟房主，现场比赛前仍应做一次局域网或 HTTPS 真机联调。

## 资源与贡献

源码包含项目标识、CSS 界面、本地合成的提示音和 BP 文字目录。服务端发行版额外内置 BP 图片，来源记录在安装目录的 `licenses/bp-sources.json`。新建赛事按北京时间筛选已上架的忍者。未封盘的内置池可由裁判在「队伍 → 赛事忍者池 → 补入新忍者」核对新增名单。详见[忍者目录来源与更新](docs/bp-catalog-sources.md)。

项目源码采用 [MIT 许可证](LICENSE)，依赖及第三方说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。新模板与赛制提案从 [贡献指南](CONTRIBUTING.md) 开始。
