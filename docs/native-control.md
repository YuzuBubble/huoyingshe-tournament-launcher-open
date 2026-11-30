# 同一个 App 的原生游戏控制

本工程使用一个 Capacitor App。选手、裁判和安卓房主控制角色共享安装包；无障碍服务直接包含在 Android APK 中，不需要另装控制 App。iOS 仅提供选手/裁判功能和剪贴板、经过配置的游戏唤起。

## 当前验证边界

- 开发机具有 Android SDK 35、Build Tools 35.0.0、Java 21。
- 0.3.3 的房主连接修复基线为后端 42/42；本轮 0.4.0 的 BP 集成测试以最新交付记录为准。实际游戏点击、剪贴板读取、热切回入房和厂商保活仍待用户真机测试。
- 已定位启用后其他端未连接的原因：旧原生循环在 65 秒预热期间不向服务器登记。0.3.3 已增加独立心跳，0.4.0 保留此机制。用户随后反馈的离线已确认来自手动开关控制，不能据此认定存在自发掉线。
- Windows 无法编译签名 iOS。iOS Swift 插件已随 AppDelegate 编入目标，并由自定义 BridgeViewController 注册；必须在 macOS/Xcode 上构建和真机验证。
- 不承诺 iOS 一键启动火影忍者。只有用户在设置中保存并确认实测过的 URL Scheme 或 HTTPS Universal Link 才尝试唤起，否则显示手动打开。邀请码前缀不是已验证的唤起入口。
- 自动点击回执仅表示操作系统完成手势，不能证明游戏已经开赛。双方就位、比赛结果和清场始终由裁判确认。

## 0.4.0 BP 与取码时序

选手在现有 App 自行完成轮流 BP 和秘卷／通灵提交，再由裁判请求房间码。BP 和准备完成都不会自动调用房主控制。服务端在取码请求、备用人工交码、房主领取、点击前 `controller/check` 和回执应用时检查 BP 完成；新 BP 未完成时不得继续旧命令。

本轮无需更改原生 `GameControl` 方法或另装 App。游戏入房后裁判仍核验人物顺序、秘卷和通灵，确认入席后再授权开赛。原生只是执行已授权的游戏操作，不参与选择忍者、超时判罚或游戏事实判断。

## 接口

JS 使用 `registerPlugin('GameControl')`。公开方法：

```ts
getStatus()
getInstalledGames({includeAll?: boolean}) // 本地应用列表，不发送到服务器
startCalibration({gamePackage: string, includeDismiss?: boolean}) // 默认含可跳过的关闭弹层位置
cancelCalibration()
configure({
  gamePackage: string,
  screenWidth: number,
  screenHeight: number,
  coordinates: {
    invite: { x: number, y: number },
    copy: { x: number, y: number },
    start: { x: number, y: number },
    dismiss?: { x: number, y: number } | null
  },
  inviteDelayMs?: number,
  copyDelayMs?: number,
  dismissDelayMs?: number,
  launchUrl?: string,
  launchUrlVerified?: boolean
})
setClipboard({text: string})
readClipboard() // 仅启动器前台；iOS 可能显示系统粘贴授权
openGame({packageName?: string, url?: string})
openAccessibilitySettings()
startController({serverUrl: string, token: string, eventId: string, deviceId: string})
stopController()
cancel() // 与 stopController 相同，取消尚未执行的后续动作
captureInvitation() // 单机诊断；不得在后台控制启用时调用
startMatch() // 直接调用拒绝；只能执行后端领取的裁判授权命令
```

`x/y` 为相对整个显示区域的比例，严格大于 0 且小于 1；`screenWidth/screenHeight` 是游戏实际显示方向下的屏幕像素宽高。不可直接使用启动器竖屏宽高代替横屏游戏尺寸。没有默认坐标和默认游戏包名，用户必须本机手动校准。每次点击都要求活动窗口包名与配置完全一致，且当前物理显示尺寸与校准完全一致。屏幕旋转、分屏、导航栏/显示模式变化后应重新校准。

普通选手可从本机扫描结果选择游戏，不需要查包名或控制坐标；扫描默认只显示名称含“火影”或“Naruto”的可启动应用，找不到时可主动展开全部本机可启动应用。应用列表只在本机使用，不上传。`configure({gamePackage})` 保存启动入口；`configured` 仅代表完整房主控制校准通过。同包名部分坐标更新会逐键合并，保留原有 `dismiss`；显式传 `dismiss:null` 清除此项。变更游戏包名会使旧校准失效；悬浮校准完成时完整替换坐标，跳过关闭按钮不会留下旧配置。

`getStatus` 返回 `platform/accessibilityEnabled/serviceConnected/configured/config/display/controller/calibration`。`controller` 包含 `running/connected/connectionState/warmupUntil/warmupRemainingSeconds/lastPollAt/lastError/lastErrorCode/lastAction/nextPollAfterMs/currentCommandId/stage/eventId`；不会返回设备令牌。`running` 只表示本机开关已启用，`connected` 才表示近期已获服务器确认；`connectionState` 为 `stopped/connecting/warming/ready/disconnected`。房主设置页分别显示本机连接和服务器设备状态，区分连接中、在线预热、就绪与掉线，不再把开关开启直接视为已连接。

## 手机上的位置校准

1. 在启动器选择本机安装的火影游戏，启用无障碍服务，再点“开始校准”。控制服务和单次诊断必须先停止。
2. App 打开游戏并显示可拖动的小面板。用户手动进入游戏房间，先让邀请按钮可见。
3. 点面板“记录位置”，出现全屏透明记录层。轻点邀请按钮所在位置后，记录层吞掉此次触摸；它只记录比例坐标，不调用 `dispatchGesture`、不回放、不让游戏收到这次触摸。
4. 面板显示确认操作，确认或重录。随后用户自行打开邀请面板，再记录复制按钮。记录开始切磋按钮时，用户先手动关闭邀请弹层；记录动作同样不会开始比赛。
5. 可选记录关闭邀请弹层的按钮；若游戏复制后自动关闭弹层，应跳过。不会自动按系统返回键，也不会推测关闭位置。
6. 完成后记录游戏横屏的实际像素宽高，保存配置并返回启动器。任何步骤都可以取消，取消保留原配置。位置记录 30 秒未点击会退回小面板。

`calibration` 包含 `running/completed/step/stepIndex/totalSteps/capturing/awaitingConfirmation/message/screenWidth/screenHeight`，界面可轮询显示。必须在选中的游戏前台与一致的横屏尺寸下记录；若方向、分屏或显示尺寸改变，需要重新校准。校准不会自行点击游戏，也不会调用后端控制接口。

## 单次取码诊断

`captureInvitation()` 无参数，需要启动器前台、无障碍服务已启用、完整校准已保存、后台控制和校准均已停止。用户点击单次诊断后只打开游戏一次，执行邀请、复制和已配置的关闭弹层动作，使用无障碍提示条读取结果；结束后游戏保持显示，用户手动返回启动器查看结果。不点击开始、不启动后台循环。

成功返回 `{text,copiedAt,ageSeconds,freshnessVerified:false}`。`copiedAt` 是本次读取观测时间，不表示游戏首次签发时间；诊断没有 65 秒预热，不能当成新鲜邀请码分发。失败时 `lastAction/lastError/lastErrorCode` 保留阶段和可读原因。邀请码原文不写日志。

## 原生控制循环

1. 用户在系统设置启用本 App 无障碍服务，返回 App 选择游戏并完成悬浮校准。
2. 本人从 App 前台主动启用当前赛事控制；原生层只保存本次运行的赛事、设备和令牌，不把令牌写入日志或持久配置。
3. 每次启用立即发送 `heartbeat`，服务器确认后即显示在线，同时等待 65 秒，期间不领取操作指令、不点击复制。预热只为避免接管前的旧邀请码被当作新码，不影响在线；这是基于目前约一分钟寿命的保守设计，仍需实测有效期波动。心跳上传实时剩余秒数，不会反复重置为 65 秒。
4. 预热或忙于执行动作时约每 5 秒发送独立心跳，只续租、不领取命令。距最后有效联系超过 20 秒视为离线。预热结束后，原生单线程按服务器 `pollAfterMs` 建议领取命令，通常活动时 1 至 2 秒、等待时 5 至 8 秒，并加入最多 250 毫秒错峰；未到请求时间不访问网络。`poll/ack` 都携带 `compact:true`，不下载赛事快照和审计列表。成功动作立即安排回执，回执后约 1 秒再领取。不会依赖 WebView 后台 JavaScript 定时器。
5. 接收 `capture_invite/start_match` 命令，使用服务端时间换算本机单调时钟截止时间。只执行领取到的当前命令，不自行安排下一局。
6. 0.3.2 起远程取码、开赛均不启动 Activity。先确认游戏在前台，取码时显示短暂、可取消的 `TYPE_ACCESSIBILITY_OVERLAY` 提示条，取得窗口焦点后写入并读回本次标记。提示条移除、游戏连续两次焦点检查通过后，再点击邀请、复制和可选关闭按钮。随后用同样提示条读取文本，移除后等待游戏恢复焦点再回执。非邀请文本、权限拒绝、焦点超时均失败，不切换应用或自动重试取码。
7. 同一码以 SHA-256 键在本次控制会话内记录首次复制观察时间，重复复制不续期；上传 `ageSeconds` 包含取码与等待回传耗时。控制重启重新经过 65 秒预热；后端还需按码指纹保持首次观测规则。
8. 每次邀请、复制和开赛点击前都通过 `/controller/check` 重新确认裁判授权、当前小局和未暂停状态；网络失败即停止。开赛前将 commandId 持久记录，然后仅点击一次。系统取消、超时、服务中断或网络失败均不再次执行同一开赛手势。服务端检查与实际触摸间仍存在极短竞态，已经发出的手势不能撤回；裁判暂停不应被描述为对已发生点击的撤销。
9. 回执最多尝试发送三次，发送失败后停止控制，不再领取新命令。主动停止会立即取消本机尚未执行的动作，并尽力调用服务端 `release` 释放当前设备租约；释放成功后服务端立即离线，其他端在下次同步看到变化。离线时本机仍立即停止，后端等 20 秒租约自然过期。无障碍 `onInterrupt` 仅表示中断反馈，不代表服务断开，不再据此停止控制；实际 `onUnbind` 或 `onDestroy` 才停止控制并取消未执行的计划。已经发出的 80 毫秒手势无法撤回。

Android 10 起，普通应用读取剪贴板需要当前焦点或默认输入法身份，无障碍权限本身不豁免此限制（[官方说明](https://developer.android.com/about/versions/10/privacy/changes#clipboard-data)）。这里使用可见提示条短暂获取焦点，不声称支持无焦点后台读取。游戏必须全屏保持可操作，不能锁屏或切到后台；不使用 root、隐藏 API 或关闭系统校验。

游戏根节点可能为空，焦点判断允许用同一个窗口 ID 的无障碍窗口事件补足包名；可读取的根节点优先，已移除窗口的缓存清除。系统窗口、其他 App、提示条占据焦点或身份未知时不点击。取码和开赛都先等待稳定焦点，再请求服务端授权，并在触摸前复核焦点和画面尺寸。`lastAction` 在房主设置页显示；开赛手势回执仍不等于真实游戏已经开始。

接口时间采用 Unix 毫秒：

```text
POST .../controller/heartbeat {deviceId,warmupRemainingSeconds:0..65}
=> {ok:true,serverTime,pollAfterMs:5000,
    controller:{deviceId,lastSeen,online,warmupUntil,warmupRemainingSeconds,ready}}

POST .../controller/poll  {deviceId,compact:true}
=> {serverTime,command:{id,type,roundId,expiresAt}|null,pollAfterMs,state}

POST .../controller/ack
{deviceId,commandId,success,inviteText?,ageSeconds?,error?,compact:true}
=> {ok:true,serverTime}

POST .../controller/check {deviceId,commandId}
=> {allowed,reason,serverTime}

POST .../controller/release {deviceId,compact:true}
=> {ok:true,serverTime}
```

均使用 `Authorization: Bearer <本赛事设备令牌>`。HTTP 不跟随重定向，防止令牌被带到不同地址。正式 Android Manifest 默认禁止明文；仅 debug Manifest 允许 HTTP 局域网调试，原生层在 release 也拒绝非 HTTPS 地址。iOS 保留平台默认 ATS，使用 HTTPS。

原生请求使用 `Accept-Encoding:gzip` 并按响应头解压，小型 compact 回包可不压缩。401 显示登录过期、403 显示权限不足、409 显示设备租约/状态冲突并停止领取；连接超时、DNS 与 TLS 失败分别显示原因。若心跳接口返回 404，显示“服务器未提供房主心跳接口，请更新赛事服务后重试”，更新服务后可继续重连。TLS 仍使用系统默认信任和主机名验证，不接受所有证书、不绕过验证。

## 真机验收

先在非正式赛事上逐步验证单机取码、剪贴板标记替换、返回游戏、一码重复复制不续期和失效换码；再启用后端控制。校准期间不应从管理端发开赛命令。首次开赛验证需要裁判检查当前界面和双方身份。

至少覆盖：启用后立即登记、裁判端预热期间持续在线、预热期间无点击、就绪后才可请求取码、游戏不在前台时拒绝点击、尺寸错误拒绝点击、重复开赛命令拒绝执行、停止后释放租约并取消未执行动作、断网超过 20 秒显示离线、回执失败不重复开赛、关掉无障碍服务后显示离线、真实 Android 口令入房。iOS 留待安卓流程通过后验收。

无障碍服务可能被厂商省电策略终止；本实现不会自动重新开启授权或偷偷恢复控制。重新启用后必须再次从 App 主动启动并预热。UI 应让用户看见当前状态并保留手动取码和裁判人工处理路径。

## 本机构建

Android 首次编译已通过 `:app:assembleDebug`。本机无法连接 Gradle 官方分发重定向及 Google Maven，已使用可达镜像下载 Gradle 8.11.1，并核对官方 SHA-256：`f397b287023acdba1e9f6fc5ea72d22dd63669d59ed4a289a29b1a76eee151c6`。

在项目 `android` 目录可用以下 PowerShell 命令复现（本地工具目录不纳入源码）：

```powershell
& '..\native\tools\gradle-8.11.1\bin\gradle.bat' :app:assembleDebug --no-daemon --console=plain --init-script '..\native\gradle-mirrors.init.gradle'
```

正常网络可直接使用 Gradle Wrapper。项目显式使用已安装的 Build Tools 35.0.0；`android.overridePathCheck=true` 用于当前中文路径。Debug APK 位于 `android/app/build/outputs/apk/debug/app-debug.apk`。编译通过不等同于真机自动控制验证。

当前测试版本为 `versionCode 7 / versionName 0.4.0-bp-test`，交付路径为 `artifacts/huoyingshe-launcher-0.4.0-bp-test.apk`。包名保持 `cn.huoyingshe.tournament`，沿用本机原有 debug 签名以便覆盖安装。本次选手 BP 后取码、在线状态及授权开赛仍须真机验证。


## 2026-11-03 裁判取码

控制端不再因双方准备或旧码到期自行触发复制。裁判在工作区请求后，原生服务按既有 poll/check/ack 协议领取执行。房主手机仍负责首次登录、建房、开启服务及校准；赛中取码、重取码和授权开始由裁判远程操作。单次诊断按钮仅用于赛前排障，不分发邀请码。
