# 修复账本（FIX-LEDGER）

> **职责**：逐项状态、验收欠账和有效判据的唯一来源。发现原文见 [CODE-REVIEW.md](CODE-REVIEW.md)；长期价值事件报告见 [history/](history/)。
> 普通旧状态由 Git 保存，不再逐轮机械归档。历史读数必须带原日期，不得冒充本轮实测。

## 当前状态

| 项 | 当前结论 |
|---|---|
| 轮次 | **CR10**；CR10-52/53 已结清；**CR10-54/55/56 已闭**。**R22/R23 已装载并真实验证**（`r22r23-1211-cand`，迁移 14）。**12-17 优化项已装载**；**12-26 启动新鲜度补跑（方案 A）已装载**：正式 DS＝`catchup-1226-cand`、Web＝`hotspot-1219-cand`，迁移 **15**；第一回退 DS＝`opt-1217-cand`、Web＝`ui-1219-cand`。12-26 实测周六启动触发、重启冷却跳过（§2026-12-26）。详见 §12-12、[12-17](history/2026-12-17-优化项装载记录.md)、[12-19 UI](history/2026-12-19-简讯与热点进度UI装载记录.md)、[12-19 热点列表](history/2026-12-19-热点列表按时间最新装载记录.md)、[12-26](history/2026-12-26-启动补跑新鲜度装载记录.md)。 |
| 已有证据 | round4 七套 ALL DONE、真实 LLM 与完整研报已通过、正式库冒烟 8/8、网络加固 11-24；11-25／11-30 自然窗口各四项全过；12-06 四包装载、12-08 W4 自然命中、12-09 CR10-56 装载复探、12-11 R22／R23 实施装载与真实链路验证、12-12 五批计划装载与验收尾款三笔、12-13／12-14 无人值守与自然轮（R21 连续两日、D2、B1 第 4 条、A2、A3、A1）、12-17／12-19 后续装载、12-26 启动补跑装载实测、12-27～12-28 自动运行均已记账。逐项读数与边界见 §[已有证据明细](#已有证据明细) 与 [执行清单 §9.7](history/2026-12-12-装载后验收尾款与执行清单.md#97-唤醒回执)。 |
| 执行依据 | A–D 以 [全新空卷初始化与分级验收方案](history/2026-11-15-全新空卷初始化与分级验收方案.md) 为准；**E 的验收口径自 2026-11-24 起由 [CR10-46 双轨验收方案](history/2026-11-24-CR10-46-双轨验收与带缺口推进方案.md) 承接**（E 拆内部/外部双轨、带缺口推进、时间盒），11-15 原文保留不删。操作前先读全局护栏，每步独立留证。 |
| 当前动作 | **2026-12-28 19:35 +08 复核**：代码基线 `e8a0ac4`（origin/dev），工作区干净；DS＝`catchup-1226-cand`、Web＝`hotspot-1219-cand`，均 healthy／RestartCount=0，迁移 15。当日股票、债券产品列表同步失败并已 `exhausted`（旧数据保留）；港股列表降级源 `hkex-securities-list`（4,608 只）；行情刷新 completed。03:30 备份 `ok=true/completed`，04:30 上传成功（snapshot `592bc2dc…`，远端 21 份）；17:29:36 `startup-catchup` 完成。现查 `Product=46,372`、`HotspotDigest=273`、`NewsItem=682`；`ChatMessage=120`、`summaryJson` 非空 0、`ThemeSnapshot`／`Scenario` 0（容器内 Prisma 计数）。见 §[已有证据明细](#已有证据明细)。 |
| 目标形态 | 个人本机使用；本机 Docker Compose 为最终日常运行形态，仅回环访问，不对公网开放。开发与 Docker 不得同时写同一数据库。空库初始化后在单独授权的白天窗口做首次全量同步/行情刷新，不必等 02:00；完整七套写独立验收副本，不直接写日常正式卷。 |
| 验收欠账 | **E-调度已闭**（11-25、11-30 两次全过）。**E-数据按 CR10-46 转来源健康账**，历史缺口逐类登记，不阻塞流程。**CR10-29 跨日子项已于 12-03 08:30 结清；自然取消／竞态未取得，转被动观察**。W2／W3 已由 12-01 自然轮命中；**W4 已由 12-07／12-08 自然命中**，并暴露 CR10-55 单类页误报（代码已修、已于 12-08 装载复探通过）。**四包生产自然分支另账**，见下。 |
| 交付边界 | CR10-40～53 与 W1～W5 的既有装载记录不改写；失败分支未获自然证据的项继续保持真实状态。12-06 四包已装载，但真实研报路径与 WP1～WP3 生产分支未验；WP4 真实 Chrome 已取得会话列表、A→B、删除当前会话与空态。CR10-54 两组真实浏览器复现、CR10-55 与 CR10-56 装载复探均不冒充四包自然轮；CR10-56 冷却／partial amber 未取得自然窗口，仅单测与契约覆盖。12-08 已清理旧 verify／accept 栈、旧容器、测试卷与恢复卷。**R22／R23 的真实链路验证是一次手动触发，不替代 08:30／16:30 定时窗口的自然证据；R23 阶段 C（7／30 天趋势与情景）仍需真实历史，`ThemeSnapshot`／`Scenario` 只建表不产出。** |

自然观察项不阻塞确定性修复交付，但不得因此写成已经观察通过。round4 的完整七套、真实 LLM 与真实研报证据只覆盖其验收范围，不能替代后续真实容器、正式装载和自然调度证据；fixture、合成回调或人工补跑也不得冒充相应自然结果。

### 已有证据明细

- **早期基线**：round4 七套 ALL DONE（18/18、25/25、65/65、37/37、23/23、26/26、18/18），真实 LLM 与 A 股／美股完整研报已通过；11-25 四项与 11-30 四项自然窗口全过（[11-25](history/2026-11-25-自然窗口全过与E-调度闭环.md)、[11-30](history/2026-11-30-自然窗口与CR10-51收尾验收.md)）；12-01 CR10-52 两层验证与 CR10-44 十枚契约重采销账（[12-01](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md)、[重采](history/2026-12-01-CR10-44十枚契约重采.md)）；12-05 CR10-53、周末星期门与 R21 首次恢复实证（[12-05](history/2026-12-05-CR10-53启动补跑DNS竞态验证.md)、[R21](history/2026-12-05-R21备份调用层落地与周末星期门自然验证.md)）。
- **12-12 五批装载后快照**：正式 DS／Web `r23r24-1212-cand`，迁移 **15**、完整性 `ok`、冒烟 **8/8**；当日读数为 `Product=45,962`、`NewsItem=52`、`ChatMessage=99`、`HotspotDigest=173`、`CollectionRun=0`、`NewsBriefRun=2`（12-06 装载后曾为迁移 12／`Product=45,924`／`HotspotDigest=123`；12-13 后见下）。
- **12-13 无人值守（首格）**：R21 修复后首个自然复跑通过（准点 04:30:01、`LastTaskResult=0`、日志 `python 采用 …venv（sqlite 3.49.1）`、整链 `EXIT 0`、远端该 tag **11** 份、`sha256` 独立复算一致）；**D2 消解**（03:30 自然 `daily`、`trigger=daily`、`ok=true`、`judge_backup_fresh` 判 `problems=[]`）。同窗 12-13 02:00 同步 `partial_failed`（`stock` 整源不可用＋新浪降级超时、补试 `exhausted`），按来源健康账入账、旧数据保留。逐项读数见 [执行清单 §9.7](history/2026-12-12-装载后验收尾款与执行清单.md#97-唤醒回执)。
- **12-14 04:40 无人值守（第二格）**：R21 连续第二日自然通过（准点 04:30:01、`LastTaskResult=0`、`…venv（sqlite 3.49.1）`、`EXIT 0`、远端该 tag **12** 份、`sha256` 一致）；**D2 继续 `daily/ok`**。原检查点写死的 `Product=45,962` 与实测 **46,002** 不符，已查明为 fund 30,759→30,799（+41/-1，`004076` 下榜）、其余五类未变；按每 type 全量替换语义接受 **46,002 为新基线**，45,962 只是 12-13 快照值（明细 `.tmp/fund-diff-1214.json`）。同日 02:00 同步 `partial_failed` 属来源健康账。
- **12-14 08:30 盘前自然轮**：B1 第 4 条（真实 `news-event`，22/22 PASS：停留第 2 页不刷回、出现「有新资讯，回到最新」、点击回第 1 页）、A2（`NewsBriefRun` 新行 `llmCalls=1`、`inputTokens=4294`、`outputTokens=5098`）、A3（`CollectionRun=1`、`startedAtSource="payload"`、`/api/news/feed` 的 `collection` 非 `null`）三项全过；`trigger=pre-market`、`newsEvents=55`、`ingested=5`、`finishedAt=2026-12-14T08:31:16`。读数见 [执行清单 §9.7](history/2026-12-12-装载后验收尾款与执行清单.md#97-唤醒回执)。
- **12-14 16:30 盘后自然轮**：A1 通过（`retention.ok=true`、`cutoff=2026-09-15T08:31:32.813Z`、`trigger=post-market`、四类计数 0）⇒ 尾款 **8/9，只剩 A4**；同轮 `CollectionRun=2`、`NewsItem=128`、`ChatMessage=99`／`summaryJson` 非空 0（A4 未出现）、`Product=46,002` 未变。16:30 `NewsBriefRun` 第 4 行 `llmCalls=0`、4 条 digest 全 `degraded`，另记不归因；A2 判据仍由北京 08:30 盘前行（`news-brief:2026-12-14T00:30:00.000Z`）满足。扰动：11:19:59 主机重启、14:41 容器整组重启（原因未取得），16:30 轮仍准点完成。读数见 [执行清单 §9.7](history/2026-12-12-装载后验收尾款与执行清单.md#97-唤醒回执)。

- **12-17／12-19／12-26 后续装载**：12-17 优化项随 `opt-1217-cand`、12-19 简讯卡片／热点进度与跨日热点列表随 `ui-1219-cand`→`hotspot-1219-cand`、12-26 启动补跑新鲜度随 `catchup-1226-cand` 装载并实测；逐项读数与回退点见上文各装载节及 [history 索引](history/README.md)。
- **12-27～12-28 自动运行（行情与产品列表）**：12-27／12-28 02:00 行情刷新为 `completed`（12-28：stock 5,924/5,931、fund 26,362/31,168 `failedBatches=2`、bond 307/1,072 `failedBatches=1` 降级 `sina-bond`、crypto 248/249、hk 4,608/4,608；us 3,262/3,344 单独发布）；**产品列表同步** `stock`／`bond` 在 12-28 为 `failed`，`/api/search` stale 附注「自动补试仍未成功（stock、bond），今日不再自动重试」，旧数据保留；港股列表 `degraded` 源 `hkex-securities-list`（4,608 只）。
- **12-28 备份、启动补跑与现查**：03:30 `daily` 备份 `ok=true/completed`、保留 7 份；04:30 上传成功（snapshot `592bc2dc0877…`、`dataAdded=85,150,256 B`，04:32:15 远端复核通过共 21 份该 tag、`EXIT 0`）。17:28:13 尝试→17:29:36 `startup-catchup` 完成（`ingested=5`）；现查 `/api/hotspots` 当日 15 条（三轮各 5）、`/api/news/latest` `total=682`、`/api/news/feed` `collection.totalInserted=37`；容器内 Prisma：`Product=46,372`、`HotspotDigest=273`、`NewsItem=682`。
- **12-28 摘要与数据库现查**：同轮 `news-brief` 5 条摘要全 `degraded=true`、`llmCalls=0`（「LLM 未配置或返回空」）——与 12-14 16:30 同型，另记不归因；容器内 Prisma 计数 `ChatMessage=120`、`summaryJson` 非空 0、`ThemeSnapshot`／`Scenario` 0。

### 2026-12-26 启动补跑按新鲜度检查（方案 A）

- **决策与范围**：主人拍板「方案 A」。`data-service/app/hotspot/scheduler.py` 启动补跑改为读 Web 最新 digest 的 `createdAt`（`GET /api/hotspots?limit=1`）与磁盘 `lastAttemptAt`：任一距今 < `STARTUP_FRESH_WINDOW_S=3600` 秒即跳过，两者都缺失或超时才 `run_now(trigger="startup-catchup")`。删去启动判断里的周末门、08:30 门与 `lastAttemptDate==今天` 门 ⇒ 数据陈旧时周末／盘前也补跑；cron 仍为工作日 08:30／16:30。`lastAttemptAt` 由 `_mark_attempt` 在跑 pipeline 前落盘，失败／0 产出尝试同样计入 60 分钟冷却。
- **失败边界与不改项**：Web 不可达／非 2xx／响应形状异常／`createdAt` 缺失或解析失败均跳过并写 `catchUpSkipReason`，`catchUpResolved` 仍置今天（C1/CR9-4 不变），不自动重试。不新增表、字段、端点、开关；`SCHEDULERS_ENABLED=0` 仍不启动任何调度／启动补跑；状态位落盘字段与 `legStaleness` 契约不变。
- **验证（守护测试）**：`test_cr9_95_hotspot_marker.py` 扩为 44 枚（冷却与新鲜窗口边界 59m59s vs 60m、失败与零产出计入冷却、Z→UTC 换算、周末／07:00 陈旧触发与周末新鲜跳过、Web 异常／非 2xx／形状异常／时间解析失败、冷却与失败仍置 `catchUpResolved`、损坏状态与写盘失败隔离）；实现前反向验证旧代码对新断言大面积翻红。
- **回归与门禁**：`test_w1_http_egress`、`test_scheduler_disable`、`test_c1_catchup_yield`、`test_leg_staleness`、`test_news_brief`、`test_cr6_pipeline`、`test_cr10_53_catchup_dns`、`test_cr10_50_loopback_defaults`、`test_opt2_news_fusion` 均 exit=0。全量离线门禁全绿：tsc 0、Vitest 1158/1158、DS 48 套 1885/1885、docs NEW=0／selftest PASS／断链 0（回执 `gate1-235-1226-1919.out`）。**当时未装载、未 push**；当日晚间装载实测见下。
- **装载（2026-12-26 19:37–19:57）**：仅重建 DS 为 `invest-manager-data-service:catchup-1226-cand`（`e80c977c1348`，730,364,074 B；镜像内 `scheduler.py` SHA-256 与宿主一致，含新符号）；Web 复用 `hotspot-1219-cand`（`d9b5ba44759a`）未重建，`.env` 的 `DS_IMAGE` 已同步。首次默认 daocloud 基础镜像拉取 EOF 后改本地 `python:3.12-slim` 构建成功。
- **前置与安全点**：正式容器已停 2 天，preflight 的 STOP 是停容器读数、不作前置门禁；以真实卷只读基线（`integrity=ok`、`Product=46,164`、`HotspotDigest=243`、迁移 15、最新 digest 停在 12-23）、`deploy_guard switch --dry-run` 通过及备份 `backups/dev-20261223-172650.db`（`integrity=ok`、15 迁移、SHA-256 `ae7f02aa2b3a…`）作安全点放行；未 `down`、不动卷与 `backups/`、不删旧镜像。
- **启动实测**：周六 19:37:05 启动 DS 后真实触发 `startup-catchup`，19:38:21 完成（`ingested=5`、`engine=llm`、`degraded=false`、`error=null`、55,288 ms）；`HotspotDigest` 243→248，最新 `createdAt=2026-12-26T19:38:06.249+08:00`；Web `/` SSR 显示「最新 2026-12-26 19:38」，`/api/hotspots?limit=30` 30 条、`/`、`/news` 均 200，SSE `hello` 可读。
- **二次重启与同步/备份**：19:56:58 重启 DS 后 `runs=0`、`lastRun` 与 `lastAttemptAt` 未变（`lastAttemptFromDisk=true`），`catchUpSkipReason` 命中 60 分钟冷却（`age=1194s`），`HotspotDigest` 保持 248、无重复抓取；同步启动补跑 `partial_failed`（stock/bond 来源缺血、旧数据保留，美股 929/929 完成并发布 `20261226-193713-2438ee`），`Product` 最终 46,297、迁移 15；启动备份 `backups/dev-20261226-193705.db` 完成（`ok=true`、`startup`，与 12-23 备份同 SHA-256）。
- **收尾**：冒烟 **8/8**；DS/Web 均 `healthy`、`RestartCount=0`；第一回退 DS＝`opt-1217-cand`（`1a55ef6530ac`）、Web＝`ui-1219-cand`。详见 [装载记录](history/2026-12-26-启动补跑新鲜度装载记录.md)。**部署文档已随 12-26 装载记录入库并推送至 `origin/dev`（现 `e8a0ac4`）。**

### 2026-12-19 热点列表改按时间取最近 N 条（跨日）

- **范围与落点**：`web/lib/hotspots.ts::listDigests` 无 `date` 时不再先取最新日期再按日过滤，改为 `orderBy [{createdAt:"desc"},{id:"desc"}]` + `take: limit`，返回跨日最近 N 条；`date` 返回值＝最新一行的日期（无数据 null，响应结构不变）；显式 `date=YYYY-MM-DD` 仍按日过滤。`web/app/HotspotFeed.tsx` 刷新改为 `GET /api/hotspots?limit=30`（不带 `date`）；页头「数据日期：…」改为「最新 YYYY-MM-DD HH:mm」（北京时间，取当前列表最新一条的 `createdAt`）。`web/lib/tools.ts::toolGetHotspots` 跟着取最近 5 条，summary 改为「最近 N 条热点（最新 YYYY-MM-DD HH:mm）」。SSE `digest` 的 CR10-41 日期隔离（同日去重增量、跨日事件 `rows` 整表替换）不变。
- **验证**：新增 `web/lib/hotspots-list.test.ts` 4 枚（无 date 时间序无日过滤/返最新行日期、空库、显式 date 仍过滤、limit 夹取）、`web/lib/tools-hotspots.test.ts` 2 枚；`web/app/HotspotFeed.test.tsx` 更新「最新」断言与刷新 URL 断言。反向验证：临时把无 date 查询改回按固定日期过滤 → `hotspots-list` 精确 1 红；临时把刷新改回带 `date=` → HotspotFeed 精确 1 红；还原后定向 64/64。tsc 0；离线门禁全绿（Vitest 1158/1158、DS 48 套 1865/1865、docs baseline/selftest/断链全绿，回执 `gate1-233-1219-1628.out`）。
- **装载**：2026-12-19 16:38 仅重建 Web 为 `invest-manager-web:hotspot-1219-cand`（`d9b5ba44759a`），DS 仍 `opt-1217-cand` 未动、迁移保持 15；`.env` 的 `WEB_IMAGE` 已同步。`deploy_guard compare --date 2026-12-20 --expect-web-rebuilt --expect-image-id sha256:1a55ef…` 判定通过；冒烟 **8/8**（首次 kline 步超时，重跑通过）；`/` SSR 页头实测「最新 2026-12-19 16:15」，`/api/hotspots?limit=30` 返回跨 12-19/12-18/12-17 的 30 条且 `date=2026-12-19`。第一回退＝`ui-1219-cand`。见 [装载记录](history/2026-12-19-热点列表按时间最新装载记录.md)。

### 2026-12-19 简讯卡片结构化可读性 + 热点抓取进度行

- **简讯卡片（只读解析，不改库／不改生成文本）**：新增 `web/lib/brief-format.ts`（`parseBriefSummary` 把 `Digest.summary` 拆成 `lead`／`point`（剥离行尾 `（证据：id、id）` 得 `refs`）／`excerpt`（降级摘录去编号）／`gap`（`缺口：a；b` 拆条）／`note`／`plain`；认不出的行原样进 `plain`，不丢字；`evidenceIndex` 给 1-based 序号）。`web/app/news/NewsFeed.tsx` 改用 `BriefBody` 渲染：首句加大、要点独立行 + 圆点、证据引用换成蓝色 `[n]` 徽标（未知 id 留 `[?]` 且 hover 显原 id）、`缺口` 独立浅琥珀「信息缺口」块、`说明` 灰色小字；证据抽屉按 `[1]` 编号并支持点徽标定位高亮（`scrollIntoView` 做存在性判断）；保留 `查看证据（N）` 入口与降级横幅文案。历史行与新行同一解析。
- **热点进度反馈**：`web/app/HotspotFeed.tsx` 的「抓取中」不再依赖 8 秒自动清除的 `flash`，改为常驻 `data-testid="trigger-progress"` 行（`aria-live="polite"`），每秒累计「已用时 N 秒，通常 1–2 分钟」；`accepted:false` 改为「已有热点任务在执行中，完成后点「刷新」查看」且不自动消失；完成后进度行收起、`flash`／`error` 语义与完成后自动刷新不变；定时器随 `triggering` 与卸载清理（C32）。
- **验证**：新增 `web/lib/brief-format.test.ts` 5 枚；`web/app/news/NewsFeed.test.tsx` 新增 3 枚（结构化呈现与 `[n]` 徽标、点 `[n]` 打开抽屉高亮且关闭后清定位、旧摘要不丢字）；`web/app/HotspotFeed.test.tsx` 新增 2 枚（`accepted:false` 提示 10 秒不消失、进度行超过 9 秒仍在且计时递增、完成后收起并给结果提示），并把原 `getByText("已有热点任务在执行中")` 改为正则匹配。反向验证：临时关闭 `（证据：…）` 剥离时 4 枚精确翻红，还原后 39/39。tsc 0；离线门禁全绿（Vitest 1152/1152、DS 48 套 1865/1865、docs baseline/selftest/断链全绿，回执 `gate1-232-1219-1607.out`）。
- **装载**：2026-12-19 16:09 构建并**仅重建 Web** 容器为 `invest-manager-web:ui-1219-cand`（`6e6ee4a81965`），DS 仍 `opt-1217-cand` 未动、迁移保持 15；`.env` 的 `WEB_IMAGE` 已同步。`deploy_guard compare --expect-web-rebuilt --expect-image-id sha256:1a55ef…` 判定通过，冒烟 **8/8**，`/`、`/news`、`/api/health` 均 200；`/news` HTML 实测 5 张卡片已按新结构渲染（`信息缺口` 块、`aria-label="查看证据 1"` 徽标 13 处、无裸露的「（证据：」正文）。第一回退＝`opt-1217-cand`。见 [装载记录](history/2026-12-19-简讯与热点进度UI装载记录.md)。

### 2026-12-17 装载优化项至正式容器（`opt-1217-cand`，迁移保持 15）

- **范围与落点**：把 P1-1（含 P3-3）、P1-3、P3-2、P2-2、P1-2、P2-1、P2-3、P2-4、P3-1 的代码装进正式容器。`HEAD=02484aa`（`dev=origin/dev`，tracked 干净）；候选 `invest-manager-web:opt-1217-cand`（`1a6b7365a85d`）与 `invest-manager-data-service:opt-1217-cand`（`1a55ef6530ac`），依赖文件自 `7cd72ab` 零变化、迁移仍为 15；`.env` 的 `WEB_IMAGE`／`DS_IMAGE` 已同步指向新标签。
- **前置与放行**：`deploy_guard.py preflight --date 2026-12-18` 9 PASS／1 STOP（第 8 条：最近备份 `2026-12-16 22:59` 为 `startup-catchup` 而非自然 `daily`；12-17 03:30 因 4.5 小时前刚补备而跳过）。备份 `backups/dev-20261216-225936.db` 校验 `integrity=ok`、15 迁移、`Product=46002`、`NewsItem=139`、81,063,936 B、`sha256=d3c5cc1c83111f4d…`。经用户明确选择，以该补备作一次性回退安全点放行（同 12-11／12-12 先例），未伪造 `daily`。
- **切换与验证**：先 Web 后 DS，均 `up -d --no-build --no-deps --force-recreate`；全程不 `down`、不动 `prisma-data` 卷与 `backups/`。装载前后基线 `deploy-baseline-before/after-20261217.json`，`compare --date 2026-12-18 --expect-web-rebuilt --expect-image-id sha256:1a55ef…` 判定通过（预期差异仅 Web 重建与 DS 镜像切换）；冒烟 **8/8**，`/`、`/news`、`/api/health` 均 200／`db=ok`。**未触发真实 LLM／同步／热点**。第一回退＝`r23r24-1212-cand`，安全点见上。见 [装载记录](history/2026-12-17-优化项装载记录.md)。

### 2026-12-17 优化 P3-1 `ingestDigests` 预取相关产品（记录时未装载，同日已装载）

- **范围与落点**：`web/lib/hotspots.ts` 新增 `preloadRelated(items)`，在去重循环前跨全部 item 一次性查询股票权威名（`type: "stock", code in [...]`）并按唯一 `boardTags.slice(0,2)`（长度 ≥2）查询基金列表（每 tag `take:3, orderBy code asc`）；`resolveRelated` 改为同步使用预取映射，循环内仍按原顺序 push 股票 → 基金、按 `type:code` 去重、过滤库内退市股、`relatedCodes` 截断到 16，标题 200 字截断与 `(date,title)` 去重、P2002 跳过并 `existTitles.add(title)`、整批共享 `newsSourcesJson` 与返回值/SSE 行结构均不变。未新增表、字段、端点或开关。
- **验证**：`web/lib/hotspots-ingest.test.ts` 新增 3 枚（跨 item 复用预取：股票 1 次查询、相同 boardTag 只查 1 次、顺序与计数及退市过滤不变；标题重复与 P2002 竞态仍跳过且 `inserted/skipped/rows` 不变；股票→基金顺序、去重、截断到 16 且第三板块不查）。反向验证：临时改为逐 item 调用 `preloadRelated([item])` 时前两枚精确翻红（股票查询 2≠1 次），还原后全绿。tsc 0；离线门禁全绿（Vitest 1142/1142、DS 48 套 1865/1865、docs baseline/selftest/断链全绿，回执 `gate1-231-1217-1723.out`）。**记录时未装载正式容器**（同日随 `opt-1217-cand` 装载，见装载节）。

### 2026-12-17 优化 P2-4 `hotspot/pipeline.py::build_items` 跨 topic 复用板块映射（记录时未装载，同日已装载）

- **范围与落点**：`data-service/app/hotspot/pipeline.py` 的 `build_items` 在单次调用内建立 `mapped_cache: dict[str, dict]`，按原始 board 字符串缓存 `map_board_products` 返回值；每个 board 迭代仍先执行当前 `deadline` 判断（即使缓存命中也不跳过），超时即 `break` 并标注降级；`forms.extend`／`legs.extend` 仅在实际调用映射时执行，统计口径保持 `byCode + byName == 真实发出的成分请求次数`；缓存命中仍把 stocks 追加到该 topic 的 `related`，`boardTags`、`related[:12]` 与降级 note（每个命中板块的 topic 各记一次）语义不变；缓存仅限单次调用内，不引入跨轮全局状态，不改限速/熔断/新闻 fusion。
- **验证**：`data-service/tests/test_cr6_pipeline.py` 新增 2 个用例（跨 topic 重复板块只映射一次且每个 topic 仍拿到成分、统计与 legs 只记真实调用、降级 note 不丢失；缓存命中前仍先判 deadline，超时后不再映射、每个 topic 仍产出并带超时 note）；`_topics()` 改为 5 个 topic 各用互不相同的板块，保留原「不同板块 10 次映射 ⇒ byCode=10」断言语义；状态事件链路测试改为两个 topic 共享 B1/B2，经真 `build_items` 去重后盘上仍读得 `boardPaths.byCode=2` 与 `legs.attempts=2`。
- **反向验证与门禁**：临时关闭缓存命中时重复板块与事件链路用例精确翻红（4 次调用／byCode=4）；临时把 deadline 检查移到缓存命中之后时超时用例精确翻红（t2 仍有 related、超时 note 丢失）；还原后 77/77 通过。离线门禁全绿（Vitest 1139/1139、DS 48 套 1865/1865、docs baseline/selftest/断链全绿，回执 `gate1-230-1217-1717.out`）。**记录时未装载正式容器**（同日随 `opt-1217-cand` 装载，见装载节）。

### 2026-12-17 优化 P2-3 `getNewsFeed` 独立查询并行（记录时未装载，同日已装载）

- **范围与落点**：`web/lib/news-feed.ts` ① 无显式 `windowEnd` 时 `Promise.all` 并行启动 `listSubscriptions()` 与 `latestWindow(...)`；② 显式 `windowEnd` 时立即并行发起订阅、`digests`、`run`、`collectionRun`；③ 无显式窗口确定 `windowEnd` 后并行执行 `digests`、`runRow`、`collectionRun`，`evidenceLink` 仍等 `digestIds` 返回后查询；④ 新增 `loadCollection` 将 `collectionRun` 的 try/catch 封装在并行任务内部并降级 `null`，避免并行时未处理拒绝，`runRow` 失败行为保持原样；⑤ 窗口精确匹配、`date` 北京日历日、当天无数据 `windowEnd:null`、digests 排序/字段/`byDigest` 组装顺序均不变。未新增缓存或全局状态。
- **验证**：`web/lib/news-feed.test.ts` 扩展 mock 调用计数并将 `listSubscriptions` 改为可注入 `vi.fn`，新增 2 枚（显式 `windowEnd` 时订阅、digests、run、collection 立即并行且 links 等 digests 返回；无显式窗口时订阅与窗口探测并行且 digests 未完成前已发起 run 与 collection）；原有窗口、日期、最新回落、采集账同源与失败降级用例全部保留。反向验证：临时把显式分支改为先 await 订阅时显式用例精确翻红（`digestFindMany` 0≠1）；临时把无显式分支改回串行时无显式用例精确翻红（`digestFindFirst` 0≠1）；还原后全绿。tsc 0；离线门禁全绿（Vitest 1139/1139、DS 48 套 1855/1855、docs baseline/selftest/断链全绿，回执 `gate1-229-1217-1713.out`）。**记录时未装载正式容器**（同日随 `opt-1217-cand` 装载，见装载节）。

### 2026-12-17 优化 P2-1 `runNewsBriefs` 订阅查询并发与证据链接批量写入（记录时未装载，同日已装载）

- **范围与落点**：`web/lib/news-brief.ts` ① 新增 `eventsForSubs`，以 `SUB_QUERY_CONCURRENCY=4` 的有界 worker 并发执行各订阅 `eventsForSub`，按 `subs` 原下标回填结果，再按原顺序组装 `withEvents`，保持 `skippedCount`、`eventCount` 与 digest 输出顺序不变；② 新增 `createEvidenceLinks`，对 `evidenceIds` 去重后一次 `evidenceLink.createMany`，若撞 P2002（已有链接/并发）回退逐条 `create` 并跳过唯一冲突，非唯一异常照旧上抛；③ LLM 批循环仍串行，`callsLeft` 递减、批边界、`NEWS_BUDGET` 预算、每日/每窗口降级与 `budgetReason`、`digest.create` 唯一冲突跳过与 `skippedCount` 累加、token 全有或全无记账、`broadcast` 时机均保持不变。未新增表、字段、端点或开关。
- **验证**：`web/lib/news-brief.test.ts` 扩展 mock（`evidenceLink.createMany`、调用计数）并新增 4 枚（活跃订阅事件查询有界并发 ≤4 且 digest 顺序按订阅原顺序；每日预算耗尽时并发查询后仍不调用 LLM、全降级且顺序不变；digest 唯一冲突仍跳过该订阅；重复/已存在 evidenceLink 批量撞 P2002 回退逐条跳过）。反向验证：临时将 `SUB_QUERY_CONCURRENCY` 改为 1 时并发用例精确翻红（`maxActive` 1≠>1）；临时改回逐条 `create` 时 `evidenceLinkCreateMany` 0≠5 翻红；还原后全绿。tsc 0；离线门禁全绿（Vitest 1137/1137、DS 48 套 1855/1855、docs baseline/selftest/断链全绿，回执 `gate1-228-1217-1708.out`）。**记录时未装载正式容器**（同日随 `opt-1217-cand` 装载，见装载节）。

### 2026-12-17 优化 P1-2 `ingestNewsItems` 批量预取与写入（记录时未装载，同日已装载）

- **范围与落点**：`web/lib/news-ingest.ts` 在单批选中事件非空时：① 先按来源名一次性 `newsSource.findMany`，只对缺失来源逐个 `upsert`（预查失败退化为逐来源 upsert，写入失败仍逐条捕获，不阻塞资讯落库）；② 一次性按 `urlHash in [...]` 预取已存在事件建映射，替代逐条 `findUnique`，并发 P2002 仍回读；③ 已存在事件的 `lastSeenAt` 用一次 `updateMany` 批量更新；④ observation 与 tagLink 按唯一键去重并预查已有键后分块 `createMany`（100 行/块），若并发撞 P2002 则回退逐条 `create`（P2002 跳过），非唯一异常照旧上抛；⑤ `inserted/skipped/observations/invalid` 计数与 `itemIds` 顺序、`collectionRun` 先于 `broadcast` 写入均保持不变。未新增表、字段、端点或开关。
- **验证**：`web/lib/news-ingest.test.ts` 扩展 mock 并新增 5 枚（多事件单批调用次数与第二轮零冗余写入、同批混合已有与新增的 itemIds 顺序、来源台账预查/写入失败不阻塞、批量写 P2002 回退逐条计数、非唯一异常上抛）；原有 P2002 回读、幂等重放、跨源观察、空白 invalid、collectionRun 失败降级等用例全部保留。临时让预取映射为空时新用例精确翻红（`newsItemFindUnique` 1≠0），还原后全绿。tsc 0；离线门禁全绿（Vitest 1133/1133、DS 48 套 1855/1855、docs baseline/selftest/断链全绿）。**记录时未装载正式容器**（同日随 `opt-1217-cand` 装载，见装载节）。

### 2026-12-17 优化 P2-2 `/api/chat` 技能目录单次扫描（记录时未装载，同日已装载）

- **范围与落点**：`web/lib/gateway.ts` 的 `buildSystemPrompt(message, contextPrompt?, all = loadSkills())` 增加可选第三参，默认值保持旧调用兼容；`web/app/api/chat/route.ts` 每请求改为 `const all = loadSkills(); const loader = createSkillLoader(all); const sys = buildSystemPrompt(message, contextPrompt, all);`，一次实时目录扫描同时供 loader 与 system prompt 复用。不引入跨请求技能缓存或全局单例，每请求 loader 隔离与 `loadedNames` 闭包不变。
- **验证**：`web/app/api/chat/route.test.ts` 新增 2 枚（单次请求只调一次 `loadSkills` 且 loader 与 system prompt 收到同一份清单；连续两次请求各扫描一次）；`web/lib/gateway.test.ts` 新增 2 枚（显式 `all` 不扫描目录直接生效；技能文件变更后下一次 `buildSystemPrompt` 读到新内容）。临时改回双扫描时单次请求用例精确翻红，还原后全绿。tsc 0；离线门禁全绿（Vitest 1128/1128、DS 48 套 1855/1855、docs baseline/selftest/断链全绿）。**记录时未装载正式容器**（同日随 `opt-1217-cand` 装载，见装载节）。

### 2026-12-17 优化 P3-2 `/news` 两段取数并行（记录时未装载，同日已装载）

- **范围与落点**：`web/app/news/page.tsx` 把 `getNewsFeed()` 与 `getNewsLatest({ page: 1 })` 由顺序 await 改为 `Promise.allSettled` 并行启动；各自 fulfilled/rejected 分支保留原错误隔离与兜底文案（非 Error 仍写「资讯加载失败」／「最新资讯加载失败」），`LatestNews` 位置与 `initialError` 渲染不变。
- **验证**：`web/app/news/page.test.tsx` 原有 5 枚错误隔离／调用参数用例保留，新增 1 枚并行启动断言（任一路未返回前另一路已被调用）；临时改回串行时新用例精确翻红，还原后全绿。tsc 0；离线门禁全绿（Vitest 1124/1124、DS 48 套 1855/1855、docs baseline/selftest/断链全绿）。**记录时未装载正式容器**（同日随 `opt-1217-cand` 装载，见装载节）。

### 2026-12-17 优化 P1-3 getKlineRange 暖缓存复用 cached（记录时未装载，同日已装载）

- **范围与落点**：`web/lib/kline.ts` 的 `getKlineRange` 增加 `mayHaveWritten` 标记；只有调用过 `upsertCandles` 才在末尾重新 `findMany`，暖缓存无写入（头尾均在 30 分钟复查窗口内）直接复用开头 `cached`；`upsertCandles` 抛错保守视为可能已写并重查。不改变 `fetched/cachedDays/source/phases`、`INSERT OR IGNORE` / `ON CONFLICT DO UPDATE` 与 `lastChecked/lastCheckedTail/lastFailed` 对称记账。
- **验证**：新增 `web/lib/kline-cache-read.test.ts` 7 枚（暖缓存只读一次、冷缓存写入、头补成功、尾补成功、空响应、回源异常、upsert 异常保守重查）；临时恢复末尾无条件重查时暖缓存用例精确翻红，还原后全绿。tsc 0；离线门禁全绿（Vitest 1123/1123、DS 48 套 1855/1855、docs baseline/selftest/断链全绿）。**记录时未装载正式容器**（同日随 `opt-1217-cand` 装载，见装载节）。

### 2026-12-17 优化 P1-1 详情页 K 线 fresh 取数（含 P3-3，记录时未装载，同日已装载）

- **范围与落点**：按 [OPTIMIZATION-PLAN.md](OPTIMIZATION-PLAN.md) §3.1 实施。`web/lib/kline.ts` 新增 `getFreshKlineRange` / `getFreshKlineSnapshot`、独立 `globalThis` 单飞表与 10 秒短退避表（不写默认 30 分钟 `lastFailed`），`FRESH_WAIT_MS=5_000`；`page.tsx` 的 stock 图表与 PE 共用宽快照、非 stock 走 fresh 单腿，并复用取数层 `phases` 删除页面重复 `detectPhases`（P3-3）；`/api/kline` 仅识别内部 `fresh=1`，`ProductCharts` 主图／切档／自定义／对比均带 `fresh=1`；默认 `getKlineRange`、工具、研究与不带 fresh 的 `/api/kline` 保持原 30 分钟复查／失败窗口。未新增表、字段、端点。
- **验证与边界**：新增 fresh 专项（暖缓存每次尾刷新、同日刷新、5 秒超时回缓存、10 秒退避／过期重试／成功清除、失败隔离、冷缓存宽窄并行与宽失败回退、暖缓存宽失败用缓存、切片重算、单飞、陈旧保护、历史终点不强制、头部空响应不判失败）及路由／接线测试；C34 反向验证临时注释失败写退避后测试精确翻红，还原后全绿。tsc 0；离线门禁全绿（Vitest 1116/1116、DS 48 套 1855/1855、docs baseline/selftest/断链全绿）。**记录时未装载正式容器**（同日随 `opt-1217-cand` 装载，见装载节）；上线后先观察真实请求量、超时回退率、东财限流排队与耗时，扩面条件见 [OPTIMIZATION-PLAN.md](OPTIMIZATION-PLAN.md) §3.1。

### 2026-12-06 自然同步

- 12-06 02:00 `daily` `partial_failed`：stock 被 W2 fail-closed（东财 `RemoteDisconnected`，旧数据保留），W3 于 02:31 后 `exhausted`；us 名单 925/925 页完成并发布 3,343；行情刷新 02:17 `partial_failed`（fund 2 个失败批次、`weakTypes=[fund]`）；周日热点按星期门正确跳过。属来源健康账，不是新代码缺陷。

### 2026-12-07／12-08 自然同步与 W4

- **12-07**：行情刷新 `partial_failed`，`weakTypes=[fund,bond,hk]`；stock 5,931／更新 5,858／失败 0，fund 30,724／25,419／2，bond 1,068／311／1（主源冷却，降级 `sina-bond`），crypto 249／248／0，hk 4,609／3,867／5。当日 `/api/search?type=hk` 读到 stock／bond `unavailable`，全量页 stock `failed`、`since=2026-11-30` ⇒ **W4 第一次自然命中**。
- **12-08**：宿主 14:34 重启，同步 `startup-catchup` 14:38:29 `partial_failed`（fund 30,729、crypto 249、hk 4,607 降级成功；stock 因东财冷却且新浪 hs_a 5,582 只不完整被拒；bond 降级源 327 只 < 1,068×70%，旧数据保留）；us 15:00:05 完成 925/925 页、发布 3,343，但同步轮仍记 `partial_failed`；行情刷新 14:54:35 `partial_failed`，`weakTypes=[fund,hk]`。装载前单类页仍报 stock／bond `unavailable`，全量页 stock `failed`（`since=2026-11-30`）、bond `failed`（`since=2026-12-06`）。根因与修复见下节 CR10-55；15:35 已装载并复探通过。见 [12-08 记录](history/2026-12-08-W4单类页误报修复与B2上传加固.md)。

### 2026-12-13 自然同步

- **12-13 02:00 `daily` `partial_failed`**：`tookMs=237,666`；fund 30,759、bond 1,068、crypto 249、hk 4,612（HKEX 降级成功）、**stock 失败**（东财请求全主机 `RemoteDisconnected`，新浪诊断 `ak.stock_zh_a_spot 超时（120.0s）`）。补试 `retry.state=exhausted`、`attempt=1`、`maxAttempts=1`、`types=["stock"]`，02:33:57 起试、02:42:26 收；旧 stock 数据保留（库内 stock=5,931），未清零。
- **归类与边界**：与 12-05／12-06／12-08 同款，属**来源健康账**，不是新代码缺陷；W2 fail-closed 与 W3 有界补试按设计生效。未 `POST /sync/run?force=true`（若重跑只能记「手动演练」）。本日其余腿正常，`Product` 总数仍 45,962。

### 2026-12-06 一致性审计与 CR10-54

- **审计（`be97227`）**：WP1～WP4、R18～R21 与现值文档只读抽查未发现“文档称已实现、代码缺失”的主功能项，文档现值冲突已收敛；未改代码、未触发业务任务或真实 LLM。见 [审计归档](history/2026-12-06-全项目一致性与文档现值审计.md) 与 [CODE-REVIEW 追加一百一十一](CODE-REVIEW.md)。
- **CR10-54 已闭**：原缺口是 `openSession()`／`newSession()` 只 abort 历史请求，旧流事件仍改共享 `sessionId`／`items`。修法为 `streamSeqRef`／`streamAbortRef`／`stopStream()` + `AbortController`，流事件、读取循环、`catch`／`finally` 均按 `live()`／序号守卫，卸载 abort；ChatUI 12/12、全量 Web 772/772、tsc 0，门禁全绿；正式 Web 12-06 20:55 切 `cr1054-1206-cand`，真实 Chrome A→B 与删除流式中当前会话两组通过。
- **CR10-54 边界与证据**：服务端生成随客户端 abort 停止，A 留下工具消息、最终 assistant 为空；只证明旧流不再展示或写入新会话，不承诺取消后完整回答，也不等同四包生产自然轮。见 [装载与复现](history/2026-12-06-CR10-54装载与真实浏览器复现.md)、[修复方案](history/2026-12-06-CR10-54流式会话竞态修复方案.md)。

### 2026-12-08 CR10-55 单类页误报（已装载并复探通过）

- **根因与修法**：`staleNotes()` 按全名单遍历，却只查了单类 freshness 行，把“本页没查他类”误判为“库里从未有数据”；增加第 4 个参数 `scope`，单类页传 `[opts.type]`、全量页传 `BROWSE_TYPES`。定向 57/57、全量 Web 777/777、tsc 0；去掉第 4 个实参时负向验证精确翻红。
- **装载与复探**：12-08 15:34 构建 `cr1055-1208-cand`，15:35 Web-only 装载；`type=hk` 只剩本类 `degraded`（`since=2026-12-08`），`type=stock` 只剩本类 `failed`（`since=2026-11-30`），`type=all` 仍报 stock＋bond `failed`，冒烟 8/8。该复探不替代四包生产自然轮。见 [12-08 记录](history/2026-12-08-W4单类页误报修复与B2上传加固.md)。

### 2026-12-08 工程卫生收尾（测试临时目录与本地 pnpm 边界）

- 按白名单清理 2,057 个合成测试临时目录（根 69／`data-service/` 1,988，共 2,657 文件、3,864,873 B）；未用 `git clean` 或通配删除，未碰正式 `runtime/`、数据库、`backups/`。`scripts/gate.mjs` 为 DS 子进程注入 `TEMP`／`TMP`／`TMPDIR=.tmp/gate`，跑前重建、跑后清理，登记为 [CONSTRAINTS C43](CONSTRAINTS.md)。正式 Node 依赖只认 npm 的 `web/package-lock.json`，两份本机 pnpm 文件被 `.gitignore` 挡住、不提交不用于 Docker／正式构建（C42）。门禁全绿，跑后两处新增测试目录均为 0。见 [工程卫生收尾](history/2026-12-08-未闭环盘点与工程卫生收尾方案.md)。

### 2026-12-09 CR10-56 基金空态与行业配置 partial（已装载并复探）

- **现象与根因**：`018392` 持仓区 amber「持仓数据不可用」、行业区 amber「行业配置不可用」。① 持仓 `fund_portfolio_hold_em` 两年正常返回空表，旧代码仍把 `last_err`（`None`）拼进错误串；② 行业走东财冷却（7 日窗 `granted=341/denied=978`），报告清单＋行业配置全被拒且上游对 2024／2025／2026 三年 `QuarterInfos: []`，旧实现把取不到说成“未披露”；③ 装载复探又抓到第二层：非冷却时行业腿仍抛 pandas `Length mismatch: Expected axis has 1 elements, new values have 17 elements`——akshare 空表先建 1 列再套 17 列名，属“上游明确答空”而非取数失败。
- **DS 修法**：`get_fund_holdings` 仅两年都明确答空且零异常时返回 `{holdings: [], quarter: null}`，空结论缓存 30 分钟（`FUND_HOLDINGS_EMPTY_TTL`），失败不缓存；一年失败一年空仍抛错且原因可读。`get_fund_report` 报告成功、行业腿失败时带 `industryNote`、`degraded` 仍 false，且 partial 不写 6 小时缓存；仅把消息含 `Expected axis has` 的该种 `Length mismatch` 映射为明确答空，其他异常仍走 `industryNote`。
- **Web／MCP 与文案**：`lib/fund-holdings.ts` 三态（ok／empty／unavailable），持仓空态灰色陈述、行业按 `industryNote` 判 amber「不可用」；MCP 持仓空但未降级回 `ok:true`，报告摘要按 `industryNote` 说“行业配置获取失败”。空态文案＝「该基金未披露股票持仓（ETF 联接基金通常只持有目标 ETF）」。
- **验证**：DS 定向 `test_p2_m8.py` 160/160、`test_p6_fund_report.py` 21/21；Web 定向 51/51；离线门禁全绿；C34 五条反向验证（去掉空结论缓存、partial 写缓存、去掉 `industryNote`、empty 改 unavailable、去掉 Length mismatch 分支）均精确翻红后还原。装载前置 9 PASS／1 STOP，经主人批准以 12-09 00:01 `startup-catchup` 备份（77.3 MB、`integrity=ok`、Product 45,927）作一次性回退安全点（不冒充 `daily`）；隔离 35/35、冒烟 8/8；正式 DS／Web 切 `cr1056-1209-cand`（`32857529887d`／`7af7318f5163`，均 healthy、RestartCount=0）；`compare` 18 PASS／2 FAIL 为已知非回归。
- **复探与开放边界**：`018392` 当前不冷却态 `/fund/holdings` 200／`degraded=false`／`holdings=[]`、`/fund/report` 200／`degraded=false`／`reports=8`／`industry=null`／无 `industryNote`；本机与 Tailscale 产品页均显示灰色空态文案、不含“不可用”，二次调用命中缓存。**冷却／partial amber 自然窗口未取得**，仅单测覆盖；契约新增**可选**键 `industryNote`（不进 `requiredTop`），按闸2 将 12-01 十枚快照登记进 `KNOWN_STALE_SNAPSHOTS`（仅 `/fund/report` 多此键），待下次人工窗口 `window_contract.py --live --write` 重采后整块销账。本轮未触发同步／热点／备份／恢复，不冒充四包自然轮。

### 2026-12-11 R22／R23 实施与离线门禁

- **范围与门禁**：同日定稿并实施 R22 **A1–A9** 与 R23 **B1–B7**；离线门禁全绿（tsc 0、Vitest 908/908、DS 48 套 1823/1823、docs `NEW=0／KNOWN=0/0`、selftest 46、断链 0）。未跑真实采集／LLM／研报／热点／备份／恢复／B2，也未重建或装载容器。逐项代码、迁移、测试计数见 [12-11 实施记录](history/2026-12-11-R22R23实施与离线门禁.md) §2／§3。
- **实施前状态**：`HEAD=056d3a3`、工作区干净；DS／Web 均 `healthy`、`RestartCount=0`，仍为 `cr1056-1209-cand`；正式库 `integrity=ok`、16 表、迁移 12、`Product=45,972`、`HotspotDigest=158`。12-11 刷新 stock／fund／bond 有失败批次，按 E-数据来源健康账记录。**Tailscale 未就绪**：`BackendState=NoState`、无 IP、`No serve config`，异地入口待下次登录复核，不删 12-09 配置记录。另测得 R21 12-11 任务 `LastTaskResult=2`（Store alias 未找到 python），12-10 快照未上传，后由 12-12 修复。
- **实施要点（R22）**：含证据有界返回、结构化压缩、深度研究单触发、回答契约、`task` 通知去重、迁移 `20261211090000_r22_investor_memory`（`UserProfile` 单行＋`ProfileChange`＋`ChatSession.decisionContext`）配档案与决策上下文、A8 固定 **11** 条 bad-case（实施记录曾误记 12，以 11 为准）＋手动评估脚本、A9 默认 `hybrid`＋温度 env 覆盖。
- **实施要点（R23）与边界**：含迁移 `20261211120000_r23_news_subscription`（15 张表；`ThemeSnapshot`／`Scenario` 仅建表不产出）、受控标签＋规则分类（模糊词只进 `candidates`）、订阅 ≤10、URL 哈希去重、简报幂等与预算、证据校验与客观降级、90 天清理、BFF `/api/news/*`＋`/news` 页面及 DS 截断前事件投影与回调（不改热点 25 条契约）。**边界**：阶段 C 等 7／30 天真实历史，禁止合成事件补齐；真实 LLM A/B 与 bad-case 只留手动脚本、不进离线 CI。
- **装载与真实链路验证（同日）**：候选 `r22r23-1211-cand`；隔离验收 `config 10/10`＋`run 35/35`；前置 9 PASS／1 STOP（第 8 条 `startup-catchup ≠ daily`），经授权以在线备份 `dev-20261211-173221.db`（`integrity=ok`、Product 45972、迁移 12）作一次性回退安全点（不冒充 `daily`）。先 Web 后 DS，`prisma migrate deploy` 落两条迁移（12→14）；装载后 33 表、迁移 14、`Product=45,972` 未变、六类行数与同步／备份调度和 `SCHEDULERS_ENABLED=1` 未变、`runs=0`、代理为空；`compare` 5 条 FAIL 均属预期或前提不成立。
- **真实链路暴露并修掉两缺陷**：① 简报窗口错位——`lastSeenAt` 系统性晚于 `windowEnd`，旧 `lte: windowEnd` 把本轮事件全排除；改为上界 `max(windowEnd, now)`、**幂等键仍用 `windowEnd`**，并保留窗口起点前事件不计入。② 决策上下文漏抽＋误抽——只认阿拉伯数字与“已经持有”，漏“三年／仓位两成／我持有”；改为中文数字／成数／口语持有可抽、疑问短语与问句不记为约束，`missing` 只列本轮没说且档案里也没有的项。两条均有回归测试和反向验证。
- **复验读数（真实链路）**：10:00Z 轮 `eventCount=19／generatedCount=4／skippedCount=1／llmCalls=1`，4 条简报 `degraded=false`、`model=deepseek-flash`，18 条 `EvidenceLink` 与 `evidenceIdsJson` 完全一致、无悬空引用；红利订阅跳过因窗口无红利事件。
- **复验读数（接口、档案与边界）**：`/news` SSR 200 渲染真实摘要；清理 90 天 0 删除、`days=3` 400、无 token 401；`/api/profile` 读写与白名单／枚举校验通过（`version` 1→2，两条 `applied`）；普通行情查询 `decisionContext=null`；决策对话落库 `horizon=3y`／`weightPct=20`／`held=true`／`constraints=[]`／`missing=[]`。全量 Web 916/916、门禁全绿、冒烟 8/8。**边界**：这是一次手动触发，不替代 08:30／16:30 定时自然证据；未跑 B2 上传、恢复演练、卷操作或阶段 C。见 [装载记录](history/2026-12-11-R22R23装载与真实链路验证.md)。

### 2026-12-12 重复轮子去重与 ingest 守卫收敛（已装载）

- **范围与提交**：只做两项有真实重复证据的消重，不删服务、不改 MCP 客户端、不启用资讯留存自动调度；提交 `0f8ddb6`。`/api/quote` 改走 `dsGet`（400／501 透传、其余非 2xx→502、超时／不可达→503，预算仍取 `QUOTE_TIMEOUT_MS` 单一来源）；`requireIngestToken` 接线 research／hotspots／news ingest、news brief、news retention 五条 POST（未设或空串放行，设值后只认 `x-ingest-token`；`hotspots/ingest` GET 未改，`research/ingest` 改为请求时读取）。
- **验证与边界**：定向 61/61、tsc 0，完整离线门禁全绿；比较符反转、quote 路径改 `/quotes`、摘掉 retention 守卫调用三处负向验证精确翻红后还原，未制造失败／延迟／重复上游请求。**已随 12-12 五批计划同窗装载**（正式 DS／Web `r23r24-1212-cand`，迁移 15）。见 [去重方案](history/2026-12-12-重复轮子去重与ingest守卫收敛方案.md)。

### 2026-12-12 搜索状态与资讯窗口小修（已装载）

- **批次 A（搜索状态）**：`search-cache` 键纳入排序并写回最近搜索；挂载不再重置页码，分类／排序事件才回第 1 页；查询默认 `relevance`、浏览默认 `changePct:desc`，URL 显式排序优先且只接受当前模式合法值，查询 URL 持久化 `sort`；补 `search-cache.test.ts` 与 `search-client.test.tsx`。
- **批次 B（资讯窗口与反馈）**：`getNewsFeed` 默认窗口取最新 run 与最新 digest 中较新者，`windowEnd` 精确匹配 run；新增 `date=YYYY-MM-DD` 按北京时间取当天实际最新窗口（无数据 `windowEnd:null`），`date` 与 `windowEnd` 互斥并严格校验；客户端按当前视图刷新、展示只采用与 `feed.windowEnd` 同源的 run、补 `running` 文案、时间统一 `beijingStamp`、订阅启停／删除／一键创建按操作 pending；补 `news-feed.test.ts` 并扩 `NewsFeed.test.tsx`／`routes.test.ts`。
- **批次 C 与 feed 去尾**：档案保存／恢复／审批改带类型 `busy`、恢复与审批各自文案、错误块补 `role="alert"`；`priceDecimals(type)` 统一自选／搜索／产品详情价格格式。仓库内外消费审计未发现 `/api/news/feed` 消费者，故移除 `feed.events`＋`limit`／`cursor`，读取层不再查全局 `NewsItem`，路由不再解析分页，页面不再传 `limit=20`，响应只留订阅／当前窗口简报／运行状态／覆盖说明；测试断言 `limit`／`cursor` 被忽略。**边界**：若日后出现外部脚本需重新评估是否恢复字段；**已随 12-12 五批计划同窗装载**。见 [修复方案](history/2026-12-12-搜索状态与资讯窗口修复方案.md)。

### 2026-12-12 最新资讯区块（批1，已装载）

- **范围与共用**：兑现 R24（`/news` 原始资讯流）＋补齐 `NewsFeed` 的 `AbortController`；不新增表、迁移、DS 改动或调度。把 `FeedEvent`／`AnyRow`／`eventView` 原样搬到 `web/lib/news-items.ts` 并 re-export，搬移后先跑全量 1006/1006 再继续，避免两份 url 回退链与 tags 映射分叉。`web/lib/news-latest.ts` 用 `COALESCE(publishedAt, fetchedAt) DESC, id DESC`，因 Prisma `orderBy` 表达不了 `COALESCE`，以 `$queryRaw` 只取有序 id 再用 `findMany` 补水并按 id 数组重排（测试替身故意反转），不写第二份行映射。
- **分页与刷新**：offset（`page` 1 起、`limit` 1..50，缺省 1／20）＋`total`／`hasMore`；非法入参 400，越界返回空列表＋正确 `total`，**不回落到第 1 页**。`LatestNews` 订阅 `news-event`／`news-brief`，`page===1` 自动重拉，`page>1` 只立「有新资讯，回到最新」提示；切简报日期不触碰资讯流状态；`NewsFeed` 与 `LatestNews` 均补 `AbortController`，与请求序号形成双保险。文案边界：`publishedAt` 空写「发布时间未知」不拿 `fetchedAt` 冒充；空态写「留存期内还没有资讯」；固定说明「不随上方日期切换、保留 90 天、只有摘录与原文链接」。
- **验证与边界**：新增／扩展 `news-items.test.ts`、`news-latest.test.ts`、`/api/news/latest` route、`LatestNews.test.tsx`、`news/page.test.tsx`、`NewsFeed.test.tsx`；tsc 0、离线门禁全绿（Vitest 1055/1055、DS 1823/1823）。**已随 12-12 五批计划同窗装载**；装载后 `GET /api/news/latest` 与 `/news` 页面实测 `total=52`、越界空页不回落，**装载当时未做真实浏览器交互验证**（仅 jsdom／注入桩／页面 HTML）；后续 B1 真实浏览器验收 19/19＋12-14 22/22 已覆盖（见 §验收欠账与执行清单 §3 B1）。`COALESCE` 用不上 `publishedAt` 索引，当前 52 行可接受，涨一个量级需手写表达式索引。见 [方案](history/2026-12-12-最新资讯区块方案.md)。

### 2026-12-12 五批计划装载（DS＋Web 双侧，迁移 14→15）

- **范围与候选**：将批3 摘要卡、批1 最新资讯区块、批2 采集账与来源失败上屏、批4 LLM 用量账本、批5 设计稿差异收口（纯文档）装进正式容器；前四批有代码，**这是 12-12 唯一一次改动正式容器**。候选 Web `r23r24-1212-cand`（`9b18df613236`）、DS `r23r24-1212-cand`（`6e6959d5a08c`）；依赖文件自 `a9b3405` 起零变化，deps 层复用。前置 9 PASS／1 STOP（第 8 条 `startup-catchup ≠ daily`，12-12 18:35 补备）；经授权以 `dev-20261212-183504.db`（`integrity=ok`、14 迁移、`Product=45962`、`NewsItem=52`、`HotspotDigest=173`、33 表）作一次性回退安全点（不冒充 `daily`，脚本须断言 STOP 恰 1 条且命中备份新鲜才放行）。
- **迁移与切换**：先在 `.tmp/mig15-verify.db` 跑 `prisma migrate deploy`：15 迁移、`ChatMessage` 多 `summaryJson`、99 行旧数据全 `NULL`、`integrity=ok`、`Product=45962`／`NewsItem=52` 不变；正式由 Web entrypoint 落库并事后逐名核对 `20261212190000_chat_message_summary_json`。切换先 Web（跑迁移、healthy、实际 image ID 对候选）后 DS，全程 `up -d --no-build --no-deps --force-recreate`，不 `down`、不动 `prisma-data` 卷与 `backups/`、不删旧镜像；最终双容器＝候选 ID、`RestartCount=0`。
- **`compare` 3 条 FAIL 均非回归**：迁移 14→15（预期）；Web 镜像与启动时刻变化（本窗有意重建 Web）；“第 11 条无预置摘要且旧轮走兼容路径”前提不成立——`sync-refresh-state.json` 前后字节相同、`lastRefreshOutcome`／`weakTypes` 逐字相同、mtime 早于本窗 6 小时，`lastRefreshSource` 的 `null→"disk"` 是 DS 重启派生量，已立 **C1**（见 [修复方案](history/2026-12-12-装载守卫判据修复方案.md)）。护栏“3 条不通过 ⇒ 评估回退”是保守默认输出，非自动回退指令。
- **装载后验证**：DS 侧 16/16（`_emit_retention_stage` 仅在 `post-market` 跑、`merge_news` 出结构形 `failures`、四枚 `news*` 键剔除、正式库 15 迁移／`summaryJson` 就位且旧行全 NULL）；Web 侧 14/14（`/api/news/latest` `total=52`／越界不回落、`feed` 有 `collection`、sessions 200、health `db=ok`）；页面 `/news` 200 显示「最新资讯」「本期采集」「本期来源失败」，无采集账时写“来源状态未知（无采集账）”、未说成无异常；冒烟 8/8。**首批未取得的自然证据**（R23 90 天清理、真实上游 `usage` 形状、首行 `CollectionRun`）后来由 **12-14 A1／A2／A3** 取得，见顶部与 [执行清单 §9.7](history/2026-12-12-装载后验收尾款与执行清单.md#97-唤醒回执)。
- **回退与门禁**：第一回退＝`r22r23-1211-cand`；**回退只退代码不退库**，`summaryJson` 是纯增列、旧代码不读，故无需回退数据（B2 已实测旧镜像 `migrate deploy` 只检查自带迁移）。文档收口后全量离线门禁全绿（Vitest 1097/1097、DS 48 套 1838/1838），docs 三跑（baseline 0、表格错位 0、断链 0、selftest 46）。见 [装载记录](history/2026-12-12-五批计划装载记录.md)。

### 2026-12-12 设计稿差异收口（批5，零代码，随批1–批4 同窗生效）

- **六项不做＋一项校准**：`ProductTag`（表已建零消费零行，接线＝死代码）；`license`（需三家来源真实许可事实，不编；只存摘录与链接已满足实质约束）；资讯 FTS（无入口消费，为无人使用功能建 FTS5＋同步是纯负债）；简报三阶段 prepare（两阶段已在 12-11 真实链路跑通，`running` 态＋10 分钟幂等窗口覆盖可恢复性）；冲突来源（模型无此语义，把多来源不同标题渲染成冲突是造假）；SSE `id:`／`Last-Event-ID` 续传（服务端不发 `id:`，补齐＝加持久化事件日志，重拉整 feed 已是正确最终一致行为）；第七项为 `PLAN` R23 需求 ② 的 `CollectionRun` 表述，批2 已把它兑现成真实写入点。
- **口径与边界**：六项都是**明确取舍而非漏做**，每项写明翻转条件（新判定规则、站点常量表、持久化事件日志等），把取舍写成欠账会误导后来者以为“补一下就行”。零代码、零迁移、零测试变更；文档面更新见 [方案](history/2026-12-12-设计稿差异收口方案.md)。验证为 docs 三跑全绿＋离线门禁全绿（Vitest 1097/1097、DS 1838/1838），测试读数与批4 相同是预期；不做定案不依赖装载，文档表述与装载后行为一致。

### 2026-12-12 LLM 用量账本（批4，已装载）

- **范围与口径**：兑现 §5.4 五项里的 token（唯一有客观来源；调用次数与错误早在写，模型已记进成功 `Digest`）。`chatJsonWithUsage()` 返回 `{data, usage, model, tookMs}`，`chatJson` 改薄壳，旧签名／解析／降级逐字节不变（三个调用点零改动）。三条账本口径：**缺 usage 写 `null` 不写 0**；**多批缺一批整列 `null`**，不写部分和；**未配置 LLM 不算调用**（`model=null` 不发请求、不扣预算）。注入 `opts.chat` 替身没有 usage 契约，token 列保持 `null`。
- **刻意不做三项**：耗时（字段都没有；`updatedAt−createdAt` 是整轮耗时含 DB 与事件查询，写成 LLM 耗时会永远偏大且偏多少不可知，属 R16 禁的含义错的数）；模型名（成功 `Digest.model` 已逐条记，账本再记是同一事实第二写点）；费用（无单价，§5.4 已要求记 `null` 而非 0，现为合规）。均登记 AI-ENHANCEMENTS §6.3。**零迁移**（两列早已存在）。
- **验证与边界**：新增 `llm-json.test.ts` 10 条、扩展 `news-brief.test.ts` +6；tsc 0、离线门禁全绿（Vitest 1097/1097、DS 1838/1838）。**已随 12-12 五批计划同窗装载**；装载时两条历史 `NewsBriefRun` 的 token 列仍为 `NULL`（早于接线，属正确读数）。12-12 时真实上游 `usage` 形状尚未核对，**12-14 08:30 自然轮 A2 已取得真实 `usage`（见顶部）**。聊天流式／摘要卡／搜索兜底没有账本表可落，本批不新开表。见 [方案](history/2026-12-12-LLM用量账本方案.md)。

### 2026-12-12 采集账与来源失败上屏（批2，已装载）

- **账本写入**：`writeCollectionRun` 在 ingest 回调落地，`taskKey=news-collect:<windowEnd>`（schema `@unique`）同窗口先读再改写累加 `rounds`／`totalInserted`（`upsert` 的 update 读不到旧值；DS 单飞不并发，不加锁）。**账本失败只降级**，不让整批 ingest 500，结果单独报 `collectionRun: {ok, taskKey, reason?}`；旧账 `countsJson` 坏了不阻塞新账。
- **`startedAt` 与 DS 侧**：`CollectionRun.startedAt` 必须由 DS 送 `run_pipeline` 的 `started` 起点，缺失时退化为 `finishedAt` 且 `countsJson.startedAtSource="unknown"`，读侧不展示耗时（否则把落库几十毫秒记成采集耗时）。`merge_news` 返回结构形 `failures: [{source, reason}]`（与 `missing` 同源同处），`run_pipeline` 将 `newsSourceFailures`／`newsStartedAt` 塞进 payload，`emit_ingest` 剥离 `news*` 键，`_emit_news_stage` 随 ingest body 送出。
- **清理与 Web 上屏**：`_emit_retention_stage` 仅在 `post-market` 轮发 `POST /api/news/retention`，其他轮 `{skipped: true, reason: "not-post-market"}` 且零写库；失败只写 `result["retention"].error`，不改热点结局（顶层异常会少删一天，这是刻意取舍：少删一天不产生错误数据，删错一次证据链断裂不可逆）。`/news` 新增「本期采集」「本期来源失败」，**无账本写「来源状态未知（无采集账）」，不写“无异常”**；账本与屏上窗口同源（同一 `windowEnd` 派生，不做全局最新回落）。`POST /api/news/ingest` 对形状不对的 `sourceFailures`／`startedAt` 丢弃而非 400（丢空 source、只留两个字符串字段、封顶 20 条），避免诊断字段坏了拖垮主链。
- **验证、取舍与边界**：DS 三套 `test_news_brief.py` 35/35、`test_opt2_news_fusion.py` 100/100、`test_w1_http_egress.py` 62/62；Web 新增／扩展 5 套测试；tsc 0、离线门禁全绿（Vitest 1081/1081、DS 1838/1838）。`NewsSource.baseUrl` 仍是首篇文章 origin（有误导性）但全仓零读取，**不改**，待按来源展示站点或做许可台账时一并改（已登记 AI §6.3）。**已随 12-12 五批计划同窗装载**；retention 调度与首行 `CollectionRun` 的真实自然证据后来由 **12-14 A1／A3** 取得（见顶部）。见 [方案](history/2026-12-12-采集账与来源失败上屏方案.md)。

### 2026-12-12 聊天结构化摘要卡（批3，已装载）

- **范围与形态**：兑现 §4.3.2 结构化结果＋失败回退；流式正文一字节不改，正文结束后在同一 SSE 流追加一次非流式 `chatJson`，不新增端点／鉴权面，客户端不回传正文。迁移 `20261212190000_chat_message_summary_json` 加可为空 `summaryJson`（不建索引，唯一读路径已有复合索引；先在备份副本验证 15 迁移、旧 99 行全 NULL、`Product=45962` 未变，本地 dev.db 不动）。拆 `chat-summary-view.ts`（同构零依赖）与 `chat-summary.ts`（服务端，避免客户端把 Prisma 打进 bundle）。
- **事件与出卡**：`summary_pending {kinds}` → `summary {ok:true,kind,summary,tookMs} | {ok:false,kind,reason}` → `done`，顺序固定，`done` 后客户端退出事件循环、晚到即丢，`done` 载荷不变。v1 只做决策类，判据复用 `isDecisionRequest`（与 A7 同源）；信封 `{v:1,kind:"decision",asOf,card}`；未知 kind 或 `v>SUMMARY_VERSION` 解析 `null`、前端不渲染不报错；加类别＝`SummaryKind` 加项＋`BUILDERS` 加项。
- **失败与预算**：模型空／不可解析／`conclusion` 为空 → `summary {ok:false,reason}` 弱提示，正文保留、`done` 照常；卡片阶段独立 try/catch，`attachMessageSummary` 写库失败只记日志返回 false。超时 8,000ms；服务端已耗时 >150,000ms 跳过出卡（150s+8s<客户端 180s deadline），否则会撞上“本条可能不完整”的假话。
- **四条硬边界**：① `finalMessageId` 在自然结束与工具轮耗尽强制总结两处都记；② 挂载判据 `status==="ok" && finalMessageId`，兼容 `appendMessage` 替身返回 `undefined`；③ `LlmMessage` 映射不 spread（有字面断言测试）；④ `sessions PUT` body 白名单不接受 `summaryJson`（C33），只能服务端写入。定向 5 文件 79/79、tsc 0、离线门禁全绿（Vitest 1006/1006、DS 1823/1823）。**已随五批计划装载（迁移 15）**；**未调用真实 LLM，卡片生成仅注入桩证据；A4 仍被动未出现**。见 [方案](history/2026-12-12-聊天结构化摘要卡方案.md)。

### 2026-12-12 文档现值核对（只读，设计差异入账）

- 对照 `0f8ddb6` 修正 README／PROGRESS／PLAN／AI-ENHANCEMENTS／备份手册中停在实施或装载前的描述，不改运行代码与业务行为；差异说明设计稿部分验收愿景尚未兑现，不改变 A1–A9／B1–B7 已装载与一次真实链路验证，也不新增代码阻塞。逐项证据见 [AI-ENHANCEMENTS §6.3](AI-ENHANCEMENTS.md#63-实施边界与设计目标差异2026-12-12-只读核对同日批1最新资讯区块批2采集账与来源失败批3决策结构化回答批4llm-用量账本批5设计稿差异收口已更新)。
- 当时差异处置：`product_type` 覆盖声明与 SSE 无游标续传补机制事实；LLM 用量账本 token 与 A8 固定 11 条已校对（token 后由批4 落地）；新增 `update_investor_profile` 刻意不进 `AGENT_TOOLS`，`/api/tools/status` 的 `builtin` 恒 9，落 AI §6.3、PLAN M7 与 CONSTRAINTS §B；只含 `product_type` 的订阅组合由校验层拒绝（选 (a)，见下节）。本轮门禁回执对脏工作区出具，不是干净提交树重跑，也不替代装载后运行态证据。

### 2026-12-12 订阅标签校验（已装载）

- **问题与口径**：只勾 `product_type` 的订阅可保存、可启用，但 `matchesSubscription` 与 `eventsForSub` 均无类别可判，永不产出也不报错。主人拍板选 (a)：校验层拒绝，不新增表／字段／端点／迁移，不改匹配语义与读取路径。
- **实现与边界**：`web/lib/news-tags.ts` 在逐 slug 校验后增加判定，返回 `{ok:false,error:"产品类型只是覆盖声明，请至少再选一个领域或主题事件"}`，由 `/api/news/subscriptions` 原样上屏；`NewsFeed.tsx` 保存前同口径拦截且不发请求，legend 改为「产品类型（覆盖声明，需配合领域或主题事件）」。测试增加被拒与通过用例及前端拦截用例；离线门禁全绿；**已随 12-12 五批计划同窗装载**。存量不受影响——线上 5 条活跃订阅各只挂 1 个 domain 标签，读取路径不重新校验，旧行即便只有 `product_type` 也不会在新读路径被拒。

### 2026-12-12 深夜 验收尾款三笔（B1／B2／R21，勿重新装载）

- **范围与 B1**：做完 [执行清单](history/2026-12-12-装载后验收尾款与执行清单.md) 中可主动补的 B1／B2／R21；只改宿主机脚本与测试，**未重建／装载**，正式 DS／Web 仍 `r23r24-1212-cand`、迁移 15、healthy。B1 脚本 `test-script/news-browser-b1.mjs` 用 CDP 驱动本机真 Chrome（不引入 playwright／puppeteer），首轮 19 判据＝19 PASS／1 SKIP（首屏 20 条、翻页换标题、末页禁用、`page=9999` 空页不回跳、SSE 已订阅）；第 4 条 SKIP 因缺真实 `news-event`（不注入、不伪造），脚本留 `--wait-sse <秒>`，**12-14 08:30 自然轮复跑 22/22 PASS**（见顶部）。
- **B2 回退演练**：`scripts/verify-rollback-rehearsal.mjs` 放 `scripts/`（建容器与卷，不属只读 `test-script/`）：正式库 `VACUUM INTO` 只读副本 → 独立命名卷 → 回退镜像起隔离栈 → 24/24 PASS；被测 `r22r23-1211-cand` 迁移 14／当前 15，库副本迁移 15、`Product=45962`、`ChatSession=7`、`ChatMessage=99`、`has_summaryJson=True`，健康 200、会话读写全通、迁移表仍 15 条。
- **B2 机制与测量修正**：旧镜像 entrypoint 的 `migrate deploy` 只检查自带迁移，不校验库里多出的迁移 15，打印 `no pending` 后正常启动 ⇒ “回退只退代码不退库”有两层证据。两处测量错误已修正（卷名须带 compose project 前缀 `<project>_prisma-data`；镜像 ID 用 `docker inspect --format {{.Image}}` 而非 `docker compose images` 表头）；卷根属 `root:root` 时须 `chown /data` 避免只读库。反向验证替换当前镜像后 3 条判据精确翻红，演练容器／卷已清理。
- **无人值守**：执行清单新增 **§9 无人值守核对**（12-12 23:40 冻结基线、四个唤醒时刻、可粘贴命令、判据与回填纪律：全对才改 `docs/` 并提交，一项不对只写 `.tmp/verification-<日期>.md` 待人判）；更正 A1 原文 `lastRun` 是字符串、`trigger` 只在 `lastResult.trigger`；定时器宿主做过一次性任务实测定时触发（验完即删）。
- **R21 与越界记账**：R21 解释器改实证式（`import sqlite3` 退出 0 才采用）＋`-SpecificSnapshot` 手工补传（只跳过与 `lastRun` 对齐，其余护栏不放宽，担保降档并 WARN），补传 4 份使远端该 tag **6→10**。**一处越界如实记账**：B2 首次灌库用 `alpine` 中转触发 `docker pull`，后续改用本地 DS 镜像；后果仅多一个 `alpine:latest` 镜像。见 [R21 补传解释器修复](history/2026-12-12-R21补传解释器修复.md)；12-13／12-14 自然复跑连续两日通过（见顶部）。
- **门禁**：收口后全量离线门禁全绿（Vitest 1097/1097、DS 48 套 1855/1855、docs NEW=0／断链 0、selftest 46）；Vitest 不变是对的（新增宿主机脚本不进 Vitest 分母）。

### 2026-12-06 研报终态与会话反馈四包（已装载）

- **WP1 研报失败真实性**：经理无有效评级改 `ok=False`、不生成默认中性评级，预算记首次真实拒绝原因，经理后复查总时限；辩论未产出 `ok=True + degraded + note`；恰用完预算不误报熔断。新增 `test_research_terminal_truth.py` 27/27；既有 `test_cr7_research.py` 32/32、`test_cr10_25_research_rejections.py` 5/5 通过。
- **WP2 研报会话归属**：`tools.ts` 新增服务端 `ToolContext` 供 `deep_research` 消费，`gateway.ts` 内置工具透传、MCP 不接收，`chat/route.ts` function calling 分支传 `{sessionId: sid}`；schema 与 LLM 可见参数不变；定向 28/28。
- **WP3 阶段工具事件归因**：`get_phase_analysis` 复用 `pickEventDates()`／`fetchEvents()`／`narrowByDates()`，按阶段结束日与大波动日选日、事件收窄后封顶 30 条，返回 `eventsDegraded`／`eventsNote`，事件源失败时阶段仍可用，保留转债 `fromStock`／`mapStatus`；新增 6 例、定向 34/34。
- **WP4 首页与聊天加载反馈**：新增 `web/app/loading.tsx`（复用 `Skeleton`）；`ChatUI.tsx` 增加 `sessionsLoading`／`sessionsError`（失败可重试）、`historyLoading`／`historyError`、`deletingSessionId`／`deleteError`；历史请求用序号＋`AbortController`，新会话／发送／卸载使在途请求失效；共 11/11。
- **验证与装载**：四包后离线门禁全绿（Vitest 770/770、DS 46 套 1771/1771）；提交 `4a282cd`／`d3f5104`／`8bf517d`／`7ea5cfe`／`48f05c7`。12-06 19:47 正式 DS／Web 切 `wp1-4-1206-cand`，均 healthy、RestartCount=0；前置 9/10，经批准以当日 11:18 补备作一次性回退安全点（不冒充 `daily`）；隔离 35/35、冒烟 8/8；`compare` 18 PASS／2 FAIL 为已知非回归；`runs=0`、六类行数与 DB 不变量未变。**边界**：生产自然分支（WP1 经理失败、WP2 实际 FC 归属、WP3 真实事件源失败、WP4 根 loading／列表加载失败重试／删除失败）未取得，见开放表；round4 与 CR10-54 复现均不外推。见 [装载记录](history/2026-12-06-研报终态与会话反馈四包装载记录.md)。

## 开放、半闭与验收尾款

> CR10-54 已完成代码、正式装载与真实浏览器复现，移至 §[已闭事项索引](#已闭事项索引)；本表只留未闭环项。

| 编号 | 当前状态 | 剩余判据 / 边界 |
|---|---|---|
| **CR10-56** | **已装载并复探通过**（2026-12-09）。现象、两层根因与装载读数见 §[12-09 CR10-56](#2026-12-09-cr10-56-基金空态与行业配置-partial已装载并复探)；DS 定向 `test_p2_m8.py` 160/160、`test_p6_fund_report.py` 21/21，Web 定向 51/51，离线门禁 `gate1-170-1209-1910.out` 全绿；C34 五条反向验证均精确翻红后还原。 | 剩余：冷却／partial amber 的自然窗口未取得（仅单测覆盖），不写“两态均已自然验证”；契约十枚仍登记 `KNOWN_STALE_SNAPSHOTS`，待人工窗口重采销账。 |
| **12-06 四包生产自然分支** | **已装载，未闭环**。WP1～WP4 的代码、定向测试、离线门禁与装载均完成。 | WP1 真实经理失败、WP2 实际 FC 会话归属、WP3 真实事件源失败未取得；WP4 真实 Chrome 已取得会话列表、A→B、删除当前会话与空态，根 loading、列表加载失败重试、删除失败分支未取得。不得用 jsdom、受控档或 round4 外推；CR10-54 的两组浏览器复现不替代 WP4 其余分支。 |
| **R21 补传失败（12-10／12-11）** | **已结清（12-12 深夜）**。根因＝`Resolve-Python` 命中了 Windows Store 的 App Execution Alias 占位符（`Get-Command` 有返回值故前置检查放行，非交互调用 exit 9009）。已改**实证式**解析（逐个候真实跑 `import sqlite3`，退出码 0 才采用，候选含项目 venv），并新增 `-SpecificSnapshot` 手工补传入口。**补传 4 份**（12-10／12-11×2／12-12），远端该 tag **6 → 10 份**，逐份复核 `integrity=ok`。 | 见 [R21 补传解释器修复](history/2026-12-12-R21补传解释器修复.md)：含 12-12 12:40 那次「容差 SKIP 是另一道闸」的辨析、`-SpecificSnapshot` 的**担保降档与 WARN**、三条反例读数，以及两个 PowerShell 坑。**自然复验已连续两日取得（12-13、12-14 04:30，均通过）**：准点、`LastTaskResult=0`、`python 采用 …venv（sqlite 3.49.1）`、整链 `EXIT 0`、远端该 tag 11→**12 份** ⇒ 修复在计划任务环境里同样生效；「连续多日」继续观察（12-13／12-14 已连续两日通过，后续复验按被动观察记录，最近已记账截至 12-14）。**Tailscale 仍单独未闭环**：12-11 14:02 为 `NoState`／无 IP／`No serve config`，异地入口待下次登录复核，不删 12-09 配置记录。 |
| **CR10-6** | 腾讯备源日 K 窄窗已落修、真实上游行为正确、修复已装载；现场判据仍为 **`inconclusive`**，不得翻 ✅。 | 等上游下次真出现陈旧快照，检查窄窗是否仍含当日。出现即记录，不设截止、不排自动化、不重试。离线回归只证明“上游请求参数不得随调用窗口漂移”。 |
| **CR10-8①** | **半闭**。原“crypto 该类从未有价”已被自然轮推翻；②③已结清。crypto 当轮 `failedBatches==0`，四个成因位按设计不写。 | 等一次真实 crypto 快照失败，读取 `failedHttp/failedNoAnswer/failedEmpty/failedWrite/failNote`。不可制造失败。仪器有效性已由 fund 真失败证明，不欠仪器验证。 |
| **CR10-29（取消／竞态）** | **跨日子项已结清；自然取消／竞态未取得**。12-03 08:30 已取得 `digestChangedDate=true`、5 行；11-30／12-01／12-02／12-03 四次观察均 `anyCanceled=false`，属运气项。 | 转被动观察：不排期、不设截止、不制造延迟；撞上即记时间、读数与判据位，撞不上写“未出现”。B2 正式 Chrome 已覆盖普通链路与可控生命周期，不等于真实热点运行中。 |
| **12-12 装载后验收尾款** | **执行中，8/9 已结**。**已结**：C1／C2／C3 三项验收工具缺陷（selftest 79/79、DS 124/124、12-12 回执复跑 3 FAIL→0）；**B1** `/news` 真实浏览器 19/19 ＋ 12-14 08:30 复跑 **22/22**（第 4 条三格全 PASS，真实 `news-event`，不注入）；**B2** 回退演练 **24/24**；**A1** 90 天留存清理（12-14 16:30 post-market 自然轮 `retention.ok=true`、`cutoff=2026-09-15T08:31:32.813Z`、四类计数 0）；**A2** 真实 `usage`（`llmCalls=1`、input 4294／output 5098）；**A3** 采集账（`CollectionRun=1`、`startedAtSource="payload"`）。**剩 A4**（批3 摘要卡，被动；12-14 16:30 复核 `summaryJson` 非空仍 0）。 | 逐项判据、触发时机与明确不做的事见 [装载后验收尾款与执行清单](history/2026-12-12-装载后验收尾款与执行清单.md)；C1／C2／C3 的代码级改法见 [装载守卫判据修复方案](history/2026-12-12-装载守卫判据修复方案.md)；B1 脚本 `test-script/news-browser-b1.mjs`、B2 脚本 `scripts/verify-rollback-rehearsal.mjs`。**本轮只改宿主机脚本与测试，未装载、不影响容器**。**不排期、不制造事件**；未取得就写「未出现」。 |

> CR10-55 与 W4 的生产判据已过，移入 §[已闭事项索引](#已闭事项索引)；逐项证据保留在该索引。

> 其余 CR10 项均已闭或已装载；逐项结论与证据见 §[已闭事项索引](#已闭事项索引)。W1 正式代理已决策保持为空，不再作为欠账。

## 自然观察与外部边界

这些条目不是当前代码回归，不进入逐轮阻塞清单；不得为追求全绿放宽闸门、删除豁免或制造故障。

**处置口径（2026-12-01 拍板：一律转被动观察）**：本节与「延期与非阻塞登记」里的观察项**都不是待办、不排期、不设截止、不占前向计划**；日常使用中撞上对应现象时随手记一条（时间、读数、判据位），没撞上就如实留“未出现”。它们**不构成项目未完成**，也不阻塞任何主线。**不得为消账制造失败、注入延迟、合成事件或重复购买上游请求**——这条纪律本身比结清这些项更重要。

| 档 | 项 | 做法 |
|---|---|---|
| **已取得** | W4 四态展示 | 12-07／12-08 自然命中（失败当天单类页与全量页均已读到）；根因 CR10-55 已修复、**已装载复探通过**（12-08 15:35）。不再等自然窗口 |
| **纯被动** | CR10-6、CR10-8①、OPT-3、C1、C3、bond 仪器盲区、E-数据健康账、CR10-29 取消／竞态、R21 连续多日 | 不安排任何动作；撞上即记，撞不上不记。CR10-6 的 `inconclusive` 不因时间流逝改判。R21 已取得 12-13／12-14 连续两日通过，后续自然轮按被动观察记录。 |

| 项 | 保留口径与判据 |
|---|---|
| **OPT-3 `diverged/stale`** | `agree`、`noSecondSource` 已由主人亲眼验收。`diverged` 要两源真分歧，`stale` 要一次真刷新失败；自然出现才记录，否则继续标未验。 |
| **C1：③ 的 us 主源格** | 已归因为 yfinance 侧 429。出现即记录，不设截止、不排自动化、不重试。 |
| **C3：少于三位分析师的真研报** | 离线判别力已验，实机一眼仍留观察。不得用假研报或修改输入制造。 |
| **hk 覆盖面** | CR9-26 本体已闭，不是“hk 仍 0 行”。CR10-42 已验证并接入 HKEX 官方四类完整备源；新浪到货量与东财/HKEX 的覆盖差仍是诊断边界，不得把 2,806 行当作完整名单。11-25 自然轮 hk 4,596 行由 HKEX 备源交付；11-28 为 4,754 行。 |
| **fund 自然批次失败** | 自然轮曾出现部分批次失败；后续真实轮只读完成账本与成因位，不用手动补跑冒充自然验收，也不放宽闸门。 |
| **bond 仪器盲区（未立案）** | 11-03 曾见大量未更新但 `failedBatches=0`，说明“没更到 ≠ 更失败”。当时明确另案、不归 CR10-8；没有后续关闭记录，旧数字不是现值。 |
| **东财与外部源** | IP 限流、上游不可用属长期外部约束；已有多源降级、限速与熔断缓解，不列成当前代码回归。 |
| **无备源腿与同族熔断（CR10-44 承接）** | 修复只做“无备源腿前置 + fund 名单改归 `akshare-obs`”，不放宽熔断阈值、不缩短冷却、不加重试、不放宽缩水闸；外部源态与本地放大器叠加不写成纯代码回归。 |
| **热点 SSE 跨日期混合（CR10-41 已修）** | 已按事件 `rows` 跨日整表替换、同日按 id 去重，正式 Web 已装载；11-29 B2 真实 Chrome 已验 SSE 建立/离开即关。自然 `digest` 跨日已于 12-03 08:30 结清；真实热点运行中自然取消／竞态仍开放。 |

## 延期与非阻塞登记

| 项 | 当前登记与触发条件 |
|---|---|
| **R22／R23（2026-12-11 已实施 A1–A9／B1–B7，同日装载并真实链路验证）** | **已装载、已真实链路验证；仅剩阶段 C**。R22 A1–A9：证据链、结构化序列化、回答契约、全局个人档案＋默认新手、会话决策上下文、评估集、技能 `hybrid`＋温度覆盖；A6／A7 合并迁移 `20261211090000_r22_investor_memory`。R23 B1–B7：五领域受控标签、共享采集与截断前事件投影、原始资讯与证据回链、简报幂等与预算、90 天清理；迁移 `20261211120000_r23_news_subscription`。该次装载为 `r22r23-1211-cand`／迁移 14；12-12 五批计划后正式为 `r23r24-1212-cand`／迁移 15（最新运行态以顶部当前状态为准）。装载后真实链路查出并修掉 2 个真实缺陷（简报窗口错位、决策上下文漏抽＋误抽）。**仅剩 C 阶段**（7 天周比较／30 天主题快照／条件式情景），触发条件＝积累到真实历史，当前只建表不产出，不用合成事件补齐。真实 LLM A/B 与 bad-case 评估只留手动脚本。详见 [AI-ENHANCEMENTS.md](AI-ENHANCEMENTS.md) §6.1 与 [PLAN.md](PLAN.md) R22／R23。 |
| **OPT-2 阈值与刀4（2026-11-30 已拍板：冻结）** | 阈值 `NEWS_DEDUPE_MIN_SIM=0.5`／`NEWS_DEDUPE_MIN_OVERLAP=0.8` 冻结，刀4 四路不启用。**12-01 18:30 零出网复盘已做，结案＝维持现状**：`mergedPairs` 11 对全为同事件、未见误合；`nearMiss` 2 对为边界漏合；`boardPaths` `byName=1` ⇒ 令牌已拿到，板块成分全空源于东财概念腿 `other` 失败后转新浪且板块名未匹配，不是令牌争抢。阈值与刀4 一字未动。见 [12-01 报告 §6.4](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md)。 |
| **W1 正式代理（2026-12-01 决策结案）** | 正式实例继续不配 `HTTP_PROXY`／`HTTPS_PROXY`，保持 `NO_PROXY=127.0.0.1,localhost,::1`。隔离实网验证已于 11-29 通过（[报告](history/2026-11-29-W1显式代理隔离实网验证.md)）；**W1 正式自然证据不再作为欠账**。未来若正式启用代理，另开窗口重取自然证据。 |
| **CR10-48 扩展（2026-12-01 决策结案）** | **不做 `r_` 全量试验**（4,596 只全量刷新／长期配额）。已装载的实时区现价修复保持；分时与日K 继续走延迟 `hk` 符号（端点不接 `r_`，已实测 200 空体），`r_` 长期配额与全量刷新可行性仍记为未验证，不再单独排期。 |
| **根 README p6 口径** | **A2 已闭**：根 `README.md` 已更正 `test_p6_mcp.py` 非离线口径；未运行该实网套件。 |
| **凌晨调度是否改期（11-27 复核；2026-11-30 已拍板：不改）** | **维持同步 02:00、备份 03:30 每天跑**，不改期、不加星期门；备份保持每天。重开条件（任意一条）：明确要求周末完全不碰上游／搬迁 VPS 后调整时段／长期无法保证 02:00 前开机且希望换窗口。重开时须同批改 cron、启动补跑星期门、`legStaleness` 与 W3 补试边界四处。见 [三项边界决策](history/2026-11-30-三项决策-调度-OPT2-远程部署.md)。 |
| **R21 异机／异地加密备份（2026-12-05；功能已交付，12-06／12-08／12-12 补传，12-10／12-11 失败已修，12-13／12-14 连续两日自然复跑通过）** | **B2 + restic 已打通并实证可恢复**；调用层、七场景与补传读数见 §[R21 备份明细](#r21-备份明细)。12-06 11:29:56 首次开机补传 `9f95f5c5…`（`dataAdded=78,922,969 B`）；**12-08 14:43 补传 12-07 快照 `4f26b9d2…`（`dataAdded=80,643,486 B`）后复核阶段被旧脚本误杀，15:14 由加固脚本复核通过**。**12-10／12-11 两次失败已归因并修复（12-12 深夜）**：`Resolve-Python` 命中的是 Store 占位符（非交互 exit 9009），改实证式解析后补传 4 份，**远端该 tag 6 → 10 份**，逐份复核 `integrity=ok`；详见 [R21 补传解释器修复](history/2026-12-12-R21补传解释器修复.md)。**12-13／12-14 04:30 计划任务连续两日自然复跑通过**：均准点、`LastTaskResult=0`、`python 采用 …venv…`、整链到 `EXIT 0`、`sha256` 独立复核一致，远端该 tag **11 → 12 份**；⇒ ②「准点」已取得连续两日自然证据，「连续多日」继续观察（最近已记账截至 12-14）。**状态现值**：①restic 密码已于 12-06 由主人确认手动独立保存；②准点连续两日通过（12-13／12-14），后续按被动观察记录；③恢复按约束手动抽查，12-05 已实证一次，属既定边界。清理需 `deleteFiles`，**按 CONSTRAINTS §D 不自动 prune**，要清须单独授权并先跑取回验证。 |

### R21 备份明细

**12-05 首次实证**：仓库 `d1135bc0a0`（`us-east-005`）。源快照 `dev-20261205-084153.db` 78,909,440 B／SHA-256 `149BBB69…C65DB1`；上传 50s、压缩后 31.17 MiB；取回 7m44s（约 165 KB/s），取回文件 SHA-256 与源全等；恢复到一次性独立卷后 `integrity=ok`、16 表、`Product=45,906`、迁移 12、逐表行数全等；零扰动（正式库 `e3fc842e…`、两镜像 ID 与容器 `StartedAt` 全程不变）。

**调用层与七场景**：`scripts/backup-upload.ps1`（`6aa09b7`，354 行／SHA-256 `AED3760F…FF09`）已验证上传、去重 296 B、失败 state 拒传、`lastRun` 不匹配拒传、非法 `lastRun` exit 2、损坏快照拒传、DryRun。计划任务 `InvestManager-B2Upload` 每日 **04:30** 已注册，12-05 23:49:10 首次实跑 `LastTaskResult=0`；运行手册见 [backup-runbook.md](backup-runbook.md)。

**12-06 首次自然补传**：宿主 11:17:49 开机（04:30 未开机，任务靠 `StartWhenAvailable` 补跑）；DS 11:18:56 启动补跑生成 `dev-20261206-111846.db`（78,909,440 B／SHA-256 `035C6D66…3E9DED`，`integrity=ok`、`Product=45,924`、迁移 12）；任务 11:25:32 触发、11:29:56 完成上传，远端新增 snapshot `9f95f5c5…`，`dataAdded=78,922,969 B`（新数据，非去重跳过）。

**12-08 补传与脚本加固**：本地最新 `dev-20261207-205459.db`（80,629,760 B／SHA-256 `4AE1A0F9…AC1A`，`integrity=ok`、`Product=45,924`、迁移 12）；旧脚本 14:42:58 补跑，14:43:03 已将快照传成 `4f26b9d2…`（`dataAdded=80,643,486 B`），但复核阶段 `TLS handshake timeout` 被 PowerShell 原生 stderr 包装成终止错误，`LastTaskResult=1` 且台账未落。加固后 `scripts/backup-upload.ps1`（559 行／25,946 B／SHA-256 `9849C390…5E1E`，UTF-8 BOM）：原生 stderr 隔离、复核 4×10s、`pendingVerification`、`backups/upload.log`；15:14:12 按 pending 跳过重传，15:14:35 复核通过，`lastUpload` 前移，远端 5 份。**截至 12-08，准点 04:30 与连续多日尚未取得自然证据；后续 12-13／12-14 已连续两日取得，见下。**

**12-10／12-11 补传失败**：12-09 09:40 上次成功上传后，远端在管 **6 份**。12-10 14:16:18 本地生成 `dev-20261210-141607.db`（81,063,936 B，`backups/state.json` 最后成功 `lastRun`，`kept=7`）；12-10 14:20:58 与 12-11 08:44:47 两次计划任务运行均 `LastTaskResult=2`，`backups/upload.log` 记录 `python.exe` 未找到（Windows Store alias）并 `EXIT 2`，**12-10 快照尚未上传**。

**12-12 修复与四份补传（已结清）**：解释器改为**实证式**（逐个候选真实跑 `import sqlite3`，退出码 0 才采用；命中项目 venv `sqlite 3.49.1`），并新增 `-SpecificSnapshot <文件名>` 做手工补传（只跳过「与 `lastRun` 对齐」，其余护栏一律不放宽，且**担保降一档并打 WARN**——`state.json` 的 `ok=true` 只担保最新一轮）。补传 4 份：`dev-20261210-141607.db` → `28490b19…`、`dev-20261211-162441.db` → `02bb8e9e…`、`dev-20261211-173221.db` → `c271d2c1…`（`dataAdded=2,803,430 B`，去重生效）、`dev-20261212-183504.db` → `0a571f0d…`。**远端 `--tag invest-manager-db` 由 6 份增至 10 份**。逐份读数、三条反例、两个 PowerShell 坑见 [R21 补传解释器修复](history/2026-12-12-R21补传解释器修复.md)。

**12-13 04:30 计划任务自然复跑（修复后首个自然证据，通过）**：`LastRunTime=2026/12/13 4:30:01`（**准点**）、`LastTaskResult=0`、`NumberOfMissedRuns=0`。`upload.log` 于 04:30:03 打出 `python 采用 …\data-service\.venv\Scripts\python.exe（sqlite 3.49.1）` ⇒ 实证式解析在「PATH 被裁剪＋非交互」的计划任务环境里同样命中项目 venv，**不再落到 Store 占位符**。整链走完：目标 `dev-20261213-033000.db`（81,063,936 B、距 `lastRun` 偏 11s）、只读校验 `integrity=ok Product=45962 migrations=15`、`sha256=ECA7B34E…`、04:32:23 得 snapshot `9148d38c…`、04:32:29 远端复核通过（该 tag **11 份**）、台账前移、`EXIT 0`。**独立复核**：自己重算 `Get-FileHash` 与台账逐字相同；`history` 10 条、`pendingVerification=null`。⇒ ②「准点 04:30」的**第一枚自然证据已取得**；「连续多日」仍需继续观察，不据此销账。

**12-14 04:30 计划任务自然复跑（连续第二日，通过）**：`LastRunTime=2026/12/14 4:30:01`、`LastTaskResult=0`、`…venv（sqlite 3.49.1）`、整链 `EXIT 0`、远端该 tag **12 份**、`sha256` 独立复核一致；同日 D2 继续 `daily/ok`（03:30、`trigger=daily`、`ok=true`、`judge_backup_fresh` 判 `problems=[]`）。⇒ 连续两日自然复跑通过；后续按被动观察继续记录，不据此声明“连续多日”已完结。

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
| CR10-7、9～17 | 写链 token、origin 守卫、覆盖面尺、重复码仪器、A 股超时、crypto 去重、`/products` 探测预算均已闭。CR10-17 的 P5 空表受控档已闭，真实研报与真实 LLM 已由 round4 验收。 | [C35/C36](CONSTRAINTS.md)、[#95 去重定档](history/2026-11-12-95去重定档与数据补刷.md) |
| CR10-18～22 | 空壳备份检测、美股配置恢复、三枚写入口守卫、美股全量和备份失败残留均已闭；CR10-21 完成 crypto 真去重。 | [空壳备份明细](history/2026-11-14-cr10-18空壳备份历史明细.md)、[美股乙轮](history/2026-11-12-cr10-20-r20-美股乙轮明细.md)、[CR10-22 明细](history/2026-11-12-cr10-22-备份失败残留修复.md)、[11-13 自然轮](history/2026-11-13-0200自然轮读数.md) |
| CR10-23～28、30 | 部分失败不推进账本；restore 校验与回滚；研报容量满不伪装 running；空报价保留最后有效价；日 K 尾部复查；腾讯异常归一；CR10-29 的 B2 普通链路与跨日子项见下行；CR10-30 的 missing-snapshot 检测。 | [阶段1明细](history/2026-11-12-cr10-23-30-阶段1定向修复明细.md)、[CR10-27](history/2026-11-13-cr10-27-尾部复查实现.md)、[CR10-28](history/2026-11-13-cr10-28-腾讯异常归一.md)、[隔离验收](history/2026-11-14-cr10-29-32-隔离修复验收.md)、[B2 验收](history/2026-11-29-B2正式环境真实浏览器验收.md) |
| CR10-31～34 | 隔离冷启动、回环绑定与 token 链、Docker 同源写 403、Web 刷新进度目录权限均已闭；CR10-31 不冒充完整七套，CR10-32 的浏览器证据为合成数据，CR10-33 只结清 Origin 专项。 | [隔离验收](history/2026-11-14-cr10-29-32-隔离修复验收.md)、[阶段 B](history/2026-11-15-全新空卷初始化与分级验收方案.md#阶段-b-执行记录2026-11-15) |
| CR10-35～39 | D 确定性失败与验收仪器、只读 WAL 恢复、us 异常短页、自然取证仪器与周末语义、同页重试均已处理；CR10-39 的 11-21 自然失败不改写，后续由 CR10-40 的完整快照事务替代。 | [11-15 方案](history/2026-11-15-全新空卷初始化与分级验收方案.md)、[11-21 方案](history/2026-11-21-自然失败归因与完整快照事务方案.md) |
| CR10-40～44 | 完整快照事务与提交隔离、CR10-41 跨日混行、us 空名回退与 HKEX 官方备源、名称边界与刷新进度归属、同族熔断连坐修复均已闭；CR10-44 十枚契约于 12-01 重采销账。 | [CR10-40](history/2026-11-21-自然失败归因与完整快照事务方案.md)、[CR10-42](history/2026-11-22-CR10-42-us空名回退与HKEX官方备源.md)、[CR10-43](history/2026-11-22-CR10-43-名称边界与刷新进度归属.md)、[CR10-44](history/2026-11-23-CR10-44-同族熔断连坐与无备源腿.md)、[重采](history/2026-12-01-CR10-44十枚契约重采.md) |
| CR10-45 | 副本机 dev Docker 实例首日取证完成；同步格 `partial_failed` 为副本机 DNS 自伤，不进入正式 E；原始回执本机未独立复核。 | [副本取证](history/2026-11-24-本机dev副本实例与首日取证.md) |
| CR10-46 | E 拆双轨：E-调度 11-25／11-30 两次全过；E-数据转来源健康账，不再一票否决。 | [CR10-46 方案](history/2026-11-24-CR10-46-双轨验收与带缺口推进方案.md)、[11-25](history/2026-11-25-自然窗口全过与E-调度闭环.md) |
| CR10-47～48 | 收益率曲线新旧列名兼容、期限清单同步；港股实时区 `r_` 现价修复并盘中复测通过；`r_` 全量试验已决策不做。 | [E3 与解绑](history/2026-11-25-E3唯一实例与解绑验收.md)、[CR10-48](history/2026-11-25-CR10-48-港股实时档r_前缀试跑与最小修复方案.md) |
| CR10-49 | 美股名单持久化续跑、按 `snapshotId` 幂等发布、collecting 语义与刷新隔离已装载，11-27 自然 02:00 验收通过。 | [装载任务书](history/2026-11-26-CR10-49装载与IPv6默认值收敛任务书.md)、[方案](history/2026-11-26-CR10-49-美股名单持久化续跑与幂等发布方案.md) |
| CR10-50 | 开发态回调默认值改 `127.0.0.1`，避免 IPv6 空端口 2s 等待；随 CR10-49 同窗落码，未单独重建镜像。 | 当前源码与 `test_cr10_50_loopback_defaults.py` |
| CR10-51 | `collecting` 终态收尾修复于 11-30 自然轮取得 `collecting → completed`，`finalizedFrom=collecting`；11-28 派生收尾不改写。 | [11-30 报告](history/2026-11-30-自然窗口与CR10-51收尾验收.md) |
| CR10-52 | 刷新摘要持久化与按 `runId` 分槽；11-30 装载，12-01 第一层落盘全等、第二层重启恢复通过。 | [12-01 报告](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md) |
| CR10-53 | 启动补跑 DNS 有界等待；12-04 装载，12-05 08:43 取得 `catchupDnsWaitS=29.0`／`catchupDnsReady=true`，结清。 | [12-05 验证](history/2026-12-05-CR10-53启动补跑DNS竞态验证.md)、[12-04 装载](history/2026-12-04-CR10-53装载记录.md) |
| CR10-54 | 流式回答期间切换／新建／删除当前会话的客户端竞态；代码修复 `8dc72d6`，正式 Web 装载 `cr1054-1206-cand`，真实 Chrome 两组复现通过（A→B、删除流式中当前会话）。 | [装载与复现](history/2026-12-06-CR10-54装载与真实浏览器复现.md) |
| CR10-55 | 单类页误报他类不可用；代码修复 `staleNotes` 的 `scope`，12-08 15:35 Web-only 装载 `cr1055-1208-cand`，单类页与全量页两条 API 判据复探通过，冒烟 8/8。 | [12-08 记录](history/2026-12-08-W4单类页误报修复与B2上传加固.md) |
| W1～W5 | W5 经 11-27 16:30 自然轮验收；W1～W4 于 11-27 23:38 成套装载；W2／W3 由 12-01 轮自然命中；W1 正式代理决策保持为空；**W4 由 12-07／12-08 自然命中**，并暴露 CR10-55 单类页误报（已装载并复探通过）。 | [实施记录](history/2026-11-27-W1-W4实施记录-按源族出网与失败透明.md)、[装载任务书](history/2026-11-27-W1-W4装载任务书.md)、[W1 隔离](history/2026-11-29-W1显式代理隔离实网验证.md)、[12-08 记录](history/2026-12-08-W4单类页误报修复与B2上传加固.md) |
| 周末启动补跑星期门 | 11-29 修复、11-30 装载；12-05（周六）22:30 宿主重启自然命中：`catchUpSkipReason="weekend（Saturday）"`、`lastRun`／磁盘 `lastAttemptDate` 仍 12-04 ⇒ 当日零 pipeline、零上游重买。**当日结论与证据保留**；**2026-12-26 方案 A 起该星期门已被新鲜度判据取代**（周末不再一律拦截，数据陈旧则照常补跑，见 §2026-12-26）。 | [12-05 报告](history/2026-12-05-R21备份调用层落地与周末星期门自然验证.md)、§[周末星期门明细](#周末星期门明细) |
| CR10-29 跨日 | 12-03 08:30 自然盘前轮取得 `digestChangedDate=true`、5 行。**只结清跨日**；自然取消／竞态未取得，按上表被动观察。 | [12-03 记录](history/2026-12-03-CR10-29跨日取得.md) |

### 周末星期门明细

- **症状**：11-21（周六）、11-22（周日）、11-29（周日）三次启动补跑各真跑一轮 pipeline。**修法**：新增 `_is_scheduled_weekday()`（`hotspot/scheduler.py:227`），`_reached_schedule_today()` 与 `_catch_up_decide()` 过同一道门；周末早退写独立原因“weekend…仅 mon-fri”。
- **自然验证（12-05 周六）**：22:30:04 主人从开始菜单重启（系统日志 1074，非为取证制造）；22:31:43 容器启动后读得 `catchUpSkipReason="weekend（Saturday）：hotspot 调度仅 mon-fri，启动补跑不代跑"`、`runs=0`、`lastRun=2026-12-04T16:31:01+08:00`、磁盘 `lastAttemptDate=2026-12-04` ⇒ 当日零 pipeline、零上游重买。判据不靠 `runs=0`（进程内计数重启必归零），靠三条跨重启成立的读数。
- **易混读**：同步侧 `skippedReason` 同刻为 `catchup: already attempted today`，那是 `sync_scheduler.py:1456` 的另一条早退分支（12-05 08:43 已跑过），**不是星期门**；同步调度本就每天跑、没有星期门。
- **现行口径（2026-12-26 起）**：上述 `_is_scheduled_weekday()`／`_reached_schedule_today()` 已删除，启动补跑改按新鲜度判定，见 §[2026-12-26 启动补跑按新鲜度检查](#2026-12-26-启动补跑按新鲜度检查方案-a)。

### CR10-45 副本取证摘要（2026-11-24）

> 完整档案见 [本机 dev 副本实例与首日取证](history/2026-11-24-本机dev副本实例与首日取证.md)。**本机未收到副本机原始回执**，以下读数为副本机记录，仅作机制诊断，不进入正式 E。

- 另一台机器上的独立 Compose 实例，空卷初始化（Product 0 → 43,240，迁移 12）；02:00 自然首轮 `partial_failed`（crypto 为副本机 `dns:` 自伤），fund／stock／bond／hk／us 到货；03:30 备份与恢复通过；08:30 热点 5/5；实时监听 239 轮／940 行。
- **边界**：同步那格未过，不能判 E；空卷首轮 `existingCount=0`，不能用于证明 70% 缩水闸；原始回执未随 Git 迁移，不补证、不重买上游。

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

`/products` 属 `EXPENSIVE`，默认计划排除，只有显式 `--only /products` 才执行；单条探测预算为 600s，不得退回旧 180s。**CR10-44 十枚契约已于 2026-12-01 重采并通过**：10 枚均 200、非 200＝0、消失键＝0，`capturedAt` 全部落到 2026-12-01；`/products` 的 stock 分支当日被 W2 fail-closed 挡成空数组，改用同 Product 模型的 hk 健康分支取行面。**11-22 的 10/10 是历史读数，不再称现值。** 该结果只证明所采键面未回退，不证明字段类型、值语义、所有数组行或 us/hk 集合等价，也不替代正式装载与自然验收。详见 [重采报告](history/2026-12-01-CR10-44十枚契约重采.md)。

**12-09 CR10-56** 改了 `akshare_provider.py`（`/fund/holdings` 空态与 `/fund/report` 可选 `industryNote`），按本节第 2 条把 12-01 的十枚快照登记进 `KNOWN_STALE_SNAPSHOTS`；键面只有 `/fund/report` 多这一枚可选键，未为此在冷却期买现场探针。下次人工窗口 `window_contract.py --live --write` 重采后整块销账。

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
- 11-15 旧副本轮与 round2/round3 的原始回执保留，不得混用；最终通过以 round4 七套 `ALL DONE` 为准（见 §[已有证据明细](#已有证据明细)）。不得用 P0 冷启动、fixture 或 P5 冷启动 11/11 补齐。

### 闸5：改后探针与装载

- dev uvicorn 不加 `--reload`。
- 凡以“实测”为证据的改动，必须有改后探针，证明新行为已在当前运行进程生效。
- 重启后确认监听 PID 已变化，且新日志无 `10048`；旧进程仍健康不能证明新码装载。
- 旧“现值”绑定旧进程；进程消失后装载结论失效，必须重读。
- 改 route 后第一次请求可能由旧 handler 或首编译承担；首请求不算改后探针，必须复探。
- 期待自然调度证据前先确认进程在场。任务有 `misfire_grace_time=1800`：短睡可迟到补跑，超过后可能丢腿，不能沿用“绝不补跑”的旧口径。

## 本轮完成定义

**建设完成**：P0–P7 主功能与既定集成仍按 [新方案 A～E 及完成定义](history/2026-11-15-全新空卷初始化与分级验收方案.md) 与 round4 七套等各自判据读；后续修复轮不得倒推主功能未完成。

**CR10-54～56 确定性收尾（截至 2026-12-09，历史基线；当前状态见本文件顶部，R22／R23 与 12-12 去重另见对应专节）**：

- CR10-52、CR10-53 已结清；12-06 四包已装载。
- **CR10-54 已闭**（`8dc72d6`，`gate1-164-1206-2039.out`；正式 Web `cr1054-1206-cand`；真实 Chrome A→B 与删除流式中当前会话均通过）⇒ 客户端旧流写入竞态不再欠账。
- **CR10-55 已装载并复探通过（12-08）**：`staleNotes` 增加 `scope`，单类页只报本类；定向 **57/57**、全量 Web **777/777**、tsc 0，负向验证可精确翻红。15:35 Web-only 装载 `cr1055-1208-cand`；`hk` 单类页只剩本类 `degraded`，`stock` 单类页只剩本类 `failed`，全量页仍报 stock／bond `failed`；冒烟 8/8。**展示层判据已过**。
- **CR10-56 已装载并复探通过（12-09）**：基金空态/行业 partial；DS 定向 160/160＋21/21、全量 Web **787/787**、tsc 0，`gate1-170-1209-1910.out` 全绿；C34 五条反向验证均精确翻红后还原。正式 DS／Web `cr1056-1209-cand`（`32857529887d`／`7af7318f5163`），隔离 35/35、冒烟 8/8；`018392` 当前不冷却态实测两处灰色空态，本机与 Tailscale 入口一致。冷却／partial amber 未取得自然窗口，仅单测覆盖。
- 四包生产自然分支：WP1 经理失败、WP2 实际 FC 会话归属、WP3 真实事件源失败未取得；WP4 真实 Chrome 已取得会话列表、A→B、删除当前会话与空态，根 loading、列表加载失败重试、删除失败分支未取得 ⇒ 不得写“四包已生产验证”。
- **W4 已由 12-07／12-08 自然命中**（失败当天四态已取得），并暴露 CR10-55；CR10-29 取消／竞态仍未出现 ⇒ 按被动观察照记，不制造条件。

**12-06 四包自身闭环**：代码＋离线门禁＋装载已完成；生产自然分支另账，未取得前只能写“已装载，未生产自然验证”。

**CR10 修复轮闭环**须同时满足：

- 无开放确定性代码项（CR10-54 已完成代码、离线验收、正式装载与真实浏览器复现；**CR10-55 已完成代码、离线测试、正式装载与两条 API 判据复探**；**CR10-56 已完成代码、离线门禁、正式装载与 `018392` 当前态复探**）；
- CR10-54 的正式 Web 装载与两组真实浏览器复现均已取得（`cr1054-1206-cand`）；
- CR10-55 的正式装载与复探已取得（`cr1055-1208-cand`）；
- CR10-52／53 与四包的装载、自然验证边界分别记账，不以装载冒充自然证据；
- W2／W3／W4 均已自然命中；W4 的 CR10-55 修复已装载并复探通过；
- W1 未启用正式代理则保持“隔离已验证、正式未配”；
- 被动观察项不阻塞闭环，但不得写成已验。

确定性修复可先交付；上述未全过时，不得写“CR10 修复轮已闭环”或“全部经自然轮验证”。开放的自然观察和对外开放前置继续保持真实状态。
