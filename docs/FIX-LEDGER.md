# 修复账本（FIX-LEDGER）

> **职责**：逐项状态、验收欠账和有效判据的唯一来源。发现原文见 [CODE-REVIEW.md](CODE-REVIEW.md)；长期价值事件报告见 [history/](history/)。
> 普通旧状态由 Git 保存，不再逐轮机械归档。历史读数必须带原日期，不得冒充本轮实测。

## 当前状态

| 项 | 当前结论 |
|---|---|
| 轮次 | **CR10**；CR10-40～51 已入账，**CR10-52 已于 11-30 16:34 装载**（[任务书](history/2026-11-28-CR10-52装载与前窗口切换任务书.md)，`D=2026-12-01`）。**HEAD 以 `git rev-parse HEAD` 现查**。正式 DS／Web＝`wp1-4-1206-cand`（`ae125dbd52f9`／`cd652f3e8fa1`，12-06 装载）；第一回退＝`cr1053-1203-cand`／`w1w4-1127-accept`。11-22～11-27 原始失败不改写；11-28 自然轮未全过。**11-30 四窗口全过（结清 CR10-51）；12-01 同步 `partial_failed`（stock 被 W2 fail-closed），备份、恢复与两条热点通过；同日结清 CR10-52 两层**，见 [12-01 报告](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md)。 |
| 已有证据 | round4 七套 ALL DONE、真实 LLM 与完整研报已通过、正式库迁移 12／完整性 `ok`／冒烟 8/8；网络加固 11-24 落地。**11-25、11-30 自然窗口各四项全过**，CR10-51 已结清。明细见 §[已有证据明细](#已有证据明细) |
| 执行依据 | A–D 以 [全新空卷初始化与分级验收方案](history/2026-11-15-全新空卷初始化与分级验收方案.md) 为准；**E 的验收口径自 2026-11-24 起由 [CR10-46 双轨验收方案](history/2026-11-24-CR10-46-双轨验收与带缺口推进方案.md) 承接**（E 拆内部/外部双轨、带缺口推进、时间盒），11-15 原文保留不删。操作前先读全局护栏，每步独立留证。 |
| 下一动作 | **CR10-53 已于 12-05 08:43 取得真实开机强验证并结清：`catchupDnsWaitS=29.0`、`catchupDnsReady=true`、`trigger=startup-catchup`；五类仅 stock 因东财 `RemoteDisconnected` 失败（非 DNS），刷新腿 `weakTypes=[stock,fund,hk]`。CR10-29 已于 12-03 08:30 结清；取消竞态 `anyCanceled=false`，属运气项。清理与远程 A 待授权。** **CR10-52 两层已于 12-01 通过**（详见其行）。**P1 随自然轮回写；P2 离线项已完成（§12）；P3/P4 待自然分支或单独确认。**装载主线≠全部欠账；独立尾款见「验收欠账」与开放表。**不放宽闸门、不改写原始记录。**护栏 `deploy_guard.py`（自检 67 条／单测 107 条）与门禁回执已入库，属装载前置而非装载证据（§4.3）。** **12-06 四包已装载**；真实研报／LLM 分支未验。 |
| 目标形态 | 个人本机使用；本机 Docker Compose 为最终日常运行形态，仅回环访问，不对公网开放。开发与 Docker 不得同时写同一数据库。空库初始化后在单独授权的白天窗口做首次全量同步/行情刷新，不必等 02:00；完整七套写独立验收副本，不直接写日常正式卷。 |
| 后续顺序 | A 已通过 → B 部分失败/stock 补验 → C 普通与 Origin 已验 → D round4 七套 ALL DONE → 11-20～11-24 自然同步连续失败（外部上游/DNS）。**11-25 自然窗口四项全过，E-调度闭环；11-30 四个窗口再次全过、结清 CR10-51 并装载 CR10-52**；E-数据按 CR10-46 转来源健康账，历史缺口逐类登记。E3、实时 UI、收益率曲线、CR10-41 跨日混行已解绑推进；11-26 可选观察不阻塞。 备源边界与 70% 闸不变；旧现场清理等授权。 |
| 验收欠账 | **E-调度 11-25、11-30 两次全过。** 11-22～11-27 原始失败不改写。CR10-47／41／48／round5／实时边界已闭。**11-28 未全过；11-30 四窗口全过，CR10-51 自然收尾。** 刷新腿 11-30 `partial_failed`（fund/hk）；12-01／12-05 含 stock（12-05 `[stock,fund,hk]`），按健康账登记。**CR10-52 两层已于 12-01 通过；W2／W3 由 12-01 02:00 轮自然命中，W4 未出现，W1 代理仍为空；CR10-29 跨日已于 12-03 08:30 取得（`digestChangedDate=true`、5 行）⇒ 结清；取消竞态四次观察均 `anyCanceled=false`，按运气项照记、不制造条件。** 明细见 [12-01 报告](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md) 与 [12-02 记录](history/2026-12-02-未开机与启动补跑及盘后观察.md)。 |
| 交付边界 | CR10-40～49 与 W1～W4 的既有装载记录不改写；失败分支未获自然证据；**W1 显式代理已于 11-29 完成隔离实网验证，正式实例代理仍为空**。**CR10-52 已装载并于 12-01 完成两层自然验证：DS 切至 `cr1052-1130-cand`（`d804016feed4`），§6 十一条全过；Web 未重建（image ID 与 `StartedAt` 全等）。装载读数与自然轮读数分账保留。** **12-06 四包已装载**：DS／Web 同刻切到 `wp1-4-1206-cand`，装载只证可运行，真实研报／LLM 路径未验。代码/镜像/隔离/冒烟/派生收尾均不替代下一次正式自然轮；现场与旧卷清理另行确认。 |

自然观察项不阻塞确定性修复交付，但不得因此写成已经观察通过。round4 的完整七套、真实 LLM 与真实研报证据只覆盖其验收范围，不能替代后续真实容器、正式装载和自然调度证据；fixture、合成回调或人工补跑也不得冒充相应自然结果。

### 2026-12-06 自然同步

2026-12-06 02:00 `daily` `partial_failed`：stock 被 W2 fail-closed（东财 `RemoteDisconnected`、旧数据保留），W3 于 02:31 后 `exhausted`；us 名单 925/925 页完成并发布 3,343；行情刷新 02:17 `partial_failed`（fund 2 个失败批次、`weakTypes=[fund]`）；周日热点按星期门正确跳过。该轮属来源健康账，不是新代码缺陷。

### 2026-12-06 研报终态与会话反馈修复（代码已修复，2026-12-06 19:47 已装载）

| 项 | 修复前 | 代码修复 | 测试证据 |
|---|---|---|---|
| **WP1 研报失败真实性** | 研究经理未产出时仍回落“中性”并 `ok=True`，任务层写 `done`；辩论失败不降级；note 以 `calls >= MAX_LLM_CALLS` 反推熔断 | `engine.py`：`_Budget` 记首次真实拒绝原因；经理无有效评级 ⇒ `ok=False`，不生成默认评级；经理调用后复查总时限；辩论未产出 ⇒ `ok=True + degraded + note`；恰用完预算且结果有效不误报熔断。`tasks.py`／`research.ts` 既有 `report.ok` 分流未改 | 新增 `test_research_terminal_truth.py` **27/27**（旧实现会红）；既有 `test_cr7_research.py` **32/32**、`test_cr10_25_research_rejections.py` **5/5** |
| **WP2 研报会话归属** | 模型 function calling 调 `deep_research` 时未带会话 ID，`watchResearch()` 不登记，完成／失败推不回原会话 | `tools.ts` 新增服务端 `ToolContext`，仅 `deep_research` 消费；`gateway.ts` 内置工具透传、MCP 不接收；`chat/route.ts` function calling 分支传 `{ sessionId: sid }`。schema 与 LLM 可见参数不变 | 新增 `tools-context.test.ts`、`gateway-context.test.ts` 并扩展 `route.test.ts`；WP2 定向 **28/28**（含 schema 不含 sessionId、MCP 不接收） |
| **WP3 阶段工具事件归因** | `get_phase_analysis` 描述承诺“可能相关事件”，实现只返回 `detectPhases()` 的阶段划分 | `web/lib/tools.ts` 复用 `pickEventDates()`／`fetchEvents()`／`narrowByDates()`：按阶段结束日与大波动日选日，事件收窄后封顶 30 条；返回 `eventsDegraded`／`eventsNote`，事件源失败时阶段仍可用；保留转债 `fromStock`／`mapStatus`。不新增端点、不改 Provider／限速、不新增 LLM 调用 | 新增 `web/lib/tools-phase-analysis.test.ts` 6 例（日期收窄、有阶段无事件、事件源失败、基金事件源缺口、转债来路、K 线不足不请求事件源）；WP3 定向 **34/34** |
| **WP4 首页与聊天加载反馈** | 根首页强制动态且无 `loading.tsx`；会话列表失败被静默吞掉呈空；历史切换无 pending 且旧响应可覆盖新会话；删除无 pending／失败反馈 | 新增 `web/app/loading.tsx`（复用 `Skeleton`）；`web/app/chat/ChatUI.tsx` 增加 `sessionsLoading`／`sessionsError`（失败可重试）、`historyLoading`／`historyError`、`deletingSessionId`／`deleteError`；历史请求用序号＋`AbortController`，新会话、发送与卸载使在途请求失效 | 新增 `web/app/loading.test.tsx` 与 `web/app/chat/ChatUI.test.tsx`，共 **11/11**（可控 Promise 验证列表加载／失败重试／空态、历史 pending、A→B 迟到响应不覆盖、新会话作废旧请求、删除 pending 与失败、卸载取消） |

**全量与离线**：四包完成后 `node scripts/gate.mjs --offline` 全绿——tsc 0、Vitest **770/770**（76 文件）、DS **46 套 1771/1771**、docs `NEW=0／KNOWN=0/0`、selftest PASS 46、断链 0，回执 `data-service/runtime/gate1-159-1206-1908.out`。提交：`4a282cd`（方案）、`d3f5104`（WP1）、`8bf517d`（WP2）、`7ea5cfe`（WP3）、`48f05c7`（WP4）。

**装载（2026-12-06 19:47）**：正式 DS／Web 均切到 `wp1-4-1206-cand`（`ae125dbd52f9`／`cd652f3e8fa1`），均 `healthy`、`RestartCount=0`。前置 9/10：第 8 条因当日 03:30 未开机、只有 11:18 补备而 STOP；经主人批准以该补备（`integrity=ok`、`Product=45924`、迁移 12）作一次性回退安全点，不冒充 `daily`。隔离 **35/35**、冒烟 **8/8**；`compare` **18 PASS／2 FAIL**，两项均为已知非回归（Web 有意切换；CR10-53 第 11 条在装载前后形状完全相同）。`runs=0`、六类行数与 DB 不变量未变、无新同步／备份／热点、调度与代理未改。

**边界**：真实 LLM／研报、WP1 失败路径、WP2 会话归属、WP3 事件源失败仍待自然使用观察；不为验证 WP1 制造经理失败。详见 [装载记录](history/2026-12-06-研报终态与会话反馈四包装载记录.md)。

## 开放、半闭与验收尾款

| 编号 | 当前状态 | 剩余判据 / 边界 |
|---|---|---|
| **CR10-6** | 腾讯备源日 K 窄窗已落修、真实上游行为正确、修复已装载；现场判据仍为 **`inconclusive`**，不得翻 ✅。 | 等上游下次真出现陈旧快照，检查窄窗是否仍含当日。出现即记录，不设截止、不排自动化、不重试。离线回归只证明“上游请求参数不得随调用窗口漂移”。 |
| **CR10-8①** | **半闭**。原“crypto 该类从未有价”已被自然轮推翻；②③已结清。crypto 当轮 `failedBatches==0`，四个成因位按设计不写。 | 等一次真实 crypto 快照失败，读取 `failedHttp/failedNoAnswer/failedEmpty/failedWrite/failNote`。不可制造失败。仪器有效性已由 fund 真失败证明，不欠仪器验证。 |
| **CR10-17** | **P5 空表受控档与真实外部验收均已闭**：受控档验证空表分支、任务幂等/回调与聊天流；round4 已验真实 LLM 对话/工具链及 A 股、美股完整研报结构、采集、落库和展示。 | 受控档与真实外部证据分账保留；二者均不替代 CR10-40 正式装载或自然 E。 |
| **CR10-29** | 代码、取消边界和 jsdom 真渲染已闭；A3 真实 Chrome 合成数据链路已覆盖热点空态、SSE 和只读刷新。**11-29 B2 正式环境真实 Chrome 补验已过**（44＋7＋3 断言，0 失败）：六类真实浏览与总数一致、真实代码/名称搜索、详情与来路高亮/返回、五个预置档位逐档各发 1 次真实请求、自定义区间、多标的对比、自选加入/重载持久/精确移除、非交易时段实时条零请求、SSE 连接与离开即关、在途刷新按钮禁用且只发 1 次、刷新中离开中止在途请求、去分析仅预填 52 字且 LLM 调用增量 0；场外基金真实 17 行配置且「行业配置未披露」明确、转债收益率曲线有图、us 无行情时图表空态成因 `unreachable`。见 [B2 验收](history/2026-11-29-B2正式环境真实浏览器验收.md)。 | **真实热点运行中的自然取消／竞态仍未完成；自然 SSE digest 跨日切换已于 12-03 08:30 结清**：本轮在途窗口由 CDP 网络延迟拉长，是真实浏览器行为但不等于真实热点任务进行中。jsdom、合成 UI 与可控延迟均不能替代真实热点。**11-30 08:30 与 16:30 两条自然热点均产出 5 条 `HotspotDigest`（`engine=llm`、`degraded=false`）；16:30 另取得自然 digest 1 条与真实运行中刷新 1 次（请求 200 收尾），但 `anyCanceled=false`、`digestChangedDate=false` ⇒ 竞态与跨日仍欠。** **12-01 16:30 观察器再次取得真实 `running=true` 与自然 digest 1 条（`date=2026-12-01`、5 行），在途点击刷新返回 200、`anyCanceled=false`、`digestChangedDate=false` ⇒ 两项仍欠，保持未结清。** **12-03 08:30 已取得跨日 ⇒ CR10-29 结清，见下行。** |
| **CR10-29（12-02 续）** | **12-02 08:30 自然轮未发生（机器未开机）**；14:58 启动补跑生成 12-02 digest（`startup-catchup`、5 条），跨日切换未被观测 ⇒ **不计入**；16:30 自然盘后轮已取证（`post-market`、5/5、57.4s），但 digest 日期仍为 12-02 ⇒ `digestChangedDate=false`、`anyCanceled=false`。 | 下一窗口＝**12-03 08:30**，硬条件 **08:30 前开机**（建议 07:45–08:00；08:30 后开机会被启动补跑吃掉跨日切换）。见 [12-02 记录](history/2026-12-02-未开机与启动补跑及盘后观察.md)。 |
| **CR10-29（12-03 结清）** | **12-03 08:30 自然盘前轮取证成功**：基线 `2026-12-02`，08:30:10 捕获 `running`（`trigger=pre-market`），在途刷新 200、`anyCanceled=false`；08:31:05 `completed`、`tookMs=65,372`、5/5、`engine=llm`、`degraded=false`；SSE 自然 digest `date=2026-12-03`、`rows=5`、`trigger=pre-market` ⇒ `digestChangedDate=true`（判据见推进计划 §2.2）。页面落到 `2026-12-03`、`cards=17`。 | **跨日判据成立，CR10-29 结清**；取消竞态四次观察（11-30／12-01／12-02／12-03）均 `anyCanceled=false`，属运气项，照记、不制造延迟。见 [12-03 记录](history/2026-12-03-CR10-29跨日取得.md)。 |
| **CR10-31** | 隔离冷启动已闭：显式启动器、动态端口、临时 SQLite/runtime/backups，P0 `--cold` 通过，开发态指纹不变。round4 完整实网七套已另行通过。 | 冷启动档与完整七套证据不可互相替代；`verify-all` 会写库，不能直接对开发实例运行。 |
| **CR10-32** | 回环绑定、双侧必填 token、离线鉴权及 Compose 合成配置已闭。11-14 A3 现场 `invest-verify-11024`（Web `33024`）实测：双容器健康、回环/DB 健康、LAN 拒绝（curl 7）、无/错 ingest/write token 均 401 且 DS/Web 零副作用、DS→Web 合成回调 200 并落隔离库、Web/uvicorn uid=1000、Web 重启后卷数据保留、独立备份 `integrity_check=ok`、独立 `invest-verify-11024-restore` 卷恢复及合成行/完整性核验通过。真实 Chrome 经容器内本地合成行情替身验过热点空态/SSE/只读刷新、搜索、详情、ECharts 渲染与切档、合成研报面板、自选添加/展示/移除；无 JS 异常及浏览器外部请求。非交易时段实时条零请求符合规则。 | 脚本已改方案 A 非 internal，配置档 **10/10**（`scripts/verify-compose-isolated.mjs:128-140` 十枚 `check`；本节其余读数仍是 11-14 当时的 9/9）；不宣称网络层断网。浏览器证据为合成数据，不是真实行情/热点/LLM；**实时条有数据展示已由 11-25／11-27 四条窗口与盘中复测闭环**；自然热点取消/竞态仍未验。现场与卷未清理，临时 Chrome/替身未删，Web 已恢复真实 DS 地址且调度为 0。开发目录仅有末次只读窗口指纹；真实外部、完整用户鉴权未验。 |
| **CR10-33** | **Docker 同源写 403 已修并闭环**：Chrome 实测 `Origin=Host=127.0.0.1:33024` 添加自选曾被误拒；`checkRequestOrigin` 改以实际 Host 为基准，不信 X-Forwarded-Host。新增非默认端口同源放行与跨站反例，定向 4 文件 40/40、Web 全量 66 文件 633/633、`tsc --noEmit` 通过；重建隔离 Web 后添加/列表/移除实测通过。 | 证据范围仅限 CR10-33 的 Origin 专项：共享守卫的其余写接口只跑离线覆盖/反例，该专项未覆盖热点、同步、刷新、聊天等接口的有效同源/跨站组合；不扩大为这些真实路径从未调用或已完成真实外部验收。 |
| **CR10-34** | **Web 刷新进度目录权限缺陷已修**：Compose 指向可写命名卷；stock 真实非空刷新 5,574/5,578、失败批次 0 后写入 `lastCompleted.stock`，Web 重启后账本与结果仍可读。完整离线总闸已全绿。 | 原始六类整轮账本不可恢复；stock 单类证据不证明原 fund 失败轮未推进账本，留待自然轮只读观察。 |
| **CR10-35** | **D 确定性失败与验收仪器分账修复**：P1 搜索页改请求时渲染，恢复布局 Nav 的 SSR；P2 冷缓存整段回源同步登记尾部复查，新增基金冷→暖用例先证旧实现重复回源再证修复。P3 真实管线前置且只跑一次、按本轮 runs/attempt 判终态、调度前提显式分档；P4 未配置跳过多轮/组合链；P6 改为成功验 `done.skills`、未配置验 error 且无 done。七个测试脚本随镜像分发。 | `accept-final-1115` 独立副本 11-16 round4 七套 exit=0 / ALL DONE（DB 18/18、P1 25/25、P2 65/65、P3 37/37、P4 23/23、P6 26/26、P5 18/18），真实 LLM 多轮/组合链与真实研报链路本轮通过；宿主与镜像内脚本 SHA-256 一致，正式库未触碰。round2/round3 的 exit=1 原始证据仍保留，不改写。11-18 自然结果另见下表；未替换正式镜像为 `accept-final-1115`。 |
| **CR10-36** | **只读 WAL 恢复缺陷已修**：静态恢复源独立使用 `immutable=1`，在线备份活库仍用普通 `mode=ro`；新增 6 条判据，定向 128/128。真实 11-18 备份在 `backups/:ro` 下恢复到新卷 `invest-e-restore-1118-cr1036` 成功，源哈希不变，计数/迁移/16 唯一索引/完整性一致。 | 首次失败和仪器可写目录重试原账保留；旧回滚测试的故障注入边界已同步修正。正式容器/卷未改，验证卷待确认清理。 |
| **CR10-37** | **us 异常短页误判尾部已修**：11-18 原始回执证明上游声明 18,393，实际仅 53 页，留 522＋行业剔除 518＝52 页；无失败页记录。09:53 只读复测第 53～55 页均返回 20 行，证明短页不是真实尾部。现按第一页声明总数与**实际累计原始行数**判覆盖，未覆盖即 ProviderError，不交付部分名单；真实尾页、失败页子集语义和 web 70% 闸不变。定向 99/99；完整离线总闸 `gate1-42-1118-1954.out` 全绿（tsc 0 错、Vitest 637/637、DS 32 套 1224/1224、docs 全过）。 | 不采用重试后接受短页并跳页的方案，避免静默缺口；不用 `intentionalSubset` 绕开缩水保护。10 枚契约已在独立副本重采：默认轮 `/bond/yieldcurve` 30s 超时一次，单枚后续重试 200；原回执分账保留。正式 DS 已装载；11-20 自然轮真实拒绝第 921 页短页，E 不因此翻绿。 |
| **CR10-38** | **自然取证仪器已加固并补充周末语义**：旧监视器在 11-20 整夜因 Docker named pipe 权限失败未采自然状态，正式任务仍真实执行。新件迁入 `test-script/watch-formal-e-natural.py`，前置 Docker/DS 探测、连续 3 次错误 exit 3、成功观测即时落盘、按日输出冲突拒绝；自动恢复直接挂原始备份 `:ro`。11-21 为周六，业务热点调度为 `mon-fri`；后续监视器按目标日要求热点，周末仍强制同步、备份与独立恢复。 | 11-20 权限失败根因未定位，不写成已根治。11-21 原始监视从 23:07 持续落盘，实际文件含完整日期 `20261121`；为启用周末判据仅重启取证进程并保留状态、追加 `resumed`，旧后台终止回执与业务失败分账。周末修复定向 22/22；本轮不代表业务代码已改。 |
| **CR10-39** | **同页重试已实现并装载，但 11-21 自然验收失败**：旧实现仅按累计原始实收与声明总数比较，对异常短页同页最多重试 2 次；定向 109/109、完整离线总闸及独立副本 10 枚契约均通过，正式源码哈希 `03907268…`。11-21 第 922 页确实执行 3 次尝试仍为 3 行，最终 fail-closed。 | 本轮暴露的跳页与尾判缺陷已由 CR10-40 的完整快照事务替代，不再沿旧算法追加修补。当前尾页复测为 4 行，但凌晨确为 3 行，不得改写成通过；CR10-40 后续正式 DS/Web 装载已闭，自然验证仍由后续窗口另账。 |
| **CR10-40（已正式装载，后续自然轮另账）** | **完整快照事务与提交隔离已实现并装载 DS/Web**：us 每页每轮最多 3 次、最多 2 轮集中修复并换 Session；稳定声明、原始代码去重、映射及穷尽空页全部通过才交付，声明漂移立即失败。`acquisitionComplete` 与 `productPolicySubset` 分账；Web 对显式不完整候选在旧库计数和暂存表之前零写入，70% 闸不放宽。hk 东财增加完整性校验，新浪仅作诊断。定向 us 89/89、hk 22/22＋33/33、D3 10/10；当时总闸 tsc 0、Vitest 640/640、DS 33 套 1233/1233、docs 全过，独立副本 10/10 契约重采通过；commit `a80f1ea`。 | 正式 DS/Web 同时装载已闭，CR10-41 与 CR10-42 后续装载另账。11-22 原始自然轮仍失败，不被后续修复改写；新修复的自然结果由后续窗口回答。详见 [11-21 实现与验收](history/2026-11-21-自然失败归因与完整快照事务方案.md)。 |
| **CR10-42（已装载；11-25 自然窗口已补验）** | **11-22 根因已定位并最小修复**：us 全量只读诊断 18,425 行/922 页/唯一代码 18,425、p923 空，167 个空名行导致完整集合在映射阶段整批失败；名称字段存在但为空或 `false` 时回退代码名，缺名称字段、非法名称类型及缺代码仍拒绝。hk 东财失败后接港交所官方中英文证券表，双表同日期同集合、代码唯一、名称/分类非空；错误 dimension 重置，快照超过 7 天或预发布超过 3 天仍拒绝。四类候选 4,602 行，新浪仅诊断。最终总闸 tsc 0、Vitest 644/644、DS 34 套 1254/1254、docs 全过，独立契约 10/10；隔离真实 us 18,425 行/筛选后 3,343 行、HKEX 原始 17,054 行/候选 4,602 行均通过。正式 DS 健康装载 `cr1042-accept`，正式库 41,108、完整性 `ok`、无启动补跑、冒烟 8/8。 | CR10-42 在 11-22 原始自然轮之后装载，装载当夜的下一自然同步当时未验、独立恢复缺证；**该缺口已由 11-25 自然窗口补验（六类到货、备份与独立恢复通过，见上表「已有证据」），11-22 的原始失败仍不改写**。主人确认人工命令与 `daily` 使用同一备份实现，02:33 `dev-20261122-023326.db` 计为自然备份有效；其完整性通过、SHA-256 `706D502E…D54853`，但不虚构调度器触发记录。静态复盘另发现 `true` 名称边界，由 CR10-43 承接。未人工触发同步、未替换正式卷、未清理现场。详见 [CR10-42 实现与装载](history/2026-11-22-CR10-42-us空名回退与HKEX官方备源.md)。 |
| **CR10-43（修复及正式装载已闭，自然轮另账）** | us `true` 名称已拒绝，`false`/空字符串回退保持；定向 98/98。刷新进度新增 `ownerPid`，owner 消失时健康读取视图派生 `interrupted` 并保留 `persistedOutcome=running`；原文件不改。最终总闸 `gate1-63-1122-1215.out` 全绿，DS/Web 正式装载健康、冒烟 8/8。 | 同日未收尾不能单独判中断；旧无 PID 文件继续原样返回，当前历史 `running` 未被强判。生产合成探针已证 alive/dead/legacy 三态；不触发正式刷新。11-23 监视器已启动，24 小时窗口、恢复卷 `invest-e-restore-1123`，自然 E 未通过。详见 [CR10-43 实现与装载](history/2026-11-22-CR10-43-名称边界与刷新进度归属.md)。 |
| **CR10-44（已执行并装载；11-24 无自然轮，11-25 自然窗口已过）** | **11-23 fund/bond 失败归因与分层修复已落码并装载**：原始终态保持 `daily/partial_failed`；归因为“无备源腿被同族熔断自伤，叠加东财上游持续不可用”。L0 用合成桩复现 stock 两次传输失败 → eastmoney 族冷却 → fund `tookMs=4` 本地拒绝，并反向验证冷却解除与 `akshare-obs` 隔离；L1 将 `fund` 移到 `SYNC_TYPES` 首位，不改闸门、不多发请求；L2-A 将 `_list_funds` 的 `ak.fund_name_em` 改归 `akshare-obs`，仍受 `min_interval=1.0` 限速、每天仍 1 发，东财 `granted` 每天少 1，作为“撞桶被拒的是别人”红线的第四次破口登记。 | 定向 L0/L2-A 17/17、L1 顺序 14/14；最终总闸 `gate1-67-1123-1048.out` 全绿（tsc 0、Vitest 648/648、DS 35 套 1274/1274、docs `NEW=0 / KNOWN=0/0`、断链 0）。DS `sha256:ff308cab…e0a6fa`、Web `sha256:664f10d7…e5573` 健康装载，复用正式卷；容器内 provider 哈希与宿主一致；Product 43,240、迁移 12、完整性 `ok`，fund `updatedAt` 仍停在 11-22；调度器下次 `2026-11-24 02:00`、启动补跑未触发；冒烟 8/8。契约 10 枚因 `akshare_provider.py` 落码登记已知陈旧，待授权窗口重采。自然判据已转 11-25 四项（02:00 同步、03:30 备份、08:30 热点、独立恢复），**11-25 四项全过，E-调度闭**；11-24 无正式自然轮，其启动补跑五类失败不改写。L2-A 不保证上游可用，若东财继续封禁则 fund 仍可真实失败，E-数据按 CR10-46 记来源健康账、不再一票否决。详见 [CR10-44 方案与归因](history/2026-11-23-CR10-44-同族熔断连坐与无备源腿.md)。 |
| **CR10-44 契约重采（2026-12-01 销账）** | 十枚契约全部重采：默认 9 枚＋单独 `/products`，10 枚均返回 200，非 200＝0、消失键＝0，`capturedAt` 全部落到 2026-12-01。`/bond/yieldcurve` 取得 `rows.curve` 成功态，`/hotspots/status` 补到 `jobs` 行面。`/products` 的 stock 分支当日被 W2 fail-closed 挡成空数组，改用同 Product 模型的 hk 健康分支取行面（4,601 行、`acquisitionComplete=true`，顶层键为旧快照超集，`vanished=[]`）。`KNOWN_STALE_SNAPSHOTS`／`UNVERIFIED_ROWS` 清空，测试真牙齿改挂合成样本；`ds-contract.test.ts` 18/18，commit `f625381`，`HEAD==origin/dev`。 | 回执 `data-service/runtime/windowContract-1201-0909/0910.jsonl`、`cr1044-products-hk-1201-0914.jsonl`（gitignored）；东财桶 `cooldown=0`、`granted` 47→60、`denied` 199→199，容器 `StartedAt` 未变、`runs` 仍 1。未触发同步／热点／备份，未重建 Web。详见 [重采报告](history/2026-12-01-CR10-44十枚契约重采.md)。 |
| **CR10-45（副本机 dev Docker 实例取证，2026-11-24）** | 在**另一台机器**上另起一套独立 Compose 实例并完成空卷初始化；调度、备份与取数链均在场且已真实出数。 | 读数属**副本机首次初始化**，同步那格因副本机 DNS 自伤为 `partial_failed`，不进入正式 E 判定。原始回执未随 Git 迁移，本机未独立复核；明细与边界见下节。 |
| **CR10-46（已执行：E-调度闭，E-数据转健康账，2026-11-24）** | E 拆双轨：E-调度（03:30 备份、独立恢复、08:30 热点、补跑幂等、仪器在场）通过即闭；E-数据改来源健康账，验收“失败时旧数据保留、不半量覆盖、降级链接管、归因正确、次日重试、新鲜度可读”，不再一票否决项目流程。网络加固走 gitignored override：两服务固定 DNS 并锁回 `host.docker.internal`，有代理才填 `HTTPS_PROXY`。**11-25 四项全过，E-调度闭；E-数据六类全到货、备源按设计接管。** | 时间盒 11-25/11-26；11-25 已满足内部轨闭环，11-26 监视器可选、不阻塞。E3、实时 UI、收益率曲线、CR10-41 跨日混行已解绑推进。不人工触发同步、不放宽闸门、不删旧现场。详见 [CR10-46 方案](history/2026-11-24-CR10-46-双轨验收与带缺口推进方案.md) 与 [11-25 自然窗口](history/2026-11-25-自然窗口全过与E-调度闭环.md)。 |

| **CR10-48（已修复并装载，盘中时效已复测通过）** | **港股详情页价格恒定滞后 15 分钟**：`tencent_provider.py:119` 的 `_hk_symbol` 返回延迟档 `hk{code}`，`r_hk{code}` 才实时（盘中 120 样本，延迟中位 15.1 分钟，跨午休累加至 75 分钟）。收盘后试跑 40 次请求：现价端点完全同构（78 字段、回显键带 `r_`、批量 5/10/60 全返回保序）；但**分时与日K 端点不接受 `r_`（0 根，HTTP 200 静默空）**。故只切实时区现价：新增 `_realtime_quote_symbol`，`_hk_symbol`／`_quote_symbol`／`_symbol_for` 零改动，分时/日K/列表刷新仍走 `hk`。 | 定向 25/25；**变异测试**:把 `_hk_symbol` 改 `r_` 后 8 条断言当场红（反向锁有效）；总闸 `gate1-74-1125-cr1048-final.out` 全绿（tsc 0、Vitest 648/648、DS 37 套 1308/1308、docs 全过）。DS `cr1048-accept` 单独重建、Web 未动、旧镜像与旧容器全保留；冒烟 8/8；真实 Chrome DOM 10/10（`data-verdict=no_second_source`）。**盘中时效已闭环**：2026-11-27 10:32–10:47 五发，`quoteTs` 滞后 2.0–6.1s、分时 64→79 根、全 200/`degraded=false`、限流 `denied` 增量 0；同刻 `hk` 滞后 15m07s、`r_hk` 滞后 2–4s，BFF 与 `r_hk` 一致。`r_` 长期配额与全量 4,596 只刷新可行性仍未验证。详见 [CR10-48 报告](history/2026-11-25-CR10-48-港股实时档r_前缀试跑与最小修复方案.md)。 |
| **CR10-47（收益率曲线列名换形，已修复并装载，2026-11-25）** | 上游 `bond_zh_us_rate` 列名从裸 `N年` 改为 `中国国债收益率N年` 且只保留 2/5/10/30 年，旧解析全表无有效行 → 页面“收益率曲线不可用”。解析层新旧列名兼容、补 `2年`、隔离利差列、无有效行仍 fail-closed；页面期限清单同步。 | 离线回归 9/9；正式 `/bond/yieldcurve?days=90` 200、`degraded=false`、84 行（2026-07-24～11-24）、期限恰为 2/5/10/30 年；bond 110002 页面不再显示不可用。总闸 `gate1-70-1125-1020.out` 全绿，冒烟 8/8。详见 [E3 与解绑验收](history/2026-11-25-E3唯一实例与解绑验收.md)。 |
| **CR10-49（已装载并验收通过，2026-11-26／11-27）** | **11-26 启动补跑 us 整腿 1500s 内只到 441/923 页，deadline 后批量补记 4,368 条失败**。改为 DS 持久化任务：每成功一页原子落检查点，1500s 降为单腿松弛上限，逐页退避重试（60／120／300／600），声明漂移换 generation；完整候选经 `POST /api/sync/us-snapshot` 按 `snapshotId` 幂等发布，账本与 Product 替换同事务；普通轮只同步五类并记 `collecting`，us 发布后单独刷新。 **11-26 19:xx 已装载并走通一轮**：DS/Web 均 `cr1049-accept`、复用正式卷、旧现场全保留、冒烟 8/8。装载后自启当日采集，generation `20261126-185718-44e9bf`，923/923 页、耗时约 18 分钟，全程 `collecting`、`lastError=null`，**未再出现整腿失败**；期间 Product 恒 43,255。上游声明 18,453、按「无行业标签即剔除」留 3,343（`intentionalSubset=true`，非静默缩水）。只发布一次：发布表单行 `…44e9bf/us/3343`；us 刷新 `3343/3261`、`failedBatches=0`、28.7s、`completed`。六类行数前后一致，`integrity=ok`、迁移 12。跨日已核：次日重建 generation，不重复购买 11-26 名单。原始 `partial_failed` 与 4,368 条补记保留不改写。**自然 02:00 已于 2026-11-27 验收通过（18/18，见任务书 §7.6／§7.7）**。 | DS 176/176、Web 153/153，`gate1-79-1126-1626.out` 全绿；读数见 [装载任务书 §7](history/2026-11-26-CR10-49装载与IPv6默认值收敛任务书.md)，方案见 [CR10-49 方案](history/2026-11-26-CR10-49-美股名单持久化续跑与幂等发布方案.md)。 |
| **CR10-51（已装载并自然收尾通过，2026-11-30）** | **11-28 同步总状态停在 `collecting` 未收尾**：新增幂等 `_finalize_collecting_from_us()`，覆盖美股完成回调、主轮竞态与 DS 启动恢复；只回写状态，不重复采集／发布／刷新。提交 `c9a516d`、`f88ebb3`；定向 26/26、隔离 30/30、冒烟 8/8；**正式 DS 当时已切换 `cr1051-1128-accept`（`41651e9cd259`），Web 未重建；11-30 16:34 又随 CR10-52 切至 `cr1052-1130-cand`**。 | **11-30 自然轮已取得真证据**：02:00 `daily` 触发，02:10 `collecting`，02:26:21 收尾 `completed`、`finalizedFrom=collecting`，美股 `snapshotId=20261130-020914-4e2495`；六类名单合计 43,997。11-28 的 11:47 派生收尾仍只作历史记录，不改写。`lastRefresh=daily-2026-11-30/partial_failed`、weakTypes `fund/hk` 未被抹平。详见 [11-30 报告](history/2026-11-30-自然窗口与CR10-51收尾验收.md)。 |
| **CR10-52（已装载 2026-11-30，两层自然验证 12-01 已过）** | **`/sync/status` 隐性依赖 Web**：CR10-51 的重启恢复在内存结果缺失时按 `runId` 只读访问 Web `/api/health`。改为刷新腿收尾**自己落摘要**（`runtime/sync-refresh-state.json`，随 `SYNC_STATE_FILE` 隔离），`_recover_last_refresh()` 先读摘要、读不到才回落 Web 进度。**按 `runId` 分槽**：`daily-<date>`／`retry-<date>`，`KEEP=4`，同 `runId` 重写＝替换 ⇒ 补试轮**不会**盖掉自然轮的 fund/hk 缺口。新增 `lastRefreshSource=disk/web-progress/null`；写盘失败只告警、不改本腿 `outcome`。 | **11-30 16:34 装载**（`D=2026-12-01`）：候选 `cr1052-1130-cand`＝`d804016feed4`，镜像内 `app/*.py` 33/33 与工作区逐字节一致；前置十条与 §6 十一条全过（含镜像 ID 全等、`runs=0`、第 11 条读到预期 `web-progress`，**未预置**摘要凑 `disk`）。**两层已于 12-01 全过**：第一层 02:44 摘要文件（3,644 B，槽位 `daily-2026-12-01`＋`retry-2026-12-01`）与接口逐键全等、补试另槽未覆盖自然轮；第二层 17:21 单次 DS-only `restart` 后 `lastRefreshSource=disk`、`recoveredFromDisk=true`、`runId`／`weakTypes` 不变、无新 attempt，摘要 SHA-256 未变。15:01 宿主重启另给 `null → disk` 首次恢复。11-30 23:57 Docker 自更新扰动见 §[CR10-52 装载与现查明细](#cr10-52-装载与现查明细) 与 [12-01 报告](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md)。 |
| **CR10-53（启动补跑 DNS 竞态；2026-12-04 装载、12-05 真实开机验证通过，已结清）** | **12-03 07:32 开机瞬间容器 DNS 未就绪，启动补跑约 4 秒内五类全 `NameResolutionError` 并把当天 marker 写掉**；11-24 15:33 同类。修法只在启动补跑 `run_now` 前加有界 DNS 等待（`fund.eastmoney.com`／`push2delay.eastmoney.com`／`api.coingecko.com` 任一可解析即就绪，最多 120s、每 5s 探一次；等不到仍起跑），不改 02:00 cron、W3 补试与 us；新增 `catchupDnsWaitS`／`catchupDnsReady`。 | 定向 19/19＋35/35，门禁 `gate1-153-1203-0855.out` 六步全绿（DS 45 套 1744/1744）。**12-04 16:36 装载** `cr1053-1203-cand`（`87f6e07eda57`），前置 10/10、DS-only、Web 未动；`compare` 19 PASS／1 FAIL（唯一 FAIL 为 CR10-52 窗口专用第 11 条，非回归）。**12-05 08:41:49 宿主重启；08:43:21 `startup-catchup` 读出 `catchupDnsWaitS=29.0`、`catchupDnsReady=true` ⇒ 强验证通过**：fund／bond／crypto／hk 成功，stock 因东财 `RemoteDisconnected` 失败（非 DNS，旧数据保留）；us 名单 925/925 发布 `20261205-084201-0b0c14`；备份 `startup-catchup` `ok`。**结清**。见 [12-05 验证](history/2026-12-05-CR10-53启动补跑DNS竞态验证.md)、[12-04 装载](history/2026-12-04-CR10-53装载记录.md)、[12-03 修复](history/2026-12-03-CR10-53启动补跑DNS竞态修复.md)。 |
| **CR10-50（已修复并离线验证，未单独装载，2026-11-26）** | **开发态回调默认值用 `localhost` 会先撞 IPv6 空端口再回落**：本机 `dns.lookup('localhost',{all:true})` 返回 `[::1, 127.0.0.1]`，而开发态 web 只监听 `127.0.0.1:3000`。Python 的 `urllib`／`requests` 顺序尝试，实测每次约 2029–2048ms，`127.0.0.1` 直连只要 15–37ms；对照 IPv4 关闭端口同样约 2013–2035ms ⇒ 2s 是本机丢弃 SYN 的重传等待，IPv6 的额外代价只是每次多撞一次空端口。Node `fetch` 走 Happy Eyeballs，实测 15–23ms 不受害。只改默认值：七处 `WEB_BASE_URL`／`WEB_API_BASE`／`DATA_SERVICE_URL` 回退值改 `127.0.0.1`，不动监听地址、`NO_PROXY` 与 compose 显式服务名；`main.py` 的 CORS `allow_origins` 刻意保留 `localhost:3000`（浏览器 Origin 语义，改 IP 会拒同源）。 | 新增 `tests/test_cr10_50_loopback_defaults.py` 14/14；变异回 `localhost` 后 3 条断言当场红。**踩坑如实记**：变异残留的 `__pycache__` 会让还原后的测试继续读变异 `.pyc`（表现为仍红 1 条），清缓存后 14/14 才可信。总闸 `gate1-86-1126-1908.out` 全绿（tsc 0、Vitest 727/727、DS 39 套 1406/1406、docs 全过）。随 CR10-49 装载同窗落码，未单独重建镜像；正式容器走 compose 显式服务名，本改动只影响开发态默认值。 |
| **同步韧性、热点与展示（2026-11-27；W5 已经自然轮验收，W1～W4 已装载，11-28／11-30 未取得失败分支）** | **11-27 自然轮暴露的后续问题已完整分类并立项**：同步 crypto/hk/stock 降级、08:30 热点 `engine=keyword/degraded=true`、A 股新浪整类替换、失败类型不自动补试、旧数据缺少当日失败标识。方案见 [最新数据优先与失败透明回退修复方案](history/2026-11-27-最新数据优先与失败透明回退修复方案.md)：W1 海外源代理与国内直连、W2 A 股 fail-closed、W3 每日最多一次有界补试、W4 四态展示、W5 LLM/Tavily、W6 测试装载与自然验收。 | **W5 已完成并经自然轮验收**（11-27 16:30 `post-market`：`engine=llm`、`degraded=false`、三源齐到、5/5）。**W1～W4 代码已落地（`d5effa0`）并通过全量门禁，且已于 11-27 23:38 成套装载到 `w1w4-1127-accept`**：隔离 30/30、冒烟 8/8、硬判据 8/8（双容器 healthy、容器内 W1 代码真实存在、Product 43,298 与 A 股摘要不变、`nextRun` 未变、无启动补跑），未人工触发同步或热点。**装载只证可运行：W2／W3／W4 失败分支需自然轮出现才算取证；W1 隔离验证已过，正式代理仍为空。** **11-28 未触发**（W2 未走东财失败、W3 非失败集合、W4 未触发），**正式显式代理仍未配置 ⇒ W1 正式自然证据仍欠**；隔离验证见 [11-29 报告](history/2026-11-29-W1显式代理隔离实网验证.md)。明细见[装载任务书](history/2026-11-27-W1-W4装载任务书.md)、[实施记录](history/2026-11-27-W1-W4实施记录-按源族出网与失败透明.md)。A 股新浪仍只作诊断；旧快照必须带历史标识；补试不得带 `force`、不得增加并发。**11-30 均未出现；12-01 02:00 轮 W2／W3 首次自然命中、W4 仍欠**（明细见装载与现查小节） |

CR10-29～32 的实现、定向验证与隔离边界见 [隔离修复验收](history/2026-11-14-cr10-29-32-隔离修复验收.md)；CR10-33 的 Docker 同源写修复与实测证据见上表；CR10-34 的实测与边界见 [阶段 B 执行记录](history/2026-11-15-全新空卷初始化与分级验收方案.md#阶段-b-执行记录2026-11-15)。

### CR10-52 离线验收读数（2026-11-28；装载前离线／隔离读数，保留不改写）

> **边界**：本节是 **11-28 的离线验收**，不是装载证据。装载回执见上表 CR10-52 行与 [11-30 报告 §10](history/2026-11-30-自然窗口与CR10-51收尾验收.md)。

- **套件**：新增 `test_cr10_52_refresh_state_persist.py` **22/22**（含多轮分槽、跨日与补试轮不冒充、损坏静默、写失败不改结论）；`test_cr10_38_natural_watch.py` 17→**38/38**（补 `collecting` 不终态、`completed` 封存、仅补 `lastRefresh`、上一轮不冒充、watcher 缺失仍可判读）。
- **装载护栏**：`test-script/deploy_guard.py`＋`test_cr10_52_deploy_guard.py` **76/76**（纯函数反向样本；代理只判空；六类行数逐类比），`--selftest` 59/59。
- **门禁回执**：提交前 `gate1-106-1128-1459.out`（树 `bb47552`、已跟踪 diff＝0、DS 44 套 1692/1692）；**护栏入库后最终为 `gate1-108-1128-1507.out`**（六步全绿、DS 44 套 1692/1692、护栏 76/76）。**证据身份：抬头仍是 `bb47552 + dirtyPaths=696`，只能读作“最终代码内容的门禁读数”，不是对干净 `9c4017f` 树的回执**；`9c4017f` 与 `origin/dev` 一致是另一项只读 Git 事实。
- **提交**：`9c4017f`（只读装载护栏＋76 条离线回归入库）。
- **本轮文档收口后的提交前读数**：`gate1-113-1128-1638.out` 与 `gate1-114-1128-1643.out` 两把均六步全绿（tsc 0／Vitest 747/747／DS 44 套 1692/1692／docs `NEW=0`·`KNOWN=0/0`／selftest **46** 判据／断链 0），抬头 `dev 9c4017f dirty=784`／`dirty=805`——已跟踪改动只有本轮那 8 个文档／扫描器文件（`git status --porcelain --untracked-files=no` 逐把都是 8 行），`dirty` 逐把上涨来自未跟踪测试产物（每次跑闸自己也落一件 `runtime/gate1-*.out` 与若干 `cr1049-job-*` 临时目录）。**这两把只能读作"提交前的门禁读数"**，不是对干净提交树的回执；`9c4017f` 之后真正的提交回执只能是提交后另跑的那把。

### 已有证据明细（2026-11-30 现查汇总；上表「已有证据」行的展开）

- **round4 七套 ALL DONE**：18/18、25/25、65/65、37/37、23/23、26/26、18/18，真实 LLM 与 A 股/美股完整研报已通过。
- **正式库**：迁移 12、完整性 `ok`、冒烟 8/8。
- CR10-42 总闸与真实 us/HKEX 采集见 [CR10-42](history/2026-11-22-CR10-42-us空名回退与HKEX官方备源.md)；11-23 自然窗口与同步归因见 [CR10-44](history/2026-11-23-CR10-44-同族熔断连坐与无备源腿.md)。
- **网络加固 11-24 落地**：容器 DNS 固定、`host.docker.internal` 恢复。
- **11-25 自然窗口四项全过**：见 [11-25](history/2026-11-25-自然窗口全过与E-调度闭环.md)。
- **11-30 自然窗口四项全过**：02:00 同步六类 43,997（02:26 `collecting → completed`，CR10-51 结清）、03:30 备份与独立恢复、08:30 与 16:30 热点各 5/5；见 [11-30](history/2026-11-30-自然窗口与CR10-51收尾验收.md)。

### CR10-52 装载与现查明细

**装载回执（11-30 16:34–16:37，`D=2026-12-01`）**：候选按当时的 `origin/dev`（`5053415`）重建为 `cr1052-1130-cand`＝`d804016feed4`，镜像内 `app/*.py` 33/33 与工作区逐字节一致。

前置十条与 §6 十一条全过，关键读数：

- DS `healthy` 且实际 image ID 与候选**全等**；Web `imageSame`／`startedAtSame` 均 true（未重建）
- `runs=0`、`hotspotDigest=83`、无新备份／新 us generation／`retry=null`
- **第 11 条＝预演读数**：`lastRefreshSource=web-progress`、`outcome=partial_failed`、`weakTypes=[fund,hk]`、摘要文件 `absent`——**未预置**摘要去凑 `disk`
- 回执 `deploy-compare-20261130-163723.out`，逐条见 [11-30 报告 §10](history/2026-11-30-自然窗口与CR10-51收尾验收.md)

**2026-11-30 17:45 现查**：DS `healthy`、`runs=0`、`lastRefreshSource=web-progress`、`lastRefresh=daily-2026-11-30/partial_failed`、`weakTypes=[fund,hk]`、`/data/runtime/sync-refresh-state.json` **不存在**、下次同步 `2026-12-01 02:00`；均属装载后、首轮自然轮前的预期读数，不是未装载。

**18:10 自动补判复核**：`Config.Image` 已是 `cr1052-1130-cand`、`.Image`＝`d804016feed4` ⇒ 已装载，未重复 switch；回执 21 条全 PASS；四件套 PID 26064／13880／36556／29748 逐一 `tasklist` 全部存活。

**11-30 23:57 Docker Desktop 自动更新导致引擎重启（环境事件）**：更新器 `4.101.0`（build `247714`）自动安装，主机**未重启**（`LastBootUpTime=2026-11-29T07:13:04Z` 未变），引擎重启把两容器带回 `StartedAt=2026-11-30T15:57:58Z`、`RestartCount=0`；`Config.Image` 与镜像 ID 均未变（DS `d804016feed4`、Web `8a8e397ef8a0`），**未回退、未装载旧候选**。业务侧零动作：`runs=0`、`retry=null`、无新备份、无启动补跑。**代价是主 watcher 连续 3 次 `docker exec` 失败后按 `:395-397` `finish(instrument-error)` exit 3**，原始记录原样保留；`night-keepalive` 对带 `finishedAt` 的目标记 `finished-not-restarted`（按设计），故另起 `formal-e-natural-watch-20261201-resume.json` 接续取证（01:27 启动，仅放宽 `--max-consecutive-errors 20` 与 `--max-hours 17`），并另起 `night-keepalive-resume-20261201.py` 只盯接续 watcher。汇总见 [12-01 报告](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md)。

**跨零点后 `lastRefresh=null` 属设计**：`_recover_last_refresh()` 先过 `marker.lastAttemptDate == beijing_today()`（`sync_scheduler.py:820-830`），跨日即 `return None`，与 CR10-52 无关 ⇒ 11-30 §6 第 11 条那组 `web-progress` 读数只在同一自然日内成立。

**12-01 02:44 第一层判据（自然轮落盘，全过）**：`/data/runtime/sync-refresh-state.json` 由新码自行产生（3,644 B，`version=1`），槽位 `["retry-2026-12-01","daily-2026-12-01"]`。与 `/sync/status` 逐项全等：`runId`／`outcome=partial_failed`／`finishedAt=2026-12-01T02:20:58+08:00`／`weakTypes=['stock','fund','hk']`／`ok=false`／`callbackTimeoutS=2400`／`tookMsTotal=1,092,362`；五类逐类行（`total`／`updated`／`failedBatches`／`snapshotAt`／`pacedBatches`／失败四分位／`failNote`）逐键全等。**分槽获自然实证**：02:32:45 的 W3 补试另写 `retry-2026-12-01`（`finishedAt=02:38:55`），`daily` 槽内容未被覆盖；文件内无 11-28／11-30 旧轮补造，`KEEP=4` 未超。此刻 `lastRefreshSource` 仍 `null`（内存直读，未走恢复路径），符合预期。**只证明"真实自然轮写过盘"，不证明重启恢复。** 重启恢复由同日 17:21 的第二层补上（见上「12-01 17:21 第二层」：`disk`／`recoveredFromDisk=true`／`runId` 与 `weakTypes` 不变）。

**12-01 02:00 轮顺带取得的 W2／W3 自然证据（非制造）**：

- **W2（A 股 fail-closed）**：东财 `eastmoney request failed on all hosts`（`RemoteDisconnected`）后，新浪 `hs_a` 快照（5,580 只）**只作诊断、未被采用**，返回 `acquisitionComplete=false`，Web 侧 `incomplete acquisition candidate rejected, existing data kept` ⇒ stock 名单旧数据保留。旁证两枚摘要（`stockCodesSha256=6af90936…`、`stockNamesSha256=76825652…`）前后采样完全相同、库内 stock 仍 5,931 ⇒ "不半量覆盖"有独立读数，不靠 note 自证。
- **W3（每日一次有界补试）**：计划 `notBefore=02:32:45`（距自然轮 30 分钟）、`maxAttempts=1`、`types=['stock']`、不带 `force`；02:32:45 准点起、02:38:55 收 `partial_failed`、`state=exhausted`、`attempt=1`，note 明写「今日不再自动重试」。补试腿只刷失败类（`types=['stock']`），未把成功类的 `snapshotAt` 抬到今日。
- **W4 仍未出现**，继续记「本轮未出现」。

**12-01 03:30 备份与独立恢复**：`trigger=daily`、`lastRun=2026-12-01T03:30:10+08:00`、`completed`；`dev-20261201-033000.db` 78,909,440 B、SHA-256 `d4b50925…90354`；恢复卷 `invest-e-restore-1201` 新建，源与恢复后逐项全等（`integrity=ok`、`Product=43,844`、`HotspotDigest=83`、`KlineDaily=2,310`、迁移 12），`passed=true`。与 11-30 的 43,997 差 153，全部来自 hk 4,754 → 4,601（港交所表按既有范围裁剪），A 股摘要未变。**`HotspotDigest=83` 是 03:30 备份时点读数**；18:5x 现查正式库为 **93**（＋08:30 与 16:30 两批各 5 行，当日 10 行），差额由时点解释，非口径冲突。

**12-01 16:30 盘后热点（独立只读观察器取证）**：`lastAttemptTrigger=post-market`、`lastAttemptAt=16:30:00+08:00`、`lastAttemptOutcome=completed`、`finishedAt=16:31:10+08:00`、`tookMs=70,142`；`topics=5`、`ingested=5`、`degraded=false`、`engine=llm`、三源齐到（25／20／18）；`newsStats` `raw=63`／`kept=52`／`mergedAway=11`／`crossSource=11`／`truncated=27`。Web BFF 与 DS `/hotspots/status` 逐键全等。观察器 16:10:21 启动、捕获真实 `running=true`、16:31:35 写 `conclusion` 后正常退出（9 行，无补启动）；`forbiddenTriggerCalled=false`。**CR10-29 未因其结清**：在途刷新 200 收尾、`anyCanceled=false`、`digestChangedDate=false`。

**12-01 17:21 第二层（正式 DS-only restart，任务书 §7.2 回执）**：17:21:29 只执行一次 `docker compose … restart data-service`（不 `up`、不重建、不动 Web）；DS `StartedAt=2026-12-01T09:21:30.399739249Z`、6 秒 healthy、`RestartCount=0`；Web `07:02:18.008199024Z` 未变。重启前后 `lastRefreshSource=disk`、`lastRefreshFromWebProgress=false`、`recoveredFromDisk=true`、`runId=daily-2026-12-01`、`weakTypes=['stock','fund','hk']`、`outcome=partial_failed`、`finishedAt=02:20:58`、`lastAttempt.at=02:02:45` 全等，**无新 attempt、未补跑**（`skippedReason=catchup`）；摘要仍 3,644 B／`78a4f025…`／mtime 02:38:55。旁证：sentinel 17:18:24 行 `StartedAt` 仍旧、17:23:26 行变新；redundant 17:22:14／17:24:15 均 `disk`。**15:01 宿主重启（非计划额外扰动）**另给出 `null → disk` 首次恢复：DS 15:02:17 启动、`recoveredFromDisk=true`、摘要未被改写、未补跑。

**12-03 08:30 盘前热点（独立只读观察器取证，CR10-29 跨日结清）**：基线 `2026-12-02`；08:30:10 捕获 `running=true`（`trigger=pre-market`、`attemptDate=2026-12-03`），在途刷新 `/api/hotspots?date=2026-12-02&limit=30` 返回 200、`canceled=false`；08:31:05 `completed`、`tookMs=65,372`、`topics=5`、`ingested=5`、`engine=llm`、`degraded=false`；SSE 自然 digest 1 条、`date=2026-12-03`、`rows=5`、`trigger=pre-market`，页面 `数据日期：2026-12-03`、`cards=17`。**`digestChangedDate=true` ⇒ 跨日判据成立，CR10-29 结清**；`anyCanceled=false` 为运气项，四次观察均未撞上，照记、不制造条件。同日 07:32:39 同步启动补跑因开机瞬间 DNS 未就绪，约 4 秒内 fund／stock／bond／crypto／hk 全类 `NameResolutionError`、`partial_failed`，旧数据保留、未人工补跑；备份未触发（距 12-02 14:58 约 17.7h＜26h 阈值）。

**重启后的三本账读法**：`runs`／`lastRun` 是进程内计数，重启归零不代表当天没跑（今天那轮在 `lastAttempt`／`lastRefresh`）；`retryLastResult`／`retryLastRefresh` 重启后为 `null`（内存态），补试证据以 02:44 读数与回执为准；东财／akshare 限流桶进程内计数重启归零，OPT-2 不跨重启比较 `granted`。逐项见 [12-01 报告 §6.2–6.3](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md)。

### 周末星期门明细

- **症状实测三次**：11-21（周六）11:43:32 落 4 条、11-22（周日）09:20:25 落 3 条、11-29（周日）15:13:59 起跑、15:15:38 收尾、`startup-catchup`、`engine=llm`、`ingested=5`。后果是周末为看页面重启一次会白跑一轮上游；不影响数据正确性。
- **修法**：新增 `_is_scheduled_weekday()`，`_reached_schedule_today()` 与 `_catch_up_decide()` 都过同一道星期门；周末早退写独立原因「weekend…仅 mon-fri」，不与「未到 08:30」混读。
- **验收**：`test_cr9_95_hotspot_marker.py` **24/24**（周日 15:00 零 pipeline／零 web；周一同一时刻照常补跑，反向锁住不是恒真桩）；全量离线门禁 `gate1-116-1129-1830.out` 六步全绿（DS 44 套 **1694/1694**），抬头 `dev 5d18d15 dirty=830`，属提交前读数。
- **自然验证（2026-12-05 周六，已取得 ⇒ 结清）**：22:30:04 系统日志 1074（`StartMenuExperienceHost.exe` 代表 `LEO-PC\admin` 发起重启，**主人手动，非制造**）；22:31:43 DS／Web 容器起来。`/hotspots/status` 现查 `catchUpSkipReason="weekend（Saturday）：hotspot 调度仅 mon-fri，启动补跑不代跑"`、`runs=0`、`lastRun=2026-12-04T16:31:01+08:00`、`lastResult.date=2026-12-04`、`legStaleness.verdict=fresh`（`ageDays=2`、`expectedBy=2026-12-04T08:30`）、`fromDisk=true`、`stateWriteFailed=false`；磁盘态 `/data/runtime/hotspot-state.json` 的 `lastAttemptDate` 仍为 `2026-12-04`、`lastAttemptTrigger=post-market`。⇒ 12-05 当日零热点 pipeline、零上游重买。**判据不靠 `runs=0`**（进程内计数重启必归零），靠三条跨重启成立的读数；若门失效会走「已过 08:30＋当日无 digest」真跑一轮并把 `lastAttemptDate` 写成 12-05。容器内 `/app/app/hotspot/scheduler.py:227` 命中该函数 ⇒ 正式镜像 `87f6e07eda57` 确含此修复。
- **易混读的一条**：同步侧 `/sync/status.skippedReason` 同刻为 `catchup: already attempted today（磁盘态 lastAttemptDate=2026-12-05，trigger=startup-catchup，outcome=partial_failed）`，那是 `sync_scheduler.py:1456` 的**另一条早退分支**，因 12-05 08:43 已跑过一轮；**同步调度本就是每天跑、没有星期门**，两者不得混读。另 `catchupDnsWaitS`／`catchupDnsReady` 现为 `null`，因早退发生在 DNS 等待之前，不代表 CR10-53 失效。
- **边界**：修复已在 `cr1052-1130-cand` 内并于 11-30 16:34 装载，`cr1051-1128-accept` 旧码已不在正式路径；旧候选 `cr1052-1128-cand`（`115e11e08cc1`）缺 `819f9ac`，未使用；11-29 只读核验在正式镜像 `41651e9cd259` 与上述旧候选内 `_is_scheduled_weekday` 均 0 命中，该候选构建于 11-28 13:33，早于本修复。

### CR10-45 副本取证摘要（2026-11-24）

> 完整事件档案见 [本机 dev 副本实例与首日取证](history/2026-11-24-本机dev副本实例与首日取证.md)。**本机未收到副本机原始回执**（状态 JSON、事件流、JSONL、备份、构建日志均被 gitignore，未随 Git 迁移）；以下读数为副本机记录，本机未独立复核，仅作机制诊断，不进入正式 E。

- **身份**：另一台机器上的独立 Compose 实例，空卷初始化（Product 0 → 43,240，迁移 12），镜像现建自 11-23 代码树；容器内已核 `_ak_request(ak.fund_name_em)`（L2-A）与 `web/scripts/verify-isolated.mjs`，证明不是 11-02 旧镜像。`BACKUP_HOST_DIR=./backups-local` 隔离旧备份。
- **02:00 自然首轮**：`trigger=daily`、`partial_failed`、`failedTypes=['crypto']`；fund 28,405 到货（19.3s）、stock 5,580（sina 降级）、bond 1,068、hk 4,596（HKEX 降级）、us 3,343（sina 完整）。crypto 失败为副本机自定义 `dns:` 顶掉 `host.docker.internal` 的仪器自伤，不是外部源态；修法补 `extra_hosts`。**同步那格未过，不能判 E。**
- **备份与恢复**：03:30 自然备份 `dev-20261124-033000.db` 36,638,720 B、`outcome=completed`；自动恢复到新卷 `invest-e-restore-1124`，`integrity ok`、Product 43,240、迁移 12、`passed=true`，SHA-256 `13dc17b8…105ae3`。
- **08:30 热点**：`pre-market` 自然触发、`completed`、topics 5／ingested 5、`degraded=false`、`engine=llm`，三源齐到；库内 5 行全属当日。
- **实时监听**：`realtime_watch.py` 09:32–13:39 跑满 239 轮／940 行，午休 91 分钟零请求由时刻边界证明；`10:43:52` 一轮 502 为 BFF 12s 预算主动断开，属预期形状。耗时读数受副本机 DNS／代理形态影响，不得与真环境互比。
- **空卷口径**：首轮 `existingCount=0`，70% 缩水闸不参与；本机读数不能用于证明缩水闸行为，真环境 11-23「bond 328 < 1,068×70% 被拒」那一形在副本机不可复现。
- **证据状态**：`formal-e-natural-watch-20261124-local.json`、`formal-e-natural-watch-20261124.out`、`realtime-watch-20261124.jsonl`、`backups-local/dev-20261124-033000.db`、构建日志本机均未找到；以上为副本机记录，本机未独立复核，不用于正式 E，也不为补证重买上游请求。
- **正式分账**：副本四项中三项通过、同步未过。正式 11-24 无 02:00 自然轮；15:33 为 `startup-catchup`、`partial_failed`（宿主 DNS 解析失败），15:09 备份与 15:11 热点均为启动补跑，均不构成自然 E。
- **测试补牙**：账本曾引用 `data-service/tests/test_cr10_44_breaker_cascade.py` 但该文件从未入库；已于 `5dc5dde` 补交（定向 17/17，正式 `limiter-state.json` 哈希未变），离线 DS 套数恢复 35。

## 自然观察与外部边界

这些条目不是当前代码回归，不进入逐轮阻塞清单；不得为追求全绿放宽闸门、删除豁免或制造故障。

**处置口径（2026-12-01 拍板：一律转被动观察）**：本节与「延期与非阻塞登记」里的观察项**都不是待办、不排期、不设截止、不占前向计划**；日常使用中撞上对应现象时随手记一条（时间、读数、判据位），没撞上就如实留"未出现"。它们**不构成项目未完成**，也不阻塞任何主线。**不得为消账制造失败、注入延迟、合成事件或重复购买上游请求**——这条纪律本身比结清这些项更重要。三档执行力度：

| 档 | 项 | 做法 |
|---|---|---|
| **顺手收**（当天有效，隔天失效） | W4 四态展示 | 读的是 `sync-state.json` 的**当日** attempt（`todayFailure`／`todayDegradedNote` 以 `attempt.date === today` 为准），故只在失败当天出字。出现失败类型的当天打开一次搜索页看四态文案即可，不专门等、不次日补看 |
| **顺手收**（不限日，等自然发生） | 周末启动补跑星期门 | 下个周末本来就要开电脑时正常启动一次 Docker，读 `catchUpSkipReason` 是否为 `weekend`、`runs` 是否零增量；不为它专门开机 |
| **纯被动** | CR10-6、CR10-8①、OPT-3、C1、C3、bond 仪器盲区、E-数据健康账 | 不安排任何动作；撞上即记，撞不上不记。CR10-6 的 `inconclusive` 不因时间流逝改判 |

| 项 | 保留口径与判据 |
|---|---|
| **OPT-3 `diverged/stale`** | `agree`、`noSecondSource` 已由主人亲眼验收。`diverged` 要两源真分歧，`stale` 要一次真刷新失败；自然出现才记录，否则继续标未验。 |
| **C1：③ 的 us 主源格** | 已归因为 yfinance 侧 429。出现即记录，不设截止、不排自动化、不重试。 |
| **C3：少于三位分析师的真研报** | 离线判别力已验，实机一眼仍留观察。不得用假研报或修改输入制造。 |
| **hk 覆盖面** | CR9-26 本体已闭，不是“hk 仍 0 行”。CR10-42 已验证并接入 HKEX 官方四类完整备源；新浪到货量与东财/HKEX 的覆盖差仍是诊断边界，不得把 2,806 行当作完整名单。 |
| **hk 自然轮历史事实（11-20～11-22）** | 11-20 东财夜间断连、10:24 曾恢复；**11-21 与 11-22 原始自然轮均 `RemoteDisconnected`**，新浪 2,806 相对正式 4,751 约 59%，缩水闸正确保留旧数据。CR10-42 的 HKEX 接管已在 11-22 白天隔离镜像实测，但不改写原始自然失败，也不证明下一次自然同步已通过。**后续：11-25 自然轮 hk 4,596 行由 HKEX 备源交付、已通过；11-28 自然轮 hk 4,754 行到货，行情刷新仍有 10 个空批次（`lastRefresh=partial_failed`）。** 本节其余读数保持 11-20～11-22 语境。 |
| **fund 自然批次失败** | 自然轮曾出现部分批次失败；11-15 正式 B 手动轮又出现 2 个空报价批次，但原始进度文件因 CR10-34 不可读。后续真实轮只读完成账本与成因位，不用手动补跑冒充自然验收，也不放宽闸门。 |
| **bond 仪器盲区（未立案）** | 11-03 曾见大量未更新但 `failedBatches=0`，说明“没更到 ≠ 更失败”。当时明确另案、不归 CR10-8；没有后续关闭记录，旧数字不是现值。 |
| **东财与外部源** | IP 限流、上游不可用属长期外部约束；已有多源降级、限速与熔断缓解，不列成当前代码回归。 |
| **无备源腿与同族熔断（CR10-44 承接）** | 11-23 证明 stock 传输层失败可把同族熔断打开，fund 因无等价备源在 4ms 内被本地拒绝；bond 备源覆盖不足由 70% 闸正确拒绝。该形状属外部源态与本地放大器的叠加，不写成纯代码回归；修复只做“无备源腿前置 + fund 名单改归 `akshare-obs`”，不放宽熔断阈值、不缩短冷却、不加重试、不放宽缩水闸。 |
| **热点 SSE 跨日期混合（CR10-41 已修）** | 已用 jsdom 反向复现跨日期混行、空行跨日保留旧卡片及同 id 跨日沿用旧内容；现按事件 `rows` 跨日整表替换、同日按 id 去重，正式 Web 已装载。**11-29 B2 正式真实 Chrome 已验 SSE 建立/离开即关/回首页无重复订阅**。合成事件/jsdom 不冒充 Chrome 或真实自然热点；自然 `digest` 跨日已于 12-03 08:30 结清（`digestChangedDate=true`、5 行），CR10-29 仅真实热点运行中自然取消／竞态仍开放。 |

## 延期与非阻塞登记

| 项 | 当前登记与触发条件 |
|---|---|
| **OPT-2 阈值与刀4（2026-11-30 已拍板：冻结）** | fusion 本体和 `newsStats` 已落地。**决定：阈值 `NEWS_DEDUPE_MIN_SIM=0.5`／`NEWS_DEDUPE_MIN_OVERLAP=0.8` 冻结，刀4 四路（缩短超时、失败跳过、重排顺序、微调桶参数）不启用。** 先做**零出网样本复盘**：读最近自然轮的 `newsStats`／`newsSamples`（`mergedPairs`／`nearMiss`）与东财桶 `granted/denied`，看有无“该合没合／不该合却合了”或“令牌被抢导致映射被迫走新浪”的实际症状。无症状则结案维持现状；有症状先加“调用来源标签”（零行为改动），再一次只选一条缓解，优先“拿不到令牌先跳过”，不优先“缩短超时”（会误杀真慢源）。不读码猜阈值、不为校准重烧上游。见 [三项边界决策](history/2026-11-30-三项决策-调度-OPT2-远程部署.md)。**12-01 18:30 零出网复盘（16:30 轮）已做，结案＝维持现状**：`mergedPairs` 11 对全为同事件、未见误合；`nearMiss` 2 对为边界漏合（恒指收盘 `overlap=0.773` 差 0.0273；阿联酋-布拉莫斯 `sim=0.345` 差 0.1552）；`boardPaths` `byName=1` ⇒ 令牌已拿到，8 个热点板块成分因东财腿 `other` 失败＋新浪未匹配而全空，**不是令牌争抢**；桶计数重启归零、durable 无分段，故不做限流归因。阈值与刀4 一字未动。逐项读数见 [12-01 报告 §6.4](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md)。 |
| **W1 正式代理（2026-12-01 决策结案）** | 正式实例继续不配 `HTTP_PROXY`／`HTTPS_PROXY`，保持 `NO_PROXY=127.0.0.1,localhost,::1`。隔离实网验证已于 11-29 通过（[报告](history/2026-11-29-W1显式代理隔离实网验证.md)）；**W1 正式自然证据不再作为欠账**，本次只结决策，不改 `.env`、不重建容器。未来若正式启用代理，另开窗口重取自然证据。 |
| **CR10-48 扩展（2026-12-01 决策结案）** | **不做 `r_` 全量试验**（4,596 只全量刷新／长期配额）。已装载的实时区现价修复保持；分时与日K 继续走延迟 `hk` 符号（端点不接 `r_`，已实测 200 空体），`r_` 长期配额与全量刷新可行性仍记为未验证，不再单独排期。 |
| **根 README p6 口径** | **A2 已闭**：根 `README.md` 已更正 `test_p6_mcp.py` 非离线口径；未运行该实网套件。 |
| **凌晨调度是否改期（11-27 复核；2026-11-30 已拍板：不改）** | **决定：维持同步 02:00、备份 03:30 每天跑，不改期、不加星期门；备份保持每天，不跟同步星期走。** 理由：验收本就是事后只读，不必为它改生产码；改时刻要改 compose 并重建容器，还要 cron、启动补跑星期门、`legStaleness`、W3 补试边界四处联动，收益只是换钟点。重开条件（任意一条）：明确要求周末完全不碰上游／搬迁 VPS 后调整时段／长期无法保证 02:00 前开机且希望换窗口；重开时按四处联动做，不单独改 cron。见 [三项边界决策](history/2026-11-30-三项决策-调度-OPT2-远程部署.md)。四条事实：① **凌晨只有同步 02:00 与备份 03:30 两条腿，且都每天跑**（`CronTrigger` 未传 `day_of_week`；热点 `mon-fri` 不含凌晨）；② `docker-compose.yml` 的 DS 环境段**未透传** `SYNC_HOUR`／`SYNC_MINUTE`／`BACKUP_HOUR`／`BACKUP_MINUTE`（容器内实测 `<unset>`）⇒ 改根 `.env` 不生效，要改时刻须改 compose 并重建容器；③ 没有「跳某一天」的开关——`SYNC_CATCHUP=off` 只关启动补跑、`SCHEDULERS_ENABLED=0` 是三类一起关；错过一天就如实记 `missed-today`／`stale-1d`，**不人工补跑**；备份因 26 小时门限＋每小时复查有自愈，**跳一天比同步安全**；④ 若要做「每周固定几天」，必须同批改 cron、启动补跑星期门、`legStaleness`（同步侧现未传 `weekdays_only`，会出假报警）与 W3 补试边界四处，不能只改 cron 字符串。**建议：验收本就是事后只读，不必为它改生产码；备份保持每天，不跟同步星期走。** 未改任何代码，等字。 |
| **周末启动补跑不看星期（11-27 发现；11-29 已修；11-30 装载；12-05 自然验证通过 ⇒ 结清）** | `_reached_schedule_today()` 此前只比钟点、不看 `weekday`，`_catch_up_decide()` 拿它当第一道门 ⇒ 周末起服务即真跑一整轮 pipeline（11-21／11-22／11-29 三次实测）。修法：新增 `_is_scheduled_weekday()`（`hotspot/scheduler.py:227`），两处过同一道星期门，周末早退写独立原因。**12-05（周六）22:30:04 主人从开始菜单重启（系统日志 1074，非为取证制造）；22:31:43 容器启动后 `/hotspots/status` 读得 `catchUpSkipReason="weekend（Saturday）：hotspot 调度仅 mon-fri，启动补跑不代跑"`，且 `lastRun`／`lastResult.date` 仍为 `2026-12-04T16:31:01`、磁盘态 `hotspot-state.json` 的 `lastAttemptDate` 仍为 `2026-12-04` ⇒ 当日零热点 pipeline、未重买上游。结清。** 判据不只靠 `runs=0`（进程内计数重启必归零），而靠三条跨重启成立的读数；若星期门失效，`_catch_up_decide()` 会走「已过 08:30 且当日无 digest」并真跑一轮，磁盘 `lastAttemptDate` 会被写成 12-05。**同步侧 `skippedReason` 是另一条分支**（`sync_scheduler.py:1456`「already attempted today」，因 12-05 08:43 已跑过），**不是星期门**——同步调度本就每天跑、无星期门，两者不得混读。明细见 §[周末星期门明细](#周末星期门明细) 与 [12-05 报告](history/2026-12-05-R21备份调用层落地与周末星期门自然验证.md)。 |
| **R21 异机／异地加密备份（2026-12-05；功能已交付，12-06 补传成功）** | **B2 + restic 已打通并实证可恢复**；调用层、七场景与 12-06 补传读数见 §[R21 备份明细](#r21-备份明细)。**12-06 11:25:32 首次开机补传成功**（`9f95f5c5…`，`dataAdded=78,922,969 B`，新数据非去重），远端现 4 份快照。**状态现值**：①restic 密码已于 12-06 由主人确认手动独立保存；②准点 04:30 与连续多日属运行观察，尚未取得自然证据、不占待办；③恢复按约束手动抽查，12-05 已实证一次，属既定边界。清理需 `deleteFiles`，**按 CONSTRAINTS §D 不自动 prune**，要清须单独授权并先跑取回验证。 |

### R21 备份明细

**12-05 首次实证**：仓库 `d1135bc0a0`（`us-east-005`）。源快照 `dev-20261205-084153.db` 78,909,440 B／SHA-256 `149BBB69…C65DB1`；上传 50s、压缩后 31.17 MiB；取回 7m44s（约 165 KB/s），取回文件 SHA-256 与源全等；恢复到一次性独立卷后 `integrity=ok`、16 表、`Product=45,906`、迁移 12、逐表行数全等；零扰动（正式库 `e3fc842e…`、两镜像 ID 与容器 `StartedAt` 全程不变）。

**调用层与七场景**：`scripts/backup-upload.ps1`（`6aa09b7`，354 行／SHA-256 `AED3760F…FF09`）已验证上传、去重 296 B、失败 state 拒传、`lastRun` 不匹配拒传、非法 `lastRun` exit 2、损坏快照拒传、DryRun。计划任务 `InvestManager-B2Upload` 每日 **04:30** 已注册，12-05 23:49:10 首次实跑 `LastTaskResult=0`；运行手册见 [backup-runbook.md](backup-runbook.md)，完整明细见 [12-05 报告](history/2026-12-05-R21备份调用层落地与周末星期门自然验证.md)。

**12-06 首次自然补传**：宿主 11:17:49 开机（04:30 未开机，任务靠 `StartWhenAvailable` 补跑）；DS 11:18:56 启动补跑生成 `dev-20261206-111846.db`（78,909,440 B／SHA-256 `035C6D66…3E9DED`，`integrity=ok`、`Product=45,924`、迁移 12）；任务 11:25:32 触发、11:29:56 完成上传，远端新增 snapshot `9f95f5c5…`，`dataAdded=78,922,969 B`（新数据，非去重跳过），台账 `uploadedAt=2026-12-06T11:29:56+08:00`。远端现 4 份快照（12-05 三份同内容＋12-06 一份）。

**状态现值**：①**restic 密码已独立保存**：12-06 主人确认已手动存好（未读取/输出密码内容；份数与载体未登记）⇒ 按 R21 判据「独立位置保管」结清；运行手册仍建议在密码管理器＋纸质件／离线介质各留一份。②**计划任务已证能识别新快照并完成真实上传**；准点 04:30 与连续多日属**运行观察**，尚未取得自然证据、不占待办（12-06 04:30 机器未开机，属 `StartWhenAvailable` 补跑，不能当作准点轮）。③**恢复按约束不自动演练、只做手动抽查**，12-05 首次隔离恢复已通过（取回 31 MiB 需 7m44s）⇒ **属既定运行边界，不是未交付项**。

**远端保留**：4 份快照（12-05 三份同内容＋12-06 新数据），清理需 `deleteFiles`；**按 CONSTRAINTS §D 不自动 prune**，要清须单独授权并先跑取回验证。

## 对外开放前置

**完整用户鉴权与高成本接口限流仍是对外开放前置，不自动并入本轮。**

**部署形态（2026-11-30 拍板：只给自己用）**：不做应用层账号体系；先 **A. 家里机器＋Tailscale**（备选 Cloudflare Tunnel），出现“家里经常断电／重启、经常出差需要稳定 7×24、不想依赖 Windows 登录会话与 Docker Desktop、想给家人小范围使用”任意一条后，再转 **B. VPS＋同一套 Compose**。**Vercel 不适配当前架构**（SQLite 与本地文件无落点、长任务超时、无常驻调度器、DS 镜像 730MB 不能自定义镜像、SSE 与国内源出网受限），最多保留未来托管 Next 前端的可能。决策、A/B 清单与打包项见 [三项边界决策](history/2026-11-30-三项决策-调度-OPT2-远程部署.md)。**12-01 追加拍板：远程 A 暂不做**——用户可能无法保证电源不断，后面再说；A 的准备工作不排期，B 的触发条件不变。

- 只给自己用、经 Tailscale／Cloudflare Access 访问时，**访问层认证代替应用账号体系**；服务继续只绑回环，不开公网端口。
- 完整身份鉴权与高成本接口（研报、LLM、全量刷新、触发同步）限流的启动条件收窄为：**公网反代、上云或多人使用**；届时优先 Caddy TLS＋OIDC/basic auth，不自己写用户系统。
- `WRITE_TOKEN` 未设时本机放行；浏览器按钮路径刻意不挂 write token。
- origin 守卫只挡浏览器跨站借用，挡不住 curl 或本机脚本。
- G7 最小 token 链与 CR10-32 的 Compose 离线闭账，不等于完整鉴权或高成本接口限流已完成。

## 已闭事项索引

以下只保留结论与证据；历史过程可由 Git 恢复，不在活区复述更正链。

| 范围 | 已闭结论 | 证据 |
|---|---|---|
| P0–P7 与早期运维 | 主功能完成；转债、FTS、镜像、crypto 配置、restore、自选清单等旧阻塞已闭。历史库内数字不是现值。 | [CONSTRAINTS](CONSTRAINTS.md)、[进度日志](history/2026-10-08-progress-进度日志归档.md) |
| CR9 与 C31/G7 | CR9 账面收口；CR9-3、CR9-26、CR9-41、C31 容器降权和 G7 最小 token 链均已闭。hk 覆盖面与完整鉴权另列开放边界。 | [CODE-REVIEW](CODE-REVIEW.md)、[CONSTRAINTS](CONSTRAINTS.md) |
| OPT-1 / OPT-4 | 均已落地。 | [OPT-1 实施报告](history/2026-09-22-opt1-路线C-技能路由改造.md) |
| OPT-2 / OPT-3 | OPT-2 三刀及 OPT-3 两批已落地；阈值和两个自然 verdict 按上节保留。 | 当前工作区与 Git 历史 |
| CR10-1～5 | 主数据新鲜度、既有预算/文案/备份/港股等到货与消费侧事项已闭；hk 覆盖面另留观察。 | 当前工作区与 Git 历史 |
| CR10-7、9～16 | 写链 token、origin 守卫、覆盖面尺、重复码仪器、A 股超时、crypto 去重、`/products` 探测预算均已闭。CR10-17 的 P5 空表受控档已闭，真实研报与真实 LLM 已由 round4 验收。 | [C35/C36](CONSTRAINTS.md)、[#95 去重定档](history/2026-11-12-95去重定档与数据补刷.md) |
| CR10-18～22 | 空壳备份检测、美股配置恢复、三枚写入口守卫、美股全量和备份失败残留均已闭。CR10-21 完成 crypto 真去重。 | [空壳备份明细](history/2026-11-14-cr10-18空壳备份历史明细.md)、[美股乙轮](history/2026-11-12-cr10-20-r20-美股乙轮明细.md)、[CR10-22 明细](history/2026-11-12-cr10-22-备份失败残留修复.md)、[11-13 自然轮](history/2026-11-13-0200自然轮读数.md) |
| CR10-23～26 | 部分失败不再推进完成账本；restore 校验核心 schema 并统一回滚；研报容量满不再伪装 running；空报价保留最后有效价并进入陈旧语义。 | [阶段1定向修复明细](history/2026-11-12-cr10-23-30-阶段1定向修复明细.md)、[原始执行方案](history/2026-11-12-全项目深查与分类执行方案.md) |
| CR10-27～28 | 日 K 尾部复查和受限更新已闭；腾讯原始异常已归一为 `ProviderError`，不宽抓 `Exception`。 | [CR10-27](history/2026-11-13-cr10-27-尾部复查实现.md)、[CR10-28](history/2026-11-13-cr10-28-腾讯异常归一.md) |
| CR10-30 | 新鲜 state + 零快照的 missing-snapshot 检测已闭；测试与真实 backups 隔离。 | [隔离修复验收](history/2026-11-14-cr10-29-32-隔离修复验收.md) |
| 11-12 partial 对账 | 外部源态 + 计划外关机造成的 partial 已由 11-13 自然轮回答，不再列当前阻塞；fund 跑完，us 已取全干净读数到手。hk 情况另留观察。 | [自然轮对账](history/2026-11-12-自然轮对账与收尾验收.md)、[11-13 自然轮](history/2026-11-13-0200自然轮读数.md) |
| CR10-3 注释面 | 三枚错误注释已于 10-22 随 `30d4e44` 换准：`main.py` 改引 `emit_ingest` 与 `headers["x-ingest-token"]`，`tencent_provider.py` 改引「交叉验证：quote.price == 当日 kline.close（同交易日）」，`akshare_provider.py` 那枚改为看门狗预算口径，后随 11-12 的 950 页硬上限更新为现值。同轮闸2 已用 `window_contract.py --live --write` 重采十条端点（含 `/products`），此后 CR10-42 于 11-22 再采为现值；无需为结案再改生产码或重采。 | [追加99归档](history/2026-10-22-code-review-追加99归档.md)、[已闭追加节归档](history/2026-11-03-code-review-已闭追加节归档-1103.md)、当前源码 |
| runtime 仪器迁移 | 10-22 已定档：4 枚只读仪器迁入 `test-script/`（`p79-probe4.py`、`_live_stamp.fixed.py`、`uslist50-1018.py`、`run-offline-ds-1018.py`），3 枚起停进程／改系统状态的工具不入册；运行态状态文件与一次性回执继续留在 gitignored `runtime/`。当前活跃 docs 无新增待入册的只读仪器。 | [test-script/README.md](../test-script/README.md)、[10-22 明细归档](history/2026-10-22-fix-ledger-当日轮明细1022上半场归档.md) |

## 验证门槛（权威现值）

> 其他文件只引用本节，不复述验收计数。旧套件数、断言数和本地回执是写下时的历史读数，不是永久目标。
> 本地 `*.out` / `*.log` 多数被 gitignore，新克隆没有；文件名不是跨机凭证，关键结论须落正文或长期价值报告。

### 通用证据规则

- 每套独立核对 `exit=0`；wrapper 的“断言 N/N”是实跑数，是否通过看 exit code。
- 失败先区分外部源态、仪器错误和代码回归；不得为凑绿重复购买上游或 LLM 额度。
- 测试失败最多重试 3 次（[PLAN.md](PLAN.md) R9）。
- 开发期间不在 dev server 运行时执行 `npm run build`。
- 修失败负缓存、限流计数、熔断计数、复查窗口等必须附 C34 反向验证；触及取数/限流的批次须跑相应闸2/闸4，并保留能精确翻红的负向样本。

### 闸1：离线门禁

```bash
node scripts/gate.mjs --offline
```

覆盖 `npx tsc --noEmit`、`npx vitest run`、DS 离线逐套、docs 闸与 selftest。通过条件：tsc 无错误、Vitest 无失败、DS 离线逐套通过、docs `NEW=0 / KNOWN=0/0`、断链 0、selftest PASS。

断链扫描的范围是 `docs/*.md` **加** `docs/history/README.md`（索引件自己也是活跃导航）；`docs/history/` 下按日期命名的历史快照正文**不扫**——那里的相对链接是当年语境的产物，重写等于篡改历史。11-28 之前索引件自身不在扫描集合内，9 条指向缺失档案的链接因此无人发现，`--selftest` 已补反向样本锁住这条覆盖。

DS 套件必须按真实文件名逐套运行：

```bash
PYTHONPATH=. .venv/Scripts/python tests/test_<真实文件名>.py
```

禁止 `tests/test_*.py` 通配，避免卷入实网套件。p0/p1/p6 属付费或实网名单，由离线闸摘出；p6 不得再被当成离线套件。

### 闸2：跨服务契约

碰 `DS_RESPONSE_FILES` 任一文件，动工前必须二选一：

1. 同轮执行 `test-script/window_contract.py --live --write` 重采；
2. 登记 `KNOWN_STALE_SNAPSHOTS`。

不选会红，dirty 改动同样视为“现在”。重采后必须移除已被新证据覆盖的 `KNOWN_STALE`。

`/products` 属 `EXPENSIVE`，默认计划排除，只有显式 `--only /products` 才执行；单条探测预算为 600s，不得退回旧 180s。**CR10-42 已在独立副本完成 10/10 契约重采并通过**，快照日期为 11-22；该结果只证明所采键面未回退，不证明字段类型、值语义、所有数组行或 us/hk 集合等价，也不替代正式装载与自然验收。

### 闸3：DS 实网 p0 / p1

- 需 uvicorn 在跑且外部源可用；p0/p1 逐套核对 exit。
- 主源态、备源态均由回执字面事后判定；重启 DS 不是主源态保证，两档都可能是合法验收形态。
- 输出重定向到文件并单独记录 exit；不得经管道后用 `$?` 充当套件 exit。
- us 主源格按自然观察处理，不为补格自动重试。

### 闸4：完整七套集成

```bash
node web/scripts/verify-all.mjs
```

完整通过须同时满足：

- 七套逐套 `exit=0`；
- 末行 `ALL DONE`；
- 断言缺口 0；
- 无“套件非零退出”或 `GATE FAILED`；
- `PLANNED` 可登记多个合法形态，实跑不在任一档才计缺口。

运行边界：

- 跑集成期间不得编辑 `web/**`，包括 `web/scripts/`；见瞬态 500 先复探 3 次。
- p3 会真跑 pipeline 并写库；p4/p5/p6 均可能涉及真实 LLM，排窗口和授权时必须计入。
- `verify-all` 默认回落 `localhost:3000/8000`，但允许显式注入 `TEST_BASE/WEB_URL/TEST_DATA`；执行前必须逐一核对目标。套件会写库且部分直接经 Prisma 写 `DATABASE_URL`，**不能直接对开发实例或日常正式卷运行**；Docker 副本接线按新方案 D4 执行。CR10-31 的现有启动器只跑 P0/P5 冷启动档，不冒充完整七套入口。
- 11-15 18:19～18:41 的旧副本轮为 `GATE FAILED`；20:15～20:22 的修复后新副本实网轮为 `ALL DONE`（P3 36 条版）；20:31～20:33 当前主机版 P3 定向实网复验为 37/37、exit=0，覆盖缺口已闭环。22:18～22:35 最终测试镜像又跑两轮：round2 P2 上游 60s 超时、round3 P4/P6 上游失败，均 exit=1；三轮原始回执分账保存在 `round1-preserve/`、`round2-preserve/`、`round3-preserve/`，不得混用。不得用 P0 冷启动、fixture 或 P5 冷启动 11/11 补齐；七个测试脚本已随修复镜像分发。

### 闸5：改后探针与装载

- dev uvicorn 不加 `--reload`。
- 凡以“实测”为证据的改动，必须有改后探针，证明新行为已在当前运行进程生效。
- 重启后确认监听 PID 已变化，且新日志无 `10048`；旧进程仍健康不能证明新码装载。
- 旧“现值”绑定旧进程；进程消失后装载结论失效，必须重读。
- 改 route 后第一次请求可能由旧 handler 或首编译承担；首请求不算改后探针，必须复探。
- 期待自然调度证据前先确认进程在场。任务有 `misfire_grace_time=1800`：短睡可迟到补跑，超过后可能丢腿，不能沿用“绝不补跑”的旧口径。

## 本轮完成定义

**建设完成**：P0–P7 主功能与既定集成仍按 [新方案 A～E 及完成定义](history/2026-11-15-全新空卷初始化与分级验收方案.md) 与 round4 七套等各自判据读；后续修复轮不得倒推主功能未完成。

**当前 CR10 修复轮闭环**须同时满足：

- CR10-52 按任务书在目标日 `D-1` 安全窗口装载，且装载硬判据十条通过；**11-30 16:34 已装载**
- 自然轮 `collecting → completed` 收尾：**11-30 已满足**（02:26，`finalizedFrom=collecting`；`lastRefresh` 仍 `partial_failed`、weakTypes `fund/hk` 如实保留）；
- CR10-52 的真实重启恢复单独取证：`lastRefreshSource=disk`、`recoveredFromDisk=true`、`runId` 与缺口均与重启前一致；**12-01 17:21 已满足**（第一层 02:44 落盘全等亦已取齐）
- W2／W3／W4 的对应失败分支获自然证据，或明确记为“本轮未出现、继续等”；
- CR10-29 的自然 SSE `digest` 跨日事件已于 12-03 08:30 取得（`digestChangedDate=true`、5 行）⇒ 结清；真实热点运行中自然取消／竞态仍按独立窗口等自然发生（B2 的正式实例真实 Chrome 部分已于 11-29 通过，见 [验收](history/2026-11-29-B2正式环境真实浏览器验收.md)）；
- W1 若启用正式代理，另取正式自然证据；未启用则保持“隔离已验证、正式未配”。

确定性修复可先交付；上述未全过时，不得写“CR10 修复轮已闭环”或“全部经自然轮验证”。开放的自然观察和对外开放前置继续保持真实状态。
