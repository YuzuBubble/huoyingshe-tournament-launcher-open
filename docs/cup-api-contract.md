# 木叶杯接口约定

历史木叶杯保留 `format=muye_cup` 及已保存的赛制和赛果。个人对决长度读取 `currentMatch.bestOf`，普通场和决赛可能不同。新建团队赛事使用 [通用赛制接口](api.md)，火影房间仍由单台房主设备串行执裁。

0.4.0 流程：**双方准备 → 当前选手轮流 BP → 双方提交秘卷／通灵 → 裁判取码 → 入房核验 → 开赛 → 结果与清场 → 推进**。旧已开始赛事保留原双盲禁选，新赛不走该旧流程。

## 快照

顶层 `cup`：`{rosterSize:number|null,lineupSize:number|null,teams:Team[],teamMatches:TeamMatch[],currentTeamMatchId:string|null,championTeamId:string|null,runnerUpTeamId:string|null,locked:boolean}`。

Team：`{id,name,captainId,playerIds:string[],seed:number,losses:number}`。

TeamMatch：`{id,code,bracket:'upper'|'lower'|'final'|'reset',stage:number,index:number,teams:[string|null,string|null],sources:[{kind:'seed'|'winner'|'loser',seed?:number,matchId?:string}],status:'pending'|'lineups'|'active'|'awaiting_confirmation'|'disputed'|'complete'|'bye'|'skipped',bestOf:3|7,orders:Record<teamId,string[]>,orderSubmitted:Record<teamId,boolean>,eliminated:[string[],string[]],duelIds:string[],winnerId:string|null,loserId:string|null,confirmations:string[],dispute:string|null,resolution:string|null}`。

未同时提交前 orders 仅裁判/举办方可看双方，队员可看自己队，其他人只看 orderSubmitted；提交一次不可更改，双方齐备后自动生成个人对决。

个人 Match 额外字段 `bestOf,teamMatchId,teamIds:[string,string],duelNumber,games:[]`；现有 `players/scores/winnerId` 继续表示个人。`games` 的有效计分小局归档 `bp`，用于之后小局的已用忍者限制；当前对决持久 Ban 保存为 `bpBans`。

轮流 BP 的顶层快照包含 `bpConfig` 和 `bp`。完整字段与动作见 [赛事 API 的轮流 BP 协议](api.md#火影忍者轮流-bparena-v1)；前端使用顶层 BP 快照，不直接消费原始 `round.bp`。

- `bpConfig` 提供本届池、公共禁用、来源、是否已确认、当前用户是否可编辑、可用人数及按赛制计算的最小可用池。历史 BO7 所需最小可用池为 46，即 4 Ban 加 7×6 Pick。
- `bp` 给出阶段、蓝／红行动方、每步剩余数、服务端截止时间、不可选原因、双方阵容及公开操作历史。0 是 `players[0]` 蓝方，1 是 `players[1]` 红方。
- 轮流 BP 的忍者禁用与选择即时公开。秘卷与通灵在双方确认后同时公开，等待期间各选手只能查看本人的选择和双方确认状态。队伍出场顺序仍在双方锁定后公开。

## 动作

全部经既有 POST actions，携带version和当下roundId（如有）。

- `cup-configure {rosterSize,lineupSize}` 裁判，lobby；1..8人、出场不超过登记。封盘后不可改。
- `cup-save-team {teamId?,name,captainId,playerIds,seed}` 裁判，lobby；从已报名选手选择，不能跨队重复，seed正整数且不同。允许先保存不足人数的队伍，开赛前统一校验完整。
- `cup-remove-team {teamId}` 裁判，lobby。
- `start-event` 举办方，检查 2–16 队、登记／出场人数、已确认忍者池及足够可用忍者，按 seed 生成双败并进入首场 lineups。
- `cup-submit-order {teamMatchId,teamId,playerIds}` 当前场队长或裁判；数量等于lineupSize。双方齐备同时公开并开启个人BO。
- `cup-confirm-result {teamMatchId,teamId,reason?}` 队长确认自己队；裁判代确认必须reason。双方都确认才计队伍失利并推进签表。
- `cup-dispute-result {teamMatchId,teamId,reason}` 队长/裁判，冻结本场。
- `cup-resolve-dispute {teamMatchId,reason}` 裁判记录处理结论，退回awaiting_confirmation清空确认，重新两方确认。若需改胜者，另传`winnerTeamId`，作为有据裁决并保留原个人记录。
- `cup-forfeit-duel {loserId,reason,clearConfirmed:true}` 裁判判当前个人对决负，保留已打分数，确认游戏停止且席位清空后流转。
- `cup-forfeit-team {loserTeamId,reason,clearConfirmed:true}` 裁判判当前队际负，同样先停止游戏清场；仍需双方确认。
- `cup-replay {kind:'draw'|'technical'|'server'|'bp',bpMode?,playerId?,reason,clearConfirmed:true}` 裁判清场后重赛。平局、个人故障、服务器故障沿用原阵容，适用于已结束且无赛果的小局。个人技术重开每人每队际最多一次，连续两次平局自动暂停。
- `kind:'bp'` 须指定 `bpMode:'keep'|'redraft'`。`keep` 沿用已完成原 BP，`redraft` 让双方重新 BP。BP 事故可以在开赛前处理，或在已结束的当前小局处理。暂录的当前小局比分会撤回，已推进的小局继续保留。
- `cup-reopen-orders {teamMatchId,reason,clearConfirmed:true}` 裁判退回当前队际已提交的顺序。原来已公开的顺序写入裁判记录，双方重新锁定后生成新对决。
- `cup-move-external {teamMatchId,expectedTeamIds,source,reason,clearConfirmed:true}` 转出已确定双方的待赛或当前火影场次，随后由独立裁判通过 `cup-record-result` 回填实际比分、场次双方和依据。

## 新 BP 动作与规则

BP 继续走同一赛事、账号和 actions 版本校验，无第二个登录或 Supabase 房间。

- `bp-configure-pool {names:string[]}`：举办方／裁判，仅大厅未封盘；完整名一行一项，1–600 项；保留已知官方身份、拒绝等价名称和别名重复，修改后清除确认。
- `bp-refresh-pool {expectedIds:string[]}` 仅向未封盘的内置池补入服务端给出的 `bpConfig.poolAdditions`。按北京时间筛选已到日期的条目，保留原有公共和技术禁用，清空核对状态。已有赛事不会自动更新。未启用新版 BP 的旧大厅可直接调用，无需传 ID。
- `bp-confirm-pool`：举办方／裁判赛前确认池。旧未封盘赛事也可由此主动切换到默认新 BP。`bp-configure-pool` 同样能升级旧大厅，进行中赛事不可升级。
- `bp-select {ninjaId}`：仅本局轮到行动的本人，一次一名；禁止裁判或队长代选。当前阶段决定禁用还是选择，客户端不能指定行动方、阶段或跳步。
- `bp-submit-loadout {scrollIds,summonIds}`：忍者全部选完后，本人按顺序锁定三项秘卷和三项通灵。双方完成后同时公开，裁判即可取码。

历史木叶杯固定公 ban 为千手柱间[侠隐江湖]、宇智波鼬[晓·朱]、宇智波带土[漂泊浪客]、宇智波佐助[侠隐江湖]。内置目录来源见 [第三方声明](../THIRD_PARTY_NOTICES.md)。

每场个人对决首局 Ban 蓝1→红2→蓝1，每步骤共用 60 秒，做完即提前推进，超时放弃未用槽位。新进入 BP 的奇数局 Pick 红1→蓝2→红2→蓝1，偶数局按蓝1→红2→蓝2→红1，每方三名且双方当局不重复。Pick 60 秒到期后继续等待本人选择。已 Ban 忍者与此前有效小局双方已用忍者都锁定到该个人对决结束。

KOF 新对手是新个人对决，重新首局 Ban、清空上一对决锁定。平局／技术重赛复制原 BP 和准备结果，`replayed:true`，不追加已用消耗。暂停冻结计时，恢复顺延截止；刷新／重连不重新获得时间。

`request-invite` 与备用 `submit-invite` 在 BP 未完成时都拒绝；原生控制领取、点击核验和回执也保留 BP 完成检查。BP 完成不会自动生成取码请求。游戏中的身份、忍者顺序、秘卷及通灵仍由裁判入席时核验。

## domain集成hooks

`createCup(input)`、`applyCupAction(event,user,input,now)`（非cup-动作返回null）、`startCup(event,now)`、`completeCupDuel(event,match,now)`、`snapshotCup(event,user)`、`archiveCupGame(event,now)`、`newCupRound(match,number)`。

cup.mjs从domain.mjs导入check/id/isStaff/requireStaff/text；仅函数运行时使用，ESM循环没有顶层访问。createEvent挂cup；applyAction在通用round/权限/paused判断之前路由cup-动作（其内部验证权限和阶段）；start-event cup分支调用startCup。advance cup分支先archiveCupGame，用match.bestOf判胜，胜则completeCupDuel，否则newCupRound。snapshot挂`cup:snapshotCup(event,user)`。cup champion是队伍ID，前端不要用playerName解析。

## 验证说明与实施边界

- 团队双败、KOF 与旧双盲流程的既有测试是历史基线；本轮新增 BP 回归覆盖应以当前测试日志为准，不能将旧版通过数量当作本版验收。
- 后端测试使用隔离数据库及合成邀请码；浏览器模拟不能替代真实游戏取码、入房或开赛验收。
- 每场串行使用同一房主设备；不自动并行两个房间。
- 迟到计时、5分钟申诉窗口和15分钟连场休息由裁判按实际赛事执行；App不会自动超时判负。
- 当前队伍弃权由裁判在当前场次明确登记并双确认；永久退赛自动处理所有后续场次尚未实现，后续轮到该队时仍需裁判判队际弃权。
- 参赛工作人员不得执裁本队；可以本队队长身份确认赛果或提出异议。兼工作人员的参赛者无法看到对手未同时公开的出场顺序。
- 旧赛事历史单局只归档已确认阵容；新版归档完成的 BP。重开保留原准备数据和 BP，并带重赛标记，不将重赛计作新增有效小局。
