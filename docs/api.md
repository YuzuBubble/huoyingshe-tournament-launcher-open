# 赛事服务 API

Node.js 22.13+，SQLite 持久化，默认监听 `127.0.0.1:8787`。生产构建的 `dist/` 由同一个服务提供。`HOST=0.0.0.0` 可供同一局域网的手机连接。数据库默认 `data/ninja.sqlite`，停止服务后备份该文件；运行中备份须同时考虑 WAL。Native App 配置服务器地址，浏览器同源无需配置。

所有时间为 Unix 毫秒。请求、响应均为 JSON。登录以外使用 `Authorization: Bearer <token>`。错误格式 `{error:{code,message},message}`。登录会话有效 30 天，每账号最多保留最近 10 个会话，退出后失效。密码 scrypt 存储，数据库只存 token 摘要。

## 账号

| 方法与路径 | 内容 |
|---|---|
| POST `/api/auth/register` | `{username,password,displayName,registrationCode?}` -> `{token,user:{id,username,displayName}}` |
| POST `/api/auth/login` | `{username,password}` -> 同上 |
| GET `/api/auth/me` | `{user}` |
| POST `/api/auth/logout` | `{ok:true}` |
| GET `/api/health` | 无需登录，`{ok,serverTime,inviteTtlSeconds,registrationCodeRequired}` |

## 赛事

| 方法与路径 | 内容 |
|---|---|
| GET `/api/events` | `{events:[{id,name,format,bestOf,status,role,playerCount,tournament?}],pollAfterMs:15000}` |
| POST `/api/events` | `{name,format:'tournament',tournament,countdownSeconds}`，返回 snapshot。历史 `single_elimination`／`round_robin` 继续接受 `bestOf:1\|3\|5`。已下架的 `muye_cup` 创建请求返回 400 `FORMAT_RETIRED`。 |
| POST `/api/events/join` | `{code}`；选手码加入选手，裁判码加入裁判 -> snapshot |
| GET `/api/events/:id?since=version` | 版本变化返回 snapshot；未变化返回精简摘要，按 `pollAfterMs` 刷新 |
| POST `/api/events/:id/actions` | `{type,version,roundId,...参数}` -> snapshot |
| GET `/api/events/:id/audit` | 裁判导出完整记录 `{eventId,name,audit}` |
| POST `/api/events/:id/referee-room` | 裁判或举办方提交 `{operation:'claim'|'release',teamMatchId,claimId?}`，释放时校验原认领 ID。返回本场 snapshot。 |
| GET `/api/parallel` | 旧版举办方调度页。自动模式返回空候选列表，固定双场预排返回 `slots`。 |
| POST `/api/events/:id/parallel` | 旧版手动分配或撤回 B 场。已按人数自动分场和已有固定预排的赛事不接受此操作。 |

火影对局按已加入的工作人员数自动分场，席位包含举办方。每场由一名独立裁判执裁。开赛、赛中新增裁判、结算后根据前置赛果与队伍占用状态填补空位。全场共享签表、审计、暂停和总版本，各场独立维护执裁人、对局、BP、设备和指令。

- `GET /api/events?combined=1` 每项赛事返回一条记录，已认领时返回本人所在场次入口。旧端默认列表对工作人员展开主 ID 和 `-B`、`-C` 等入口。选手使用主 ID 自动定位自身对阵。工作人员快照的 `refereeRooms[]` 包含 `room,eventId,teamMatchId,code,teams,status,refereeName,claimId,mine,canClaim,canRelease`。
- 通用火影赛封盘后，举办方可通过 actions 的 `cup-set-times` 一次提交所有未完成对阵的 `times:[{teamMatchId,scheduledAt}]`，跳过轮空、跳过场次和外部补赛。时间为 Unix 毫秒。空数组恢复默认顺序。首次设置和清空仅限举办方，有排期后裁判也可批量更新或使用 `cup-adjust-time` 提交单个 `teamMatchId,scheduledAt`。旧排期版本会被拒绝。
- `cup.fixedTimes` 表示有手动时间，`cup.plannedRooms` 标识旧版固定双场预排。时间和场地分别存于 `cup.teamMatches[].scheduledAt` 和 `room`。时间不触发自动开赛，也不限制提前开赛。


Snapshot 结构：

```text
{
  serverTime, version, pollAfterMs,
  event: {id,name,format,bestOf,countdownSeconds,status,paused,pauseReason,ownerId,joinCode,refereeCode?,championId,tournament?},
  role: 'owner'|'referee'|'player',
  players: [{id,name,seed}],
  matches: [{id,stage,index,players:[id|null,id|null],scores:[n,n],winnerId,status}],
  currentMatch: match|null,
  round: {id,number,status,ready:[userId],invite:{raw?,firstCopiedAt,expiresAt,renewAfter,version}|null,
          seatedConfirmed,startedAt,endedAt,resultWinnerId,resultRecorded,clearConfirmed,startAt,lastError}|null,
  controller:{deviceId,lastSeen,online,warmupUntil,warmupRemainingSeconds,ready},
  capabilities:{isStaff,isOwner,isCurrentPlayer},
  audit:[{id,at,actorName,type,message}],
  standings:[{playerId,matchWins,gameWins,gameLosses}],
  cup?, cupRules?, roundPreparation?, bpConfig?, bp?
}
```

赛事 status：`lobby` / `active` / `finished`；小局 status：`waiting_ready` / `bp` / `waiting_invite` / `waiting_seated` / `seated` / `countdown` / `starting` / `start_uncertain` / `playing` / `awaiting_result` / `awaiting_clear` / `ready_advance`。暂停是独立 `event.paused`，不把比赛重置回准备阶段。

只有举办方收到 `refereeCode`。只有当前两名选手及裁判收到仍有效的 `invite.raw`；暂停时任何快照均不发送口令正文。普通选手的 `audit` 固定为空数组；裁判和举办方只收到最近 30 条，全量历史仍保留在 SQLite 并可由裁判导出。默认按 55 秒保守处理邀请时效，可用 `INVITE_TTL_SECONDS` 下调，不能设置成超过 55 秒。

### 有限流量的前台轮询

已有快照后发送 `GET /api/events/:id?since=<version>`。权限仍在每次请求检查。若版本相同，HTTP 200 返回：

```json
{
  "unchanged": true,
  "serverTime": 1800000000000,
  "version": 12,
  "controller": {
    "deviceId": "phone-id",
    "lastSeen": 1800000000000,
    "online": true,
    "warmupUntil": 1800000065000,
    "warmupRemainingSeconds": 65,
    "ready": false
  },
  "pollAfterMs": 5000
}
```

客户端保留本地快照，仅更新服务器时间、设备摘要和下一次间隔。`connection` 查询参数可省略；设备摘要始终随轻量响应返回，因此设备上线、预热倒计时、就绪和 20 秒离线边缘不依赖业务版本变化。邀请码过期、角色变更、裁判操作和命令领取会提高版本，下一次返回完整快照。没有变化时服务器时间的增长不会触发全量响应。

`online` 表示设备已登记，且距 `lastSeen` 不超过 20 秒；超过 20 秒为离线。`warmupUntil` 是服务器记录的预热截止时间，未预热为 0；`warmupRemainingSeconds` 按服务器当前时间向上取整，最低为 0。`ready` 仅在在线且剩余预热为 0 时为 true。客户端可平滑显示倒计时，但不能仅凭本地倒计时归零把最后收到的 `ready:false` 改为就绪。

前台建议间隔：未完成的新 BP 约 1.5 秒，准备/邀请码/大厅 5 秒，开赛倒计时或启动 1 秒，对局与结算/暂停 10 秒，结束与列表 15 秒。后台停止前台轮询，恢复前台立即同步；用户点击关键操作前同步最新状态。所有 API 保持 `Cache-Control: no-store`，不使用 ETag 或 304。声明接受 gzip 的客户端，超过 1024 字节的 API JSON 使用异步 gzip；小摘要不压缩，`gzip;q=0` 得到原文。

允许来源的跨域预检返回 `Access-Control-Max-Age: 600`，减少携带 Authorization 的手机 WebView 重复预检；这只缓存预检许可，不缓存赛事响应。未允许来源不返回该缓存许可。

## 操作

操作携带最新 `version` 与当前 `roundId`（大厅可省略 roundId）。独立录分可以绑定目标场次及双方 ID，具体见下文。HTTP 409 `STALE_VERSION` / `STALE_ROUND` 时先刷新界面，核对后再操作。

| type | 参数 | 权限与规则 |
|---|---|---|
| start-event | 无 | 举办方或裁判。封盘并按配置生成签表，启用 BP 时须先确认忍者池。 |
| ready | 无 | 当前对阵本人；启用 BP 时双方就绪后开始 BP，不自动取码 |
| request-invite | 无 | 裁判；新 BP 须双方完成后才可下发取码命令，旧赛事保持原准备门禁 |
| submit-invite | `text,ageSeconds` | 裁判；同样要求新 BP 完成。完整原文与首次复制至今秒数必填，同码永不续期 |
| confirm-seated | 无 | 裁判确认双方身份、入席和游戏内开赛条件；无需邀请码仍有效 |
| authorize-start | 无 | 裁判；已确认入席，服务器按配置倒计时 |
| cancel-start | `acknowledgeUncertain?:true` | 裁判；指令曾被设备领取或结果未知时，必须核实游戏未开赛后传 true |
| manual-start | 无 | 裁判确认已在游戏中手动开始，不会再下发自动点击 |
| end-game | 无 | 裁判确认已结束 |
| record-result | `winnerId` | 裁判；胜者必须本轮选手；推进前可修正，比分先回退旧结果再计新结果 |
| confirm-clear | 无 | 裁判；比赛结束后可先清场再录分，二者独立 |
| advance | 无 | 裁判；结果与清场均已确认；BO3 未分胜负继续同一双方，否则下一组 |
| pause | `reason?` | 裁判；停止发码、准备、授权及领取命令；可继续录分清场 |
| resume | 无 | 裁判；恢复原状态，倒计时扣除暂停时长 |

## 通用赛事规则

`format:'tournament'` 的 `tournament` 包含下列字段。

```text
{
  entrantType: 'solo'|'team',
  schedule: 'single'|'double'|'round_robin'|'custom',
  matchMode: 'naruto'|'manual',
  bpEnabled?, thirdPlace?, rosterSize?, lineupSize?, regularBestOf?, finalBestOf?
}
```

个人以 1 人为参赛单位，团队登记及出场人数分别由 `rosterSize` 与 `lineupSize` 设定。BO 值为 1、3、5、7、9。季军赛仅用于单败，自定义赛程使用 `manual`。手工模式的 `currentMatch` 与 `round` 为空，房主设备心跳返回 `CONTROLLER_DISABLED`。

| 新操作 | 参数与行为 |
|---|---|
| `tournament-add-participant` | `{name}`，裁判为未封盘的线下赛登记参赛者，返回的 `players` 条目有 `offline:true`。 |
| `tournament-remove-participant` | `{playerId}`，移除未被队伍或自定义对阵引用的线下参赛者。 |
| `cup-record-result` | `{teamMatchId,expectedTeamIds?,scores:[a,b],reason?}`，独立裁判为已确定双方的待赛场次录入整数比分。单循环与自定义赛程允许平局。 |
| `cup-move-external` | `{teamMatchId,expectedTeamIds,source,reason,clearConfirmed:true}`，独立裁判将已确定双方的当前或待赛火影场次转到外部，主场次保留原编号。 |
| `cup-reopen-orders` | `{teamMatchId,reason,clearConfirmed:true}`，独立裁判退回已锁定的队际出场顺序，限首个有效小局前。 |
| `cup-add-fixture` | `{teamIds:[id,id],stage}`，在自定义赛程添加对阵。个人参赛单位的 ID 即 `playerId`。 |
| `cup-remove-fixture` | `{teamMatchId}`，移除未结算的自定义场次。 |
| `cup-finish-custom` | 裁判在自定义赛程所有对阵结算之后结束赛事。 |

独立录分保存 `cup.teamMatches[].reportedScores`。`expectedTeamIds` 为场次当前快照中的 `teams`，提交时按双方顺序核对。不同场次可使用同一先前赛事版本分别录入。仍须通过待录状态、权限与赛程校验，已结算场次无法再次录入。循环积分见 `cup.standings`，季军见 `cup.thirdPlaceTeamId`。

外部补赛待录时场次为 `status:'external'`，场次的 `external` 保存 `{source,reason,actorId,at}`。`source` 须有 2–160 字符，`reason` 须有 2–800 字符。转出当前场次会关闭该场房间操作，保留原出场顺序和已保存的个人对决。转出后裁判可以推进双方不冲突的待赛场次。外部赛果用同一 `cup-record-result` 回填，此时要求 `expectedTeamIds` 和 `reason`，兼容历史团队赛事。

## 火影忍者轮流 BP（arena-v1）

启用 BP 的通用火影赛事使用 `bpConfig.mode='arena-v1'`。已经封盘且没有 `bpConfig` 的历史赛事继续旧投票或双盲流程。旧大厅可由裁判通过 `bp-confirm-pool` 或 `bp-configure-pool` 主动切换至 `arena-v1`。

历史木叶杯使用既有公共禁用。通用火影赛事可选择启用 BP，并由裁判配置公共禁用。内置目录来源见 [第三方声明](../THIRD_PARTY_NOTICES.md)。

### BP 快照

完整赛事快照增加以下两个顶层对象；原始 `round.bp` 不直接返回。旧赛无此协议；新赛没有当前小局时 `bp:null`。

```text
bpConfig: {
  mode:'arena-v1',
  pool:[{id,name,quality?:'S'|'A'|'B'|'C'}],
  poolAdditions?:[{id,name,quality,releaseDate}],
  confirmedAt:number|null, confirmedBy:userId|null,
  source:'builtin'|'custom', sourceCatalog:string,
  publicBans:string[], canConfigure:boolean,
  minimumPoolSize:number, availableCount:number,
  alternatingPicks?:boolean
}
bp: {
  roundId, duelId,
  status:'waiting_ready'|'banning'|'picking'|'loadout'|'complete',
  phaseKey:string, side:0|1|null, action:'BAN'|'PICK'|null,
  stepIndex:number, remainingInStep:number,
  deadlineAt:number|null, pausedRemainingMs:number|null,
  canAct:boolean, mySide:0|1|null,
  persistentBans:ninjaId[], usedNinjaIds:ninjaId[],
  sequence:[{side:0|1,action:'BAN'|'PICK',count:number}],
  unavailable:{[ninjaId]:reason},
  sides:[{
    playerId,name,bans:ninjaId[],picks:ninjaId[],
    scroll:string,summon:string,scrollIds?:string[],summonIds?:string[],loadoutSubmitted:boolean
  },{...}],
  history:[{side:0|1,action:'BAN'|'PICK',ninjaId?:string,at:number,skipped?:number}],
  replayed:boolean
}
```

0 为蓝方、1 为红方，与 `currentMatch.players` 的顺序一致。`canAct` 是当前调用者可否执行本次 Ban/Pick，不能用裁判或队长身份代替本人；加载秘卷／通灵阶段看 `mySide` 和自己的 `loadoutSubmitted`。BP 选人及其顺序公开，不能沿用旧双盲可见性假设。前端头像／别名来自包内目录，服务器池响应只带必要 ID、名称、品质，减少传输；自定义条目可无头像。

双方的 `loadoutSubmitted` 一直可见。双方确认前，只有提交的选手本人能读取自己的秘卷和通灵。其他用户收到的 `scroll`、`summon` 为空字符串，快照省略 `scrollIds`、`summonIds`。双方确认后同时公开两份选择，旧流程的 `roundPreparation.sides[].lineup` 也按此规则公开秘卷和通灵。

`unavailable` 为服务器判定：公共禁用、技术禁用、本场已禁用、本场此前小局已使用、本小局已被选择。客户端禁用卡片仅是提示，服务端再次检查；不能提交池外 ID 或用别名创建额外角色。导入名字会规范化 Unicode、空白、括号和间隔点，已知别名映射回同一官方 ID，重复 ID／等价名称拒绝。

### BP 动作（共四个）

全部走 `POST /api/events/:id/actions`，携带当前 `version`、`roundId`（有小局时）。没有单独 BP 登录或第二个房间服务器。

| type | 参数 | 权限与结果 |
| --- | --- | --- |
| `bp-configure-pool` | `names:string[]` | 裁判／举办方，仅大厅未封盘；1–600 个完整名称、每项 1–80 字符。替换本届池、清空确认，需要再次核对。旧大厅可由此升级新版。 |
| `bp-refresh-pool` | `expectedIds:string[]` | 仅限未封盘大厅的举办方和裁判。按 `bpConfig.poolAdditions` 的顺序传入全部新增 ID。服务端按北京时间重新核验，差异不符时返回 `BP_CATALOG_CHANGED`。保留禁用设置，清除确认。自定义池不支持此操作。尚未启用新版 BP 的旧大厅可不传 ID，直接启用内置名单，随后核对。 |
| `bp-confirm-pool` | 无 | 裁判／举办方，仅大厅未封盘；扣除公共／技术禁用后须达到 `bpConfig.minimumPoolSize`。旧大厅直接调用采用内置官方池和原公共禁用。 |
| `bp-select` | `ninjaId:string` | 仅当前小局且轮到行动的本人；一次提交一个忍者，服务端推导 BAN 或 PICK，不能由客户端指定跳步。 |
| `bp-configure-public-bans` | `names:string[]` | 只用于启用 BP 的通用赛事。裁判赛前设置 0–32 项公共禁用，保存后重新核对忍者池。 |
| `bp-submit-loadout` | `scrollIds:string[],summonIds:string[]` | 本小局选手按顺序锁定各三项秘卷和通灵，本方各组内须唯一。双方齐备后同时公开，进入 `waiting_invite`。 |

既有 `ready` 是启动条件，不计为第五个 BP 动作。只提交准备不能触发房主取码。BP 完成时生成用于入席核验和历史归档的准备结果，原始 `round.preparation.source='arena-v1'` 仅在服务端标记来源（快照不暴露该原始对象）；顶层 `roundPreparation` 可读。它不代表裁判已在游戏中核验，仍须执行 `confirm-seated`。

### 顺序、计时、跨局与取码门禁

- 每场个人对决仅第一小局 Ban：蓝1 → 红2 → 蓝1。每个步骤共用 60 秒，连续两个槽位不会各自重置倒计时；完成即提前进入下一步。
- Ban 超时仅跳过当前步骤尚未填的槽位，记 `history.skipped`，已禁用保留。延迟请求按原截止时间结算，不因刷新获得额外时间。
- `alternatingPicks` 为 `true` 时，新进入 BP 的奇数局按红1 → 蓝2 → 红2 → 蓝1 选人，偶数局按蓝1 → 红2 → 蓝2 → 红1。部署前已开始 BP 的小局继续按原有 `bp.sequence` 走完。每方选三名，选择顺序即出场顺序。Pick 60 秒到期后，继续等待本人选择。
- 暂停冻结 BP；恢复时服务端顺延截止时间。`pausedRemainingMs` 给暂停显示使用。所有阶段／权限／不可选项以服务端快照为准，刷新或重连不得回放离线选择。
- 首局 Ban 持续整场个人对决；此前有效计分小局双方已用忍者都不能再选。同局双方也不得重复。KOF 更换对手产生新个人对决，禁用和已用记录随之重新开始；平局／技术重赛沿用本局 BP、不额外消耗。
- BP 完成后仍需裁判显式 `request-invite` 或备用 `submit-invite`；两者在未完成时返回 `BP_NOT_COMPLETE`。房主命令领取、点击前核验、回执应用也检查完成状态，不能通过旧命令绕开门禁。
- 常见错误：`BP_POOL_NOT_READY`、`BP_POOL_TOO_SMALL`、`BP_NOT_COMPLETE`、`BP_NOT_YOUR_TURN`、`BP_UNAVAILABLE`、`BP_TURN_EXPIRED`；角色越权为 403 `FORBIDDEN`，结构参数错误为 400 `INVALID_INPUT`。版本／小局过期仍沿用 409 刷新机制。

## 同一 App 内的房主控制端

仅举办方账号可以控制，一次一台设备，20 秒租约：

```text
POST /api/events/:eventId/controller/heartbeat
{deviceId: '稳定的本机随机标识', warmupRemainingSeconds:65}
-> {ok:true,serverTime,pollAfterMs:5000,
    controller:{deviceId,lastSeen,online,warmupUntil,warmupRemainingSeconds,ready}}

POST /api/events/:eventId/controller/poll
{deviceId: '稳定的本机随机标识', compact:true}
-> {serverTime,command:{id,type:'capture_invite'|'start_match',roundId,expiresAt}|null,
    pollAfterMs,state:{eventStatus,paused,roundId,roundStatus}}

// 旧客户端不传 compact 时保留完整 snapshot，但也增加 pollAfterMs：
POST /api/events/:eventId/controller/poll
{deviceId: '稳定的本机随机标识'}
-> {serverTime,command:{id,type:'capture_invite'|'start_match',roundId,expiresAt}|null,snapshot}

POST /api/events/:eventId/controller/ack
{deviceId,commandId,success,inviteText?,ageSeconds?,error?,compact:true}
-> {ok:true,serverTime}
// 不传 compact 时仍返回 snapshot。

POST /api/events/:eventId/controller/check
{deviceId,commandId}
-> {allowed:boolean,reason:string,serverTime:number}

POST /api/events/:eventId/controller/release
{deviceId,compact:true}
-> {ok:true,serverTime}
```

0.3.3 起，房主启用控制后立即发送独立 `heartbeat` 登记在线，无需等待 65 秒预热结束。预热或正在执行动作时约每 5 秒续租，65 秒等待只用于避免旧码被领取分发，不阻断在线状态。`heartbeat` 不创建或领取命令，不把 pending 改为 executing，也不修改赛事版本或审计；请求读取赛事时正常发生的邀请码、命令到期等时间推进仍可修改版本。

`deviceId` 为 8–100 字符；`warmupRemainingSeconds` 可省略，缺省为 0，提供时必须为 0–65 的整数，否则 HTTP 400 `INVALID_INPUT`。客户端每次上传真实剩余秒数，服务端据此计算 `warmupUntil`，不会自动把每次心跳都续成 65 秒。选手和裁判调用返回 HTTP 403；已有其他设备持有未过期租约时返回 HTTP 409 `CONTROLLER_BUSY`。非法请求不登记或修改设备。旧客户端仍可通过 `poll` 登记、续租并领取命令；`poll` 将预热清零，表示控制端已经就绪。

控制端遵守 `pollAfterMs`：开赛倒计时/启动 1 秒，等待双方准备 5 秒，其他阶段 8 秒。该间隔小于开赛命令 15 秒期限和设备租约 20 秒期限。动作完成后立即或 1 秒内再轮询。`compact:true` 无赛事名单、赛程或审计记录；`state` 只供控制状态显示。每次点击前仍调用 `controller/check`。

`controller/release` 是主动停止：仅举办方和当前设备可以释放租约，已释放请求幂等。停止后另一设备可立即接管；未领取开赛被取消，执行中开赛标记结果未知，不自动重投。取码被中止后需裁判恢复，避免换机反复复制旧码。

取码命令 30 秒过期，开赛命令 15 秒过期。领取时原子标记 executing，相同命令不会重复派发。开赛点击回执只表示设备报告执行，不表示后端观测到真实游戏状态。指令失败、结果未知或超时需要裁判核实，服务器不自动重复点击。重复已处理回执幂等；过期、跨小局、已取消回执拒绝。客户端须在执行动作前校验 expiresAt 并支持本机停止。

房主控制端上线并完成旧码等待后，`poll` 只领取已经存在的明确指令。双方准备、邀请码到期均不自动生成取码指令。裁判或举办方须在裁判工作区调用 `request-invite`；默认首次复制后 55 秒停止分发，首次复制后 65 秒（`renewAfter`）才可再次请求，提前返回 `INVITE_RENEW_WAIT`。快照 `round.inviteRequest` 给出最后一次请求的 `{id,status,createdAt,expiresAt}`，待领取或执行中禁止重复请求。人工 `submit-invite` 提交不同的新码不受此冷却门槛限制，同码仍永不续期。

取码失败或超时会设置 `round.inviteRetryRequired`，停止自动重试，须由裁判 `request-invite` 或手动提交新码恢复。裁判确认入席后不再获取邀请码。客户端必须在每次实际点击前检查最新赛事暂停状态、当前小局和指令有效期。

`controller/check` 在每次点击前使用，检查设备归属、指令领取状态、暂停、小局、当前阶段与时效。合法检查同时刷新当前设备的 20 秒租约，避免多步取码期间另一设备提前接管；不延长指令本身的有效期。网络失败或 allowed=false 时应停止本次动作。检查与物理点击存在不可消除的短暂竞态，已发出的系统手势无法由服务器撤回；本机停止仍须由原生层处理。

后端没有假造邀请码。有效期内同码提交保留最早复制时间；过期同码不能复活。旧小局代码不能直接重新发给下一小局。取码首次时间由控制端/裁判提供，软件无法推断接管前已经人工复制的真实年龄；控制端需要先等待旧码失效再进行首次取码。

## 环境变量

- `HOST`：默认 `127.0.0.1`。
- `PORT`：默认 `8787`。
- `INVITE_TTL_SECONDS`：默认 55，可下调。
- `ALLOWED_ORIGINS`：额外允许的 Web 前端 Origin，逗号分隔。默认包含 Capacitor 本机 origin 和 localhost:5173。生产部署使用 HTTPS，避免在不可信网络传输登录令牌和邀请码。
- `PUBLIC_REGISTRATION_CODE`：可选注册邀请码。设置后注册请求须携带相同 `registrationCode`，`/health` 报告是否需要，但不会返回邀请码内容。未设置时沿用开放注册。已有账号登录不需要此邀请码。
- `API_RATE_LIMIT_PER_MINUTE`：每 IP 全 API 请求上限，默认 1200/分钟，最低 60。
- `AUTH_RATE_LIMIT_PER_MINUTE`：每 IP 登录与注册合计上限，默认 60/分钟，最低 10；同用户名另有 20/分钟限制。
- `REGISTRATION_RATE_LIMIT_PER_HOUR`：每 IP 注册上限，默认 120/小时，最低 10。限流响应为 HTTP 429，并提供 `Retry-After` 秒数。
- `TRUST_PROXY`：仅在可信本机反向代理部署时设为 `loopback`，由代理覆盖转发 IP 头；默认不信任客户端提供的转发头。
- `MAX_EVENTS_PER_OWNER`：每举办方保留赛事数量上限，默认 50。不自动删除既有赛事，达到上限返回 `EVENT_LIMIT` 交由管理员归档。

单赛事仍最多 64 位选手、80 位成员；单赛事 JSON 限制 4 MiB，每场邀请码指纹最多 10000 条，已见口令不会因清理而复活。已结束控制命令只在赛事 JSON 保留最近 128 条，正在执行和当前小局结果未知的命令继续保留，完整操作审计不删除。过期会话在登录时清理。赛事列表直接从 SQLite 提取摘要，不把全部赛事 JSON 拉入 Node 内存。

服务未接入游戏私有协议，不会识别选手席，不包含演示账号。游戏邀请原文只在当前小局且仍有效时保留，审计不记录原文、密码或登录 token。


## 旧木叶杯 0.3.0 兼容说明

下述适用于尚未升级 `arena-v1` 的历史赛事。历史快照中的 `format` 为 `muye_cup`，含 `cup`、`cupRules`、`roundPreparation`。使用 `arena-v1` 的 `rules-*` 调用会返回 `LEGACY_BP_DISABLED`。队伍、双败与 KOF 动作见 [木叶杯契约](cup-api-contract.md)。公共禁用和单局禁选动作以 `rules-` 为前缀，仍经同一带版本号的 actions 接口。未公开的顺序、禁用和阵容按角色隐藏，`round.preparation` 原始字段不会直接发送给客户端。

个人 Match 的 `bestOf` 决定普通 BO3 或决赛 BO7，不应使用 event.bestOf 推断所有个人对决。房主原生 compact 控制协议不变。
