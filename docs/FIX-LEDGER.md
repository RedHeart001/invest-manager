# 修复账本（FIX-LEDGER）

> **职责**：逐项状态、验收欠账和有效判据的唯一来源。发现原文见 [CODE-REVIEW.md](CODE-REVIEW.md)；长期价值事件报告见 [history/](history/)。
> 普通旧状态由 Git 保存，不再逐轮机械归档。历史读数必须带原日期，不得冒充本轮实测。

## 当前状态

| 项 | 当前结论 |
|---|---|
| 轮次 | **CR10**；CR10-52、CR10-53 已结清；**CR10-54／55／56 已闭**。**R22 A1–A9／R23 B1–B7 已装载并真实链路验证**（`r22r23-1211-cand`，迁移 14）。**12-12 五批计划（摘要卡／最新资讯区块／采集账与来源失败上屏／LLM 用量账本／设计稿差异收口）已全部实施、已装载**：正式 DS＝Web＝`r23r24-1212-cand`，迁移 **15**；第一回退＝`r22r23-1211-cand`。详见 §12-12。 |
| 已有证据 | round4 七套 ALL DONE、真实 LLM 与完整研报已通过、正式库完整性 `ok`／冒烟 8/8；网络加固 11-24 落地。11-25／11-30 自然窗口各四项全过；12-01～12-13 的 CR10-52／53／54／55／56、四包装载、B2 补传与旧栈清理、**12-11 R22／R23 实施＋装载＋真实链路验证**、**12-12 去重、小修、订阅标签校验与五批计划**、**12-13 R21 修复后首个自然复跑＋D2 消解**、**12-14 08:30 盘前自然轮 B1 第 4 条／A2／A3 三项全过**、**12-14 04:40 R21 第二日＋D2 复核**、**12-14 16:30 盘后自然轮 A1 通过**均已记账。明细见 §[已有证据明细](#已有证据明细)。 |
| 执行依据 | A–D 以 [全新空卷初始化与分级验收方案](history/2026-11-15-全新空卷初始化与分级验收方案.md) 为准；**E 的验收口径自 2026-11-24 起由 [CR10-46 双轨验收方案](history/2026-11-24-CR10-46-双轨验收与带缺口推进方案.md) 承接**（E 拆内部/外部双轨、带缺口推进、时间盒），11-15 原文保留不删。操作前先读全局护栏，每步独立留证。 |
| 当前动作 | **12-14 16:30 post-market 自然轮：A1 通过**（`retention.ok=true`、有 `cutoff`、`trigger=post-market`；四类计数 0 属预期）⇒ **8/9 已结，只剩 A4（被动）**；判据见 [执行清单 §9.7](history/2026-12-12-装载后验收尾款与执行清单.md#97-唤醒回执)。**12-14 04:40 R21＋D2 已回填**：R21 连续第二日准点、`EXIT 0`、远端 12 份；D2 继续 `daily/ok`；`Product` 45,962→46,002 已查清（fund +41/-1，`004076` 下榜），46,002 为新基线。16:30 `NewsBriefRun` 第 4 行 `llmCalls=0`／digest 全 `degraded`，另记不归因。12-14 02:00 同步 `partial_failed` 属来源健康账。**未为凑绿做任何伪造**。 |
| 目标形态 | 个人本机使用；本机 Docker Compose 为最终日常运行形态，仅回环访问，不对公网开放。开发与 Docker 不得同时写同一数据库。空库初始化后在单独授权的白天窗口做首次全量同步/行情刷新，不必等 02:00；完整七套写独立验收副本，不直接写日常正式卷。 |
| 验收欠账 | **E-调度已闭**（11-25、11-30 两次全过）。**E-数据按 CR10-46 转来源健康账**，历史缺口逐类登记，不阻塞流程。**CR10-29 跨日子项已于 12-03 08:30 结清；自然取消／竞态未取得，转被动观察**。W2／W3 已由 12-01 自然轮命中；**W4 已由 12-07／12-08 自然命中**，并暴露 CR10-55 单类页误报（代码已修、已于 12-08 装载复探通过）。**四包生产自然分支另账**，见下。 |
| 交付边界 | CR10-40～53 与 W1～W5 的既有装载记录不改写；失败分支未获自然证据的项继续保持真实状态。12-06 四包已装载，但真实研报路径与 WP1～WP3 生产分支未验；WP4 真实 Chrome 已取得会话列表、A→B、删除当前会话与空态。CR10-54 两组真实浏览器复现、CR10-55 与 CR10-56 装载复探均不冒充四包自然轮；CR10-56 冷却／partial amber 未取得自然窗口，仅单测与契约覆盖。12-08 已清理旧 verify／accept 栈、旧容器、测试卷与恢复卷。**R22／R23 的真实链路验证是一次手动触发，不替代 08:30／16:30 定时窗口的自然证据；R23 阶段 C（7／30 天趋势与情景）仍需真实历史，`ThemeSnapshot`／`Scenario` 只建表不产出。** |

自然观察项不阻塞确定性修复交付，但不得因此写成已经观察通过。round4 的完整七套、真实 LLM 与真实研报证据只覆盖其验收范围，不能替代后续真实容器、正式装载和自然调度证据；fixture、合成回调或人工补跑也不得冒充相应自然结果。

### 已有证据明细

- **round4 七套 ALL DONE**：18/18、25/25、65/65、37/37、23/23、26/26、18/18，真实 LLM 与 A 股/美股完整研报已通过。
- **正式库（2026-12-12 装载后现值）**：迁移 **15**、完整性 `ok`、冒烟 **8/8**；`Product=45,962`、`NewsItem=52`、`ChatMessage=99`、`HotspotDigest=173`、`CollectionRun=0`、`NewsBriefRun=2`。（12-06 装载后曾为迁移 12／`Product=45,924`／`HotspotDigest=123`。）
- **11-25 自然窗口四项全过**：见 [11-25](history/2026-11-25-自然窗口全过与E-调度闭环.md)。
- **11-30 自然窗口四项全过**：02:00 同步六类 43,997（02:26 `collecting → completed`，CR10-51 结清）、03:30 备份与独立恢复、08:30 与 16:30 热点各 5/5；见 [11-30](history/2026-11-30-自然窗口与CR10-51收尾验收.md)。
- **12-01**：CR10-52 两层通过；十枚契约重采销账；见 [12-01 报告](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md) 与 [重采报告](history/2026-12-01-CR10-44十枚契约重采.md)。
- **12-05**：CR10-53 真实开机验证、周末星期门自然验证、R21 调用层与首次恢复实证；见 [12-05 验证](history/2026-12-05-CR10-53启动补跑DNS竞态验证.md) 与 [R21 报告](history/2026-12-05-R21备份调用层落地与周末星期门自然验证.md)。
- **12-13 无人值守复核（首格）**：R21 **修复后首个自然复跑通过**（准点 04:30:01、`LastTaskResult=0`、`python 采用 …venv（sqlite 3.49.1）`、整链 `EXIT 0`、远端该 tag 11 份、`sha256` 独立复算一致）；**D2 消解**（03:30 自然 `daily`、`trigger=daily`、`ok=true`、`judge_backup_fresh` 判 `problems=[]`）⇒ 装载前置第 8 条从此自然转绿。同窗口顺手读到 12-13 02:00 同步 `partial_failed`（`stock` 整源不可用＋新浪降级超时、补试 `exhausted`），按来源健康账入账、旧数据保留。逐项读数见 [执行清单 §9.7](history/2026-12-12-装载后验收尾款与执行清单.md#97-唤醒回执)。
- **12-14 08:30 盘前自然轮**：B1 第 4 条（真实 `news-event`，22/22 PASS；停留第 2 页不刷回、出现「有新资讯，回到最新」、点击回第 1 页）、A2（`NewsBriefRun` 新行 `llmCalls=1`、`inputTokens=4294`、`outputTokens=5098`）、A3（`CollectionRun=1`、`startedAtSource="payload"`、`/api/news/feed` 的 `collection` 非 `null`）三项全过。该轮 `trigger=pre-market`、`newsEvents=55`、`ingested=5`、`finishedAt=2026-12-14T08:31:16`。逐项读数见 [执行清单 §9.7](history/2026-12-12-装载后验收尾款与执行清单.md#97-唤醒回执)。
- **12-14 04:40 无人值守第二格**：R21 连续第二日自然通过（准点 04:30:01、`LastTaskResult=0`、`python 采用 …venv（sqlite 3.49.1）`、整链 `EXIT 0`、远端该 tag **12 份**、`sha256` 独立复算一致）；**D2 继续 `daily/ok`**（03:30、`trigger=daily`、`ok=true`、`judge_backup_fresh` 判 `problems=[]`）。原检查点写死 `Product=45,962` 与实测 **46,002** 不符，已查明为 fund 30,759→30,799（+41/-1，`004076 国联安锐意成长混合` 下榜）、其余五类未变；按每 type 全量替换语义接受 **46,002** 为新基线，45,962 只是 12-13 快照值。明细 `.tmp/fund-diff-1214.json`。
- **12-14 16:30 盘后自然轮（A1）**：`retention.ok=true`、`cutoff=2026-09-15T08:31:32.813Z`、`trigger=post-market`、四类计数 0 ⇒ A1 通过，尾款 8/9。同一轮 `CollectionRun=2`、`NewsItem=128`、`ChatMessage` 99／`summaryJson` 非空 0（A4 未出现）、`Product=46,002` 未变。16:30 `NewsBriefRun` 第 4 行 `llmCalls=0`、4 条 digest 全 `degraded`，另记；A2 判据仍由 `news-brief:2026-12-14T00:30:00.000Z` 行（北京 08:30 盘前）满足。扰动：11:19:59 主机重启、14:41 容器整组重启（原因未取得），16:30 轮仍准点完成。读数见 [执行清单 §9.7](history/2026-12-12-装载后验收尾款与执行清单.md#97-唤醒回执)。
- **12-06**：四包装载、首次开机补传；见 [装载记录](history/2026-12-06-研报终态与会话反馈四包装载记录.md) 与下文 R21 明细。
- **12-06 CR10-54**：代码修复 `8dc72d6`；tsc 0、ChatUI **12/12**、全量 Web **772/772**、完整离线门禁 `gate1-164-1206-2039.out` 六步全绿；正式 Web 切到 `cr1054-1206-cand`，真实 Chrome 两组复现通过。见 [装载与复现](history/2026-12-06-CR10-54装载与真实浏览器复现.md)、[修复方案](history/2026-12-06-CR10-54流式会话竞态修复方案.md)。
- **12-07／12-08 W4 与 CR10-55**：连续两天自然复现单类页误报；代码修复 `staleNotes` 的 `scope`，定向 **57/57**、全量 Web **777/777**、tsc 0，负向验证可精确翻红；**12-08 15:34 构建 `invest-manager-web:cr1055-1208-cand`（`d2e2de1d3bfb`），15:35 Web-only 装载**，15:36 复探：`type=hk` 只剩本类 `degraded`、`type=stock` 只剩本类 `failed`、`type=all` 仍报 stock／bond `failed`，冒烟 **8/8**。12-08 B2 旧脚本补传后复核阶段误杀，加固脚本复核通过并前移台账；同日清理旧 verify／accept 栈、容器与卷。见 [12-08 记录](history/2026-12-08-W4单类页误报修复与B2上传加固.md)。
- **12-08 工程卫生**：清理 2,057 个合成测试临时目录（根 69／`data-service/` 1,988）；`scripts/gate.mjs` 把 DS 子进程临时目录隔离到 `.tmp/gate` 并跑后清理；C42／C43 登记 npm 锁文件与测试临时目录边界。完整门禁 `gate1-166-1208-1824.out` 全绿，跑后两处新增测试目录均为 0。见 [工程卫生收尾](history/2026-12-08-未闭环盘点与工程卫生收尾方案.md)。
- **12-09 CR10-56**：基金空态/行业配置 partial；DS 定向 160/160＋21/21、Web 全量 787/787、tsc 0，`gate1-170-1209-1910.out` 全绿；C34 五条反向验证均精确翻红后还原。**已装载并复探**：DS／Web `cr1056-1209-cand`（`32857529887d`／`7af7318f5163`），隔离 35/35、冒烟 8/8；`018392` 当前不冷却态两处灰色空态，本机与 Tailscale 入口一致。见 §[12-09 CR10-56](#2026-12-09-cr10-56-基金空态与行业配置-partial已装载并复探)。
- **12-11 R22／R23 实施**：实施前 `HEAD=056d3a3`；双容器 `healthy`、`RestartCount=0`，正式库 `integrity=ok`、16 表、迁移 12、`Product=45,972`、`HotspotDigest=158`。同日完成 A1–A9／B1–B7，`gate1-173-1211-1647.out` 六步全绿；新增迁移 `20261211090000_r22_investor_memory`、`20261211120000_r23_news_subscription`。**实施当时未构建／未装载，正式服务仍为 `cr1056-1209-cand`；同日后续装载与真实链路验证见 §12-11**。阶段 C 等 7／30 天真实历史。见 §[12-11 R22／R23 实施与离线门禁](#2026-12-11-r22r23-实施与离线门禁)。
- **12-12 重复轮子去重**：`/api/quote` 改走 `dsGet`（保留 400／501 透传、其余非 2xx→502、超时／不可达→503，预算仍为 `QUOTE_TIMEOUT_MS`）；五处 ingest POST 收敛到 `requireIngestToken`。定向 **61/61**、tsc 0；门禁 `gate1-188-1212-1400.out` 全绿（Vitest **936/936**、DS **1823/1823**、docs NEW=0／断链 0）。三处反向验证精确翻红后还原；**未装载**，正式服务仍 `r22r23-1211-cand`。见 §[12-12 去重](#2026-12-12-重复轮子去重与-ingest-守卫收敛已装载)。
- **12-12 搜索状态与资讯窗口小修**：搜索缓存键纳入排序、深链页码保留、查询默认贴合度／浏览默认涨幅并同步 URL；资讯 `date` 取北京时间当天实际最新窗口、run 与窗口同源、时间统一北京时间、订阅操作按操作 pending；档案保存／恢复／审批拆状态并补 `role="alert"`，价格小数位收敛到 `priceDecimals`。门禁 `gate1-193-1212-1617.out` 全绿（Vitest **960/960**、DS **1823/1823**、docs NEW=0／断链 0、selftest 46）；**未装载**，当时 `feed.events` 未动。见 §[12-12 小修](#2026-12-12-搜索状态与资讯窗口小修已装载)。
- **12-12 feed 去尾**：确认仓库外无 `/api/news/feed` 消费者后，移除 `feed.events`＋`limit`／`cursor`；读取层不再查全局 `NewsItem`，路由不再解析分页参数，页面不再传 `limit=20`。门禁 `gate1-195-1212-1632.out` 全绿（Vitest **960/960**、DS **1823/1823**、docs NEW=0／断链 0、selftest 46）；**未装载**。
- **12-12 订阅标签校验**：`validateSubscriptionTags` 要求标签组合至少含一个非 `product_type` 标签，只勾产品类型的订阅在保存入口即被拒（`web/lib/news-tags.ts`），资讯页表单同口径先拦；提交 `5027924`，门禁 `gate1-197-1212-1822.out` 全绿（Vitest **962/962**、DS **1823/1823**、docs NEW=0／断链 0）。**未装载**，正式服务仍 `r22r23-1211-cand`。见 §[12-12 订阅标签校验](#2026-12-12-订阅标签校验已装载)。

### 2026-12-06 自然同步

2026-12-06 02:00 `daily` `partial_failed`：stock 被 W2 fail-closed（东财 `RemoteDisconnected`、旧数据保留），W3 于 02:31 后 `exhausted`；us 名单 925/925 页完成并发布 3,343；行情刷新 02:17 `partial_failed`（fund 2 个失败批次、`weakTypes=[fund]`）；周日热点按星期门正确跳过。该轮属来源健康账，不是新代码缺陷。

### 2026-12-13 自然同步

- **12-13 02:00 `daily` `partial_failed`**：`tookMs=237,666`；fund 30,759、bond 1,068、crypto 249、hk 4,612（HKEX 降级成功）、**stock 失败**。stock 报 `stock list unavailable: eastmoney: ProviderError: eastmoney request failed on all hosts: ('Connection aborted.', RemoteDisconnected)`，新浪诊断同为 `ak.stock_zh_a_spot 超时（120.0s）`。
- **补试已耗尽**：`retry.state=exhausted`、`attempt=1`、`maxAttempts=1`、`types=["stock"]`，02:33:57 起试、02:42:26 收，note 原文「补试仍失败…今日不再自动重试；旧数据保留」。**旧 stock 数据保留（库内 stock=5,931），未清零**。
- **归类**：与 12-05／12-06／12-08 同款——东财 A 股列表整源不可用且新浪降级也超时，属**来源健康账**，不是新代码缺陷。W2 fail-closed 与 W3 有界补试均按设计生效（未无限重试、未写脏数据）。
- **不伪造自然证据**：未 `POST /sync/run?force=true`。要重跑只能记「手动演练」，不影响本行结论。
- **本日其余腿正常**，`Product` 总数仍 45,962（六类合计一致）。

### 2026-12-07／12-08 自然同步与 W4

- **12-07**：行情刷新 `partial_failed`，`weakTypes=[fund,bond,hk]`；stock 5,931／更新 5,858／失败 0，fund 30,724／25,419／2，bond 1,068／311／1（主源冷却，降级 `sina-bond`），crypto 249／248／0，hk 4,609／3,867／5。当日单类页 `/api/search?type=hk` 已读到 stock／bond `unavailable`，全量页 stock `failed`、`since=2026-11-30`——W4 第一次自然命中。
- **12-08**：宿主 14:34 重启，同步 `startup-catchup` 14:38:29 `partial_failed`。fund 30,729、crypto 249、hk 4,607（HKEX 降级成功）；stock 失败（东财冷却，新浪 hs_a 5,582 只判不完整并拒绝），bond 失败（降级源 327 只 < 1,068×70%，旧数据保留）；us 后台任务 15:00:05 完成 925/925 页、发布 3,343，但同步轮仍以 14:38 的 `partial_failed` 为准。行情刷新 14:54:35 `partial_failed`，`weakTypes=[fund,hk]`。15:2x 装载前单类页仍报 stock／bond `unavailable`，全量页 stock `failed`（`since=2026-11-30`）、bond `failed`（`since=2026-12-06`）。根因与修复见下节 CR10-55；15:35 已装载并复探通过。

### 2026-12-06 一致性审计与 CR10-54

- **审计范围**：`be97227`；WP1～WP4、R18～R21 与现值文档只读抽查；未改代码、未触发业务任务或真实 LLM。
- **结论**：四包实现与修复记录一致，未发现“文档称已实现、代码缺失”的主功能项；文档现值冲突已按审计口径收敛。完整报告见 [审计归档](history/2026-12-06-全项目一致性与文档现值审计.md)，发现原文见 [CODE-REVIEW 追加一百一十一](CODE-REVIEW.md)。
- **CR10-54（已闭：代码修复、正式装载与真实浏览器复现）**：原缺口是 `web/app/chat/ChatUI.tsx` 的 `openSession()`／`newSession()` 只 abort 历史请求，流式 `handleEvent()` 的 `meta`／`delta`／`status`／`tool_result` 直接改共享 `sessionId`／`items`，切换／新建／删除当前会话后旧流仍写入。
- **修法**：新增 `streamSeqRef`／`streamAbortRef` 与 `stopStream()`；`openSession()`／`newSession()`（含删除当前会话）先作废旧流；`send()` 每轮分配序号与 `AbortController`，`fetch` 带 `signal`，`handleEvent()`、读取循环、`catch`、`finally` 均按 `live()`／序号守卫；卸载时 abort。迟到事件不再写新界面，旧流收尾不再覆盖新流状态。
- **测试与验证**：新增可控 SSE reader 与两组用例——“A 流式返回中切到 B”“删除流式中的当前会话”；ChatUI **12/12**、全量 Web **772/772**、tsc 0；完整离线门禁 `gate1-164-1206-2039.out`（树 `8dc72d6`）六步全绿。正式 Web 于 12-06 20:55 切到 `cr1054-1206-cand`（`327ab5cb…`），DS 未动；真实 Chrome 两组通过：A 的 POST 在 7.6 秒时 `ERR_ABORTED`，等待 12 秒后 B 未被 A 的迟到事件改写；删除流式中的当前会话时 POST 在 5.2 秒时 `ERR_ABORTED`、DELETE 200，界面保持空态。**边界**：本次实测中服务端生成随客户端 abort 停止，A 留下工具消息、最终 assistant 为空；这只证明旧流不再展示或写入新会话，不承诺取消后 A 一定得到完整回答，也不等同于四包生产自然轮。见 [装载与复现](history/2026-12-06-CR10-54装载与真实浏览器复现.md)。

### 2026-12-08 CR10-55 单类页误报（已装载并复探通过）

- **现象**：12-07、12-08 连续两天，`/api/search?type=hk` 的 `stale` 出现 stock／bond `unavailable`（`since` 为空），同刻 `/api/search?type=all` 的 stock 仍为 `failed`、`since=2026-11-30`。同一份同步状态在单类页被读成“从未有数据”，在全量页才说真话。
- **根因**：`browseProducts()` 单类页只查本类 freshness 行，`staleNotes()` 却按全名单遍历；`!row` 分支把“本页没查他类”误判成“库里从未有过数据”。
- **修法**：`staleNotes()` 增加第 4 个参数 `scope`，只遍历 `BROWSE_TYPES.filter((t) => scope.includes(t))`；`browse.ts` 单类页传 `[opts.type]`、全量页传 `BROWSE_TYPES`。判据位 `todayFailure`／`todayDegradedNote` 不变。
- **测试**：新建 `web/lib/browse.test.ts` 3 例，`sync-state.test.ts` 增 2 例；定向 **57/57**、全量 Web **777/777**、tsc 0；完整离线门禁 `gate1-165-1208-1529.out` 六步全绿。负向验证：去掉 `browse.ts` 第 4 个实参后测试精确红出他类 `unavailable`。
- **装载与复探**：12-08 15:34 构建 `invest-manager-web:cr1055-1208-cand`（`d2e2de1d3bfb`），15:35:29 Web-only 装载；DS 容器与启动时刻未动，Web `healthy`、`RestartCount=0`。15:36 复探：`/api/search?type=hk` 只剩本类 `hk:degraded`（`since=2026-12-08`），他类 `unavailable` 消失；`/api/search?type=stock` 只剩本类 `stock:failed`（`since=2026-11-30`）；`/api/search?type=all` 仍报 stock `failed`＋bond `failed`；冒烟 **8/8**。该复探不替代四包生产自然轮。见 [12-08 记录](history/2026-12-08-W4单类页误报修复与B2上传加固.md)。

### 2026-12-08 工程卫生收尾（测试临时目录与本地 pnpm 边界）

- **测试临时目录清理**：逐项按白名单核对后，删除仓库根 69 个、`data-service/` 1,988 个，共 **2,057 个**合成测试临时目录（2,657 个文件、3,864,873 B）；`web/pnpm-lock.yaml`、`web/pnpm-workspace.yaml` 保留。未使用 `git clean` 或通配删除，未触碰正式 `runtime/`、数据库、`backups/`。
- **门禁隔离**：`scripts/gate.mjs` 为 DS 子进程注入 `TEMP`／`TMP`／`TMPDIR=.tmp/gate`，跑前重建、跑后清理，堵住 `tempfile` 回落到仓库根或 `data-service/` 的路径。约束登记为 [CONSTRAINTS C43](CONSTRAINTS.md)；单套件仍应显式传 `dir` 或复用同一环境变量。
- **pnpm 边界**：正式 Node 依赖只认 `web/package-lock.json`（npm）；两份 pnpm 文件留在本机并被 `.gitignore` 挡住，不提交、不用于 Docker／正式构建。约束登记为 [CONSTRAINTS C42](CONSTRAINTS.md)。
- **门禁回执**：`gate1-166-1208-1824.out` 六步全绿——tsc 0、Vitest **777/777**（77 文件）、DS **46 套 1771/1771**、docs `NEW=0／KNOWN=0/0`、selftest PASS 46、断链 0；用时 97s。跑后仓库根与 `data-service/` 新增测试目录均为 **0**，`.tmp/gate` 已清理。
- **归类收尾**：CR10-55 与 W4 从开放表移除，保留已闭索引及证据。方案与完整执行记录见 [12-08 工程卫生收尾](history/2026-12-08-未闭环盘点与工程卫生收尾方案.md)。

### 2026-12-09 CR10-56 基金空态与行业配置 partial（已装载并复探）

- **现象**：12-09 17:07（北京时间）打开 `018392`（南方上海金 ETF 联接 C），持仓区 amber「持仓数据不可用（fund holdings failed: 018392 (None)）」、行业区 amber「行业配置不可用（eastmoney cooling down (rate-limited)）」。
- **根因**：
  - ① 持仓走 `_ak_request`（akshare-obs 族，不被东财熔断拦），2026／2025 两年 `fund_portfolio_hold_em` 都正常返回空表；旧实现走完循环后把仍为 `None` 的 `last_err` 拼进错误串，页面只能把结构性空态标成 amber。
  - ② 行业走 `_em_ak_request`（东财族），报告清单＋行业配置两次年份共 3 发全被冷却拒绝，`reports`／`industry` 都空 → `ProviderError`；东财 7 日窗 `granted=341/denied=978`，冷却频繁是常态。
  - ③ 报告清单成功、行业腿失败时旧实现仍回 `degraded=false`／`note=null`，页面会把"这一轮取不到"说成"未披露"。上游事实：`HYPZ` 对 `018392` 2024／2025／2026 三年 `QuarterInfos: []`，该基金行业配置本身未披露。
  - **装载复探又抓到第二层**：非冷却时行业腿仍抛 pandas `Length mismatch: Expected axis has 1 elements, new values have 17 elements`；原始请求实测 `018392` 2026／2025 均 HTTP 200、`QuarterInfos: []`——akshare 在空表时先建 1 列再套 17 个列名，必然抛错，这是“上游明确答空”，不是取数失败。
- **修法（DS）**：`get_fund_holdings` 仅在两年都明确答空且零异常时返回 `{holdings: [], quarter: null}`，空结论缓存 30 分钟（`FUND_HOLDINGS_EMPTY_TTL`，失败不缓存）；一年失败一年空仍抛错且原因可读，不再出现 `(None)`。`get_fund_report` 在报告成功、行业腿失败时带 `industryNote`，`degraded` 仍为 false，且 partial 不写 6 小时缓存；另把行业腿中**仅这一种** `Length mismatch`（消息同时含 `Expected axis has`）映射为“明确答空”，其他异常仍走 `industryNote`。
- **修法（Web／MCP）**：新增 `lib/fund-holdings.ts` 三态（ok／empty／unavailable），页面持仓空态改灰色陈述、行业按 `industryNote` 判 amber「不可用」；MCP `get_fund_holdings` 空但未降级回 `ok:true`，`get_fund_report` 摘要按 `industryNote` 说"行业配置获取失败"。空态文案＝「该基金未披露股票持仓（ETF 联接基金通常只持有目标 ETF）」。
- **测试与门禁**：DS 定向 `test_p2_m8.py` 160/160、`test_p6_fund_report.py` **21/21**（新增 2 条 Length mismatch 空表用例）；Web 定向 51/51（新增 `fund-holdings.test.ts` 6 例、`fund-industry.test.ts` 1 例、`gateway.test.ts` 3 例）；完整离线门禁 `gate1-170-1209-1910.out` 全绿（tsc 0、Vitest 787/787、DS 46 套 **1785/1785**、docs NEW=0／KNOWN=0/0、断链 0）。C34 反向验证：去掉空结论缓存 ⇒ 缓存用例红；partial 照写缓存 ⇒ "部分失败不写缓存"红；去掉 `industryNote` 分支 ⇒ 行业三态红；`empty` 改回 `unavailable` ⇒ 持仓空态红；去掉 Length mismatch 分支 ⇒ 两条新增用例精确翻红——均已还原。
- **装载前置**：`deploy-guard-preflight-20261210.json` **9 PASS／1 STOP**——第 8 条最新备份为 12-09 00:01 `startup-catchup`（`dev-20261209-000104.db`，77.3 MB，`integrity=ok`、Product 45,927、迁移 12、SHA-256 `8303f145…`），经主人明确批准作**一次性回退安全点**，不冒充自然 `daily`。隔离 **35/35**。
- **切换与比对**：正式 DS／Web 切到 `cr1056-1209-cand`（DS `32857529887d`，StartedAt 19:00:32；Web `7af7318f5163`，StartedAt 18:53:40，均北京时间），均 `healthy`、`RestartCount=0`；冒烟 **8/8**；`compare` **18 PASS／2 FAIL**，两项为已知非回归（Web 有意切换；CR10-53 第 11 条的 `sync-refresh-state.json` 是 09:34:03 装载前旧文件，非本次新增）。DS 在首次切换后因上述 Length mismatch 修复又重建一次，最终正式 DS 即 `328575…`；Web 未再重建。
- **复探**：`/fund/holdings?code=018392` → 200、`degraded=false`、`holdings=[]`、`quarter=null`；`/fund/report?code=018392` → 200、`degraded=false`、`reports=8`、`industry=null`、**无 `industryNote`**；二次调用分别 2 ms／1 ms（空结论与 6 小时缓存均命中）。`/product/fund/018392` 本机与 `https://leo-pc.tailaa3e61.ts.net/product/fund/018392` 均含「该基金未披露股票持仓（ETF 联接基金通常只持有目标 ETF）」与「行业配置未披露」，不含「持仓数据不可用」「行业配置不可用」。冷却／partial amber 未取得自然窗口，仅由单测覆盖。
- **契约**：`/fund/report` 新增**可选**键 `industryNote`，不进 `requiredTop`；按闸2 纪律把 12-01 十枚快照登记进 `KNOWN_STALE_SNAPSHOTS`（键面只有 `/fund/report` 多这一枚），待下次人工窗口 `window_contract.py --live --write` 重采后整块销账。本次装载未重采现场契约。
- **边界**：本轮只证当前不冷却态与代码／离线／隔离／冒烟；不证明冷却时真实页面为 amber，也不替代四包生产自然轮。正式库 `integrity=ok`、迁移 12、六类行数与 `runs=0` 未变；未触发同步／热点／备份／恢复。

### 2026-12-11 R22／R23 实施与离线门禁

- **范围**：同日先只读复核现值、定稿 R22／R23 范围与落地计划，**随后按定稿方案实施 R22 A1–A9 与 R23 B1–B7**，并跑完整离线门禁。**未跑真实采集／LLM／研报／热点／备份／恢复／B2 上传**，也未重建或装载容器。门禁回执 `gate1-173-1211-1647.out` 全绿：tsc 0、Vitest **908/908**（91 文件）、DS **48 套 1823/1823**、docs `NEW=0／KNOWN=0/0`、selftest PASS 46、断链 0。
- **仓库与容器**：实施前 `git status` 干净，`HEAD=056d3a3`，`dev...origin/dev` 同步。DS／Web 均 `healthy`、`RestartCount=0`，`StartedAt=2026-12-11T05:24:40Z`（北京时间 13:24:40）；镜像 ID 与 `cr1056-1209-cand` 一致（DS `32857529887d`／Web `7af7318f5163`）。**本轮代码未装载，正式服务仍是该镜像**。
- **健康**：Web `/api/health` 为 `status=ok`、`db=ok`；`daily-2026-12-11` 为 `outcome=completed`，北京时间 09:00:26 结束。DS `/health` 为 `ok`、version `0.5.0`、`abandonedWatchdogs=0`、`inflightWatchdogs=0`、`ingestTokenConfigured=true`；dbBackup `lastRun=2026-12-10T14:16:18+08:00`、`nextRun=2026-12-12 03:30`。
- **12-11 行情刷新**：stock `5,931／更新 4,571／失败批次 13`；fund `30,763／24,585／3`；bond `1,068／151／6`；crypto `249／248／0`；hk `4,618／4,551／0`。stock／fund／bond 有失败批次，按 E-数据来源健康账记录，**不写成六类全绿**；`lastCompleted` 的 stock 仍为 12-10、bond 仍为 12-08。
- **正式库**：`integrity=ok`、16 表、迁移 12；`Product=45,972`、`HotspotDigest=158`、`Product_fts=45,972`、`ChatSession=2`、`ChatMessage=57`、`ResearchReport=1`、`Watchlist=2`、`SearchClickLog=8`、`KlineDaily=2,479`、`Product_snapshot_publication=16`。12-09 记录中的 `Product=45,925`／`HotspotDigest=143` 是当时读数，不是现值。
- **Tailscale 未就绪**：服务进程为 `Running`，但 14:02 `tailscale status --json` 为 `BackendState=NoState`、无 Tailscale IP、`Online=false`；`tailscale serve status` 报 `No serve config`。异地入口本轮未复验，**不据此删除 12-09 的 `tailscale serve` 配置记录**；待下次登录后复核。
- **R21 补传失败**：`backups/state.json` 最后成功本地备份 `2026-12-10T14:16:18+08:00`，`kept=7`，`dev-20261210-141607.db` 81,063,936 B；计划任务 `InvestManager-B2Upload` 12-11 08:44:47 运行，`LastTaskResult=2`；`backups/upload.log` 显示 12-10、12-11 两次均因 `python.exe` 未找到（Windows Store alias）`EXIT 2`。**上次成功上传为 12-09 09:40，远端在管 6 份；12-10 快照尚未上传**。本轮未触发上传、未改脚本；下次计划 12-12 04:30。
- **R22 实施（A1–A9）**：研报证据有界返回、`serialize-tool-result.ts` 结构化压缩、深度研究单触发、回答契约、`task` 通知去重；迁移 `20261211090000_r22_investor_memory`（`UserProfile` 单行 `default`＋`ProfileChange`＋`ChatSession.decisionContext`）配 `investor-profile.ts`／`decision-context.ts`／`/api/profile`／`/settings/profile`；A8 固定 **11** 条 bad-case（12-11 实施记录中的 12 为当时误记，现值以 11 为准）＋手动评估脚本；A9 默认 `hybrid`＋温度 env 覆盖。逐套读数见 [12-11 实施记录](history/2026-12-11-R22R23实施与离线门禁.md) §2。
- **R23 实施（B1–B7）**：迁移 `20261211120000_r23_news_subscription`（15 张表，`ThemeSnapshot`／`Scenario` 仅建表）；受控标签种子＋规则分类（模糊词只进 `candidates`）、订阅 ≤10、URL 哈希去重、简报幂等与预算、证据校验与客观降级、90 天清理；BFF `/api/news/*`＋`/news` 页面；DS 截断前事件投影与 ingest／brief 回调，不改热点 25 条契约。逐套读数见实施记录 §3。
- **门禁**：`node scripts/gate.mjs --offline` 六步全绿，回执 `data-service/runtime/gate1-173-1211-1647.out`；docs 收口后提交树 `f0c9104`（`dirty=0`）回执 `gate1-174-1211-1650.out` 同样全绿。`npx prisma validate`／`generate` 通过。未执行真实采集、真实 LLM、真实研报、热点、备份、恢复或 B2 上传，也未重建／装载容器。
- **提交**：`2beba70`（A1–A5／A8–A9）、`30610b8`（A6–A7＋R22 迁移）、`778a12b`（R23 B1 迁移）、`90053f2`（R23 B2–B7）、`6c28152`（DS 投影与回调）；docs 单列一笔。迁移与代码分开提，未用 `git add -A`。
- **剩余待定与边界**：R23 阶段 C（7 天周比较、30 天主题快照、条件式情景）需真实历史，当前只建表不产出，禁止合成事件补齐；真实 LLM A/B 与 bad-case 评估只留手动脚本，不进离线 CI。

#### 装载与真实链路验证（同日，已装载）

- **装载**：候选 `invest-manager-web:r22r23-1211-cand`／`invest-manager-data-service:r22r23-1211-cand`；隔离验收 `config 10/10`＋`run 35/35`（`isolated-r22r23-1211.out`）；前置 9 PASS／1 STOP（第 8 条 `startup-catchup ≠ daily`）。经主人授权，以在线备份 `dev-20261211-173221.db`（`integrity=ok`、`Product=45972`、迁移 12、SHA-256 `1407cfdd…`）作**一次性回退安全点**，不冒充自然 `daily`。先 Web 后 DS，均 `--no-deps --force-recreate`；`prisma migrate deploy` 应用 `20261211090000_r22_investor_memory`、`20261211120000_r23_news_subscription`，迁移 12→14。
- **装载后不变量**：`integrity=ok`、33 表、迁移 14、`Product=45,972` 未变；六类行数逐类一致；同步 02:00／备份 03:30 调度与 `SCHEDULERS_ENABLED=1` 未变；`runs=0`、代理为空。`compare` 5 条 FAIL 全部归因为预期或前提不成立（迁移落地、本轮两次真实热点 163→173、安全点是本轮自建、Web 有意切换、第 11 条前后读数完全相同且文件 mtime 早于装载）。
- **修掉的两个真实缺陷**（都不是装载引起，离线测试未覆盖，真实链路一轮暴露）：
  1. **简报窗口错位**（`web/lib/news-brief.ts`）：简报是热点 pipeline 最后一阶段，`lastSeenAt` 系统性晚于 `_brief_window_end` 给出的 `windowEnd`，旧实现 `lte: windowEnd` 把本轮自写事件全部排除 ⇒ 每期都记成 `no-new-events`，简报永不产出。改为上界取 `max(windowEnd, now)`，**幂等键仍用 `windowEnd`**；另加「窗口起点之前的事件仍不计入」防连带放宽下界。
  2. **决策上下文漏抽＋误抽**（`web/lib/decision-context.ts`＋`web/app/api/chat/route.ts`）：只认阿拉伯数字与「已经持有」，用户明说的「三年」「仓位两成」「我持有」全漏并被写进 `missing` 反问；约束子串匹配把「要不要继续拿」「能不能补仓」里的否定词当约束。改为中文数字／成数／口语持有都能抽、疑问短语与问句不记为约束，且 `missing` 只列「本轮没说且档案里也没有」的项。
- **修复后真实链路复验**：`10:00Z` 那轮 `eventCount=19／generatedCount=4／skippedCount=1／llmCalls=1`，4 条简报均 `degraded=false`、`model=deepseek-flash`，18 条 `EvidenceLink` 与 `evidenceIdsJson` 完全一致、无悬空引用；红利订阅跳过是该窗口无红利事件（数据事实）。`/news` SSR 200 渲染真实摘要正文；保留清理 90 天 0 删除、`days=3` 400、无 token 401。`/api/profile` 读写与白名单／枚举校验通过（`version` 1→2，两条 `applied`）；普通行情查询 `decisionContext=null`；决策对话落库 `horizon=3y`／`weightPct=20`／`held=true`／`constraints=[]`／`missing=[]`。逐项读数见 [装载记录](history/2026-12-11-R22R23装载与真实链路验证.md)。
- **证据与边界**：两条缺陷各有回归测试并做过反向验证（回退修复后精确翻红、还原后通过）；全量 `916/916`（较装载前 908 增 8 条）；门禁 `gate1-177-1211-1838.out` 全绿；冒烟 8/8。本次是**一次手动触发**，不替代 08:30／16:30 定时窗口的自然证据；未跑 B2 上传、未做恢复演练、未动卷、未跑 R23 阶段 C。详细读数见 [12-11 装载与真实链路验证](history/2026-12-11-R22R23装载与真实链路验证.md)。

### 2026-12-12 重复轮子去重与 ingest 守卫收敛（已装载）

- **范围与提交**：只做两项有真实重复证据的消重，不删服务、不改 MCP 客户端、不启用资讯留存自动调度。提交 `0f8ddb6`（`refactor(bff): 行情复用 dsGet 并收敛 ingest 守卫`）已推送 `origin/dev`。方案与取舍见 [12-12 方案](history/2026-12-12-重复轮子去重与ingest守卫收敛方案.md)。
- **`/api/quote` 复用 `dsGet`**：保留 `type`／`code` 白名单；`dsGet<Quote>("/quote", { type, code }, QUOTE_TIMEOUT_MS)` 统一超时与非 2xx 解析。映射不变：400／501 透传，其余非 2xx→502，超时／连不上→503；预算仍取 `QUOTE_TIMEOUT_MS` 单一来源。
- **ingest 守卫收敛**：`web/lib/guard.ts` 新增 `requireIngestToken`；research／hotspots／news ingest、news brief、news retention 五条 POST 接线。未设或空串放行，设值后只认 `x-ingest-token`；`hotspots/ingest` GET 未改，仍供 ds 启动补跑读计数。`research/ingest` 从模块级常量改为请求时读取。
- **测试与门禁**：`web/app/api/quote/route.test.ts` 增 5 例（dsGet 接线、400／501／502／非 JSON 兜底）；`web/lib/guard.test.ts` 增三态与五路由接线断言；定向 5 文件 **61/61**、tsc 0；完整离线门禁 `gate1-188-1212-1400.out` 全绿（Vitest **936/936**、DS **1823/1823**、docs NEW=0／KNOWN=0/0、selftest 46、断链 0）。该回执对应基于 `75f5c07`、含本轮 13 个变更路径的提交前工作区，**不是在干净的 `0f8ddb6` 提交树上重跑**；文档修正后在 `0f8ddb6` 之上的 9 路径工作区复跑为 `gate1-189-1212-1430.out`，六步同样全绿。
- **反向验证**：比较符反转、quote 路径改 `/quotes`、摘掉 retention 守卫调用三处分别精确翻红，之后全部还原并复跑通过。没有为验证制造失败、延迟或重复上游请求。
- **边界**：**已随 12-12 五批计划同窗装载**（正式 DS／Web `r23r24-1212-cand`，迁移 15）；离线证据不等于容器生效的时点差别已消除。

### 2026-12-12 搜索状态与资讯窗口小修（已装载）

- **范围**：按评审方案分三批实施，不合并 LLM 客户端／调度器／跨语言工具，不删公开端点；`feed.events` 去留按消费者审计单独处理。方案见 [12-12 修复方案](history/2026-12-12-搜索状态与资讯窗口修复方案.md)。
- **批次 A（搜索状态）**：`search-cache` 键加入排序并把排序写回最近一次搜索；搜索页不再在挂载时重置页码，分类／排序事件才回第 1 页；查询模式默认 `relevance`、浏览模式默认 `changePct:desc`，URL 显式排序优先且只接受当前模式合法值，查询 URL 持久化 `sort`。新增 `lib/search-cache.test.ts` 与 `app/search/search-client.test.tsx`，覆盖缓存隔离、深链页码、默认排序、URL 往返与模式切换回退。
- **批次 B（资讯可信度与反馈）**：`getNewsFeed` 默认窗口取最新 run 与最新 digest 中较新者；`windowEnd` 精确匹配 run；新增 `date=YYYY-MM-DD` 按北京时间取当天实际最新窗口，当天无数据返回 `windowEnd:null`；`date` 与 `windowEnd` 互斥且严格校验日历日。客户端按“当前视图”刷新（日期视图跟随当天最新，回到最新清空日期），SSE 依赖当前视图；展示层只采用与 `feed.windowEnd` 同源的 run，补 `running` 文案；窗口／简报／证据时间统一 `beijingStamp`；订阅启停／删除／一键创建按操作 pending。新增 `lib/news-feed.test.ts`，扩展 `NewsFeed.test.tsx` 与 `routes.test.ts`。
- **批次 C（小修）**：档案保存／恢复／审批改用带类型的 `busy`，恢复与审批显示各自文案，错误块补 `role="alert"`；`lib/currency.ts` 新增 `priceDecimals(type)`，自选、搜索、产品详情三处价格格式统一调用。新增 `app/settings/profile/page.test.tsx` 并扩展 `lib/currency.test.ts`。
- **feed 去尾（S）**：先审计仓库内调用点与 `E:\person_projects`、桌面／文档／下载目录，未发现仓库外 `/api/news/feed` 消费者；按无消费者分支移除 `feed.events`＋`limit`／`cursor`。读取层不再查询全局 `NewsItem`，路由不再解析分页参数，页面不再传 `limit=20`，响应只保留订阅、当前窗口简报、运行状态与覆盖说明；测试改为断言 `limit`／`cursor` 被忽略。
- **验证**：三批各自定向通过后跑全量离线门禁；`feed.events` 精简后复跑。最终 `node scripts/gate.mjs --offline` 回执 `gate1-195-1212-1632.out` 六步全绿（tsc 0、Vitest **960/960**、DS 48 套 **1823/1823**、docs NEW=0／KNOWN=0/0、selftest 46、断链 0）。
- **边界**：**已随 12-12 五批计划同窗装载**（正式 DS／Web `r23r24-1212-cand`，迁移 15）。SSE 的 `AbortController` 已由批1 补齐（`NewsFeed` 与 `LatestNews` 双保险），此处「仍无」是当时状态。仓库外 `/api/news/feed` 消费者按本机仓库与常见脚本目录审计为无；若日后出现外部脚本，需要重新评估是否恢复字段。

### 2026-12-12 最新资讯区块（批1，已装载）

- **范围**：兑现 R24（`/news` 页原始资讯流）＋补齐 `NewsFeed` 的 `AbortController`（C5 后半／C32）。方案见 [最新资讯区块方案](history/2026-12-12-最新资讯区块方案.md)。不新增表、不加迁移、不改 data-service、不新增调度。
- **视图共用**：把 `news-feed.ts:7-18,58-77` 的 `FeedEvent`／`AnyRow`／`eventView` **原样搬移**到 `web/lib/news-items.ts`，`news-feed.ts` 改为 re-export＋import。搬移后先跑既有全量 1006/1006 全绿才继续——两份 url 回退链与 tags 映射一旦分叉，简报证据与资讯流的链接会指向不同地址。
- **读取层 `web/lib/news-latest.ts`**：排序键 `COALESCE(publishedAt, fetchedAt) DESC, id DESC`。Prisma `orderBy` 表达不了 `COALESCE`，所以用 `$queryRaw` **只取有序 id**，再用 `findMany` 按 `id: { in }` 补水，其余字段由 `eventView` 映射，不写第二份行映射。**`in` 查询不保证返回顺序 ⇒ 必须按第一步的 id 数组重排**（单独钉一条测试，测试替身故意反转返回）。
- **分页**：offset（`page` 1 起、`limit` 1..50，缺省 1／20）＋`total`／`hasMore`；非法入参 400，不静默兜底；页码越界返回空列表＋正确 `total`，**不回落到第 1 页**（把用户点的页码悄悄改掉比空页更糟）。
- **刷新**：`LatestNews` 订阅 `news-event`／`news-brief`；`page === 1` 才自动重拉，`page > 1` 只立「有新资讯，回到最新」提示，避免翻页内容中途位移。切上方简报的日期**不触碰**资讯流状态（两块数据各自 SSR、各自 try/catch、各自 `role="alert"`）。
- **C5 后半**：`NewsFeed.load` 与 `LatestNews.load` 都补 `AbortController`（重载前 abort 上一次、卸载时 abort），与既有请求序号构成双保险——序号防「旧响应覆盖新状态」，abort 防「白等一个不要的结果」。
- **文案边界**：`publishedAt` 为空写「发布时间未知」，**不拿 `fetchedAt` 冒充发布时间**；空态写「留存期内还没有资讯」，不写「没有消息」；标题下固定说明「不随上方日期切换、保留 90 天、只有摘录与原文链接」。
- **验证**：定向新增 `lib/news-items.test.ts`（8）、`lib/news-latest.test.ts`（10）、`app/api/news/latest/route.test.ts`（8）、`app/news/LatestNews.test.tsx`（16）、`app/news/page.test.tsx`（5），扩展 `app/news/NewsFeed.test.tsx`（+2）。`tsc --noEmit` 0；全量离线门禁 `gate1-200-1212-1933.out` 六步全绿（Vitest **1055/1055**、DS 48 套 **1823/1823**、docs NEW=0／KNOWN=0/0、selftest 46、断链 0）。
- **边界**：**已随 12-12 五批计划同窗装载**（正式 DS／Web `r23r24-1212-cand`，见上文「五批计划装载」）。`COALESCE` 用不上 `NewsItem_publishedAt_idx`，走全表扫描＋排序——当前 52 行可接受，涨一个量级需手写表达式索引（Prisma schema 表达不了）。资讯流的行为已由装载后的 `GET /api/news/latest` 与 `/news` 页面实测核对（`total=52`、越界页返回空页不回落）；未做真实浏览器交互验证，只有 jsdom、注入桩与页面 HTML 证据。

### 2026-12-12 五批计划装载（DS＋Web 双侧，迁移 14→15）

- **范围**：把 12-12 五批计划（批3 聊天结构化摘要卡、批1 R24 最新资讯区块、批2 采集账与来源失败上屏、批4 LLM 用量账本、批5 设计稿差异收口）装进正式容器。前四批有代码，批5 纯文档。**这是 12-12 唯一一次改动正式容器**。记录见 [装载记录](history/2026-12-12-五批计划装载记录.md)。
- **与 12-11 装载的形态差异**（不套用旧脚本判据的理由）：① **两侧代码都改了**（DS `pipeline.py`；Web `llm.ts`／`news-brief.ts`／`news-ingest.ts`／`NewsFeed.tsx`／`LatestNews.tsx` 等）；② **带一条新迁移**（`20261212190000_chat_message_summary_json`，14→15）；③ **Web 必然重建** ⇒ `compare` 的「Web 镜像与启动时刻未变」判据本轮**结构上不适用**。故新建 `.tmp/deploy-r23r24-1212.ps1`（借旧脚本的分段纪律，判据按本窗形态重写），未改造旧脚本。
- **候选与前置**：Web `invest-manager-web:r23r24-1212-cand`（`9b18df613236`）、DS `invest-manager-data-service:r23r24-1212-cand`（`6e6959d5a08c`）；两侧依赖文件自 `a9b3405` 起零变化（`package-lock.json`／`requirements-lock.txt`／两个 Dockerfile 都未改）⇒ deps 层复用，`next build` 与 DS 依赖安装未重跑。前置十条 **9 PASS／1 STOP**，唯一 STOP 是第 8 条 `trigger=startup-catchup ≠ daily`（`/backup/state.json`，12-12 18:35 容器重启的补备）——**与 12-11 同款**。
- **第 8 条的放行方式**：经主人本轮明确授权，以 `backups/dev-20261212-183504.db`（81,063,936 B、`integrity=ok`、14 迁移、`Product=45962`、`NewsItem=52`、`HotspotDigest=173`、33 表、SHA-256 `8fc15299d18b419f…`）作**一次性回退安全点**，**不冒充自然 `daily`**。脚本用 `-AcceptStartupCatchupBackup` 显式开关放行，且**先断言 STOP 行数恰为 1 且命中「备份新鲜」**才放行——其余九条照判，不许拿这个开关当「跳过所有前置」。
- **迁移验证（先离线、后正式）**：正式库是 `backups/dev-20261212-183504.db` 的 sqlite3 backup 副本，先在 `.tmp/mig15-verify.db` 上跑 `prisma migrate deploy`：15 迁移、`ChatMessage` 多出 `summaryJson`、99 行旧数据全 `NULL`、`integrity=ok`、`Product=45962`／`NewsItem=52` 不变。正式切换时由 Web entrypoint 的 `prisma migrate deploy` 落地，事后逐名核对 `20261212190000_chat_message_summary_json` 已在 `_prisma_migrations` 内。
- **切换顺序与身份复核**：先 Web（跑迁移、起服务、确认 `healthy` 且实际 image ID＝候选）后 DS（`depends_on: web healthy`）。全程 `up -d --no-build --no-deps --force-recreate`，**不 `down`、不动 `prisma-data` 卷、不动 `backups/`、不删旧镜像**。最终 DS＝Web＝候选 ID，`RestartCount=0`。
- **`compare` 3 条 FAIL，逐条归因均非回归**：

| FAIL | 归因 |
|---|---|
| `基线不变：migrations` 14→15 | **预期**：本窗就是要落这条迁移 |
| `Web 镜像与启动时刻未变` `imageSame=False startedAtSame=False` | **预期**：本窗有意重建 Web（批1–批4 的 Web 代码要靠它生效） |
| `第 11 条：无预置摘要且旧轮走兼容路径` | **前提本轮不成立**：`sync-refresh-state.json` 装载前后字节完全相同（`exists=true, bytes=6340`），`lastRefreshOutcome` 与 `weakTypes` 亦逐字相同，mtime 早于本窗 6 小时。**`lastRefreshSource` 是 `null → "disk"`**（`sync_scheduler.status()` 派生量，DS 重启必然翻转），不是既有读数 ⇒ 判据缺陷已立 C1，见 [修复方案](history/2026-12-12-装载守卫判据修复方案.md)。 |

- **判定 `3 条不通过 ⇒ 评估回退` 是护栏的保守默认输出，不是自动回退指令**；上表即人工复核结论。
- **装载后只读验证**（不触发真实 LLM／同步／热点／外呼）：DS 侧 **16/16**（`_emit_retention_stage` 存在且只在 `post-market` 跑、`merge_news` 出结构形 `failures`、四枚 `news*` 键全剔除、正式库 15 迁移／`summaryJson` 就位且旧行全 NULL／行数不变）；Web 侧 **14/14**（`/api/news/latest` 返回 `total=52` 真实标题、越界页返回空页且 `page` 仍是 9999 不回落、`feed` 有 `collection` 键、`sessions` GET 200、health `db=ok`）；镜像产物内含 `inputTokens`（批4 写入点）与 `summaryJson`（批3 契约）。
- **页面级验证**：`GET /news` 200，页面渲染出「最新资讯」「本期采集」「本期来源失败」三段。批2 的硬口径在真实页面上生效——当前无采集账，文案是「本期还没有采集账（老版本回调或本窗口未采集），因此无法判断来源是否失败」／「来源状态未知（无采集账）」，**没有说成「无异常」**。
- **冒烟 8/8**（`/api/health`、`/api/quote`、`/api/kline`、`/api/search`、`/api/tools/status`、容器内 DS `/health`）。
- **仍未取得自然证据的三项**（不冒充）：① R23 的 90 天清理要等**下一次 16:30 热点轮**才真正跑（本轮只有注入桩证据）；② 批4 的真实上游 `usage` 形状未被真实 LLM 调用核对过；③ 批2 的采集账要等下一次真实采集才落第一行（`CollectionRun=0`）。
- **回退**：第一回退＝`r22r23-1211-cand`（迁移 15 已应用，回退镜像本身不撤迁移——`summaryJson` 是纯增列，旧代码不读它，故不需回退数据）。
- **门禁**：文档收口后跑全量离线 `gate1-204-1212-2030.out` 六步全绿（tsc 0、Vitest **1097/1097**、DS 48 套 **1838/1838**、docs NEW=0／KNOWN=0/0、selftest 46、断链 0）；`docs-scan` 三次（`--baseline --print` NEW=0／KNOWN=0/0、无参 报警 0／表格 80 表 756 行错位 0／断链 0、`--selftest` PASS 46）。**本窗只有文档改动，故测试读数与装载前一批相同**——装载本身零代码变更，是预期而非漏跑。

### 2026-12-12 设计稿差异收口（批5，零代码，随批1–批4 同窗生效）

- **范围**：把 12-12 只读核对发现的「设计稿写了、代码没有」逐项**定案**，不留「按目标读」这种含糊话。方案见 [设计稿差异收口方案](history/2026-12-12-设计稿差异收口方案.md)。**零代码、零迁移、零测试变更**。
- **六项定案不做 ＋ 一项表述校准**：`ProductTag`（表已建、零消费方、零行；两种解读都无真实场景，接线＝死代码）；`license`（需三家来源真实许可事实，**不编**；§5.7 的实质约束已由「只存摘录与链接」满足）；资讯 FTS（无入口消费，为无人使用的功能建 FTS5＋同步是纯负债）；简报三阶段 prepare（两阶段已在 12-11 真实链路跑通，「长任务可恢复」由 `running` 态＋10 分钟幂等窗口覆盖）；冲突来源（数据模型无此语义，把「多来源不同标题」渲染成冲突是造假）；SSE `id:`／`Last-Event-ID` 续传（服务端不发 `id:`，补齐＝加持久化事件日志，而重拉整 feed 本就是正确的最终一致行为）。第七项＝`PLAN` R23 需求 ② 的 `CollectionRun` 表述：批 2 已把它从「建了表」兑现成真实写入点。
- **为什么这不算「欠账」**：这六项都是**明确的取舍**而非漏做，每项都写了「翻转它需要什么」（新判定规则、站点常量表、持久化事件日志…）。把取舍写成欠账，会让后来的人以为「补一下就行」，实际每次都是新功能。
- **文档面**：`AI-ENHANCEMENTS` §5.2 三行（`ProductTag`／`NewsSource`／FTS 限制句）、§5.6 证据抽屉行、§5.8 回调段、§5.9 测试覆盖行、§6.3 新增 6 行＋改写 2 行、阶段 B 的 B1／B6 验收行加注；`PLAN` R23 新增事实层与「设计稿差异收口」段。
- **验证**：`docs-scan` 三次（`--baseline --print` NEW=0／KNOWN=0/0；无参 报警 0／表格 79 表 751 行错位 0／断链 0；`--selftest` PASS 46）；全量离线门禁 `gate1-203-1212-2006.out` 六步全绿（Vitest **1097/1097**、DS 48 套 **1838/1838**）。本批不动代码，故测试读数与批 4 相同——这是预期，不是漏跑。
- **边界**：零代码批，无容器动作可做；其六项「不做」的定案**不依赖装载**。批1–批4 的代码已随同窗装载（正式 DS／Web `r23r24-1212-cand`，迁移 15），本批的文档表述与装载后的实际行为一致（已用 `/news` 页面与 `/api/news/latest` 实测核对）。

### 2026-12-12 LLM 用量账本（批4，已装载）

- **范围**：`AI-ENHANCEMENTS` §5.4 第 466 行要求用量账本记「模型、调用次数、耗时、输入／输出 token、错误」。五项里调用次数与错误早在写，模型只记进成功 `Digest`，**token 字段在 `NewsBriefRun` 里存在但零写入点**，耗时连字段都没有。本批只兑现 **token**（唯一有客观来源的一项：上游 `usage`）。方案见 [LLM 用量账本方案](history/2026-12-12-LLM用量账本方案.md)。
- **根因**：`web/lib/llm.ts` 的 `chatJson` 只返回 `choices[0].message.content` 的解析结果，**把上游 `usage` 丢了**。新增 `chatJsonWithUsage()` 返回 `{data, usage, model, tookMs}`，`chatJson` 改成它的**薄壳**——旧签名、旧解析、旧降级逐字节不变，`search.ts`／`chat-summary.ts`／`chat/route.ts` 三个调用点零改动（这条承诺由 `llm-json.test.ts` ⑥ 逐例同值 + 既有三套全绿共同验收）。
- **三条账本口径**：① **缺 usage 写 `null` 不写 0**——上游不给 `usage` 时 `Number(null)` 与 `Number("")` 都是 0，直接转数字会把「没给」读成「明确给了 0」；② **多批缺一批就整列 `null`**，不写「部分和」（100 只是第一批的真值，半个真相比「不知道」更危险，读的人会拿它核算成本）；③ **未配置 LLM 不算一次调用**（`model` 为 `null` ⇒ 请求没发出），既有的「未配置不扣预算」口径不变。
- **用量只由默认路径贡献**：注入 `opts.chat` 的替身没有 usage 契约，编不出用量，也不该让离线测试看起来花过 token ⇒ 替身路径 token 列保持 `null`。
- **不做的三项**：耗时（字段都没有，`updatedAt − createdAt` 是**整轮**耗时含 DB 读写与事件查询，写成「LLM 耗时」方向永远偏大且偏多少不可知 ⇒ R16 禁的含义错的数）；模型名（同一 `taskKey` 下的成功 `Digest.model` 已逐条记，账本再记是同一事实的第二个写点）；费用（无单价，§5.4 已要求记 `null` 而非 0 ⇒ 现在是合规不是漏做）。三项都登记 §6.3。
- **零迁移**：`inputTokens`／`outputTokens` 两列早已存在（`schema.prisma:362-363`），本批只是补写入点。
- **验证**：新增 `web/lib/llm-json.test.ts`（10 条：合法 usage／缺 usage／负数与字符串归一／未配置不触 fetch／非 JSON 内容仍透出 usage／非 2xx／fetch 抛异常／薄壳逐例同值／signal 参数不丢），扩展 `web/lib/news-brief.test.ts`（+6：单批累加／两批累加／第二批缺 usage 整列 null／注入替身 null／`no-new-events` 早退 null 且零调用／未配置 model null 不计数）。`tsc --noEmit` 0；全量离线门禁 `gate1-202-1212-1959.out` 六步全绿（Vitest **1097/1097**、DS 48 套 **1838/1838**、docs NEW=0／KNOWN=0/0、selftest 46、断链 0）。
- **边界**：**已随 12-12 五批计划同窗装载**（正式 DS／Web `r23r24-1212-cand`）。**真实上游 `usage` 形状仍未核对过**（不触发真实 LLM）；测试只钉「我们怎么读」，不钉「上游一定这么给」。装载后正式库里两条历史 `NewsBriefRun` 的 token 列仍为 `NULL`——它们早于接线，属正确读数而非漏写。聊天流式／摘要卡／搜索兜底三条 LLM 链路没有账本表可落，本批不新开表。

### 2026-12-12 采集账与来源失败上屏（批2，已装载）

- **范围**：补齐 R23 需求 ② 的「采集运行落库」（`CollectionRun` 建了表、0 行、零写入点）、§5.6 的「来源失败单独说明」（`/news` 写着这句话但没有那个状态）、以及 B7 的 90 天留存自动触发（`cleanupNewsRetention` 只有手动 POST 入口）。方案见 [采集账与来源失败上屏方案](history/2026-12-12-采集账与来源失败上屏方案.md)。**零迁移、零新端点**。
- **账本写入方**：`web/lib/news-ingest.ts` 的 `writeCollectionRun`。ingest 回调本身就是采集落地点，`inserted`／`skipped`／`byDomain` 正好是账本要的全部字段，另立「采集回调」只是把同一份数据再传一遍。`taskKey = news-collect:<windowEnd>`（schema 上 `@unique`）⇒ 同窗口多轮**先读再改写**累加 `rounds`／`totalInserted`（`upsert` 的 update 读不到旧值，累加只能靠先读；DS 侧单飞保证不并发，不加锁）。
- **失败只降级**：账本写失败**不**让整批 ingest 500——那会把「记账失败」升级成「采集失败」，DS 看到 5xx 会认为是自己的问题。结果单独报 `collectionRun: {ok, taskKey, reason?}`。旧账 `countsJson` 坏了不阻塞新账，本轮从空白重新累加。
- **`startedAt` 必须由 DS 送**（拍板时没提，实施时发现必须补）：`CollectionRun.startedAt` 若只写「Web 开始处理回调的时刻」，记的是几十毫秒的落库耗时，而真实采集要跑几分钟——任何读这两列的人都会得出「这一轮采集只花了 40ms」。DS 起点现成（`run_pipeline` 的 `started`），随同一个 POST body 送。**缺失时不编造**：`startedAt` 退化为 `finishedAt`，`countsJson.startedAtSource = "unknown"`，读侧据此不展示耗时。
- **DS 侧**：`merge_news` 返回体加结构形 `failures: [{source, reason}]`（与给人看的 `missing` 文案**同源同处**，`note` 继续用 `missing`）；`run_pipeline` 把 `newsSourceFailures`／`newsStartedAt` 塞进 payload；`emit_ingest` 把这两枚与会 `newsEvents`／`newsWindowEnd` 一起从热点落库体里剔除；`_emit_news_stage` 收下并随 ingest body 送出。
- **90 天清理自动触发**（决策 0 选 A）：新增 `_emit_retention_stage`，**只在 `post-market` 轮**发 `POST /api/news/retention`，其它轮返回 `{skipped: true, reason: "not-post-market"}` 且零写库（手动轮是排障动作，不该顺手写库；留存按天不按轮，盘前跑无增量）。失败只写 `result["retention"].error`，不改热点结局。热点轮顶层异常时走不到这里＝少删一天，这是刻意取舍：**少删一天不产生任何错误数据，删错一次证据链断开不可逆**。
- **Web 上屏**：`/news` 的「覆盖与来源」区新增「本期采集」与「本期来源失败」两段。硬口径：**无账本时不写「本期来源无异常」**，只写「来源状态未知」——「不知道」和「没有」是两件事（R16）。原 `NewsFeed.tsx` 那句「来源失败与无新增资讯分开显示」在本次之前是假话，现已闭环。账本与屏上窗口**同源**（`taskKey` 由同一 `windowEnd` 派生，不做「全局最新」回落，否则切到 12-10 会显示今天的采集数）；不同源时不拿它解释这一屏。
- **诊断字段不 400**：`POST /api/news/ingest` 对 `sourceFailures`／`startedAt` 收形状不对就丢弃（丢空 `source`、只留两个字符串字段、封顶 20 条），照常处理事件。把「来源失败字段坏了」升级成「整批资讯没落库」是拿主链陪葬。
- **验证**：DS 三套 —— `test_news_brief.py` 23→**35/35**（ingest body 带 `sourceFailures`／`startedAt`、`emit_ingest` 剥键、清理只在盘后、清理失败隔离）、`test_opt2_news_fusion.py` 99→**100/100**（钉住真 `merge_news` 的 `failures` 形状）、`test_w1_http_egress.py` 61→**62/62**（`_emit_retention_stage` 进「国内源族直连」表）。
- **Web 实测**：新增 `lib/news-collection.test.ts`（5），扩展 `lib/news-ingest.test.ts`（+7）、`lib/news-feed.test.ts`（+5）、`app/api/news/routes.test.ts`（+4）、`app/news/NewsFeed.test.tsx`（+5）；`tsc --noEmit` 0。
- **门禁**：全量离线 `gate1-201-1212-1951.out` 六步全绿（Vitest **1081/1081**、DS 48 套 **1838/1838**、docs NEW=0／KNOWN=0/0、selftest 46、断链 0）。
- **附带决定**：`NewsSource.baseUrl` 仍是「首次见到该来源的首篇文章 origin」（`cls → finance.eastmoney.com`、`tavily → ifnews.com`，有误导性）——**不改**，全仓 `baseUrl` 零读取方，改它没有可见收益也无从验证；等真需要按来源展示站点或做许可台账时一并改，已登记 §6.3。
- **边界**：**已随 12-12 五批计划同窗装载**（正式 DS／Web `r23r24-1212-cand`）。但 retention 的调度证据只有「post-market 分支会发这条 POST」的注入桩证据，**不等于**某天 16:30 真的跑过——真实生效要等下一次 16:30 热点轮，不冒充自然轮。装载后 `/api/news/feed` 的 `collection` 为 `null`、`CollectionRun` 仍 0 行，同样是因为本窗未跑采集；页面对此的文案是「本期还没有采集账…因此无法判断来源是否失败」／「来源状态未知（无采集账）」，**没有说成「无异常」**——这条硬口径已在真实页面核对。

### 2026-12-12 聊天结构化摘要卡（批3，已装载）

- **范围**：兑现 `AI-ENHANCEMENTS` §4.3.2 的输出结构（结构化结果 + 失败回退）。方案见 [12-12 摘要卡方案](history/2026-12-12-聊天结构化摘要卡方案.md)。只做这一个批次，不并入 LLM 用量账本（另立批4）。
- **形态**：流式正文一个字节不改；正文结束后在**同一个 SSE 流内**追加一次非流式 `chatJson` 调用产出摘要卡。不新增端点、不新增鉴权面、客户端不回传正文。
- **迁移 `20261212190000_chat_message_summary_json`**：`ALTER TABLE "ChatMessage" ADD COLUMN "summaryJson" TEXT;`。派生视图，只写成功卡；不加索引（唯一读路径 `where sessionId` 已有两枚复合索引）。**在备份库副本上验证**（`backups/dev-20261212-183504.db` → 15 迁移、列就位、99 行旧数据全 `NULL`、`Product` 45,962 未变）；本地 `web/prisma/dev.db` 只有 12 迁移，照旧不动。
- **模块**：`web/lib/chat-summary-view.ts`（同构、零依赖：`SummaryKind`／`StoredSummary`／`DecisionCard`／`parseDecisionCard`／`parseStoredSummary`）＋ `web/lib/chat-summary.ts`（服务端：`BUILDERS` 注册表／`wantedSummaries`／`buildSummaries`，依赖 `decision-context`→`prisma`）。拆两文件的理由：客户端 import 后者会把 Prisma 打进 bundle。
- **事件契约**：`summary_pending {kinds}` → `summary {ok:true,kind,summary,tookMs} | {ok:false,kind,reason}` → `done`。顺序固定；`done` 之后客户端退出事件循环，发晚即丢。`done` 载荷不变。
- **出卡范围**：v1 只对决策类，判据复用 `isDecisionRequest`（与 A7 抽取同源）。信封 `{v:1,kind:"decision",asOf,card}` 为判别式，加新类别＝`SummaryKind` 加一项 + `BUILDERS` 加一项；未知 kind／`v > SUMMARY_VERSION` 解析成 `null`，前端不渲染不报错。
- **失败软着陆**：模型空／输出不可解析／`conclusion` 为空 → `summary {ok:false,reason}` 弱提示；正文保留、`done` 照常。卡片阶段独立 try/catch。`attachMessageSummary` 写库失败只记日志返回 false。
- **预算**：卡片超时 `8_000ms`；服务端已耗时 `> 150_000ms` 跳过不出卡（150s+8s < 客户端 180s deadline）。不留这条线，接近上限的长回答会因卡片撞上「本条可能不完整」，而那句话本身就成了假话（R16）。
- **四条硬边界**：① `finalMessageId` 有两个产出点（自然结束 + 工具轮耗尽强制总结），两处都记，否则超限长回答永远没有卡片 ② 挂载判据写成 `if (status === "ok" && finalMessageId)`，兼容 `appendMessage` 替身解析为 `undefined` ③ `LlmMessage` 映射不 spread，有字面断言测试钉住 ④ `sessions PUT` 的 body 白名单**不接受** `summaryJson`（C33），卡片只能由服务端生成后写入。
- **验证**：迁移在副本上 `migrate deploy` 通过后 `prisma generate`；定向 5 文件 **79/79**（新增 `lib/chat-summary.test.ts` 28 条、`lib/chat.test.ts` 8 条，扩展 route 8 条、ChatUI 6 条、sessions 1 条）；`tsc --noEmit` 0；全量离线门禁 `gate1-198-1212-1922.out` 六步全绿（Vitest **1006/1006**、DS 48 套 **1823/1823**、docs NEW=0／KNOWN=0/0、selftest 46、断链 0）。
- **边界**：**已随 12-12 五批计划同窗装载**（正式 DS／Web `r23r24-1212-cand`，迁移 15）；但未调用真实 LLM，卡片生成链路只有注入桩证据。

### 2026-12-12 文档现值核对（只读，设计差异入账）

- **范围**：对照 `0f8ddb6` 的代码、提交和离线回执，修正 README／PROGRESS／PLAN／AI-ENHANCEMENTS／备份手册中停在上一次实施或装载前的现值描述；不改运行代码与业务行为。
- **已修正**：README 的 R22／R23“未实施”与旧镜像／旧门禁；PROGRESS 的最新门禁、12-12 事件、Git 与“装载待验”矛盾；AI 设计稿把实施前问题写成当前行为、以及“未装载”旧边界；PLAN 的 R5–R23／M1–M10 导航和 A8 case 数；备份手册缺 Python 解释器故障分支。
- **已知实施差异**：A7 只做决策上下文的抽取／保存／注入，没有独立决策回答 schema 与 Markdown 回退；R23 的 `product_type` 是覆盖声明、不参与标题匹配，SSE 不做游标续传，LLM 用量账本未写 token，历史运行态固定取最新一轮，采集级分来源失败未独立上屏；A8 fixture 实为 **11** 条。逐项证据见 [AI-ENHANCEMENTS §6.3](AI-ENHANCEMENTS.md#63-实施边界与设计目标差异2026-12-12-只读核对)。
- **读法**：这些差异说明设计稿中的部分验收愿景尚未兑现，不能写成“全部已实现”；它们不改变 A1–A9／B1–B7 已装载与一次真实链路验证的事实，也不新增本轮代码阻塞。
- **5 条设计差异的分类处置（2026-12-12 复核）**：
  - **已入账，本轮只补机制事实**：`product_type` 覆盖声明（§6.3 该行补「只勾产品类型的订阅在 `matchesSubscription` 恒 false、`eventsForSub` 恒空且不报错」）；SSE 无游标续传（§6.3 该行补「`web/lib/sse.ts:31` 的广播不发 `id:`、流端点无 `Last-Event-ID`，服务端无游标可续；聊天流的 `AbortController` 属 CR10-54，不适用资讯流」）。
  - **已是现值，只校对未改写**：LLM 用量账本不记 token（AI §5.4、§6.3 与 `NewsBriefRun` 字段现状一致）；A8 固定 11 条 case（PLAN M9 与 AI §6.3 已是 11）。
  - **本轮新增入账**：`update_investor_profile` 刻意不进 `AGENT_TOOLS`，`/api/tools/status` 的 `builtin` 恒 9、看不到该工具；该端点无 UI 面板，消费方是端点自身、`gateway.test.ts`、`test-p6.mjs`、`eval-skill-router.mjs`。落 AI-ENHANCEMENTS §6.3 新增一行、PLAN M7 补计数口径、CONSTRAINTS §B 新增契约行。
  - **已拍板并实施（选 (a)，2026-12-12）**：校验层拒绝只含 `product_type` 的标签组合——`validateSubscriptionTags` 增一条判定，返回「产品类型只是覆盖声明，请至少再选一个领域或主题事件」，经 `/api/news/subscriptions` 原样上屏；资讯页表单同口径先拦，产品类型 legend 加「需配合领域或主题事件」。提交 `5027924`，门禁 `gate1-197-1212-1822.out`（Vitest 962/962）。匹配语义与读取路径未动，只堵保存入口，见 §[12-12 订阅标签校验](#2026-12-12-订阅标签校验已装载)。
- **验证**：`node scripts/gate.mjs --offline` 回执 `gate1-189-1212-1430.out`，对基于 `0f8ddb6`、含本轮 9 个改动路径的工作区出具，六步全绿（tsc 0、Vitest 936/936、DS 48 套 1823/1823、docs NEW=0／KNOWN=0/0、selftest 46、断链 0）。该回执不是干净提交树重跑，也不替代装载后运行态证据。

### 2026-12-12 订阅标签校验（已装载）

- **问题**：只勾 `product_type` 的订阅能保存、能启用，但 `matchesSubscription` 跳过 `product_type` 后无类别可判、简报 `eventsForSub` 同样返回空 ⇒ 永不产出且不报错；`validateSubscriptionTags` 当时只要求"至少选一个标签"，既拦不住也不提示。
- **口径（主人 2026-12-12 拍板选 (a)）**：在校验层拒绝该组合，不新增表／字段／端点／迁移，不改匹配语义与读取路径。
- **实现**：`web/lib/news-tags.ts` 在逐 slug 校验之后加一条判定，不满足返回 `{ ok: false, error: "产品类型只是覆盖声明，请至少再选一个领域或主题事件" }`，由 `/api/news/subscriptions` 的 `{ error }` 原样上屏；`web/app/news/NewsFeed.tsx` 的 `save()` 同口径先拦（不发请求），产品类型 legend 改为「产品类型（覆盖声明，需配合领域或主题事件）」。
- **测试与门禁**：`web/lib/news-tags.test.ts` 增 1 例（`["etf","a_stock"]`／`["etf"]` 被拒且文案含"覆盖声明"，`["etf","gold"]`／`["etf","supply_demand"]` 通过）；`web/app/news/NewsFeed.test.tsx` 增 1 例（只勾产品类型直接拦下、`lastBody` 仍为 `null`）。`node scripts/gate.mjs --offline` 回执 `gate1-197-1212-1822.out` 六步全绿（tsc 0、Vitest **962/962**／95 文件、DS 48 套 **1823/1823**、docs NEW=0／KNOWN=0/0、selftest 46、断链 0）；该回执对基于 `6a3d0c5`、`dirtyPaths=5` 的脏工作区出具，不是在干净 `5027924` 树上重跑。
- **docs 门禁**：本轮 docs 落笔后 `python scripts/docs-scan.py` 报警 0、断链 0、表格 79 表／742 数据行错位 0；`--selftest` SELFTEST PASS（46 判据）。
- **边界**：**已随 12-12 五批计划同窗装载**（正式 DS／Web `r23r24-1212-cand`）。存量不受影响——线上 5 条活跃订阅各只挂 1 个 domain 标签；读取路径不重新校验，旧行即便只有 `product_type` 也不会在新的读路径被拒。

### 2026-12-12 深夜 验收尾款三笔（B1／B2／R21，勿重新装载）

- **范围**：把 [装载后验收尾款与执行清单](history/2026-12-12-装载后验收尾款与执行清单.md) 里**可主动补**的三项做完——B1 `/news` 真实浏览器交互、B2 回退演练、R21 上传脚本解释器与补传。**只改宿主机脚本与测试，未重建、未装载**：正式 DS／Web 仍为 `r23r24-1212-cand`（`6e6959d5a08c`／`9b18df613236`）、迁移 15、`healthy`；演练前后正式库 `ChatSession=7`／`ChatMessage=99`／`Product=45962` 逐字未变。
- **B1（`test-script/news-browser-b1.mjs`）**：CDP 驱动本机真 Chrome（`--headless=new`），**不引入 playwright／puppeteer**（零新增依赖）。实测 **19 判据 = 19 PASS / 1 SKIP**：首屏 20 条且 `第 1 页 · 共 52 条`、`上一页` disabled；翻页后标题确实更换并实见 `page=2` 请求；第 3 页末页 `下一页` 自动 disabled、回退后复 disabled；`page=9999` 返回空且不回跳；SSE 已订阅。逐项读数见 [执行清单](history/2026-12-12-装载后验收尾款与执行清单.md) §3 B1。
- **B1 第 4 条 SKIP，原因是缺事件不是缺代码**：真实 `news-event` 只能由 DS 自然轮采集落库（08:30／16:30）或真简报生成触发，`broadcast("news-event", …)` 的唯一调用点在写库路径。**刻意不注入、不伪造**——否则会把「我没测到」记成「测到了」。前置条件已单独验到（首屏 2 个 `/api/hotspots/stream` 实例 `readyState=1`、翻到第 2 页后仍 OPEN、`newsEvents=0`、已有新资讯提示=false）。脚本已留 `--wait-sse <秒>` 挂机模式，自然轮到来时直接复跑即可判该条。
- **B2（`scripts/verify-rollback-rehearsal.mjs`）**：放 `scripts/` 而非 `test-script/`——它建容器与卷，违反后者「只放只读观测脚本」的纪律。全自动：正式库 `VACUUM INTO` 只读一致性副本 → 灌独立命名卷 → 用回退目标镜像起隔离栈 → 验 24 项 → 停容器留证。实测 **24/24 PASS**：被测镜像 `r22r23-1211-cand`（`680340914918…`）迁移 **14**／当前 **15**；库副本 `migrations=15`／`Product=45962`／`ChatSession=7`／`ChatMessage=99`／`has_summaryJson=True`；`/api/health` 200 且 `db=ok`；会话列表读出 7 条既有会话；建会话→追加消息→读回全通；`summaryJson` 列仍在；迁移表仍 15 条未减。
- **B2 最重要的一条发现**：旧镜像 entrypoint 会跑 `prisma migrate deploy`，而库里有它不认识的迁移 15。实测它打印 `14 migrations found in prisma/migrations` / `No pending migrations to apply.` 就继续启动——**`migrate deploy` 只检查「镜像自带的迁移有没有落」，不校验库里是否多出别的**。这才是「回退只退代码、不退库」能成立的真实机制前提；旧文档的「纯增列所以安全」只说了数据结构层面，现在两层都有证据。
- **B2 两处测量错误已修正并记账**（都是「我以为」而不是「我读到」）：① 卷名必须带 compose 的 project 前缀（`<project>_prisma-data`），第一版按 `<project>-data` 灌库 ⇒ compose 自建空卷、整套演练跑在空库上，「会话列表 0 条」当场被误判成回退缺陷；② `docker compose images` 输出带表头，第一版取「第一行非空」取到表头 ⇒ 判据恒红，改 `docker inspect --format {{.Image}}` 逐字比镜像 ID。另有一处环境坑：卷根目录属 `root:root` 时非 root 的旧镜像写不了 WAL/journal，报 `attempt to write a readonly database`，灌库须一并 `chown /data`。
- **B2 反向验证**：把被测镜像指成当前版本 `r23r24-1212-cand`，三条判据精确翻红（「不是同一镜像」「迁移数更少」「实际用的镜像 ID」），其余不受影响。演练容器与卷已 `--cleanup` 清干净，正式卷内临时副本已删（`/app/data/` 只剩 `dev.db` 与 `runtime`）。
- **无人值守核对已落成文档并实测定时器**：剩 4 项 A 类只能等自然事件且项目无自动告警，故在执行清单新增 **§9「无人值守核对」**——冻结基线（12-12 23:40 实测九格读数）、四个唤醒时刻（12-13 04:40、12-14 08:15／16:35／17:15）、每格的可直接粘贴命令、通过判据、以及回填纪律（**全部对上才动手改 `docs/` 并提交；有一项不对只写 `.tmp/verification-<日期>.md` 待人判**）。同时更正 A1 原文一处写法错误：`lastRun` 是**字符串**（时刻）不是对象，`trigger` 只在 `lastResult.trigger`，按原文写 `lastRun.trigger` 永远取不到值。**定时器宿主做了实证**：23:42 建一条一次性 shell 自检任务、预定 23:42:57 触发、实际 23:42:58 写出时间戳文件，验完即删——不实测就排任务等于把「我以为它会响」当成「它会响」。
- **R21**：解释器改实证式、新增 `-SpecificSnapshot`、补传 4 份（远端该 tag **6 → 10**）。归因、反例与两个 PowerShell 坑见 [R21 补传解释器修复](history/2026-12-12-R21补传解释器修复.md)。
- **一处如实记账的越界**：B2 首次灌库用 `alpine` 做中转，本地无该镜像 ⇒ 触发了 `docker pull`，违反本轮「不触发真实网络」的约束；本可改用本地已有的 DS 镜像（后续都改了）。后果仅为本地多一个 `alpine:latest` 镜像，未影响任何数据与判据。
- **门禁**：全量离线 `gate1-207-1212-2255.out` 六步全绿（tsc 0、Vitest **1097/1097**、DS 48 套 **1855/1855**、docs NEW=0／KNOWN=0/0、selftest 46、断链 0）；`docs-scan` 三跑（`--baseline --print` NEW=0／KNOWN=0/0、无参 报警 0／表格 80 表 758 行错位 0／断链 0、`--selftest` PASS 46）。**Vitest 读数不变是对的**——本轮只加宿主机脚本，`test-script/` 与 `scripts/` 不进 Vitest 分母。收口提交后在 `d0a3a9e` 的干净树（`dirty=0`）复跑，回执 `gate1-212-1212-2346.out` 同样全绿；该回执对被测树出具，晚于它的纯文档提交只改本节与指针，不改读数。

### 2026-12-06 研报终态与会话反馈四包（已装载）

| 项 | 修复前 | 代码修复 | 测试证据 |
|---|---|---|---|
| **WP1 研报失败真实性** | 研究经理未产出时仍回落“中性”并 `ok=True`，任务层写 `done`；辩论失败不降级；note 以 `calls >= MAX_LLM_CALLS` 反推熔断 | `engine.py`：`_Budget` 记首次真实拒绝原因；经理无有效评级 ⇒ `ok=False`，不生成默认评级；经理调用后复查总时限；辩论未产出 ⇒ `ok=True + degraded + note`；恰用完预算且结果有效不误报熔断。`tasks.py`／`research.ts` 既有 `report.ok` 分流未改 | 新增 `test_research_terminal_truth.py` **27/27**（旧实现会红）；既有 `test_cr7_research.py` **32/32**、`test_cr10_25_research_rejections.py` **5/5** |
| **WP2 研报会话归属** | 模型 function calling 调 `deep_research` 时未带会话 ID，`watchResearch()` 不登记，完成／失败推不回原会话 | `tools.ts` 新增服务端 `ToolContext`，仅 `deep_research` 消费；`gateway.ts` 内置工具透传、MCP 不接收；`chat/route.ts` function calling 分支传 `{ sessionId: sid }`。schema 与 LLM 可见参数不变 | 新增 `tools-context.test.ts`、`gateway-context.test.ts` 并扩展 `route.test.ts`；WP2 定向 **28/28**（含 schema 不含 sessionId、MCP 不接收） |
| **WP3 阶段工具事件归因** | `get_phase_analysis` 描述承诺“可能相关事件”，实现只返回 `detectPhases()` 的阶段划分 | `web/lib/tools.ts` 复用 `pickEventDates()`／`fetchEvents()`／`narrowByDates()`：按阶段结束日与大波动日选日，事件收窄后封顶 30 条；返回 `eventsDegraded`／`eventsNote`，事件源失败时阶段仍可用；保留转债 `fromStock`／`mapStatus`。不新增端点、不改 Provider／限速、不新增 LLM 调用 | 新增 `web/lib/tools-phase-analysis.test.ts` 6 例；WP3 定向 **34/34** |
| **WP4 首页与聊天加载反馈** | 根首页强制动态且无 `loading.tsx`；会话列表失败被静默吞掉呈空；历史切换无 pending 且旧响应可覆盖新会话；删除无 pending／失败反馈 | 新增 `web/app/loading.tsx`（复用 `Skeleton`）；`web/app/chat/ChatUI.tsx` 增加 `sessionsLoading`／`sessionsError`（失败可重试）、`historyLoading`／`historyError`、`deletingSessionId`／`deleteError`；历史请求用序号＋`AbortController`，新会话、发送与卸载使在途请求失效 | 新增 `web/app/loading.test.tsx` 与 `web/app/chat/ChatUI.test.tsx`，共 **11/11**（可控 Promise 验证列表加载／失败重试／空态、历史 pending、A→B 迟到响应不覆盖、新会话作废旧请求、删除 pending 与失败、卸载取消） |

**全量与离线**：四包完成后 `node scripts/gate.mjs --offline` 全绿——tsc 0、Vitest **770/770**（76 文件）、DS **46 套 1771/1771**、docs `NEW=0／KNOWN=0/0`、selftest PASS 46、断链 0，回执 `gate1-159-1206-1908.out`；文档收口后提交树回执 `gate1-163-1206-2000.out` 同样全绿。提交：`4a282cd`（方案）、`d3f5104`（WP1）、`8bf517d`（WP2）、`7ea5cfe`（WP3）、`48f05c7`（WP4）。

**装载（2026-12-06 19:47）**：正式 DS／Web 均切到 `wp1-4-1206-cand`（`ae125dbd52f9`／`cd652f3e8fa1`），均 `healthy`、`RestartCount=0`。前置 9/10：第 8 条因当日 03:30 未开机、只有 11:18 补备而 STOP；经主人批准以该补备（`integrity=ok`、`Product=45924`、迁移 12）作一次性回退安全点，不冒充 `daily`。隔离 **35/35**、冒烟 **8/8**；`compare` **18 PASS／2 FAIL**，两项均为已知非回归（Web 有意切换；CR10-53 第 11 条在装载前后形状完全相同）。`runs=0`、六类行数与 DB 不变量未变、无新同步／备份／热点、调度与代理未改。

**边界**：四包装载窗口未调用真实 LLM／研报链路；后续 CR10-54 复现已真实调用聊天 LLM 与行情工具，但未覆盖研报与阶段事件分支。WP1 经理失败、WP2 实际 function calling 会话归属、WP3 真实事件源失败尚待自然使用观察；WP4 的真实 Chrome 交互已取得会话列表、A→B、删除当前会话与空态，根 loading、列表加载失败重试、删除失败分支仍未取得（见 [CR10-54 装载与复现](history/2026-12-06-CR10-54装载与真实浏览器复现.md)）。round4 已通过的真实 LLM／完整研报不覆盖这些新分支；CR10-54 的两组复现不替代 WP4 其余分支；不为验证 WP1 制造经理失败。详见 [装载记录](history/2026-12-06-研报终态与会话反馈四包装载记录.md)。

## 开放、半闭与验收尾款

> CR10-54 已完成代码、正式装载与真实浏览器复现，移至 §[已闭事项索引](#已闭事项索引)；本表只留未闭环项。

| 编号 | 当前状态 | 剩余判据 / 边界 |
|---|---|---|
| **CR10-56** | **已装载并复探通过**（2026-12-09）。现象、两层根因与装载读数见 §[12-09 CR10-56](#2026-12-09-cr10-56-基金空态与行业配置-partial已装载并复探)；DS 定向 `test_p2_m8.py` 160/160、`test_p6_fund_report.py` 21/21，Web 定向 51/51，离线门禁 `gate1-170-1209-1910.out` 全绿；C34 五条反向验证均精确翻红后还原。 | 剩余：冷却／partial amber 的自然窗口未取得（仅单测覆盖），不写“两态均已自然验证”；契约十枚仍登记 `KNOWN_STALE_SNAPSHOTS`，待人工窗口重采销账。 |
| **12-06 四包生产自然分支** | **已装载，未闭环**。WP1～WP4 的代码、定向测试、离线门禁与装载均完成。 | WP1 真实经理失败、WP2 实际 FC 会话归属、WP3 真实事件源失败未取得；WP4 真实 Chrome 已取得会话列表、A→B、删除当前会话与空态，根 loading、列表加载失败重试、删除失败分支未取得。不得用 jsdom、受控档或 round4 外推；CR10-54 的两组浏览器复现不替代 WP4 其余分支。 |
| **R21 补传失败（12-10／12-11）** | **已结清（12-12 深夜）**。根因＝`Resolve-Python` 命中了 Windows Store 的 App Execution Alias 占位符（`Get-Command` 有返回值故前置检查放行，非交互调用 exit 9009）。已改**实证式**解析（逐个候真实跑 `import sqlite3`，退出码 0 才采用，候选含项目 venv），并新增 `-SpecificSnapshot` 手工补传入口。**补传 4 份**（12-10／12-11×2／12-12），远端该 tag **6 → 10 份**，逐份复核 `integrity=ok`。 | 见 [R21 补传解释器修复](history/2026-12-12-R21补传解释器修复.md)：含 12-12 12:40 那次「容差 SKIP 是另一道闸」的辨析、`-SpecificSnapshot` 的**担保降档与 WARN**、三条反例读数，以及两个 PowerShell 坑。**自然复验已连续两日取得（12-13、12-14 04:30，均通过）**：准点、`LastTaskResult=0`、`python 采用 …venv（sqlite 3.49.1）`、整链 `EXIT 0`、远端该 tag 11→**12 份** ⇒ 修复在计划任务环境里同样生效；「连续多日」继续观察（下一复验点 12-15 04:30）。**Tailscale 仍单独未闭环**：12-11 14:02 为 `NoState`／无 IP／`No serve config`，异地入口待下次登录复核，不删 12-09 配置记录。 |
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
| **纯被动** | CR10-6、CR10-8①、OPT-3、C1、C3、bond 仪器盲区、E-数据健康账、CR10-29 取消／竞态、R21 准点与连续多日 | 不安排任何动作；撞上即记，撞不上不记。CR10-6 的 `inconclusive` 不因时间流逝改判 |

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
| **R22／R23（2026-12-11 已实施 A1–A9／B1–B7，同日装载并真实链路验证）** | **已装载、已真实链路验证；仅剩阶段 C**。R22 A1–A9：证据链、结构化序列化、回答契约、全局个人档案＋默认新手、会话决策上下文、评估集、技能 `hybrid`＋温度覆盖；A6／A7 合并迁移 `20261211090000_r22_investor_memory`。R23 B1–B7：五领域受控标签、共享采集与截断前事件投影、原始资讯与证据回链、简报幂等与预算、90 天清理；迁移 `20261211120000_r23_news_subscription`。正式 DS／Web 均为 `r22r23-1211-cand`，迁移 14。装载后真实链路查出并修掉 2 个真实缺陷（简报窗口错位、决策上下文漏抽＋误抽）。**仅剩 C 阶段**（7 天周比较／30 天主题快照／条件式情景），触发条件＝积累到真实历史，当前只建表不产出，不用合成事件补齐。真实 LLM A/B 与 bad-case 评估只留手动脚本。详见 [AI-ENHANCEMENTS.md](AI-ENHANCEMENTS.md) §6.1 与 [PLAN.md](PLAN.md) R22／R23。 |
| **OPT-2 阈值与刀4（2026-11-30 已拍板：冻结）** | 阈值 `NEWS_DEDUPE_MIN_SIM=0.5`／`NEWS_DEDUPE_MIN_OVERLAP=0.8` 冻结，刀4 四路不启用。**12-01 18:30 零出网复盘已做，结案＝维持现状**：`mergedPairs` 11 对全为同事件、未见误合；`nearMiss` 2 对为边界漏合；`boardPaths` `byName=1` ⇒ 令牌已拿到，板块成分全空源于东财概念腿 `other` 失败后转新浪且板块名未匹配，不是令牌争抢。阈值与刀4 一字未动。见 [12-01 报告 §6.4](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md)。 |
| **W1 正式代理（2026-12-01 决策结案）** | 正式实例继续不配 `HTTP_PROXY`／`HTTPS_PROXY`，保持 `NO_PROXY=127.0.0.1,localhost,::1`。隔离实网验证已于 11-29 通过（[报告](history/2026-11-29-W1显式代理隔离实网验证.md)）；**W1 正式自然证据不再作为欠账**。未来若正式启用代理，另开窗口重取自然证据。 |
| **CR10-48 扩展（2026-12-01 决策结案）** | **不做 `r_` 全量试验**（4,596 只全量刷新／长期配额）。已装载的实时区现价修复保持；分时与日K 继续走延迟 `hk` 符号（端点不接 `r_`，已实测 200 空体），`r_` 长期配额与全量刷新可行性仍记为未验证，不再单独排期。 |
| **根 README p6 口径** | **A2 已闭**：根 `README.md` 已更正 `test_p6_mcp.py` 非离线口径；未运行该实网套件。 |
| **凌晨调度是否改期（11-27 复核；2026-11-30 已拍板：不改）** | **维持同步 02:00、备份 03:30 每天跑**，不改期、不加星期门；备份保持每天。重开条件（任意一条）：明确要求周末完全不碰上游／搬迁 VPS 后调整时段／长期无法保证 02:00 前开机且希望换窗口。重开时须同批改 cron、启动补跑星期门、`legStaleness` 与 W3 补试边界四处。见 [三项边界决策](history/2026-11-30-三项决策-调度-OPT2-远程部署.md)。 |
| **R21 异机／异地加密备份（2026-12-05；功能已交付，12-06／12-08／12-12 补传，12-10／12-11 失败已修，12-13 自然复跑通过）** | **B2 + restic 已打通并实证可恢复**；调用层、七场景与补传读数见 §[R21 备份明细](#r21-备份明细)。12-06 11:29:56 首次开机补传 `9f95f5c5…`（`dataAdded=78,922,969 B`）；**12-08 14:43 补传 12-07 快照 `4f26b9d2…`（`dataAdded=80,643,486 B`）后复核阶段被旧脚本误杀，15:14 由加固脚本复核通过**。**12-10／12-11 两次失败已归因并修复（12-12 深夜）**：`Resolve-Python` 命中的是 Store 占位符（非交互 exit 9009），改实证式解析后补传 4 份，**远端该 tag 6 → 10 份**，逐份复核 `integrity=ok`；详见 [R21 补传解释器修复](history/2026-12-12-R21补传解释器修复.md)。**12-13 04:30 计划任务自然复跑通过**：准点、`LastTaskResult=0`、`python 采用 …venv…`、整链到 `EXIT 0`、远端该 tag **11 份**；⇒ ②「准点」第一枚自然证据已取得，「连续多日」仍继续观察。**状态现值**：①restic 密码已于 12-06 由主人确认手动独立保存；②准点已取得一枚（12-13），连续多日待观察（下一复验点 12-14 04:30）；③恢复按约束手动抽查，12-05 已实证一次，属既定边界。清理需 `deleteFiles`，**按 CONSTRAINTS §D 不自动 prune**，要清须单独授权并先跑取回验证。 |

### R21 备份明细

**12-05 首次实证**：仓库 `d1135bc0a0`（`us-east-005`）。源快照 `dev-20261205-084153.db` 78,909,440 B／SHA-256 `149BBB69…C65DB1`；上传 50s、压缩后 31.17 MiB；取回 7m44s（约 165 KB/s），取回文件 SHA-256 与源全等；恢复到一次性独立卷后 `integrity=ok`、16 表、`Product=45,906`、迁移 12、逐表行数全等；零扰动（正式库 `e3fc842e…`、两镜像 ID 与容器 `StartedAt` 全程不变）。

**调用层与七场景**：`scripts/backup-upload.ps1`（`6aa09b7`，354 行／SHA-256 `AED3760F…FF09`）已验证上传、去重 296 B、失败 state 拒传、`lastRun` 不匹配拒传、非法 `lastRun` exit 2、损坏快照拒传、DryRun。计划任务 `InvestManager-B2Upload` 每日 **04:30** 已注册，12-05 23:49:10 首次实跑 `LastTaskResult=0`；运行手册见 [backup-runbook.md](backup-runbook.md)。

**12-06 首次自然补传**：宿主 11:17:49 开机（04:30 未开机，任务靠 `StartWhenAvailable` 补跑）；DS 11:18:56 启动补跑生成 `dev-20261206-111846.db`（78,909,440 B／SHA-256 `035C6D66…3E9DED`，`integrity=ok`、`Product=45,924`、迁移 12）；任务 11:25:32 触发、11:29:56 完成上传，远端新增 snapshot `9f95f5c5…`，`dataAdded=78,922,969 B`（新数据，非去重跳过）。

**12-08 补传与脚本加固**：本地最新 `dev-20261207-205459.db`（80,629,760 B／SHA-256 `4AE1A0F9…AC1A`，`integrity=ok`、`Product=45,924`、迁移 12）；旧脚本 14:42:58 补跑，14:43:03 已将快照传成 `4f26b9d2…`（`dataAdded=80,643,486 B`），但复核阶段 `TLS handshake timeout` 被 PowerShell 原生 stderr 包装成终止错误，`LastTaskResult=1` 且台账未落。加固后 `scripts/backup-upload.ps1`（559 行／25,946 B／SHA-256 `9849C390…5E1E`，UTF-8 BOM）：原生 stderr 隔离、复核 4×10s、`pendingVerification`、`backups/upload.log`；15:14:12 按 pending 跳过重传，15:14:35 复核通过，`lastUpload` 前移，远端 5 份。**准点 04:30 与连续多日仍未取得自然证据，不占待办。**

**12-10／12-11 补传失败**：12-09 09:40 上次成功上传后，远端在管 **6 份**。12-10 14:16:18 本地生成 `dev-20261210-141607.db`（81,063,936 B，`backups/state.json` 最后成功 `lastRun`，`kept=7`）；12-10 14:20:58 与 12-11 08:44:47 两次计划任务运行均 `LastTaskResult=2`，`backups/upload.log` 记录 `python.exe` 未找到（Windows Store alias）并 `EXIT 2`，**12-10 快照尚未上传**。

**12-12 修复与四份补传（已结清）**：解释器改为**实证式**（逐个候选真实跑 `import sqlite3`，退出码 0 才采用；命中项目 venv `sqlite 3.49.1`），并新增 `-SpecificSnapshot <文件名>` 做手工补传（只跳过「与 `lastRun` 对齐」，其余护栏一律不放宽，且**担保降一档并打 WARN**——`state.json` 的 `ok=true` 只担保最新一轮）。补传 4 份：`dev-20261210-141607.db` → `28490b19…`、`dev-20261211-162441.db` → `02bb8e9e…`、`dev-20261211-173221.db` → `c271d2c1…`（`dataAdded=2,803,430 B`，去重生效）、`dev-20261212-183504.db` → `0a571f0d…`。**远端 `--tag invest-manager-db` 由 6 份增至 10 份**。逐份读数、三条反例、两个 PowerShell 坑见 [R21 补传解释器修复](history/2026-12-12-R21补传解释器修复.md)。

**12-13 04:30 计划任务自然复跑（修复后首个自然证据，通过）**：`LastRunTime=2026/12/13 4:30:01`（**准点**）、`LastTaskResult=0`、`NumberOfMissedRuns=0`。`upload.log` 于 04:30:03 打出 `python 采用 …\data-service\.venv\Scripts\python.exe（sqlite 3.49.1）` ⇒ 实证式解析在「PATH 被裁剪＋非交互」的计划任务环境里同样命中项目 venv，**不再落到 Store 占位符**。整链走完：目标 `dev-20261213-033000.db`（81,063,936 B、距 `lastRun` 偏 11s）、只读校验 `integrity=ok Product=45962 migrations=15`、`sha256=ECA7B34E…`、04:32:23 得 snapshot `9148d38c…`、04:32:29 远端复核通过（该 tag **11 份**）、台账前移、`EXIT 0`。**独立复核**：自己重算 `Get-FileHash` 与台账逐字相同；`history` 10 条、`pendingVerification=null`。⇒ ②「准点 04:30」的**第一枚自然证据已取得**；「连续多日」仍需继续观察，不据此销账。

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
| 周末启动补跑星期门 | 11-29 修复、11-30 装载；12-05（周六）22:30 宿主重启自然命中：`catchUpSkipReason="weekend（Saturday）"`、`lastRun`／磁盘 `lastAttemptDate` 仍 12-04 ⇒ 当日零 pipeline、零上游重买。**结清**。 | [12-05 报告](history/2026-12-05-R21备份调用层落地与周末星期门自然验证.md)、§[周末星期门明细](#周末星期门明细) |
| CR10-29 跨日 | 12-03 08:30 自然盘前轮取得 `digestChangedDate=true`、5 行。**只结清跨日**；自然取消／竞态未取得，按上表被动观察。 | [12-03 记录](history/2026-12-03-CR10-29跨日取得.md) |

### 周末星期门明细

- **症状**：11-21（周六）、11-22（周日）、11-29（周日）三次启动补跑各真跑一轮 pipeline。**修法**：新增 `_is_scheduled_weekday()`（`hotspot/scheduler.py:227`），`_reached_schedule_today()` 与 `_catch_up_decide()` 过同一道门；周末早退写独立原因“weekend…仅 mon-fri”。
- **自然验证（12-05 周六）**：22:30:04 主人从开始菜单重启（系统日志 1074，非为取证制造）；22:31:43 容器启动后读得 `catchUpSkipReason="weekend（Saturday）：hotspot 调度仅 mon-fri，启动补跑不代跑"`、`runs=0`、`lastRun=2026-12-04T16:31:01+08:00`、磁盘 `lastAttemptDate=2026-12-04` ⇒ 当日零 pipeline、零上游重买。判据不靠 `runs=0`（进程内计数重启必归零），靠三条跨重启成立的读数。
- **易混读**：同步侧 `skippedReason` 同刻为 `catchup: already attempted today`，那是 `sync_scheduler.py:1456` 的另一条早退分支（12-05 08:43 已跑过），**不是星期门**；同步调度本就每天跑、没有星期门。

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
