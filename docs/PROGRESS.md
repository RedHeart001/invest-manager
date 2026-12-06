# 项目执行进度（Invest Manager）

> 本文件只记录里程碑和真实阻塞。需求与设计见 [PLAN.md](PLAN.md)；逐项状态、验收欠账和有效判据只在 [FIX-LEDGER.md](FIX-LEDGER.md) 维护。

## 建设里程碑

| 阶段 | 内容 | 状态 | 完成日期 | 备注 |
|---|---|---|---|---|
| P0 | Next.js + Prisma/SQLite + FastAPI 骨架 | ✅ 完成 | 2026-09-10 | 全链路已验证 |
| P1 | 产品主数据 + 智能搜索（M2） | ✅ 完成 | 2026-09-11 | 历史库内数量不是现值；hk 等到货与后续覆盖差见账本 |
| P2 | 产品详情页 + 图表（M3） | ✅ 完成 | 2026-09-13 | 转债 K 线遗留已闭环 |
| P3 | 热点 pipeline + dashboard（M1） | ✅ 完成 | 2026-09-12 | 成分映射经备源闭环 |
| P4 | 统一 Agent + L1 工具（M4） | ✅ 完成 | 2026-09-12 | 含 function calling E2E 与多轮上下文历史验收 |
| P5 | Harness：OpenBB + TradingAgents（M5/M6） | ✅ 完成 | 2026-09-12 | 建设完成；P5 空表受控验收已闭，真实研报与真实 LLM 边界见账本 |
| P6 | Skills + MCP（M7） | ✅ 完成 | 2026-09-13 | 建设完成；p6 含真实报价请求，不属离线套件 |
| P7 | Docker 化 | ✅ 完成 | 2026-09-13 | 建设与历史部署验收完成；最新 Compose 验收尾款见账本 |

## 当前里程碑

| 层级 | 现值 | 证据 / 边界 |
|---|---|---|
| 主功能 | P0–P7 建设完成；round4 七套、真实 LLM／研报、E-调度 11-25 与 11-30 四项已过 | 见上表与 [FIX-LEDGER.md](FIX-LEDGER.md)；旧读数不冒充现值 |
| 正式运行 | DS `wp1-4-1206-cand`（`ae125dbd52f9`），Web `wp1-4-1206-cand`（`cd652f3e8fa1`） | **12-06 19:47 四包双服务装载**：均 `healthy`、`RestartCount=0`；第一回退＝DS `cr1053-1203-cand`（`87f6e07eda57`）／Web `w1w4-1127-accept`（`8a8e397ef8a0`）。前置 9/10（第 8 条以 11:18 补备经批准作一次性例外）；隔离 35/35、冒烟 8/8；`compare` 18 PASS／2 FAIL（Web 有意切换、CR10-53 第 11 条前提不成立）；`runs=0`、六类行数与 DB 不变量未变、无新同步／备份／热点。正式库 `Product=45,924`、`HotspotDigest=123`、迁移 12 |
| 待自然事件 | W4 对应失败分支（CR10-29 已于 12-03 结清；W1 已决策结案：正式代理保持为空）**周末星期门已于 12-05（周六）自然命中并结清**；**其余观察项已转被动，不再占待办** | **CR10-52 两层已于 12-01 结清**：02:44 第一层落盘与接口逐键全等；15:01 宿主重启取得 `null → disk` 首次恢复；17:21 单次 DS-only `restart` 后仍 `disk`、`recoveredFromDisk=true`、`runId`／`weakTypes` 不变。**W2／W3 已由 02:00 轮自然命中并取证**，W4 未出现；CR10-51 已于 11-30 自然收尾。CR10-29 跨日已于 12-03 08:30 取得（`digestChangedDate=true`）⇒ 结清；取消竞态四次观察均 `anyCanceled=false`，按运气项照记。**周末星期门**：12-05 22:30:04 主人从开始菜单重启（1074，非制造），22:31:43 起来后 `catchUpSkipReason="weekend（Saturday）：hotspot 调度仅 mon-fri，启动补跑不代跑"`、`lastRun`／`lastResult.date` 仍 12-04、磁盘 `hotspot-state.json` 的 `lastAttemptDate` 仍 12-04 ⇒ 当日零 pipeline、零上游重买。**同步侧同刻 `skippedReason` 是「already attempted today」另一分支，非星期门** |
| 已装载 | CR10-53（12-04 16:36 装载，12-05 验证）＋ CR10-52 与 11-29 周末启动补跑修复 `819f9ac` | **CR10-53**：`cr1053-1203-cand`＝`87f6e07eda57`，容器内 `sync_scheduler.py` SHA-256 与宿主一致、`catchupDnsWaitS` 键已出现；前置 10/10、DS-only、Web 未动；**12-05 08:43 取得 `catchupDnsWaitS=29.0`／`catchupDnsReady=true` 的真实开机强验证**。CR10-52 候选由当时的 `origin/dev` 重建（`5053415` 之树），镜像内 `app/*.py` 与工作区 33/33 逐字节一致；旧候选 `cr1052-1128-cand`（`115e11e08cc1`）未使用。**12-06 19:47 四包装载**：`wp1-4-1206-cand`（DS `ae125dbd52f9`／Web `cd652f3e8fa1`），隔离 35/35、冒烟 8/8，真实研报／LLM 未验 |
| 独立验收尾款 | CR10-29 的 B2 正式真实 Chrome 补验**已过（11-29）**；自然 SSE `digest` 跨日事件**已于 12-03 08:30 取得（`digestChangedDate=true`、5 行）⇒ 结清**；仍欠真实热点运行中自然取消／竞态（四次观察均 `anyCanceled=false`，属运气项） | B2 只结清普通链路与可控生命周期；11-30／12-01 两次自然轮均只有 digest 1 条、运行中刷新 200 收尾，`anyCanceled=false`、未跨日；**12-03 08:30 自然盘前轮取得 `digestChangedDate=true`、5 行 ⇒ 跨日结清**；不阻塞确定性修复，自然部分不得写成已验 |
| 对外开放前置 | 完整用户鉴权、高成本接口限流 | **11-30 已定只给自己用**：经 Tailscale／Cloudflare Access 访问，应用账号体系不做；公网反代、上云或多人使用才触发鉴权与限流。本机回环使用不因此视为功能未完成 |

**离线读数（2026-11-29 21:45；最新一把见下一条 12-01）**：B2 验收提交 `977cd84` 之树重跑 `node scripts/gate.mjs --offline`，六步全绿（tsc 0、Vitest 747/747（71 文件）、DS 44 套 1694/1694、docs `NEW=0`／`KNOWN=0/0`／断链 0／selftest PASS 46 判据），回执 `data-service/runtime/gate1-127-1129-2145.out`。**证据身份**：抬头 `dev 977cd84 dirty=1007`，已跟踪 diff＝0，`dirty` 全为未跟踪测试产物与旧现场 ⇒ 可读作"该提交代码内容的门禁读数"。上一笔 `292f0fe` 的回执 `gate1-125-1129-2044.out` 保留不改写。以上只证代码可运行，不计自然轮；该 11-29 读数本身不含装载结论（装载见下文 11-30）。**11-30 09:33 文档回填后复跑 `gate1-132-1130-0933.out`，六步全绿（docs `NEW=0`／断链 0）；抬头 `dev 2f8cce0 dirty=1086`，属工作区读数。** **11-30 17:02 提交后复跑**：干净树 `dev 9e8aa29 dirty=1113`（`dirty` 全为未跟踪测试产物），六步全绿（DS 44 套 1725/1725、docs `NEW=0`／`KNOWN=0/0`／断链 0），回执 `data-service/runtime/gate1-142-1130-1702.out`；本轮装载回执与文档已作为 `9e8aa29` 入库并推送。**11-30 17:45 现查**：取样时 `HEAD=44fcaf7`（`2d393f2` 之后的 docs-only 提交）、`origin/dev=2d393f2`；`git diff --stat 9e8aa29..HEAD` 仅 `docs/`，代码树未变，故上述代码门禁读数仍适用，未重跑。

**12-01 门禁两把（18:44／18:47）**：`node scripts/gate.mjs --offline` 六步全绿（tsc 0、Vitest 747/747（71 文件）、DS 44 套 1725/1725、docs `NEW=0`／`KNOWN=0/0`／断链 0／selftest PASS 46 判据），回执 `gate1-143-1201-1844.out` 与 `gate1-144-1201-1847.out`。**证据身份**：两把抬头均为 `dev bd4fe09 dirty=1116`（`dirty` 全为未跟踪测试产物与旧现场，已跟踪 diff＝0）；随后提交的 `5239e93` 只改三份 `docs/`，代码树未变 ⇒ 该读数适用于当前代码内容，不是对干净 `5239e93` 树的回执。第一把跑在 OPT-2 归因修正之前，故修正后重跑第二把，两者读数一致，**第一把保留不改写**。

**12-01 本轮 docs 回填后的门禁（三把）**：`node scripts/gate.mjs --offline` 六步全绿（tsc 0、Vitest 747/747（71 文件）、DS 44 套 1725/1725、docs `NEW=0`／`KNOWN=0/0`／断链 0、selftest PASS 46 判据），回执 `data-service/runtime/gate1-145-1201-1902.out`（92s，抬头 `dev 5239e93 dirty=1123`）与 `gate1-146-1201-1908.out`（91s，抬头 `dev 5239e93 dirty=1124`，比前一把多一枚本轮新写的临时脚本）。
**同轮第三把（提交后干净树）**：六步同样全绿，89s，回执 `data-service/runtime/gate1-147-1201-1912.out`；抬头 `dev c5951e0 dirty=1113`（`dirty` 全为未跟踪测试产物与 `.tmp/`／`runtime/` 现场，已跟踪 diff＝0）⇒ **这是对提交后 `docs/` 树的实际回执**，不是工作区估算。前两把的 `dirty` 差异亦由未跟踪文件增减解释。

**同轮第四把（观察项转被动观察的文档轮，19:41）**：六步全绿、90s，回执 `data-service/runtime/gate1-148-1201-1941.out`，抬头 `dev e63bdd0 dirty=1118`（同样只有未跟踪现场）。本轮只改 5 个 `docs/` 文件（`FIX-LEDGER`／`PROGRESS`／`README`／`history/README`／`剩余欠账推进计划`），代码树零改动。**提交后第五把（19:43，干净树）**：六步全绿、88s，回执 `data-service/runtime/gate1-149-1201-1943.out`，抬头 `dev 3c6209a dirty=1113` ⇒ 这是上述 5 个文档文件入库后的实际回执。其后可能还有只改 `docs/` 的收尾提交，代码树不变，故这三把读数继续成立；`HEAD` 一律现查。

**B2 正式浏览器验收（2026-11-29 21:1x–21:3x）**：当时正式实例（DS `cr1051-1128-accept`、Web `w1w4-1127-accept`，`StartedAt` 未变）真实 Chrome 158 通过 44＋7＋3 断言、0 失败；唯一业务写入为一枚自选标的的加入/移除并已恢复为空；`deploy_guard.py compare` 17/17 通过（六类行数逐类一致、无新备份、热点与同步 marker 未变、代理仍为空、调度未变）。见 [B2 验收](history/2026-11-29-B2正式环境真实浏览器验收.md)。**不结清**真实热点运行中取消／竞态与自然 `digest`。

**11-30 自然窗口（02:00–16:30，四个窗口全过）**：watcher 终态 `allRequirementsMet=true`、`instrumentStatus=ok`、错误 0；02:00 `daily` 同步 `completed`，六类 28,652／5,931／1,068／249／4,754／3,343（合计 43,997），02:26:21 `collecting → completed`（`finalizedFrom=collecting`，美股 `snapshotId=20261130-020914-4e2495`）⇒ **CR10-51 自然收尾欠账结清**；03:30 备份 `dev-20261130-033000.db` 70,524,928 B，独立恢复卷 `invest-e-restore-1130` 通过（Product 43,997、迁移 12、完整性 `ok`）；08:30 `pre-market` 5/5、`engine=llm`、`degraded=false`。刷新腿仍 `daily-2026-11-30/partial_failed`（fund/hk），如实保留。**16:30 `post-market` 5/5、`finishedAt=16:31:27`、`degraded=false`**——这一条由独立只读观察器取证（watcher 在 08:31 已 finish，不覆盖 16:30）。环境哨兵全程单一 `lastBootUtc`，无重启／容器重建／调度缺失。见 [11-30 报告](history/2026-11-30-自然窗口与CR10-51收尾验收.md)。

**CR10-52 装载（11-30 16:34–16:37）**：前置十条全过；§6 十一条全过，DS `healthy` 且实际 image ID 与候选 `d804016feed4` 全等、Web `imageSame/startedAtSame` 均 true、`runs=0`、无新备份／新 us generation、`retry=null`、调度仍指 12-01；**第 11 条读到的是预期兼容路径**（`lastRefreshSource=web-progress`、`outcome=partial_failed`、`weakTypes=[fund,hk]`、摘要文件 `absent`），未预置摘要去凑 `disk`。次日两层验证待取：第一层 02:00 轮新码自行落盘 `daily-2026-12-01`，第二层盘后第二次 `restart` 读到 `disk`。**装载 ≠ 已验证**（**两层已于 12-01 全部取齐，见下「12-01 第二层」**）。 **2026-11-30 17:45 只读现查**：DS `healthy`、`StartedAt=2026-11-30T08:34:57Z`，`/sync/status` `runs=0`、`lastRefreshSource=web-progress`、`lastRefresh=daily-2026-11-30/partial_failed`、`weakTypes=[fund,hk]`，`/data/runtime/sync-refresh-state.json` 不存在；Web `healthy`、`StartedAt=2026-11-29T07:13:51Z` 未变；下次同步 `2026-12-01 02:00`、备份 `2026-12-01 03:30`（现查读数，非承诺）。四件套 watcher PID 26064／13880／36556／29748 全活，watcher `lastObservationAt=2026-11-30T17:45:43+08:00`、`instrumentStatus=ok`、连续错误 0。

**装载时修掉的一个仪器缺陷**：`docker compose up` 把 `Container … Recreate` 写到 **stderr**，在脚本顶层 `$ErrorActionPreference="Stop"` 下被 PowerShell 5.1 当终止性错误抛出，脚本 `exit=1` 而 compose 实际已成功——照提示"回退"会回滚一次正确的装载。已改为局部 `Continue` ＋ 自取 exit code ＋ `docker inspect {{.Image}}` 复核实际 ID，三者并有。

**11-30 23:57 Docker 自更新扰动（12-01 凌晨补记）**：Docker Desktop 自动更新（`4.101.0`／build `247714`）于 23:55:41 启动、23:57:15 完成安装，并重启了容器引擎 ⇒ DS／Web 的 `StartedAt` 统一变为 `2026-11-30T15:57:58Z`、`RestartCount=0`。**主机未重启**（`LastBootUpTime=2026-11-29T07:13:04Z` 未变），**镜像与容器配置未变**（DS 仍 `d804016feed4`、Web 仍 `8a8e397ef8a0`），未回退、未装载 `115e11e08cc1`；业务侧零动作（`runs=0`、`retry=null`、无新备份、无启动补跑、`nextRun` 未变）。**代价是主 watcher**：连续 3 次 `docker exec` 失败后按设计 exit 3，原始状态文件保留不改写；已另起 `-resume` 接续 watcher 与专属保活继续取证。完整时刻表与处置见 [12-01 报告](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md)。

**12-01 01:32 现查基线**：DS／Web 均 `healthy`、`restarts=0`；`/sync/status` `runs=0`、`skippedReason=catchup: already attempted today`、`lastRefreshSource=null`、`/data/runtime/sync-refresh-state.json` **仍 `ABSENT`**（第一层尚未到期）；`/hotspots/status` `runs=0`、两条 `nextRun` 未变；`/backup/state.json` 仍 `lastRun=2026-11-30T03:30:08`、`kept=7`；库 `integrity=ok`、43,997、`HotspotDigest=83`、迁移 12；`SCHEDULERS_ENABLED=1`、代理仍空；E 盘 279 GB。**`lastRefresh=null` 属设计**：`_recover_last_refresh()` 先过 `marker.lastAttemptDate == beijing_today()`（`sync_scheduler.py:820-830`），跨日即返回 `None`，11-30 §6 第 11 条那组 `web-progress` 读数只在同一自然日内成立。

**12-01 收尾清单（已执行，回执见下）**：08:50 读 02:00 自然轮是否由新码写出 `daily-2026-12-01` 摘要（当时 `lastRefreshSource` 为 `null`，内存直读）；16:10 起盘后只读观察器（原计划 16:15，实际 16:10:21 启动）；16:30 盘后热点自然轮；终态后冻结读数，17:21 执行一次 `docker compose … restart data-service`（**只 restart，不 up、不重建**），验得 `lastRefreshSource=disk`／`recoveredFromDisk=true`／`runId` 与 `weakTypes` 不变；18:30 旁证收工后归档、门禁、提交 `5239e93`。**12-01 的正式回执由接续 watcher `formal-e-natural-watch-20261201-resume.json` 出具**（原轮已因 23:57 引擎重启按设计 exit 3 并保留原记录）；判据本身一字未改。**这一轮只结清 CR10-52 的两层；CR10-29、W2／W3／W4、W1 不因它自动结清。** 判据与失败处理见 [11-30 报告 §12.1–12.2](history/2026-11-30-自然窗口与CR10-51收尾验收.md)，实际读数见 [12-01 报告](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md)。

**12-01 02:00 轮（第一层已过，02:44 取齐）**：`daily` 02:00 触发，02:02:45 名单腿 `partial_failed`（`failedTypes=['stock']`），02:20:58 刷新腿收尾，**新码自行写出 `/data/runtime/sync-refresh-state.json`**（3,644 B，槽位 `daily-2026-12-01` ＋ `retry-2026-12-01`），与 `/sync/status` 的 `runId`／`outcome`／`finishedAt`／`weakTypes`／`ok`／`callbackTimeoutS`／`tookMsTotal` 及五类逐类行**逐键全等** ⇒ **CR10-52 第一层通过**；02:32:45 的 W3 补试另写一槽、**未覆盖自然轮**，`retry.state=exhausted`。

**顺带首次取得 W2／W3 两个失败分支的自然证据（非制造）**：W2 东财失败后新浪仅作诊断、`acquisitionComplete=false`、Web 拒写、stock 两枚摘要与 5,931 计数前后不变；W3 30 分钟后准点补试、`maxAttempts=1` 用尽后明写今日不再重试。刷新腿 `partial_failed`（`weakTypes=['stock','fund','hk']`，stock/hk 因东财限流＋腾讯 SSL EOF、fund 6 个批次 20s 超时）。美股 generation `20261201-021624-7af5cc` 923/923 页 `completed`。

**12-01 09:09～09:14 CR10-44 十枚契约重采（已授权）**：默认 9 枚＋单独 `/products`，10 枚均 200、非 200＝0、消失键＝0，`capturedAt` 全部落到 2026-12-01；`/bond/yieldcurve` 取得成功态 `rows.curve=[date,values]`、`/hotspots/status` 补到 `jobs` 行面。`/products` 的 stock 分支因 W2 fail-closed 返回空数组，改用同 Product 模型的 hk 健康分支（4,601 行、`acquisitionComplete=true`）取行面。`KNOWN_STALE_SNAPSHOTS`／`UNVERIFIED_ROWS` 清空，`ds-contract.test.ts` 18/18；commit `f625381`，`HEAD==origin/dev`。未触发同步／热点／备份，容器 `StartedAt` 未变、`runs` 仍 1。详见 [重采报告](history/2026-12-01-CR10-44十枚契约重采.md)。

**03:30 备份与独立恢复亦已过**：`dev-20261201-033000.db` 78,909,440 B、SHA-256 `d4b50925…`、恢复卷 `invest-e-restore-1201`、`Product=43,844`／`integrity=ok`／迁移 12 源恢复全等。库内 43,844 较 11-30 少 153，全部来自 hk 4,754 → 4,601（港交所表裁剪），A 股摘要未变。**第二层已于 17:21 完成（见下）。** 详见 [12-01 报告](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md)。

**12-01 16:30 盘后热点（已过）**：`post-market` 16:30:00 触发、16:31:10 收尾，`topics=5`、`ingested=5`、`degraded=false`、`engine=llm`、三源齐到（25／20／18）；`newsStats` raw 63／kept 52／mergedAway 11／crossSource 11。独立只读观察器 16:10:21 启动，捕获真实 `running=true` 与自然 digest 1 条，`forbiddenTriggerCalled=false`；Web BFF 与 DS `equal_web_ds=true`。CR10-29：运行中刷新 200、`anyCanceled=false`、`digestChangedDate=false` ⇒ 两项仍欠。

**12-01 18:5x 库面现查（补上面各条的差额口径）**：`HotspotDigest` 全库 **93** 行、`integrity=ok`、`Product=43,844`、迁移 12。与 03:30 备份里的 **83** 差 10 行＝08:30 与 16:30 两条盘后／盘前热点各 5 行（备份时点在 08:30 之前），**不是口径冲突**；当日 10 行、前一日 10 行。`Product` 仍 43,844 ⇒ 16:30 热点只写 `HotspotDigest`，未改名单。

**12-01 第二层（已过）**：15:01 宿主重启先给出 `null → disk` 首次恢复（DS 15:02:17 启动、摘要 3,644 B／`78a4f025…` 未变、`skippedReason=catchup` 未补跑）；17:21 正式 DS-only `restart` 后仍 `disk`、`recoveredFromDisk=true`、`runId=daily-2026-12-01`、`weakTypes=['stock','fund','hk']`、`lastAttempt.at` 未变，Web 未动。**CR10-52 两层自然验证完成。** `runs`／`lastRun` 重启后归零属进程内计数。

**12-01 OPT-2 零出网复盘（18:30）**：16:30 轮 `mergedPairs` 11 对全为同事件，未见误合；`nearMiss` 2 对均为同事件边界漏合（恒指收盘 `overlap=0.773` 差 0.0273；阿联酋-布拉莫斯 `sim=0.345` 差 0.1552）。映射腿 `emCodeRows=0`、`byCode=0`／`byName=1`、`legs={attempts:1,byClass:{em-concept:other:1}}` ⇒ 令牌已拿到、东财成分腿以 `other` 失败后整族转新浪，8 个板块新浪侧全未匹配；这是“映射全空”，**不是“令牌被抢”**。东财桶进程内计数 17:21 重启后归零、durable 为全天累计 `63/208`，无法切出 15:02 后分段。**处置＝维持现状**：阈值 0.5／0.8 不动、刀4 不启用、不重烧上游；症状只记录。

**三项边界已拍板（11-30，未实施）**：①**凌晨调度不改**——同步 02:00、备份 03:30 维持每天；②**OPT-2 冻结**——阈值 0.5／0.8 不动、刀4 四路不启用，先做零出网样本复盘；③**远程部署只给自己用**——先 A（家里机器＋Tailscale，备选 Cloudflare Tunnel），出现触发条件后再 B（VPS＋同一套 Compose），**Vercel 不适配当前架构**，仅保留未来托管前端的可能。三项均不改变 12-01 取证计划；A 的准备工作原排在 12-01 18:30 旁证收工之后。详见 [三项边界决策](history/2026-11-30-三项决策-调度-OPT2-远程部署.md)。

**12-01 追加拍板**：远程 A 暂不做（无法保证电源连续，后面再说）；W1 正式代理保持为空；CR10-48 扩展不做全量试验。三项均为决策结案，不产生代码或容器动作；W1／CR10-48 的边界见 [FIX-LEDGER](FIX-LEDGER.md)。

**临时现场（未清理，需单独授权）**：验收用的 Chrome 独立实例（`--headless=new`、CDP `127.0.0.1:39415`、profile 在 gitignored `.tmp/b2-formal-1129/chrome-profile`）在 2026-12-01 18:52 现查仍存活（**pid 17424、启动于 12-01 15:12:59**；`/json/version` 返回 `Chrome/158.0.8127.89`）。11-29 那棵（pid 28576、启动于 11-29 20:59）已随 15:01 宿主重启退场，本轮仪器复位时于 15:12:59 用同一 profile 重新拉起。它只是验收工具，不在 Compose 内、不写业务库；清理时连同 `.tmp/b2-formal-1129/` 一并单独确认，不与容器／卷清理混做。**12-05 08:41:49 宿主重启后该实例已退场：现查 pid 17424 不存在，也没有监听 39415／使用该 profile 的 Chrome 进程；上句是 12-01 当时读数。`.tmp/b2-formal-1129/` 目录仍在，清理仍需单独授权。**

**12-06 研报终态与前端反馈修复（2026-12-06 19:47 已装载）**：四类真实缺口按包提交——**WP1 研报失败真实性**（`d3f5104`）：研究经理未产出有效评级 ⇒ `ok=False`、任务层写 `failed`，不再回落“中性”落 `done`；仅辩论未产出 ⇒ `ok=True + degraded + note`；预算以真实拒绝原因归因，恰好用完最后一次有效调用不误报熔断；经理完成后越过总时限同样失败。**WP2 会话归属**（`8bf517d`）：服务端 `ToolContext` 只把当前 `sessionId` 透传给 `deep_research`，模型不可见，MCP 不接收。**WP3 阶段事件**（`7ea5cfe`）：`get_phase_analysis` 复用详情页选日／收窄链，事件源失败时阶段仍返回并显式降级。**WP4 加载反馈**（`48f05c7`）：新增根 `loading.tsx`，聊天会话列表／历史／删除补 pending、失败重试与请求序号＋`AbortController` 竞态守卫。定向 **27/27、28/28、34/34、11/11**；全量离线门禁 `gate1-159-1206-1908.out` 全绿（tsc 0、Vitest **770/770**（76 文件）、DS **46 套 1771/1771**、docs `NEW=0／KNOWN=0/0`、selftest PASS 46、断链 0）。

**装载**：DS／Web 同刻切到 `wp1-4-1206-cand`（`ae125dbd52f9`／`cd652f3e8fa1`），均 `healthy`、`RestartCount=0`；前置 9/10（第 8 条以 11:18 `startup-catchup` 补备经主人批准作一次性例外，不冒充 `daily`）；隔离 35/35、冒烟 8/8；`compare` 18 PASS／2 FAIL（Web 有意切换、CR10-53 第 11 条前提不成立）；`runs=0`、六类行数与 DB 不变量未变、无新同步／备份／热点。**真实 LLM／研报与 WP1～WP3 生产分支未验**；不为验证 WP1 制造经理失败。见 [装载记录](history/2026-12-06-研报终态与会话反馈四包装载记录.md)。

## 真实阻塞与边界

- **验收欠账（CR10-46 双轨）**：**E-调度已闭**——11-25、11-30 同步/备份/独立恢复/08:30 热点各四项全过，仪器 `ok`、连续错误 0；**E-数据**——11-25 六类全到货，stock/hk/us 走设计内备源，转来源健康账逐类记录、单独归因，不阻塞项目流程。11-24 无自然轮、15:33 启动补跑五类失败与 11-22/11-23 原始失败保留不改写。CR10-45 副本同步 `partial_failed`（crypto 仪器自伤），不进入正式 E。**仍开放的是**：CR10-29 真实热点运行中取消与竞态（B2 正式浏览器补验已于 11-29 通过；**11-30／12-01／12-02／12-03 四次观察均 `anyCanceled=false`，请求在 digest 到达前 200 收尾，属运气项**）；自然 SSE `digest` 跨日事件**已于 12-03 08:30 取得（`digestChangedDate=true`、5 行）⇒ 结清**；CR10-51 已于 11-30 自然收尾；**CR10-52 两层已于 12-01 通过（落盘＋重启恢复）**；**W2／W3 已由 12-01 02:00 轮自然命中**，W4 未出现；W1 显式代理已完成隔离实网验证，正式实例未配代理。收益率曲线真实行面、实时有数据窗口、fund 自然账本与 E3 已分别于 11-25／11-27 闭环（见上一条与账本），不再列为欠账；fixture 或白天探针不得替代自然证据。
- **交付边界**：CR10-40 DS/Web、CR10-41 Web、CR10-42 DS、CR10-43 DS/Web、CR10-44 DS/Web 已正式装载；**CR10-49 已正式装载（`cr1049-accept`）并完成 11-27 自然窗口验收；11-27 修复方案 W5 配置已完成，W1～W4 已于 11-27 23:38 成套装载到 `w1w4-1127-accept`，11-28 自然轮未全过（`collecting` 未收尾、fund/hk 行情部分失败），11-30 同步轮已过**。正式卷未替换，未人工触发同步。CR10-44 回归测试已补交 `5dc5dde`；CR10-45 仅归档副本机取证，原始回执未随 Git 迁移。**E-调度 11-25 四项全过只代表内部行为闭环；E-数据按来源健康账常态观察，历史缺口逐类登记，不写成外部 SLA 保证；代码、镜像、隔离验收、冒烟与副本取证均不替代正式自然轮。** **12-06 四包已装载到 `wp1-4-1206-cand`；装载只证可运行，真实研报／LLM 分支未验。** 现场与旧卷不清理，未跟踪工件不纳入，不得 `git add -A`。
- **对外开放前置**：完整用户鉴权与高成本接口限流仍待对外开放前完成，不自动并入本轮。**11-30 已定只给自己用**：先家里＋Tailscale、后 VPS＋同一套 Compose，访问层认证代替应用账号体系；只有公网反代、上云或多人使用时才补鉴权与高成本接口限流。
- **外部源与运维**：东财限流、上游不可用和自然调度窗口属于外部/运维边界，不冒充代码回归；按 CR10-46 记入来源健康账，不阻塞 E-调度闭环。持续全源故障时保留旧数据并诚实失败，不承诺代码修复即可凭空得到完整新数据。
- **独立欠账与风险**：CR10-29 跨日已于 12-03 08:30 取得并结清；取消竞态四次观察均 `anyCanceled=false`，按运气项照记、不制造条件。**11-29 已补做 B2 正式实例真实 Chrome 验收（44＋7＋3 断言、0 失败、护栏 17/17），普通链路与可控生命周期结清**，见 [B2 验收](history/2026-11-29-B2正式环境真实浏览器验收.md)。**E3 唯一实例（PASS）、收益率曲线真实行面（84 行、`degraded=false`）、实时有数据窗口（11-27 盘中复测 5 发）、fund 自然账本（列表 28,411／刷新 23,737）已于 11-25／11-27 逐项闭环，不再是欠账**，证据见 [E3 与解绑验收](history/2026-11-25-E3唯一实例与解绑验收.md) 与账本。CR10-41 的合成事件/jsdom 证据不冒充 Chrome 或真实自然热点证据；B2 的 CDP 网络延迟只拉长在途窗口，不等于真实热点任务进行中。
- **自然观察（2026-12-01 拍板：一律转被动观察）**：CR10-6、crypto 真失败、OPT-3 `diverged/stale`、C1 us 主源格、C3 真研报及 hk/bond 覆盖与仪器观察**都不是待办**——不排期、不设截止、不占前向计划、不阻塞主线；撞上即记一条，撞不上如实写"未出现"。**周末星期门已于 2026-12-05（周六）22:30 宿主重启自然命中并结清**：`catchUpSkipReason="weekend（Saturday）"`、`lastRun` 仍为 12-04、磁盘 `lastAttemptDate` 仍为 12-04 ⇒ 当日零 pipeline；**注意同步侧 `skippedReason` 是另一条分支（「今天已试过」，因 08:43 跑过），不是星期门**。W4 仍可顺手收（只在失败当天出字，当天看一眼即可），其余纯被动。不得制造故障或重复购买请求。精确判据与三档力度见 [FIX-LEDGER「自然观察与外部边界」](FIX-LEDGER.md#自然观察与外部边界)。

## 后续执行分类

1. **当前入口（CR10-29 已于 12-03 结清，无专门排期项）**：CR10-52 已于 12-01 完成两层自然验证；**CR10-29 的跨日判据于 12-03 08:30 自然盘前轮取得**——基线 `2026-12-02`、SSE digest `date=2026-12-03`、`digestChangedDate=true`，5/5、65.4s、`degraded=false`。取消竞态四次观察均 `anyCanceled=false`，属运气项，照记、不制造条件、不再专门排窗口。**已没有需要专门安排时间的观察项**；**CR10-53 已于 12-05 08:43 取得真实开机强验证并结清（`catchupDnsWaitS=29.0`、`catchupDnsReady=true`）**；其余欠账见账本与第 3 条。
2. **等自然轮回答**：W2／W3 已由 12-01 02:00 轮自然命中；W4 仍未出现；W1 已决策结案（正式代理保持为空），不再等其自然证据；**CR10-29 已于 12-03 08:30 取得跨日并结清**。**CR10-51 的 `collecting → completed` 已由 11-30 自然轮结清**。11-29 记“未发生自然窗口”，不判失败、不补跑。**12-03 02:00 未发生（未开机）；07:32:39 启动补跑因开机瞬间 DNS 未就绪，4 秒内 fund／stock／bond／crypto／hk 全类 `NameResolutionError`、`partial_failed`，旧数据保留、未人工补跑；备份未触发（距上次约 17.7h＜26h 阈值）。** **该失败已由 CR10-53 修复并于 12-04 16:36 装载；12-03 09:05 经授权 `force` 补跑：fund／bond／crypto／hk 名单成功，stock 名单失败（东财冷却，旧数据保留），行情刷新 `weakTypes=[stock,fund]`，us 名单任务 09:44 发布新快照（3,343 只）并收尾。12-04 02:00 `daily` 仍 `partial_failed`（`failedTypes=["stock"]`，东财 `RemoteDisconnected`），W3 19s 再失败后 `exhausted`；03:30 备份 `ok`；16:30 盘后热点 5/5、`engine=llm`、`degraded=false`。** **12-05 08:41:49 宿主重启；08:43:21 启动补跑等待 29s 后 DNS 就绪，fund／bond／crypto／hk 成功、stock 因东财 `RemoteDisconnected` 失败（非 DNS）；us 925/925、备份 08:42 `ok`。** **12-06 02:00 `daily` 仍 `partial_failed`：stock 被 W2 fail-closed、W3 一次后 `exhausted`；其余到货与刷新缺口按来源健康账登记，周日热点正确跳过。**
3. **独立验收尾款**：**CR10-29 已于 12-03 08:30 结清**——11-30、12-01、12-02、12-03 四次观察器均取得真实 `running=true` 与自然 digest 1 条；前三次 `digestChangedDate=false`，12-03 基线 12-02 → digest 12-03，`digestChangedDate=true` 判据成立。取消竞态四次均 `anyCanceled=false`（请求在 digest 到达前 200 收尾），属运气项，照记、不制造延迟、不再排窗口。B2 的正式实例真实 Chrome 部分已于 11-29 结清，勿再照跑；脚本保留在 gitignored `.tmp/b2-formal-1129/`，重跑前先确认没有业务任务在途。
**12-03 启动补跑 DNS 竞态修复（CR10-53，已于 12-04 16:36 装载，12-05 08:43 真实开机验证通过并结清）**：修法只在启动补跑 `run_now` 前加有界 DNS 等待（三上游任一可解析，最多 120s、每 5s 探一次；等不到仍起跑），不改 02:00 cron、W3 补试、手动轮与 us；新增 `catchupDnsWaitS`／`catchupDnsReady`。定向 19/19＋35/35、门禁 `gate1-153-1203-0855.out` 全绿（DS 45 套 1744/1744）。12-04 16:35–16:37 DS-only 装载 `cr1053-1203-cand`＝`87f6e07eda57`，Web 未动；`compare` 19 PASS／1 FAIL（唯一 FAIL 为 CR10-52 窗口专用判据，非回归）。**12-05 08:41:49 宿主重启；08:43:21 `startup-catchup` 读出 `catchupDnsWaitS=29.0`、`catchupDnsReady=true`，fund／bond／crypto／hk 成功，stock 因东财 `RemoteDisconnected` 失败（非 DNS）⇒ 强验证通过，结清**；us 925/925 发布 `20261205-084201-0b0c14`，备份 08:42 `ok`。见 [12-05 验证记录](history/2026-12-05-CR10-53启动补跑DNS竞态验证.md)、[12-04 装载记录](history/2026-12-04-CR10-53装载记录.md)。

4. **对外开放前置**：完整用户鉴权与高成本接口限流，上云、公网反代或 `WEB_PORT` 对外前必补。**11-30 已定只给自己用**：先 A（家里＋Tailscale）后 B（VPS＋同一套 Compose），Vercel 不适配当前架构；**12-01 追加拍板：A 暂不做**（电源连续性无法保证，后面再说），A 的准备工作不排期，B 的触发条件不变。见 [三项边界决策](history/2026-11-30-三项决策-调度-OPT2-远程部署.md)。
5. **延期与授权项**：旧容器／卷／恢复卷／临时现场清理须逐项确认；不得为追求全绿制造故障、重复购买上游请求或把外部全源失败伪造成完成。

6. **异机／异地备份（R21，2026-12-05 起）**：B2 + restic 链路已打通并实证可恢复，**宿主机**计划任务 `InvestManager-B2Upload` 每日 **04:30** 上传 03:30 产出的新快照（只在 `state.json` 记 `ok=true`／`outcome=completed` 且快照 `integrity_check=ok`＋`Product>0` 时才传，失败一律跳过）。**只增不删**：脚本不调用 `forget`／`prune`，远端清理须单独授权。**不做自动恢复演练**，恢复验证为手动抽查（实测取回 31 MiB 需 7m44s）。凭据与仓库密码在项目外 `C:\Users\admin\.config\restic\`，仓库内只留路径约定。**12-06 11:25:32 首次开机补传成功**：宿主 11:17:49 开机，04:30 未开机由 `StartWhenAvailable` 补跑；DS 11:18:56 生成 `dev-20261206-111846.db`，任务 11:25:32 触发、11:29:56 上传 `9f95f5c5…`（`dataAdded=78,922,969 B`，新数据非去重跳过），远端现 4 份快照。**状态：**功能交付已完成。①restic 密码已于 12-06 由主人确认手动独立保存，结清（份数与载体未登记；运行手册仍建议两份）；②准点 04:30 与连续多日属运行观察，尚未取得自然证据、不占待办；③恢复按约束手动抽查，12-05 首次隔离恢复已通过，属既定运行边界，不是未交付项。状态与判据见 [FIX-LEDGER.md](FIX-LEDGER.md)；需求见 [PLAN.md](PLAN.md) R21；约束见 [CONSTRAINTS.md](CONSTRAINTS.md) §D。

**剩余欠账的执行顺序与判据见 [剩余欠账推进计划](history/2026-11-30-剩余欠账推进计划.md)**（前向计划，**12-01 已部分执行**）：主动步骤＝CR10-52 两层（12-01 已过） → CR10-29 尾款（**12-03 08:30 已取得跨日并结清**） → OPT-2 复盘（12-01 已做：维持现状、症状只记录） → 十枚契约（12-01 已销账 `f625381`） → 远程 A（12-01 暂缓） → W1／CR10-48（12-01 决策结案） → 清理（待授权）；另有 11 项只能等自然事件的观察项（**12-01 拍板全部转被动观察，不占待办**）与 5 项永久关闭。该文件只排顺序与条件，逐项状态仍只认 [FIX-LEDGER.md](FIX-LEDGER.md)。

**已完成事项（只留指针，勿再照跑）**：

| 已完成 | 归档 |
|---|---|
| W1～W4 代码提交、镜像重建与装载（`d5effa0`／`w1w4-1127-accept`） | [装载任务书](history/2026-11-27-W1-W4装载任务书.md)、[实施记录](history/2026-11-27-W1-W4实施记录-按源族出网与失败透明.md) |
| CR10-51 `collecting` 收尾修复、正式装载与 11-30 自然收尾（`cr1051-1128-accept`） | [11-28 复核](history/2026-11-28-同步collecting终态收尾修复与自然轮复核.md)、[11-30 报告](history/2026-11-30-自然窗口与CR10-51收尾验收.md) |
| 11-30 自然窗口（同步、备份与恢复、08:30 热点） | [11-30 报告](history/2026-11-30-自然窗口与CR10-51收尾验收.md) |
| CR10-52 离线／隔离、护栏与门禁回执、`819f9ac` 周末修复 | [11-28 复核](history/2026-11-28-同步collecting终态收尾修复与自然轮复核.md)、[装载任务书](history/2026-11-28-CR10-52装载与前窗口切换任务书.md)、[调度时刻评估](history/2026-11-27-当前状态复核与调度时刻可调性评估.md) |
| 11-27／11-28 自然轮、11-25 E-调度闭环、11-29 W1 隔离代理验证 | [11-27 清单](history/2026-11-27-自然轮验收与下次执行清单.md)、[11-25 自然窗口](history/2026-11-25-自然窗口全过与E-调度闭环.md)、[11-29 W1 报告](history/2026-11-29-W1显式代理隔离实网验证.md) |
| CR10-29 的 B2 正式实例真实 Chrome 验收（11-29，44＋7＋3 断言） | [B2 验收](history/2026-11-29-B2正式环境真实浏览器验收.md) |
| CR10-52 两层自然验证（12-01：02:44 落盘全等；15:01 宿主重启 `null → disk`；17:21 正式 DS-only `restart`） | [12-01 报告](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md) |
| CR10-44 十枚契约重采（12-01 销账，`f625381`） | [重采报告](history/2026-12-01-CR10-44十枚契约重采.md) |

## 已解除的旧阻塞

转债行情/K线、L2 镜像瘦身、FTS 孤儿行、dev/build 冲突、crypto 代理配置、备份 restore、自选清单页面、11-12 partial 对账等均已闭，不再作为当前阻塞复述。相关根因与证据见 [CONSTRAINTS.md](CONSTRAINTS.md)、[FIX-LEDGER.md](FIX-LEDGER.md) 已闭索引及 [history/README.md](history/README.md)。
