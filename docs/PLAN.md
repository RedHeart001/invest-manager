# 投资理财助手（Invest Manager）落地方案

> **文档约定**：本文件是项目**唯一**的需求与设计来源（single source of truth）。需求变更、方案调整只改本文件。
> 任务执行进度记入 [PROGRESS.md](PROGRESS.md)；"不得回退"的约束与数据源事实见 [CONSTRAINTS.md](CONSTRAINTS.md)；
> 代码审查发现见 [CODE-REVIEW.md](CODE-REVIEW.md)，修复状态见 [FIX-LEDGER.md](FIX-LEDGER.md)。

> **2026-12-29 现行口径**：个人基金研究／决策辅助。文末「个人基金投资收口（2026-12-29，已批准）」是当前范围与实现的现行依据；此前的 Context、R5–R24、M1–M11、P0–P7、旧 Schema／工具／界面蓝图是历史建设基线，除明确标注的现值或本收口章节覆盖外不再代表当前产品范围。当前状态、已知缺陷与验证读数只认 [FIX-LEDGER.md](FIX-LEDGER.md)。

> **速览**：本文件回答"要做什么、怎么做"。原始需求 4 条（热点推送 / 智能搜索 / 产品详情页 / 金融分析 Agent），补充需求 R5–R24；设计按模块 M1–M11 组织，另有 12-29 基金收口章节；P0–P7 建设阶段已完成，F1 基金收口主链路已实施并装载（状态见 [PROGRESS.md](PROGRESS.md) 与 [FIX-LEDGER.md](FIX-LEDGER.md)）；已定稿的决策集中在文末「决策记录」。
> **编号口径**：R=需求条目，M=设计模块，P=实施阶段，C=不得回退的约束（正文在 [CONSTRAINTS.md](CONSTRAINTS.md)），CRn=第 n 轮代码审查（发现在 [CODE-REVIEW.md](CODE-REVIEW.md)），G=需求交付缺口，OPT=优化候选（在 [FIX-LEDGER.md](FIX-LEDGER.md)）。

## Context

从零构建一个个人投资理财辅助 Agent 应用。**原始需求（保持不变）**：

1. **市场热点推送**：通过 web search 抓取当前市场热点，并关联推荐基金、股票、虚拟币、债券等理财产品
2. **智能搜索**：按类别 / 名称 / 代码 / 标签搜索理财产品，结果以列表展示，排序贴合用户意图
3. **产品详情页**：单产品页面，用 K 线图、折线图、饼图、数据表等多种图表展示指定时间区间的行情与数据
4. **金融分析 Agent**：可单独对话的 AI 助手，工具调用能力偏向金融分析

### 需求补充记录（讨论中确认，随阶段累加）

| 编号 | 需求 | 确认阶段 | 落地位置 |
|---|---|---|---|
| R5 | **加载反馈**：任何等待场景必须有可见加载态（骨架屏 / 路由 loading / 行内 pending），不允许空白等待 | P1 | `app/components/Skeleton.tsx` 等 |
| R6 | **搜索现场保留**：从结果进详情后返回，结果与查询条件不丢失 | P1 | `lib/search-cache.ts`、`staleTimes` |
| R7 | **导航高亮 + ~~面包屑~~**：一级导航按路径高亮；~~二级页面显示面包屑（首页 / 一级功能 / 当前项）~~ → **2026-09-24 CR8-5 撤销面包屑约定**（见「界面与交互约定」表），本条现只对**导航高亮**有效（**2026-10-01 CR8-9：产品详情页的高亮项改由「来路」决定，判据同表**） | P1 | `app/components/Nav.tsx`＋`lib/provenance.ts`（高亮按来路；10-01 主人改判，推翻 09-24 的"按主人要求保留"）／`Breadcrumbs.tsx` **已删除（09-30 批次一，4 处调用点成对改完，`test-p1`/`test-p2` 断言锁步）** |
| R8 | **搜索结果行情覆盖**：各品种展示较前日涨跌（股票/场内基金/可转债实时，场外基金每日净值） | P1 | `akshare_provider.get_quotes` |
| R9 | **测试纪律**：测试失败最多重试 **3** 次（2026-09-12 用户由 2 上调），仍失败即停止并沟通，不无限重试 | P1 | 见 PROGRESS.md 执行约定 |
| R10 | **外部数据源不可达时必须优雅降级**（标注来源/留空），不阻塞其余功能 | P1 | provider 降级 + `inconclusive` 标注 |
| R11 | **变化归因两阶段策略**：P2 详情页做算法阶段划分（时长/幅度）+ 大波动日事件标注（一律标"可能相关"，不做因果断言）；完整多因素归因归 P5 深度研报 | P2 设计定稿 | 详情页 ③④ 区 |
| R12 | **海外数据源自动降级**：海外源（Tavily/OpenBB/CoinGecko）经用户本地代理优先尝试；不可达时自动切换国内源（东财/新浪）并在界面与产出中显式标注降级状态。<br>**⚠️ 2026-09-24 CR8-1 反转（仅财经新闻类）**：新闻源改为**国内源为主**、Tavily 降为回退，多源按数据丰富度排序后逐个回退；降级标注改为**按分类在页头标注一次**（不再逐卡重复），板块名映射未命中**不再对用户显示**。行情/加密类仍按原海外优先口径<br>**⚠️ 2026-09-26 主人拍板升级（仅财经新闻类）**：新闻层从 failover 升级为 **fusion 多源合并**——东财快讯（主）→ 财联社（二）→ Tavily（辅）**全部尝试**，成功源并集 + 跨源标题相似度去重 + 择优（有 url 优先于无 url），不再是"任一源成功即返回"；需求动机 = 主人明确要求「国内源为主、国外源为辅 + 支持多数据源」 | P3–P5 评估定稿；新闻源序 2026-09-24 修订；fusion 2026-09-26 立项（OPT-2） | 各 provider 降级链 + 前端分类标注 + 新闻 fusion 合并（✅ **CR8-1/CR8-3 已随 10-01 批次二落地**；✅ **OPT-2 新闻 fusion 已落地（10-05 起，CR9-62；源序反转见 `pipeline.py` 的 `NEWS_SOURCE_ORDER`）**——本格此前那句"⬜ OPT-2＝已立项＋已排期"是陈账，已更正） |
| R13 | **多源数据对比验证**：关键行情指标（收盘价、净值等）在数据源允许时做双源交叉验证，差异超阈值时显式标注来源与偏差，不做静默取舍；各数据源可用性验证推迟到对应阶段落地时进行 | 规划期补充；接入方案 2026-09-24 拍板 | DS 能力保留：按需 `GET /quote/verified` → `providers/chain.py#verify_metric`，偏差与备源不可用如实写入 `note`（R16）。**2026-10-17 CR9-115 已撤详情页按钮及 BFF `/api/quote/verify`**，不得再把它们当现有入口；原主链 `/quote/verified` 没有前端常驻自动核对；M8 实时链已另设逐轮自动一致性哨兵。两者不得混写，自然 `diverged/stale` 观察见 [FIX-LEDGER.md](FIX-LEDGER.md) |
| R14 | **分类浏览**：搜索页选中类型标签即浏览该类全部产品（无需关键词），支持按涨幅/名称/代码排序与分页；全局排序基于行情快照列（同步/刷新任务写入），列表展示仍为实时富集 | P2 | `/api/search` 浏览分支 + `lib/browse.ts` + `lib/market-snapshot.ts` |
| R15 | **多源自动降级 + 请求频率控制**：同类数据源主备链（主源失败/熔断 → 自动切备源，响应标注来源与降级状态）；按"源族"令牌桶限速（东财多域名共享额度，因封禁为 IP 级）+ 连续失败熔断冷却；**目标是用户侧永不空白**，无可用备源时显式缺口说明 | P2 收尾（2026-09-12 批准） | provider 主备链 + `app/utils/limiter.py` + 腾讯/新浪备源 provider |
| R16 | **异常/失败终态必须如实呈现**：服务端失败必须以失败形态呈现，**不得回落为"成功/中性"等假象**（如研报失败不得渲染成"已完成·中性评级"）；降级与数据缺口一律显式标注，不粉饰 | CR5 审查（2026-09-17） | 各前端消费点（`ChatUI` 研报推送、`ResearchPanel` 等） |
| R17 | **长时运行态必须可退出**：异步任务/轮询在到达上限或判定陈旧（执行方疑似重启）时，必须给出**可操作出口**（重新发起/重试入口），不允许用户停留在无出口的等待态 | CR5 审查（2026-09-17） | `ResearchPanel` 轮询 + `lib/research-stale.ts` |
| R18 | **自选清单页**：`Watchlist` 此前只有「加自选」写入入口（G5）与搜索排序的读取，**没有任何页面把它列出来** ⇒ 加完无处核对。要求：`/watchlist` 一级路由＋导航入口；按类型分组展示（代码/名称/现价/涨跌幅），支持逐条移除；行情与详情页同口径（含币种），取不到价显示 `--` 并**不猜成因**（R16） | **2026-11-01 主人改口**（原 10-22 拍板「不做」，见下条口径说明） | `web/app/watchlist/`（page＋loading＋WatchRemoveButton）、`web/lib/watchlist.ts`、`web/lib/type-label.ts`；`lib/provenance.ts` 的 `FROM_KEYS` 增 `watchlist`（详情页第五个入口）；`lib/quote-enrich.ts` 补分批（见下条） |
| R19 | **热点「去分析」携带上下文**：热点卡的「去分析」此前只跳 `related[0]` 详情页的 `#research` 锚点，不触发分析、不带这条热点的上下文（CR8-2 2026-09-30 定档＝只改名、接口与跳转一律不动）。需求变更：改跳 `/chat?prompt=<热点标题＋摘要>`（URL 编码），chat 页读到后**只预填输入框、不自动发送**，发送仍由用户确认、走现有流式链路 ⇒ 零新增 LLM 调用点、不触 C32。按钮字面「去分析 <标的>」**一字不改**（屏上文案归主人，且 `test-p3.mjs` 的「去分析入口」断言保持绿） | **2026-11-02 主人定档**（BACKLOG-PLAN §2.7 P3；推翻 CR8-2 旧拍板的「跳转一律不动」半句——旧拍板原文不回改，本行即更正位） | `web/app/HotspotFeed.tsx`（href 改 `/chat?prompt=`）、`web/app/chat/page.tsx`（`searchParams` 取 `prompt` 传 prop）、`web/app/chat/ChatUI.tsx`（`initialInput` 预填） |
| R20 | **详情页股票 PE 历史分位（近似口径）**：`stock` 详情页现状区在 PE(TTM) 之后加「PE分位(近N年·近似)」槽位＋一行口径说明。**数学口径**＝假设盈利（TTM）不变，`histPE_i = peTtm × close_i/priceNow` ⇒ peTtm>0 时 PE 分位恒等于价格分位，实现只比价格；分位＝`round(100×count(close_i<priceNow)/N)`（严格小于、含末根）。**一律 null**（C4）：peTtm≤0/非有限（亏损股）、现价无效、有效日线 <120 根；窗口标签按**实得跨度**说（请求 3 年只拿到 8 个月就写「近8个月」，不谎称）。**签名＝三参** `computePePercentile(peTtm, priceNow, history)`（BACKLOG 底稿的两参缺现价算不出）。取数＝详情页 SSR 经 fresh 快照 `getFreshKlineSnapshot`（2026-12-17 起，−1095 天宽窗与图表窗口共用；暖缓存每次 1 发 3 年宽刷新，冷缓存宽窄并行 2 发；宽失败时冷缓存用窄结果出图、PE 为空）；默认 `getKlineRange`（工具/研究/`/api/kline` 不带 fresh）仍按 30 分钟复查窗口，详见 [OPTIMIZATION-PLAN.md](OPTIMIZATION-PLAN.md) §3.1 | **2026-11-12 主人拍板「接受近似并如实标注」**（BACKLOG-PLAN §2.5 P5；屏上标签带「近似」＋整行口径说明：盈利不变假设／财报季失真／实得 bar 数与起止） | `web/lib/metrics.ts`（新，纯函数）＋`web/lib/metrics.test.ts`（24 枚，含 peTtm 无关性牙齿）＋`web/app/product/[type]/[code]/page.tsx`（第 7 腿＋stats 槽位＋口径行）＋`web/lib/kline.ts`（`isoAddDays` 改 export）；实机两臂已验（600519 显示 51%·近3年·726 根；亏损股 601111 两处皆不出现） |
| R21 | **异机／异地加密备份的可复现调用层**：当前 B2 加密备份已手工跑通（2026-12-05 实测：上传 50s／31.2 MiB，取回 7m44s，隔离卷恢复逐表行数全等），但**调用逻辑没有一处入库**——仓库地址、密码文件路径约定、前置校验、失败处理全部只存在于一次性命令里。要求：新增**宿主机侧**脚本固化"读 `backups/state.json` → 确认 `ok=true` 且 `outcome=completed` → 只挑本轮新产生且 `integrity_check=ok` 的快照 → restic 上传 → 记录结果"这条链，使半年后可按仓库内容重建整套备份。<br>**硬边界（全部不得违反）**：①密钥与仓库密码**只写路径约定、值一律不入库**（实际值在 `C:\Users\admin\.config\restic\`）；②**不做远端 `forget`／`prune`**，第一期只增不删（`deleteFiles` 权限与保留策略错误会毁掉唯一副本）；③**不做自动恢复演练**，仅保留手动抽查；④**不动 DS 容器内 `SCHEDULERS_ENABLED` 与 03:30 备份调度**，宿主机任务独立；⑤**失败只记状态、不无限重试、不影响本机备份**；⑥脚本不打包进任何镜像（根 `scripts/` 不在 `data-service/Dockerfile:36,38` 与 `web/Dockerfile` 的 COPY 范围内，需在验收中实证） | **2026-12-05 主人选定方案 B**（B2 + restic 演练已通过，A5 八条判据成立；本条只做"调用层入库"，不含首次备份与首次恢复） | 根 `scripts/backup-upload.ps1`（新建，宿主机调用）＋`docs/CONSTRAINTS.md` 追加部署约束＋`docs/FIX-LEDGER.md` 登记状态；**`backups/`、`.env`、密钥文件一律不入库** |
| R22 | **AI 对话升级为证据化决策助手＋全局个人档案**：当前聊天只拿到研报评级与摘要，工具结果又整体截到 4000 字符，回答容易模板化。要求：① `get_research_report` 有界返回分析师、多空、风险、缺口、`asOf`；② 工具结果结构化压缩，始终合法 JSON，保留来源／时点／风险；③ 回答先直接结论，再给关键证据、主要反证／风险、条件式行动、数据缺口；简单查询不套模板；④ 全局个人档案 `UserProfile`／`ProfileChange`，默认新手，只保存用户明确提供或确认的表达偏好与投资约束；⑤ 会话级保存期限、风险、成本、仓位、约束与缺失项，长历史裁剪后仍可用；⑥ 深度研究只保留一个触发 owner，`intent` 改任务状态。**不做**确定性买卖指令、未经校准的概率、自动交易；新手不等于保守型。设计稿见 [AI-ENHANCEMENTS.md](AI-ENHANCEMENTS.md) | **2026-12-11 已实施、已装载、已真实链路验证：A1–A9 代码与离线测试通过；装载后真实对话复验并修掉决策上下文漏抽／误抽；真实 LLM A/B 仅手动脚本** | `web/lib/tools.ts`、`web/app/api/chat/route.ts`、`web/lib/gateway.ts`、`web/lib/context-budget.ts`、`web/lib/investor-profile.ts`、`web/app/api/profile/route.ts`、`web/app/settings/profile/`、`web/prisma/schema.prisma`（档案＋决策上下文迁移）、对应测试与评估集 |
| R23 | **按产品类型／领域标签的五领域资讯订阅与情景助手**：现有热点 fusion／摘要／调度可复用，但原始资讯未持久化、标签不受控、无跨期快照。要求：① 受控产品类型／领域／事件主题标签，标签别名与父子层级，产品多对多；② 原始资讯、来源观察、订阅、采集运行、简报、证据关系落库；③ 每窗口共享采集、URL／内容哈希去重、一次摘要，不按订阅重复购买；④ 复用热点调度窗口，独立阶段与预算；⑤ 有历史后输出「后续情景与观察点」，含假设、观察指标、触发、失效、证据 ID，服务端校验；初版不输出精确概率。首期五领域＝半导体、黄金、AI、稀有金属、红利；只承诺 A 股／股票与股票型／混合型／指数基金资讯，债券基金不在首期；预算与 90 天留存按设计稿默认值。设计稿见 [AI-ENHANCEMENTS.md](AI-ENHANCEMENTS.md) | **2026-12-11 已实施 B1–B7、已装载、已真实链路验证（真实 LLM 一轮 4 条带证据回链简报）；装载后修掉简报窗口错位缺陷；C 等 7／30 天真实历史**。**2026-12-12 批 2 补齐需求 ② 的「采集运行」落库**：`CollectionRun` 由 Web ingest 自写（零迁移），DS 现有 ingest 回调新增两个可选诊断字段 `sourceFailures`／`startedAt` 供账本与「本期来源失败」上屏；90 天清理挂 16:30 热点轮收尾自动触发 | `web/prisma/schema.prisma`（新表与迁移）、`data-service/app/hotspot/`（事件投影与简报阶段）、`web/lib/news*.ts`、`web/app/news/`、BFF 路由与 SSE |
| R24 | **`/news` 页「最新资讯」区块（原始资讯流）**：`NewsItem` 已落库但无任何页面展示原始资讯，用户只能看到按窗口生成的简报。要求：① 新增独立区块，展示留存期内的原始资讯（标题／来源／发布时间／摘录／多来源／领域标签）；② 排序键 `COALESCE(publishedAt, fetchedAt) DESC`——`publishedAt` 可空，单按它排序会让无发布时间的新条目永远翻不到；③ offset 分页＋`total`，非法入参 400 不静默兜底；④ SSE 只在第 1 页自动刷新，第 N 页只提示「有新资讯」；⑤ 与简报区**错误互不牵连**；⑥ 明确文案「不随上方日期切换、保留 90 天、只有摘录与链接」。**不做**按日期回看原始资讯（无窗口归属）、领域筛选、无限滚动、LLM 摘要；**不回填** `/api/news/feed` 字段；不新增表、不加迁移、不改 data-service | **2026-12-12 主人拍板**：排序 `publishedAt` 优先、`/news` 页内区块、v1 不做领域筛选、接受 `$queryRaw` 复杂度；单独立项不并入已结的 R23 | `web/lib/news-items.ts`（搬移共用视图）、`web/lib/news-latest.ts`（新）、`web/app/api/news/latest/route.ts`（新）、`web/app/news/LatestNews.tsx`（新）、`web/app/news/page.tsx`（SSR 首屏＋错误隔离）＋对应测试；方案见 [最新资讯区块方案](history/2026-12-12-最新资讯区块方案.md) |

> **R22／R23 的口径**：2026-12-11 主人确认首批五领域（半导体、黄金、AI、稀有金属、红利）、A 股／股票与权益类基金范围、受控标签、全局个人档案＋默认新手，以及预算与留存默认值；同日完成 R22 A1–A9 与 R23 B1–B7，离线门禁 `gate1-173-1211-1647.out` 全绿，随后**装载到 DS／Web `r22r23-1211-cand`（迁移 14）并完成真实链路验证**：真实 LLM 一轮产出 4 条带 18 条证据回链的简报、对话按「3 年期限」作答；装载后暴露并修掉 2 个真实缺陷（简报窗口错位、决策上下文漏抽＋误抽），修复后门禁 `gate1-177-1211-1838.out` 全绿。该次验证是一次手动触发，不替代 08:30／16:30 定时窗口的自然证据。R23 阶段 C（7／30 天趋势与情景）等真实历史后再开；两项都不得破坏现有热点、研报、会话与个人单机部署边界。

> **R24 的口径**：2026-12-12 主人拍板单独立项（不并入已结的 R23 B1–B7）：排序 `publishedAt` 优先、`/news` 页内区块、v1 不做领域筛选、接受 `COALESCE` 带来的 `$queryRaw` 复杂度。R24 只读现有资讯表，不新增表／迁移／调度，也不回填同日刚精简掉的 `/api/news/feed` 字段；方案见 [最新资讯区块方案](history/2026-12-12-最新资讯区块方案.md)。**2026-12-12 已实施并离线门禁全绿（批 1）**：新增 `web/lib/news-items.ts`（共用视图搬移）、`news-latest.ts`、`/api/news/latest`、`LatestNews.tsx`；同批补齐 `NewsFeed` 的 `AbortController`（C5 后半／C32）。回执 `gate1-200-1212-1933.out`（Vitest 1055/1055）。**2026-12-12 20:16 已随五批计划装载**（正式 DS／Web `r23r24-1212-cand`，迁移 15）；`/news` 已渲染「最新资讯」区块（实测 `total=52`、3 页 20+20+12）并做过真实浏览器验收 19/19，见 [装载后验收尾款与执行清单](history/2026-12-12-装载后验收尾款与执行清单.md) §3 B1。

> R16/R17 是 R5（加载反馈）的收尾对应项：R5 管"等待开始时必须有反馈"，R16/R17 管"等待结束时必须如实、且有出口"。三条共同构成完整的加载/等待体验约定。

### 已确认的关键决策

| 决策点 | 结论 |
|---|---|
| 市场范围 | 全部：A股 + 国内基金/债券 + 加密货币 + 美股/港股。<br>**⚠️ 2026-10-04 校准（主人的字＝甲）**：**美股这一格现在是"部分达成"**——美股主数据按「甲＝先通入口、不要全量」落地（新浪名单**有界前 N 页 ≈300 只**、10-04 定案后再叠一道**只留带行业标签的行**（实测前排 300→≈179 只，请求数不变；⚠️ **10-05 更正：这 179 只当时并没有进库**——载荷被 web 侧的**降级缩水闸**连挡两轮（字面 `payload shrunk (179 < 300 的 70%)`，库里停在改动前的 300 行），直到 **CR9-63／#35 甲**开出"`intentionalSubset` 显式声明"这条通道才放行。原句写成"入库"是我把"代码已落地"读成了"数据已进库"），夜跑增量 ≤15 次请求），并**明确暂不给他开"美股"分类 tab**；剩余长尾（新浪盘子 18,241 只里的绝大多数）＝「乙」那 913 次请求要买的东西，等他看甲的实盘构成再判。⇒ 本格的"全部"在美股侧要按这个口径读，**别读成"美股已全量"**。港股侧见 CR9-26（列表卡上游），加密侧见 CR9-41 |
| **美股分类 tab（10-22 现值更正，只增这一行；上面「明确暂不给他开"美股"分类 tab」原句不回改）** | **那一句已作废**：主人 10-07 改判后，代码里三处名单都已含 `us`＝`web/app/search/search-client.tsx` 的 `TABS`、`web/lib/freshness.ts` 的 `BROWSE_TYPES`、`web/app/api/market/refresh/route.ts` 的 `SNAPSHOT_TYPES`（`web/lib/sync.ts` 顶部注释记着这次改判）⇒ **美股 tab 现在是开着的**，库里 `us` 507 行可浏览。上一格"别读成美股已全量"那句**照旧有效**（有界子集＋`intentionalSubset` 声明没变） |
| **美股乙全量（2026-11-12 主人拍板；上面市场范围格「别读成"美股已全量"」那句自本行起作废，原句不回改）** | **甲+→乙**：代码默认即乙＝`US_LIST_DEFAULT_PAGES=950`（给到硬上限、由「末不满页即早停」按上游实盘定实买页数），`.env` 丢了也不缩回甲。首跑实测上游盘子已从 10-04 的 18,241 长到 **18,377** ⇒ 钉死 913 页会差 6 页冒充全量，故默认不钉页数。**行业闸不变**（#32 的 (2)＝无 `category` 的行不进库）⇒「全量」指上游名单翻完，**不是库行数＝上游声明数**（首跑 913 页留 3335 只）。预算链八枚同改与真出网读数见 [history/2026-11-12-cr10-20-r20-美股乙轮明细.md](history/2026-11-12-cr10-20-r20-美股乙轮明细.md) |
| **完整候选快照与提交隔离（2026-11-21，CR10-40）** | 上行美股乙方案里的「末不满页即早停」**已被本行取代**：异常短页是待恢复页义务，不是真实尾部证据。us 必须先证明完整上游候选，再按行业口径筛选；`acquisitionComplete` 与 `productPolicySubset` 分账，不完整候选不得交付或写正式 Product，`intentionalSubset` 不得绕过 Web 70% 缩水闸。hk 东财同样校验声明、唯一代码与映射完整性；当前低覆盖新浪只作诊断。外部全源持续不可用时保留旧数据并诚实失败。现行设计见 M2「完整候选快照与提交隔离」，实现与验收见 [11-21 完整快照事务](history/2026-11-21-自然失败归因与完整快照事务方案.md) |
| **US 空名与 HKEX 官方备源（2026-11-22，CR10-42）** | us 名称字段存在且为空或 `false` 时回退代码名；缺 `symbol`、缺名称字段及其他非法名称类型仍拒绝，不得把布尔 `true` 当空名或展示名。hk 东财失败后接港交所官方中英文证券表：双表代码唯一、名称/分类非空、日期一致且同代码集合；保留 Equity、REIT、ETP、Debt 四类，重置错误 worksheet dimension，旧表超过 7 天或预发布超过 3 天仍拒绝。新浪 hk 仅诊断。详见 M2 与 [CR10-42 实现及装载](history/2026-11-22-CR10-42-us空名回退与HKEX官方备源.md)。 |
| **E 验收口径修订（2026-11-24，CR10-46）** | E 拆双轨：E-调度（备份、独立恢复、08:30 热点、补跑幂等、仪器在场）通过即闭；E-数据改来源健康账，验收“失败时旧数据保留、不半量覆盖、降级链接管、归因正确、次日重试”，不再以六类全到货一票否决。账本仍写 `partial_failed`，带缺口推进≠E 已通过；时间盒 11-25/11-26。详见 [CR10-46 方案](history/2026-11-24-CR10-46-双轨验收与带缺口推进方案.md)。 |
| **研报终态与会话反馈修复（2026-12-06，已装载）** | 研报经理未产出有效评级时 `ok=False`，不再回落“中性”落 `done`；仅辩论未产出时 `ok=True`，但必须 `degraded=true` 且在 note 中写明；预算归因只引用真实拒绝原因，不再以 `calls == MAX_LLM_CALLS` 推断熔断；经理完成后越过总时限同样失败。`get_phase_analysis` 复用详情页事件选日／收窄链，事件源失败时阶段仍返回并显式降级。模型 function calling 触发的 `deep_research` 由服务端携带当前会话 ID，模型不可见、不可填。根路由补 `loading.tsx`；聊天列表、历史切换与删除补 pending、失败反馈和竞态守卫。**离线验证通过并已装载**：四包定向 27/27、28/28、34/34、11/11，全量门禁 `gate1-159-1206-1908.out` 全绿；2026-12-06 19:47 DS／Web 同刻切到 `wp1-4-1206-cand`（`ae125dbd52f9`／`cd652f3e8fa1`），前置 9/10（第 8 条以 11:18 补备经主人批准作一次性例外），隔离 35/35、冒烟 8/8，`compare` 18 PASS／2 FAIL（两项均为已知非回归），`runs=0`、业务基线未变。**四包修改后的研报与阶段事件链路尚未验证**；后续 CR10-54 复现已真实调用聊天 LLM 与行情工具，但不覆盖这些分支。WP1 经理失败、WP2 实际 FC 会话归属、WP3 真实事件源失败尚待自然观察；WP4 真实 Chrome 已取得会话列表、A→B、删除当前会话与空态，根 loading、列表加载失败重试、删除失败分支仍未取得；round4 已通过的真实 LLM／完整研报不覆盖这些新分支。详见 [修复方案](history/2026-12-06-研报终态与会话反馈修复方案.md)、[装载记录](history/2026-12-06-研报终态与会话反馈四包装载记录.md) 与 [FIX-LEDGER.md](FIX-LEDGER.md)。 |
| **R22／R23 范围与默认档案（2026-12-11）** | 首批五领域＝**半导体、黄金、AI、稀有金属、红利**；首期只承诺 **A 股相关证券＋已入库的股票型／混合型／指数基金（含场内 ETF）**，债券（含债券基金）／加密／港股／美股不承诺完整覆盖。标签采用**受控标签＋别名＋父子层级**，规则优先、LLM 只提候选，首版不开放自由创建。对话采用**全局个人档案＋会话决策上下文**，默认**投资新手**（通俗解释、先结论后风险、术语解释、条件式行动），但新手不等于保守型，风险偏好／期限／仓位必须明确提供。R23 默认：08:30／16:30 共享采集，活跃订阅 ≤10，每窗口新增简报 LLM ≤2 次、每日 ≤4 次，无新增不调用，每领域 ≤20 条事件，留存 90 天；趋势至少 7 天做周比较、30 天做主题快照，初版不输出精确概率。实施顺序 A→B→C。 |
| 技术栈 | Next.js 全栈（App Router + TypeScript）+ Python FastAPI data-service |
| 数据库 | SQLite + Prisma（本地单文件，Docker 挂卷持久化） |
| LLM | OpenAI 兼容接口（base_url / api_key / model 可配置）；目标选型**暂定 DeepSeek + GLM**（2026-09-12，P4 启动时双家 FC spike） |
| Agent harness | **现行主力＝自研 `custom-multichar` 五角色链**（技术/基本面/新闻情绪 → 多空辩论 → 研究经理，5 次 LLM 调用/篇）；`openbb_provider` 仅为 yfinance 后端封装。**原选型 TradingAgents＋OpenBB SDK 未接入正式镜像**（native 后端留作后续增强，OpenBB 基本面/FRED 本期不做） |
| 部署 | **个人本机使用；本机 Docker Compose 是最终日常运行形态**（2026-11-14 主人确认）。仅 Web 绑定 `127.0.0.1`，data-service 不发布宿主机端口，SQLite 使用命名卷，备份落宿主机 `./backups`；不为本机单机提前建设公网鉴权、PostgreSQL 或 Kubernetes。CR10 收稳后优先完成隔离 Docker 验收，再经授权初始化正式卷并迁移为唯一日常实例；开发与 Docker 不得同时写同一数据库。**2026-11-15 主人选择正式卷全新空库初始化，不导入开发库**：先在 `SCHEDULERS_ENABLED=0` 下建库并做离线基线验收，再于单独授权的白天窗口执行首次全量同步与链式行情刷新，不必等 02:00 才可使用；手动初始化不冒充自然调度验收。完整七套写独立验收副本，不直接写日常正式卷。具体步骤见 [全新空卷初始化与分级验收方案](history/2026-11-15-全新空卷初始化与分级验收方案.md)。 |
| 对话称呼 | 用户已定称呼其为"主人"（2026-09-12） |

## v2 整合设计思路（相对 v1 的三处重构）

1. **统一 Agent 层**：不再有"轻量聊天"和"深度研报"两套系统。用户只有一个对话入口；Agent 的工具分两档——L1 实时工具（毫秒级：搜索/行情/K线/热点）与 L2 深度研究工具（分钟级：触发深度研报异步任务，现行 `custom-multichar`）。对话中识别"深度分析 XX"意图时自动升档，详情页按钮是同一工具的另一种触发方式
2. **深度研究引擎消费统一数据层**：不直接接 AkShare/任何外部源，而是经研报数据适配层**回读 data-service 的统一行情 API**。现行 `custom-multichar` 的技术/基本面/新闻情绪分析师共用这一层，A股 + 美股 + 加密的数据能力与 provider 路由只有一份（原 TradingAgents vendor_adapter 方案保留为历史设计）
3. **海外数据归位 provider 层（历史选型）**：原计划引入 OpenBB 作为非 A 股市场的统一数据 SDK；现行 `openbb_provider` 只是 yfinance 后端封装，未引入 OpenBB SDK。字段映射到同一内部 schema 的原则不变

## 总体架构

```
┌─────────────────────────────────────────────────────┐
│  Next.js (App Router)                               │
│  ├─ 页面：dashboard(热点) / search /                │
│  │   product/[type]/[code](图表) / chat(统一Agent)  │
│  ├─ BFF API：/api/search /api/quote /api/hotspots   │
│  │   /api/chat(流式) /api/reports                   │
│  ├─ Tool Gateway：内置工具 + Skills + MCP client    │
│  └─ Prisma → SQLite（单文件 dev.db，Docker 挂卷）   │
├─────────────────────────────────────────────────────┤
│  data-service（Python FastAPI，无业务状态）         │
│  ├─ Provider 层（统一行情 API：/quote /kline /list）│
│  │   ├─ akshare_provider  → A股/基金/债券/港股      │
│  │   ├─ openbb_provider   → 美股/加密/宏观          │
│  │   └─ coingecko_provider→ 加密兜底                │
│  ├─ Agent 层                                        │
│  │   └─ TradingAgents 引擎（LangGraph 多智能体）    │
│  │       通过 vendor_adapter 回读本服务统一行情 API │
│  ├─ MCP Server（fastmcp 暴露统一行情 API，供外部    │
│  │   agent 如 Claude Code 调用）                    │
│  └─ 内存缓存（TTL 分钟级，无文件）                  │
├─────────────────────────────────────────────────────┤
│  LLM（OpenAI 兼容端点）+ 搜索 API（Tavily 等）      │
└─────────────────────────────────────────────────────┘
```

**为什么 data-service 不需要数据库配置**（口径于 2026-10-08 限定；**下面那句 ⚠️ 就是这次的更正**，别把"完全不碰盘"当现状读）：它是无业务状态的适配/计算层，只调外部数据源与 LLM——**业务库的写入方只有 Next.js 侧**（web 是唯一写库方），ds 不建表、不写业务库；业务持久化全在 Next.js 侧 SQLite 单文件（`prisma migrate dev` 一键建表）。⚠️ **「ds 完全不碰盘」已经不成立**：10-02 起三次落地让它写自己的运行时状态文件——`runtime/limiter-state.json`（CR9-69 限速计数落盘）、`runtime/hotspot-state.json`（CR9-62 热点状态位）、`backups/state.json` 与库快照（CR9-53 备份作业）；这些都**不是业务数据**、且全部落在 `.gitignore` 覆盖内（`data-service/runtime/`、`backups/`）。其中备份作业还会**只读**打开 `web/prisma/dev.db` 取在线备份（`backup_scheduler.py:96` 的 `_source_db()`），所以「碰库」这一项要按"只读、不写"读。data-service 需要的是 Python 3.12 虚拟环境 + `requirements.txt`，全部在项目目录内。

**产出落库的统一模式**：data-service 的一切持久化产出（产品列表同步、热点 digest、深度研报）都**不直连数据库**，而是通过内部 HTTP 回调 Next.js 的 ingest 接口（`/api/*/ingest`）由 BFF 统一落库；异步任务状态由 data-service 内存任务注册表维护（task_id → status/result），BFF 轮询后更新 `ResearchReport.status`。

**数据库选型评估（维持）**：SQLite + Prisma——单机零运维、Docker 挂一个 volume 即持久化；自带 FTS5 支撑中文搜索；未来上云改 provider 为 PostgreSQL 成本低。

## 数据库 Schema 要点（Prisma）

- `Product`：统一产品主表（id, type[stock/fund/bond/crypto/hk/us], code, name, pinyin, exchange, tags JSON, sector, updatedAt）
- `Product_fts`：FTS5 虚表（`$executeRaw` 建），索引 name + code + tags
- `HotspotDigest`：热点摘要（id, date, title, summary, sourceUrls JSON, relatedCodes JSON）
- `ResearchReport`：深度研报（id, **type**, code, date, rating, summary, fullReport JSON, status[running/done/failed]）——按 **type+code+date** 去重（C26）
- `ChatSession` / `ChatMessage`：统一 Agent 对话历史（含工具调用记录）
- **R22（迁移 `20261211090000_r22_investor_memory`）**：`UserProfile` 单行全局档案＋`ProfileChange` 修改审计；`ChatSession.decisionContext` 会话决策上下文。新模块 `web/lib/investor-profile.ts`，不覆盖现有产品画像 `web/lib/profile.ts`。
- **R23（迁移 `20261211120000_r23_news_subscription`）**：`NewsSource`、`NewsItem`、`NewsObservation`、`Tag`、`TagAlias`、`NewsItemTag`、`ProductTag`、`Subscription`、`SubscriptionTag`、`CollectionRun`、`Digest`、`NewsBriefRun`、`ThemeSnapshot`、`Scenario`、`EvidenceLink`；资讯索引独立于 `Product_fts`。B1–B7 已实施，`ThemeSnapshot`／`Scenario` 仅建表，C 阶段等 7／30 天真实历史后再产出。
- **R23 数据层现值（2026-12-12）**：`NewsBriefRun` 自批 4 起写 `inputTokens`／`outputTokens`（上游 `usage` 累加，缺则整列 `null`）；`CollectionRun` 自批 2 起由 Web ingest 自写（`taskKey = news-collect:<windowEnd>`），不再是「建了表、零写入点」。`ThemeSnapshot`／`Scenario` 仍只建表，C 阶段等 7／30 天真实历史。
- **R24（无迁移）**：最新资讯区块**只读** `NewsItem`／`NewsObservation`／`NewsItemTag`，不新增表、不加迁移。排序键 `COALESCE(publishedAt, fetchedAt)` 用不上 `NewsItem_publishedAt_idx`（Prisma schema 表达不了表达式索引）；涨一个量级才需要手写迁移，当前不预置。
- **聊天结构化摘要卡（迁移 `20261212190000_chat_message_summary_json`）**：`ChatMessage.summaryJson String?`，存 `{v,kind,...}` 信封。派生视图，只写成功卡；不参与 LLM 历史；`sessions PUT` 不接受该字段；不加索引（唯一读路径 `where sessionId` 已有两枚复合索引）。
- `Watchlist`：自选产品（搜索排序加权）
- `SearchClickLog`：搜索点击日志（query, code, ts）——点击率进入搜索排序分
- `KlineDaily`：日 K 增量缓存（code, date, ohlcv, source）——由 Next.js BFF 维护（miss 时回源 data-service 再 upsert），历史日 K 不变只拉增量，详情页秒开；分钟级实时数据仍走内存缓存，不落库。data-service 不写业务库（**不是完全不落盘**：限速计数、热点状态、同步 marker、美股采集检查点与刷新摘要都在它自己的 `runtime/`／`/data/runtime/` 下，随 `.gitignore` 或卷隔离；见「总体架构」与 CONSTRAINTS §D）
- **F1 基金收口（迁移 `20261229193000_fund_decision`，当前主线）**：`FundEvaluation`（id、code、methodologyVersion、inputHash、status、asOf、factsJson、createdAt、verifiedAt；`(code,methodologyVersion,inputHash)` 唯一，按 code+verifiedAt 建索引）只存可追溯的归一化事实快照；评估与适配在读取时重算，不写回事实。核验时间由迁移 `20261229220000_fund_snapshot_verified_at` 追加，旧行回填为原 createdAt，createdAt 不变；重写同 hash 仅刷新 verifiedAt。
- **F1 手动持仓**：`FundPosition`（id、code 唯一、shares、avgCost 可空、confirmedAt、note 可空、createdAt、updatedAt）；无成本记为 null，不伪造 0；Web 是唯一写库方。除这两张表外基金收口未新增持久化表。

## 运行态持久化清单（data-service 侧，2026-11-28 代码布局；CR10-52 已于 11-30 装载、12-01 两层验证通过）

以下都不是业务数据，写入方只有 DS 自己；命名卷 `prisma-data` 挂 `/data`，容器内路径以 `docker-compose.yml` 为准：

> **现值边界（2026-12-01 19:05 现查）**：下表是**代码布局**。`sync-refresh-state.json` 属 CR10-52，**已随 `cr1052-1130-cand` 于 11-30 16:34 正式装载**；自然轮已于 12-01 02:38 写出（3,644 B，槽位 `daily-2026-12-01`／`retry-2026-12-01`，mtime 02:38:55），17:21 单次 `restart` 后 `/sync/status` 读 `lastRefreshSource=disk`、`recoveredFromDisk=true` ⇒ 装载与两层验证均已成立。

| 文件／目录 | 作用 | 宿主开发态路径 |
|---|---|---|
| `sync-state.json` | 同步 marker：`lastAttempt*`、`lastResult`、`retry` 计划、`collecting` 语义 | `data-service/runtime/` |
| `sync-refresh-state.json` | 刷新腿摘要，按 `runId` 分槽保留 4 轮（CR10-52） | 与 marker 同目录 |
| `us-list-job/` | 美股持久化采集的 `generations/<snapshotId>/` 页文件、manifest、candidate（CR10-49） | `data-service/runtime/us-list-job/` |
| `hotspot-state.json` | 热点调度状态位与尝试 marker | `data-service/runtime/` |
| `limiter-state.json` | 源族限速计数（CR9-69） | `data-service/runtime/` |
| `refresh-progress.json` | **Web 侧**刷新进度账本（含 `runId`／`runs` 按轮隔离） | `web/runtime/` |

DS 对业务库只有一处读：备份作业以只读 URI 打开 `web/prisma/dev.db` 取在线备份快照（`backup_scheduler.py` 的 `_source_db()`）。

## 分模块设计

### M1 热点抓取与推送（需求 1）

- **定时任务统一在 data-service（APScheduler）**：每日盘前/盘后 2 次（产品列表同步等同框架调度，Next.js 侧不跑 cron）
- 流程：搜索 API（Tavily）抓财经新闻 → LLM 把热点**结构化为板块/概念标签** → 走 AkShare 板块成分接口（`stock_board_concept_cons_em` / 行业板块）取**成分股 + 主题基金** → 产出 digest 后**回调 `/api/hotspots/ingest` 落库** `HotspotDigest`（data-service 不直连数据库）
  - 相比关键词模糊匹配，板块映射的关联精度与可解释性显著提升（"光伏热点 → 光伏板块 N 只成分股"）
- **推送为正式交付项**：① 站内 dashboard 热点卡片流 + SSE 实时推送（任务完成即推到前端）；② ~~webhook 通道（企业微信/邮件，可配置开关）~~ → **2026-09-19 显式裁剪**（G1，见文末决策记录）
- 热点卡片下挂"相关产品"（点击进详情页）＋**「去分析 <标的>」入口**。现行行为以 R19 为准：跳 `/chat?prompt=<热点标题＋摘要>`，只预填输入框、不自动发送；不再跳详情页 `#research`。
- 搜索 API 无 key 时降级为"仅站内数据"，标注 `inconclusive`
  - **⚠️ 10-18 23:2x 现值更正（只增这一行，上面那句原样留着）＝`inconclusive` 不是码上也不是屏上的字面**：现查 `grep inconclusive web/**`（非测试文件）＝**0 命中**；web 侧降级的真载体＝`degraded`＋`note` 两枚（与「场内基金行业配置」那一支的 `unavailable`、事件区新闻降级支同形）。`inconclusive` 在码上只住 `sync_scheduler.py`＝**同步腿读超时的第三态**（`ok=None`＋`outcome="inconclusive"`），与"搜索无 key 降级"无关 ⇒ **P3 那句按字面永远跑不过**＝判据载体选错那一形（同「④ 的读数面」那条 甲 的处置）。验收改按真载体读；编号＝`FIX-LEDGER` `#93`（本轮按现值更正闭掉，零码、不占 CR 号）。
- **G2 落地（2026-09-19）**：产品主数据每日自动同步——data-service `app/sync_scheduler.py`（APScheduler，默认 02:00 Asia/Shanghai，`SYNC_HOUR`/`SYNC_MINUTE` 可覆盖）+ 启动补跑，回调 web `POST /api/sync`；状态端点 `/sync/status`、手动触发 `/sync/run`。此前仅手动触发。

- **目标同步与恢复设计（2026-11-26～11-28 定，CR10-49／W3／CR10-51／CR10-52；细节证据在 history，稳定契约如下）**：
  > **装载状态分账（2026-12-01 更新）**：CR10-49／W3／CR10-51／CR10-52 均已随正式镜像装载；CR10-52 于 11-30 16:34 切到 `cr1052-1130-cand`（`d804016feed4`）。**代码已装载不等于自然验证已过**：12-01 02:44 第一层（摘要落盘与接口逐键全等）、17:21 第二层（`restart` 后 `disk`／`recoveredFromDisk=true`）均已通过，故本条不再欠自然验证。
  1. **普通轮只同步五类**（`fund/stock/bond/crypto/hk`），**美股走独立持久化任务**（`app/us_list_job.py`）；普通轮的行情刷新也排除 `us`，us 由发布成功后单独刷新。五类收尾而 us 未完成时，整轮状态记 `collecting`——**它不是终态成功也不是失败**。
  2. **美股按页持久化续跑**：按 `snapshotId` 建 generation，每页先落带 SHA-256 的页文件再更新 manifest；重启按页内容重建可信集合，已完成页不重复购买；1500s 降为**单轮突发采集上限**（到期进 `waiting`，下一轮继续），不再是整条腿的失败线。
  3. **完整候选经 Web 幂等发布**：DS POST `/api/sync/us-snapshot`，发布账本 `Product_snapshot_publication` 与正式 `Product` 替换在**同一 SQLite 事务**内；同一 `snapshotId` 重试只回执不重写；结果未知进 `publish_unknown`，明确拒绝进 `blocked`。采集阶段只写 runtime 检查点，不写业务库。
  4. **有界补试（W3）**：仅自然 `daily` 轮的 `partial_failed` 安排**一次**延迟 30 分钟的补试，只补失败类型、排除 `us`、不带 `force`（仍受 Web 当日幂等闸门约束）；`inconclusive`、手动轮、启动补跑都不繁衍补试；补试**不改写**自然轮的 `lastAttempt*`／`lastResult`，刷新范围也只覆盖补试类型。
  5. **`collecting` 幂等收尾（CR10-51）**：只有当日 `daily/collecting`、`collectingTypes` 含 `us`、五类无 `failedTypes` 与逐类 `error`，且美股当日已发布并刷新完成，才派生为 `completed`；收尾只回写状态，不重复采集/发布/刷新，写盘前重读 marker 比对以防覆盖竞态。入口三处：主轮写盘后复查、美股完成通知、DS 启动恢复。
  6. **刷新结果自己落盘（CR10-52）**：刷新腿收尾写 `runtime/sync-refresh-state.json`，按 `runId` 分槽（自然轮 `daily-<date>`、补试轮 `retry-<date>`）保留最近 4 轮；重启恢复**先读本摘要**、读不到才按精确 `runId` 回落 Web 持久化进度；`lastRefreshSource` 取 `disk|web-progress|null`，`/sync/status` 不再隐性依赖 Web 健康。
  7. **出网按源族（W1）**：国内源与容器间调用强制直连（`direct_proxies()`／`direct_session()`），**不依赖 `NO_PROXY` 是否写得全**；海外源读 `HTTPS_PROXY`／`HTTP_PROXY`，未配则按直连尝试，共享 Session 用 `trust_env=False` 让显式代理真正生效。**不设全局代理**。
  8. **A 股名单 fail-closed（W2）**：东财 `clist/get` 是**唯一可发布源**；东财失败时新浪只取诊断计数，返回空候选＋`acquisitionComplete=false`，Web 在暂存表之前零写入并保留旧数据；两源皆失败保留双方错误、如实失败。
  9. **失败透明展示（W4）**：Web 读共享卷上的同步 marker（不新增外部请求），当日失败立即标历史快照／无数据并给出原因，当日成功但来源降级单独显示，`skipped` 不算失败；**当前这套判据只消费名单同步结果，不消费 `lastRefresh`**——五类行情的 `partial_failed` 不进这条提示链，属已声明范围而非漏实现。

- **P3 补强（2026-09-12 评估定稿）**：
  - **新闻双源 + 自动降级（R12）**：Tavily（经本地代理）优先；不可达时自动切换东财/新浪新闻源（AkShare，国内可达），digest 与界面显式标注降级状态——原"仅站内数据"降级无热点可发，替换为国内源降级；启动第一步做连通性 spike
  - **复用 P2 新闻/公告 provider**：热点发酵验证与相关个股事件交叉直接调用，不另写新闻抓取
  - **SSE 做成通用基础设施**（连接管理/心跳/断线重连），P4 流式对话直接复用
- **热点 SSE 日期隔离（2026-11-21，CR10-41）**：`digest` 事件日期等于当前展示日期时，按 id 去重后增量插入；日期不同时，自动切换到事件日期并以事件 `rows` 整表替换，禁止把不同日期的卡片混在同一列表。空行或全重复的跨日期事件同样必须切换日期，不能因没有新增卡片而保留旧日期。新事件继续作废在途旧刷新，不改变现有取消、StrictMode 和卸载边界。该交互由用户于 2026-11-21 明确确认。
  - **2026-12-19 列表查询修订（主人的字＝「按 time 从数据库拉取最新数据」）**：上一条只约束 SSE 事件处理（仍生效）。首页与 `/api/hotspots` 无 `date` 时改为按 `createdAt` 倒序取最近 N 条（跨日，不再先取最新日期再按日过滤）；页头由「数据日期：YYYY-MM-DD」改为「最新 YYYY-MM-DD HH:mm」（北京时间）；`?date=YYYY-MM-DD` 仍保留按日查询；`get_hotspots` 同步取最近 5 条，summary 改为「最近 N 条热点（最新 …）」。列表因此可跨日混排，但不改变 SSE 的跨日整表替换。
  - **APScheduler 启动补跑（2026-12-26 方案 A 修订）**：启动时读 Web 最新 digest 的 `createdAt`（`GET /api/hotspots?limit=1`）与磁盘 `runtime/hotspot-state.json` 的 `lastAttemptAt`；任一在 60 分钟窗口（`STARTUP_FRESH_WINDOW_S=3600`）内即跳过，两者都陈旧或缺失才立即 `run_now(trigger="startup-catchup")` 一次。`lastAttemptAt` 在跑 pipeline 前落盘（失败／0 产出同样计入冷却），挡住容器反复重启或部署重建导致重复购买上游；启动路径不再按周末或 08:30 早退（数据陈旧时周末／盘前也补跑），cron 仍保持工作日 08:30／16:30。Web 不可达／非 2xx／响应异常／时间解析失败一律跳过本轮并写 `catchUpSkipReason`、仍置 `catchUpResolved`（C1/CR9-4 不变），不自动重试。不新增表、字段、端点或开关；`SCHEDULERS_ENABLED=0` 时仍完全不触发。

### M2 智能搜索（需求 2）

- 每日全量同步产品列表到 `Product`（走 data-service provider 层，A股/基金走 AkShare，加密走 OpenBB/CoinGecko）——**自动调度见 M1「G2 落地」**
- **完整候选快照与提交隔离（2026-11-21，CR10-40）**：
  1. **us 页义务与有界恢复**：`US_LIST_DEFAULT_PAGES=950` 是页预算上限，不是完整性的证明，也不再按「末不满页即早停」。由稳定 `declared` 计算 `expectedPages` 与每页应取行数；网络、HTTP、JSON/JSONP 解析及短页异常均按同页义务恢复，每轮最多 3 次总尝试，首轮后最多 2 轮集中修复并更换 Session。配置页预算不足、仍有未解决页或看门狗耗尽，整份候选失败。
  2. **候选完整性证明**：所有声明页均解决，原始行数与代码去重数均等于稳定声明，映射无重复/缺码，尾页符合页位预期，声明范围之后的穷尽页必须为空。任何后续响应的声明与首页不同，即**废弃当前 generation 并清空 `snapshotId`**（进入 `waiting`，随后由新一轮采集自动建 generation 重采）；**禁止的是跨声明拼页**——旧 generation 的已完成页一律不得与新声明混用，不是"不自动重采"（2026-11-28 口径修正；实现见 `data-service/app/us_list_job.py` 的 generation 废弃分支）。新浪没有快照令牌，这是可观测完整性证明，不宣称数学上的原子快照。
  3. **采集与产品口径分账**：完整原始候选通过后才执行「没有行业标签即剔除」。响应以 `acquisitionComplete` 表示上游采集完整性，以 `productPolicySubset` 表示既定产品口径子集，并保留 `declaredCount`/`acquiredCount`；`intentionalSubset` 只作兼容键，不再承担缺采与产品筛选两种语义。
  4. **Web 零写入与提交**：`acquisitionComplete=false` 时在读取旧库计数、生成行和建立暂存表之前返回失败；即使同时带 `products` 或 `intentionalSubset` 也不得写正式 Product。完整采集但 `intentionalSubset=true` 且 `productPolicySubset=false` 同样拒绝；完整采集＋产品口径子集才可进入原有 70% 缩水闸，阈值不放宽。只有可提交候选才沿用暂存表和小事务替换。
  5. **hk 与等价备源**：东财主源校验稳定声明、跨页唯一代码及映射行数，全部通过才交付。**CR10-42 已接入港交所官方中英文证券表作为等价备源**：双表代码唯一、名称/分类非空、日期一致且同代码集合；保留 Equity、REIT、ETP、Debt 四类，重置错误 worksheet dimension，旧表超过 7 天或预发布超过 3 天仍拒绝。新浪没有声明总数且覆盖不等价，只保留诊断读数、永不返回产品行。任何后续新备源仍须验证完整覆盖/穷尽条件、字段语义、重复缺失、证券类别和与现有源的集合差；验证未通过或全源持续不可用时，保留最后一份完整数据并显式失败，不以重试或声明绕过。
  6. **us 名称边界（CR10-42/43）**：名称字段存在且为空或 `false` 时以代码作稳定展示名；缺 `symbol`、缺名称字段、`true` 及其他非法名称类型均拒绝。代码回退只处理已证实的真实空名，不得吞掉类型或结构漂移。
- FTS5 匹配（名称/拼音/标签）+ 代码前缀精确匹配加权 → 组合打分；自选/近期查看/**历史点击率**（`SearchClickLog`）加权
- 兜底：FTS 无结果时 LLM 提取意图关键词再查（**G4 落地 2026-09-19**：`lib/search.ts` 的 `llmFallback` + `lib/llm.ts` 的 `chatJson`；失败静默降级不阻塞搜索）
- UI：搜索框 + 类别 Tab + 结果列表（代码、名称、最新价、涨跌幅、标签），点击进详情（点击行为落 `SearchClickLog`）
- **自选（Watchlist）可写（G5 落地 2026-09-19）**：`/api/watchlist`（GET/POST/DELETE）+ 详情页「加自选」按钮；此前该表只被搜索加权**读取**、无写入入口
- **自选清单页（R18 落地 2026-11-01）**：`/watchlist` 一级路由 + 导航「自选」入口，按类型分组展示（代码/名称/现价/涨跌幅 + 逐条移除）。**这推翻了 10-22 那次「Watchlist 已拍板＝不做」**——那是当时的产品判断，11-01 主人改口要做，按"需求变更"处置：本条是需求本体，`FIX-LEDGER` 10-22 那行**原样不改**（只增不改），其现值更正在账本内另起一行指向本条。
  - **为什么是 Server Component**：C32 要求"在途请求必须可取消、过期响应不得写入状态"。服务端渲染完才下发 ⇒ 天然没有在途请求，C32 全部约束不适用。若做成客户端组件（为实时刷新），就得自建 `AbortController` ＋ 请求序号守卫，成本翻倍还要过 C32 验收，而清单页**不需要实时性**。
  - **不为此新增 BFF `/api/quotes` 路由**：BFF 路由的意义是给浏览器提供接口，而本页在服务端、直接走 `lib/data-service.ts`（与 `browseProducts` 同形）。多开一条没有浏览器调用方的路由，只会多一份要守 C33 白名单的面。
  - **补了一处静默截断**（`lib/quote-enrich.ts`）：ds `/quotes` 对 `codes` 有硬上限 **100** 且**静默截断**（`data-service/app/main.py` 的 `code_list[:100]`）。`search.ts`／`browse.ts` 每页 ≤50 条碰不到，但清单页**按类型送全量** ⇒ 自选超 100 只时第 101 只起会安静地没有价格（屏上一串 `--`，看着像上游没数据）。现按上限分批顺序发；`DS_QUOTES_MAX_CODES` 是**镜像 ds 的常量**，ds 改上限时这里要跟着改。
- **分类浏览（R14，2026-09-12）**：空关键词 + 分类标签 → 浏览模式（20 条/页，覆盖全部 3.4 万产品）；排序支持涨幅（快照列全局排序 + 当前页实时富集展示）/名称（拼音序）/代码；行情快照随每日同步自动刷新，亦可 `POST /api/market/refresh` 手动触发；快照缺失时退化为代码序并在行情列显示实时值
- **结果价格富集（覆盖全部产品类型，单次批量请求）**：
  - 股票 / 场内基金（ETF、LOF）/ 可转债 → 东财实时行情（`ulist.np` 批量接口）
  - 场外基金 → 每日净值表（全市场单请求 + 内存缓存 30 分钟，含日增长率）
  - 加密货币 → CoinGecko 批量行情；**港股（hk）→ 东财 `stock_hk_spot_em` 快照（G6 落地 2026-09-19）**
  - **⚠️ 选型定案（10-22，主人的字＝「把 PLAN.md 选型字补上」＝上面那行"港股＝东财"从"唯一上游"改读成"主源"）**：港股**列表**这一支撑在东财之外补一条新浪降级腿（`Market_Center.getHKStockData`，`node=qbgg_hk`）＝**CR10-5**，落点 `data-service/app/providers/hk_provider.py`；触发条件写死＝只在东财那条腿整条不可用之后（全部 host 失败／首页空 `diff`／映射后 0 行），**不并行、不择优**。为什么现在补：10-22 02:00 那一夜东财整源不可用，stock／us 两档各自降级成功、**只有 hk 清零**（`lastResult.results[hk]` 只有 `error`、没有 `note`＝这一腿此前结构上没有第二腿）。代价与边界（10-21 23:5x 探针 3 发实测）：新浪每页硬顶 60 行（服务端无视 `num`）⇒ 全量 ≈4,700÷60 ≈ **79 页/夜**，而**调用侧预算是 120s**（`web/lib/sync.ts:283`、`MCP_LIST_TIMEOUT_S`）⇒ 落地形＝**预算内主动停**（soft budget 85s）并如实声明覆盖面（`intentionalSubset`），要全量得先抬那两枚预算；新浪的名称列是**短名**（实测 00001＝「长和」）＝换源那夜整批名字会被改写；行情/K 线两支仍只有东财一条腿，**降级只发生在列表**。上一句里"东财快照"这半句一字不改（它是 09-19 的主源事实，不是承诺）。
  - **⚠️ 现值更正（10-22 14:3x，主人的字＝四答里那句「抬到全量（推荐）」；上面那行"调用侧预算是 120s"原句原样留着、不回改）**：那 120s **指错了对象**。现查三处源码——web 夜间同步打 `/products` 的真实预算是 **600s**（`web/lib/sync.ts` 里 `dsGet("/products", { type }, 600_000)`，全仓 `/products` 只有这一个运行期调用方）；`web/lib/sync.ts:283` 那个 `timeout: 120_000` 是 **Prisma `$transaction`** 的选项、不是 HTTP；`MCP_LIST_TIMEOUT_S` 只作用于 MCP 工具 `list_products`（`mcp_server.py`），ds 的 `/products` HTTP 路由压根不走它。⇒ 落地形随之换档：`HK_SINA_SOFT_BUDGET_S` **85→300**、`HK_SINA_WHOLE_TIMEOUT_S` **110→420**（≈79 页跑得完 ⇒ 到货是**全量**而不是"预算内子集"），并把 `MCP_LIST_TIMEOUT_S` 默认 **120→450**（它是外层看门狗，`run_with_timeout` 放弃后线程杀不掉、内层仍会继续花额度 ⇒ 外层必须晚于最慢的内层预算）。三个数都 < BFF 的 600s；`HK_SINA_PAGE_CEILING=90` 仍是硬顶。**代价不变**：全量那一夜 ≈79 发，打在 `akshare-obs` 族、不占东财桶。
  - **⚠️ 现值更正（2026-11-21，CR10-40；上面「新浪可作为全量交付第二腿」的设计自此作废）**：预算足够跑完新浪自己的页序，不等于其集合与东财产品口径等价。11-21 实测新浪约 2,806 行、正式东财数据约 4,751 行，且新浪无声明总数、名称口径不同；当前实现保留这些诊断读数，但最终抛 `ProviderError`，**不返回产品行，也不提供 `intentionalSubset` 放行通道**。东财主源须先通过稳定声明、唯一代码和映射完整性校验；持续不可用时保留旧数据并诚实失败。**2026-11-22 CR10-42 已按 M2 的验证条件接入港交所官方中英文双表备源；新浪仍仅诊断，现行契约见 M2。**
  - 无报价品种（如已退市转债）显示 `--` 优雅降级，不阻塞结果展示

### M3 产品详情页（需求 3）

- 路由 `/product/[type]/[code]`，图表库 ECharts
  - 股票/虚拟币：K线图 + 成交量；基金：净值折线 + 资产配置饼图 + 重仓持股列表；债券：可转债 K 线 + 国债收益率曲线
  - 通用：关键指标 stat 卡 + 明细数据表 + 数据来源与时间标注
- **时间区间：预设档位（1D/1W/1M/3M/1Y）+ 自定义起止日期选择器**（回应"指定时间内"）
- **多标的叠加对比**：详情页可加对比标的，归一化收益率曲线同图展示（"变化情况"需要参照系）
- 数据：日 K 走 `KlineDaily` 增量缓存，分钟级实时数据走内存缓存
- **"深度分析"按钮**：触发 L2 工具 → 轮询 `ResearchReport.status` → 渲染研报视图（评级、**三位分析师观点**（技术 / 基本面 / 新闻情绪）、多空辩论摘要、风控结论）——角色链共 5 步：3 分析师 → 辩论 → 研究经理（`data-service/app/research/engine.py:122-217`，五步顺序：角色 1→5）
- 债券范围界定：MVP = 可转债（行情全）+ 国债收益率曲线；信用债个券数据源受限，页面上明确标注
  - **现值更正（10-18 19:2x，主人的字＝批准处置方案里 #87 的推荐「乙」；上面那句原样留着、不回改）**＝那句"页面上明确标注"**不上屏**＝说明由本文件「已知限制」侧那条「债券数据受限」（串＝"信用债个券的公开免费数据源稀缺，MVP 仅承诺可转债 + 国债收益率曲线"）承载。理由＝库里 bond 全部行都是可转债（10-18 只读 SQL＝1,062 行），给一屏从不展示的券种挂"数据受限"标注＝对着空气说话；判据沿 10-05 那条"读得到≠该上屏"。＝FIX-LEDGER 待拍板 **#87 闭（乙）**。
- **页面六区结构（2026-09-12 定稿，自上而下、一屏一答）**：
  1. **身份区**：名称/代码/类型标签 + 一句话特点画像——**规则模板生成**（如"跟踪中证新能源指数的大型 ETF，费率 0.5%"），不用 LLM，零延迟、可单测、无幻觉风险
  2. **现状区**：大字号最新价/涨跌幅 + 按类型定制的关键指标卡
  3. **主图区**：时间档位 + K线/净值 + 多标的对比 + 阶段背景带 + 事件标记
  4. **变化解读区**：阶段列表（时段 + 幅度 + 天数 + 可能相关事件），与主图阶段联动
  5. **明细区**：按类型槽位填充（基金持仓饼图/重仓、转债条款、国债收益率曲线、数据表），**长页全展开不折叠**（用户确认）
  6. **深度分析入口**：触发 L2 工具 → 研报视图（P5）
- **变化归因轻量版（R11 第一阶段）**：
  - **阶段划分**：摆动点检测（ZigZag）纯本地算法，基于 `KlineDaily` 数据把选定区间切分为上涨/回调/震荡阶段，标注各段幅度与天数——零外部依赖
  - **事件标注**：阶段转折点 + 大波动日（单日 |涨跌|>3%）按日期挂接当日新闻/公告标题；股票/转债走 AkShare 东财源，基金仅标注季报/分红节点（从轻），加密无免费新闻源降级为仅阶段划分并标注数据缺口
  - **归因克制**：一律标注"可能相关"，不做因果断言（新闻与涨跌同日出现 ≠ 因果），与全局免责声明一致
  - **完整多因素归因**（资金面/情绪/宏观交叉验证）明确归 P5 深度研报，P2 不做
- **身份区/明细区按类型槽位**：

  | 类型 | 特点字段（画像素材） | 归因事件源 |
  |---|---|---|
  | 股票 | 行业/概念标签、市值、PE 及历史分位 | 个股新闻、公告（东财）|
  | 场内基金 | 跟踪指数、规模、费率、折溢价 | 跟踪指数异动（间接）|
  | 场外基金 | 类型/风险等级、经理、规模、重仓行业、**行业配置**（10-12 主人定档＝要上屏，落码随 E-3 刀 B；出处 FIX-LEDGER #65） | 定期报告公告（`/fund/report`）——⚠️ **「分红节点」库里给不了**＝10-12 刀 A 更正（`akshare_provider.py:761` 只有定期报告清单四串关键词），出处 CODE-REVIEW「追加五十七」⑥ |
  | 可转债 | 正股、转股溢价率、评级、强赎/下修状态 | 正股事件 + 强赎/下修公告（转债→正股映射：10-12 离线读数＝锁定版转债表**有「正股代码」列**，真发探针排 10-13 刀 C，出处同上⑥⑦） |
  | 加密 | 市值排名、24h 量（数据源待决策） | 无 → 仅阶段划分，标注缺口（缺口＝"按标的检索"这条通道，不是"没有源"＝10-12 刀 A 更正，出处「追加五十八」①） |

  - **10-19 12:0x 现值更正（只增这一行，上面那张表与「明细区」那句 ⑤ 一律原样留着、不回改）**＝转债那一行承诺的四样按现查定档＝**正股＝已经在屏上**（`web/lib/events.ts:152-163` 取 `/bond/underlying` 的 `stockCode/stockName` ⇒ `ProductCharts.tsx:499-501` 渲染成"事件来自正股 X"那一句，钉在 `events.test.ts:152/:155/:161`）＝画像区那半句不落、库里那一列也不落；**转股溢价率／评级＝定档不做**（ds 只喂 `债券代码`/`债券简称`＝`akshare_provider.py:1213-1215`；要落＝一次 `Product` migration＋`sync.ts` 五处＋闸2 契约加键＋重采＋一次详情页实机眼）；**强赎／下修状态＋「强赎/下修公告」事件源＝不做**（锁定版转债表 20 列里没有这两列、全仓无现成公告源 ⇒ 屏上那句「暂未接入事件区」说的是真话，不是漏标）；股票 PE 历史分位／场内基金 跟踪指数·规模·费率·折溢价／场外基金 经理·风险等级＝维持「给了数据源才谈」。⇒ 出处＝[FIX-LEDGER.md](FIX-LEDGER.md) 待拍板 **#84／#85／#92 三枚同批闭（定档＝不做）**；主人的字＝批准 10-19 收口计划 S3。
  - **11-29 现值更正（只增这一行，上面 10-19 那句“股票 PE 历史分位…维持给了数据源才谈”不回改）**＝**R20 已落地**：`stock` 详情页已按“盈利不变”近似口径显示 PE 分位（三参 `computePePercentile(peTtm, priceNow, history)`，`web/lib/metrics.ts`；实机 600519 显示 51%·近3年·726 根，亏损股 601111 两处皆不出现）。⇒ 股票 PE 历史分位不再属于“给了数据源才谈”；场内基金跟踪指数·规模·费率·折溢价与场外基金经理·风险等级仍维持原口径。
  - **现值更正（10-21 19:5x，主人的字＝「全量改动」＝CR10-3；上面那张表里 `akshare_provider.py:761` 那半句原样留着、不回改）**＝那半句的**真身＝同文件的 `PERIODIC_KEYWORDS`**（定义在其后；行号会漂而符号不会＝本轮起码面注释一律只引符号）。本行不改变「定期报告清单给不了分红节点」这个结论，只换锚；同一枚改动落在 `web/lib/events.ts` 的那条注释上。

#### ✅ M3 当日实时行情条（2026-09-27 挂账 → 同日夜**六个岔口全部定案** → **2026-10-12 第一批立项** → **同日夜三条改判＋第一批拆 1a/1b** → **2026-10-13 09:5x 第一批 1a 已落码＝CR9-92** → **2026-10-14 00:1x 1b 已落码＝CR9-96**；**10-17 第二批已落＝CR9-115 ⇒ 两批均已完成，现值以 [FIX-LEDGER.md](FIX-LEDGER.md)「OPT-3」行为准**）

> **状态声明（2026-11-29 现值更正：本段“⬜ 只剩第二批”已作废，原句保留不改）**：需求与架构口径**已定案**；**1a 已落码（10-13＝CR9-92）＝ds 端点 `GET /quote/realtime` ＋ web 第七区 ＋ 独立观测族**；**1b 已落码（10-14 00:1x＝CR9-96）＝现价 TTL 5s／分时 TTL 60s ＋ 同键单飞**——三样的处置各不同，逐样写清：**TTL** 取了初值并允许 `REALTIME_TTL_S=0` 关掉；**并发 N 刻意不设全局上限**（没测过的上限最坏表现是实时条静默变 degraded＝#46 那一族形状），改成"同键单飞由构造保证 ＋ `cache.inflightMaxSeen` 落峰值读数"；**共识阈值经 10-13 两次读数复核后维持 0.5%**，`consensus.provisional` 仍为 true。**第二批（撤旧档位与回落构件）已于 10-17 落码＝CR9-115**（证据见本节「10-17 21:5x 第二批已落」一行）。首轮前置实测 ①（独立源计数）10-03 已完成，②③ 的完成态与读数现查 [FIX-LEDGER.md](FIX-LEDGER.md)「OPT-3」行（该行是本项状态的唯一来源）。立项评估与全部实测见 [CODE-REVIEW.md](CODE-REVIEW.md)「CR9 追加九」，方案与批次登记见 [FIX-LEDGER.md](FIX-LEDGER.md)「OPT-3」与「待你拍板」第 15 条。

- **需求（用户视角）**：详情页在「现状区」与「主图区」之间增加一块**当日实时行情条**——当日价格曲线＋最新价＋涨跌幅＋"最后更新 HH:MM:SS"，进页面即显示、之后自动刷新。
- **四条行为规则**：① **有当日数据才显示**，否则整块不渲染（不给"点了看到别的数据"留空间）；② 时间档位里**去掉「当日」**；③ 拉不到就**显示最后已知值＋更新时间**，不空白、不假装；④ 页面不可见／非交易时段不请求。
- **已定案的三条参数**（09-27 实测定，不再复议）：实时轮询**不打东财**（东财桶是全进程共享的 12 次/分，N=5s 即占满）；**现价 10s、分时 60s**（分时原生粒度 1 分钟）；**"当日有没有数据"的唯一判据＝分时序列归属日期 == 北京今日**（周日实测上游仍返回上一交易日完整序列，"有没有返回蜡烛"不能当判据）。
- **首轮现价源集（10-12 夜改判，主人的字＝「按你的推荐方案来」＝乙）**：三条已定参数里「不打东财」与 (a) 的「共识取值」在首轮四类上**互相吃掉**——按注册面现查，扣掉东财后 A股／场内基金／hk 的现价**只剩腾讯一家**（`sina_provider.py:99-101` 的 `get_quote`/`get_quotes` 是无条件抛 `ProviderNotSupported("sina quote not needed (tencent covers)")`，新浪历史上只当 K 线备源），只有美股保住两家（yfinance＋腾讯）。⇒ **定档＝乙：给 stock 补一条新浪现价腿**（09-27 探针已实测该端点可达＝追加九 `sina_quote_stock ok=12/12 gap=5s p50=356ms bytes=288`，所以这是"实现一条被证明可达的路"、不是"拆掉一句拒绝就完事"）。**诚实边界**＝fund/hk 的新浪现价**从未实测**，乙 落地后首轮仍是 **2/4 类有共识维**；其余类别按 (e) 已有的形状显式标"仅一家可得、未交叉核对"，不许显示成"已核对"。证据与推理全文见 [CODE-REVIEW.md](CODE-REVIEW.md)「追加五十六」②。
- **实时路径禁止排队（10-12 夜新增，来自 CR9-88 那条 §B 契约）**：桶是**先睡后拒**（`acquire(timeout=20)`），聚合器若复用 `chain_call`/`verify_metric` ⇒ 最坏 20+3≈23s，**"现价 10s 一跳"会先被自家排队打破**（BFF 那 30s 只是刚好盖住不报错）。⇒ 聚合端点必须走**独立 Session＋短超时＋只 `observe` 不 `acquire`**，随本节 M8「实时链与主数据链分源」一起落。相关：格三的 `N×(60/TTL)≤12` 算的是 eastmoney 族，而实时区不走东财、`PROFILES` 里腾讯侧**没有族闸**（`limiter.py:449-471` 现查两族）⇒ N 改由"实时区独立观测族"攒真计数，数值等计数说话（见「追加五十六」③，对应 #51 甲 打住 之后的下一步）。
- **六个岔口全部定案（09-27 夜，主人逐条拍板）**：**(a) 聚合范围＝现价＋分时**（接受"分时只有 60s 粒度、单次响应 11–14KB"的代价）；
**(b) 聚合器＝data-service 链之上的独立只读端点**（判据：熔断/额度/TTL 状态必须单点、一次请求同时给现价与分时、可离线单测；
**红线＝不得注册成链上的一个 provider**）；
**(c) 撤「双源核对」按钮**，比对改由实时区每轮自动做——**但 ds 端点 `/quote/verified` 与 `chain.py` 的 `verify_metric`/`verifyVerdict` 全部保留**（聚合器复用它们），只删 UI 组件与 BFF 路由；
**(d) 加密移出首轮**（现价只有 CoinGecko 一家且 10s 即限流、币安 `451` 地区封锁；
yfinance 的 `BTC-USD` 是**潜在第二源但未实测**，实测通过再决定是否回纳）；
**(e) 美股纳入，但分维**：现价可两源（`yfinance` ＋ 腾讯 us 现价 09-27 实测通），**分时做不到多源**（`yfinance` 与 Yahoo 是同一家，腾讯 us 分时 `day` 空＋`bars=1` 不可用）⇒ 美股分时按 R16 **显式标"仅一家可得、未交叉核对"**，不得显示成"已核对"；
⚠️ **10-13 落 1a 时现查证伪**：连"分时＝Yahoo 单源"这一档**也没有实现**——`data-service/app/providers/openbb_provider.py:178` 对 us 只认 `interval=="1d"`（其余抛 `ProviderNotSupported`），腾讯/新浪的分钟路径对 us 同样拒绝 ⇒ 实时区的 us 只有现价腿，分时**没有腿可点名**（响应里 `UNWIRED_REASON["us.intraday"]` 明写，那一屏按判据①整块不出现）。
要不要补那条 Yahoo 1m 腿＝**待拍板 #67**（推荐乙，但排在 10-13 A 窗之后：那是一条常驻 10s 一跳的海外链路，值不值这个额度归主人）；
**(f) 「当日」档位与 C6b 回落那四个构件都撤**——经复核**零锁步改动**，且 CR9-42 的 `flatOhlc` 判据与 CR9-13 的"1m 透传不丢 note"**保留**（新区域要用）。
- **10-17 14:5x 定档（主人的字＝「#67走甲」）＝上面定案 (e) 里「美股分时」那一维的现值**：美股在实时区**只有现价腿**，分时腿（Yahoo 1m）经主人判定**不建**＝不为它维护一条常驻 10s 一跳的海外链路；那一屏按判据①对 us 整块不出现，原因由 ds 响应里的 `UNWIRED_REASON["us.intraday"]` 明写（现查 `realtime.py:167` 的 `"intraday": ()`）。所以定案 (e) 那句「分时做不到多源……按 R16 显式标"仅一家可得、未交叉核对"」自此**按现值读成"分时一源也没有、也不标"**＝原句不回改，只增这一行；账上闭环节＝[FIX-LEDGER.md](FIX-LEDGER.md)「待你拍板」第 67 项条目尾。
- **实施顺序（主人定＝分两批；10-12 夜"切"＝第一批再拆 1a／1b）**：**第一批 1a（不欠任何读数、可即时开工）**＝ds 端点骨架与响应 schema（`sources` 全公开）＋七区 UI 区域与空态／最后值渲染＋纯函数判据（分时序列日期==北京今日、空壳门）＋独立观测族挂载与断言；**第一批 1b（必须等前置实测 ②③④）**＝TTL 数值、并发 N、共识阈值这三样；两批合起来即"新建实时区与聚合端点（旧「当日」档位暂留，避免"当日看不到"空窗）→ 交易日验收通过"。**第二批**＝撤 `PRESETS` 的 1D 档 ＋ 删 `fallbackToDaily3M`/`fallbackNote`/`fallbackFrom`/chip ＋ 删 `VerifyQuoteButton` 与 `/api/quote/verify`。**两批之间新区域必须已能出真数据**，否则不得动手撤。⚠️ 由此**OPT-3 行那句「②③ 未跑完之前不写代码」从此只对 1b 成立**——它挡不住 1a，也不再该被拿来挡住 1a。 **10-13 09:5x 状态＝1a 已落码（CR9-92）**：那四件都在（端点＋响应 schema／第七区与空态·最后值渲染／纯函数判据＝分时归属日==北京今日＋空壳门／独立观测族挂载），其中「观测族挂载**与断言**」落地才看清欠的是两条——ds 侧「把 `acquire` 换成"一调就抛"的桩，整条实时链照样跑完」＋web 侧「BFF 预算 ≥ ds 串行最坏 9s」，现已各有一枚用例守着；1b 那三样（TTL／N／共识阈值）一个数都没动，`consensus.provisional:true` 住在响应里。
- **首轮前置实测（排在批次七实施之前，登记为 [FIX-LEDGER.md](FIX-LEDGER.md) `OPT-3` 的采用前查证项）**：逐类数清**独立上游**有几家（同源不算两源：`yfinance` 即 Yahoo 的封装），并把结果补进 [CONSTRAINTS.md](CONSTRAINTS.md) §C-4 的"美股"与"分时"两行；`_symbol_for` 的 `us` 分支（腾讯美股符号形如 `usAAPL`）与代码格式归一**已于 10-03 落地＝CR9-52**（`tencent_provider.py:88-95` 先判 us／`:396` 注册备源）。
- **牵动的需求侧（已定；10-13 落 1a 时逐件标了落地态）**：页面「六区结构」→ **七区**（本区域插在第 2、3 区之间）＝**已落**（`web/app/product/[type]/[code]/page.tsx` 现状区与主图区之间的 `RealtimeStrip`）；**R13 由"按需人工核对"改写为"实时区每轮自动核对"**（`main.py:126`、`chain.py:61-62` 两处"按需、不放大请求"的注释随第二批更正）＝**仍随第二批**——按钮与实时条并存的那两跳里改写这句话会说谎，所以 1a 只把结论常驻显示（M8 那条"哨兵常驻"），不动这两处注释；M8 新增「实时链与主数据链分源」一节＝**09-27 已建**（`PLAN.md:299-303`）；R16 新增"上游返回上一交易日数据必须显式标注"＝**数据层已落**（ds 的 `hasTodayData`／`intradayDateIsToday` 三态＋`note` 点名归属日），屏上要不要多说这一句随第二批与撤按钮同批定字（1a 的屏上字面只有 `REALTIME_TEXT` 那六串——第 6 串 `diverged` 是 CR9-93 从组件搬进同一张表的，10-14 现查；归主人）。
- **10-17 16:2x 只读复核＝本节三处字面与码不一致（只增这一行，:173／:174／:175／:179 的原句一律不回改）**：**(1)** 定案 (c) 那句「…全部保留（聚合器复用它们）」＝前半句真、括号那半句假。
端点与函数都在（`data-service/app/main.py:174` 的 `@app.get("/quote/verified")`、`providers/chain.py:45` 的 `def verify_metric`、`chain.py:122` 写 `result["verifyVerdict"]`），**但实时链没复用它们**：`app/realtime.py:12` 明写实时路径不走 `chain_call`/`verify_metric`（＝:174 那条「实时路径禁止排队」的实现形）、全文件零 import，而 `realtime.py:465` 那个 `verifyVerdict` 是实时链**自己算的同名键**、`:306` 复刻的是 `chain.py:96-99` 那条偏差% 算式⇒拿那半句当"实时区已在用主链比对器"会得出错结论；
要不要真复用＝另一枚岔口（等字）。
**(2)** :173 那句「只有美股保住两家（yfinance＋腾讯）」**只对主链成立**（`providers/openbb_provider.py:80` `source = "yfinance"` ＋腾讯备源），对**实时区**不成立（`realtime.py:167` = `"us": {"price": ("tencent",), "intraday": ()}`⇒现价腿只一家，那一屏对 us 不许显示"已交叉核对"）；
语境当时没标，正对着 14:5x 刚闭的 #67 那一形。
**(3)** 三处自引锚点已漂＝:174 那句 `limiter.py:449-471 的 PROFILES 只有两族`→现 `app/utils/limiter.py:473` 且**已是三族**（`eastmoney:474`／`akshare-obs:500`／`realtime-obs:515`）；
:179 那句 `main.py:126`→现 `main.py:183`（:126 现在是 `limitersWindow`）；
:179 那句 `PLAN.md:299-303`→现 M8「实时链与主数据链分源」起于 `:300`。
同两枚锚在 `docs/FIX-LEDGER.md` 的 OPT 表后早已更正过，本轮只补 PLAN 这一侧。
- **10-17 21:5x 第二批已落＝CR9-115（主人的字＝「第二批『改』＋刀 4 走甲」；上面 :166／:168／:177／:179 的原句一律不回改，本行即它们的现值位）**＝`PRESETS` 的 1D 档已撤、`fallbackToDaily3M`／`fallbackNote`／`fallbackFrom`／chip 已删、`VerifyQuoteButton` 与 BFF `/api/quote/verify` 已删（闸2 覆盖面分母 11→10、`PLANNED` 的 p2 档＝`[54,55]` 且 ④ 实跑 55 定档）⇒ **:168 那句「⬜ 只剩第二批零行代码」与 :177 那句「第二批＝撤…删…」自此读成已落**；ds 的 `/quote/verified` 端点与 `chain.verify_metric` 按定案 (c) 前半句**保留**（它从此零调用方）。**三处要说清的欠账**＝① 定案 (c) 里那句「聚合器复用它们」仍是假的（`:180` 已证伪，本轮没改）；② `:179` 那句「R13 改『每轮自动核对』的两处注释随第二批更正」**没随第二批走完**＝刀 4 走甲（那两枚文件都在闸2 构造面里）⇒“屏上按钮撤了、ds 注释还说按需”这一形是本轮的选择，代价写在 FIX-LEDGER「本轮不做／不重开」；③ 连带 `:31` R13 行与 `:457` G3 行里「接入＝详情页『双源核对』按钮 → BFF `GET /api/quote/verify`」的**接入面已撤**（两行按只增不改留着，本行即更正位）。**还欠的那半**＝屏上实机一眼（四条新字面＋「当日」按钮消失＋双源核对按钮消失）＝交易日盘中，最早 10-19。
- **10-19 13:3x 现值更正（只增这一行，上面与下面各句一律不回改）**＝上面「状态声明」那格末句「⬜ **只剩第二批**（撤旧档位与回落构件）零行代码」按现值读成**已落**＝第二批已于 10-17 落码＝CR9-115（更正位＝本节「10-17 21:5x 第二批已落」那一行；状态声明原句留着）。**同轮自纠两枚锚**＝那一行里引用的 `:166／:168／:177／:179` 四枚**行号已漂**（现读作＝画像素材那张表／本节标题／定案 (c)／实施顺序那行）⇒ 新字面一律引**字符串锚**、不写行号（沿 CR9-118 立的纪律，本节 `:187` 那条自纠同形）；末句「还欠的那半＝屏上实机一眼」的现值＝两枚"删除型"验收已用 SSR HTML 结清、四条 verdict 字面已转「**屏上验收归人工**」（更正位＝FIX-LEDGER 的 OPT-3 行末与待拍板 #81 条目下那行）。
- **验收判据（必须交易日做，周日测不出）**：① 盘中打开 A 股详情页，行情条价格在 10s 级更新且曲线每分钟多一个点；② 打开场外基金详情页，该区域**整块不出现**；③ 断网/让上游源失败后，界面显示最后值＋"最后更新"，不出现空白图；④ 同一次浏览期间，`/sync/status` 的东财令牌消耗不因该区域而上升。
  - **现值更正（10-18 19:2x，主人的字＝批准处置方案里 #90 的推荐「甲」＝只改这句的读数面、不动码；上面那 ①②③④ 原样留着、不回改）**＝④ 写的 `/sync/status` **没有任何令牌字段**（`sync_scheduler.py` 的 `status()` 那 14 枚键里 `running/runs/lastRun/lastDate/lastResult/lastResultFromDisk/skippedReason/lastRefresh/lastAttempt/jobs/timezone/…` 都不是）⇒ **这条按字面永远跑不过＝载体选错，不是数据没到**。真读数面＝`/health` 的 `limitersWindow.families.eastmoney`（另两本＝`limiters` 进程内、`limitersDurable` 当日）；10-13 起这条判据实际一直这么读的（同源免费证据＝`realtime-obs.seenTotal` 恒 249 不动）。⇒ 复述 ④ 请引 `/health`＋那三本账。**⚠️ 两件别读成一件**＝10-18 刀 C 落盘的是同步结果 `lastResult`，仍不含令牌。＝**#90 闭（甲）**。**同段自纠（散文行号会漂）**＝FIX-LEDGER `#87` 那句把「已知限制」那条写成 `PLAN:413`，本轮现查＝**`:417`**（10-18 我在 PLAN 追加的行把它顶下去了）⇒ 新字面一律引节名或被引字符串，不引行号（沿 CR9-118 那条纪律）。

### M4 统一金融分析 Agent（需求 4，v2 核心）

- 单一会话入口 `/chat`，流式输出（SSE）；后端经 OpenAI 兼容端点 function calling
- **工具注册表（分层）**：
  - **L1 实时工具**（毫秒级）：`search_products` / `get_quote` / `get_kline` / `get_hotspots` / `get_fund_holdings`
  - **L2 深度工具**（分钟级）：`deep_research(code)` → 提交深度研报异步任务（现行 `custom-multichar`）；`get_research_report(code)` → 读取落库研报
- 对话行为：常规问题走 L1 即时回答；识别"深度分析/研报/全面评估 XX"意图时，先回复"已启动深度研究（约 2~5 分钟）"，任务完成后在同一会话推送研报摘要与完整报告链接
- System prompt：金融分析助手定位，附免责声明，不做确定性买卖指令

> **2026-12-29 工具现值**：基金聊天只注入四个基金工具（`search_funds`／`evaluate_fund`／`get_fund_evaluation`／`get_fund_positions`）＋个人档案工具 `update_investor_profile`，技能加载 `load_skill` 另行按基金技能过滤；上文 L1／L2 九枚与五角色 `deep_research` 仅作历史兼容，不发给基金聊天 LLM，MCP 也不注入。`/api/tools/status` 的 `builtin` 数按当前传入工具集计算（基金聊天为 4），不再是旧“9 枚”口径。

- **P4 补强（2026-09-12 评估定稿）**：
  - **L1 工具 = 已有 API 薄封装**（search/quote/kline/hotspots 在 P1–P3 已存在，工具层只写 schema 描述与调用，不写新数据逻辑）；L1 清单增加 `get_phase_analysis`（复用 P2 阶段划分与事件归因，回答"最近为什么涨"类问题）
  - **意图升档先用关键词规则**（"深度分析/研报/全面评估"），简单可控可单测；详情页按钮为第二触发路径兜底
  - **工具调用过程 UI 透明化**（"正在查询行情…"等可见状态，R5 加载反馈在对话场景的延伸）
  - 会话持久化复用 P0 已建的 `ChatSession`/`ChatMessage` 表，无新增库表

- **结构化摘要卡（2026-12-12 批3 落地，兑现 §4.3.2 输出结构）**：
  - **流式正文不变**：正文结束后在**同一个 SSE 流内**追加一次非流式 `chatJson` 调用，产出摘要卡；不新增端点，客户端不回传正文。
  - **事件契约**：`summary_pending {kinds}` → `summary {ok:true,kind,summary,tookMs} | {ok:false,kind,reason}` → `done`。顺序固定；`done` 之后客户端退出事件循环，发晚即丢。老客户端不认识这两个事件会忽略，零破坏。
  - **落库**：`ChatMessage.summaryJson String?`（一次性迁移 `20261212190000_chat_message_summary_json`），重开会话可重放。只落**成功卡**；失败卡不落库。`sessions PUT` 的 body 白名单**不接受**该字段——卡片只能由服务端生成后写入。
  - **信封按 `kind` 判别式**：`{v:1,kind:"decision",asOf,card}`。加新类别＝`chat-summary-view.ts` 的 `SummaryKind`／`StoredSummary` 加一项 + `chat-summary.ts` 的 `BUILDERS` 加一项；`v` 管字段演进（读取侧见 `v > SUMMARY_VERSION` 即跳过渲染）。未知 kind 解析成 `null`，前端不渲染、不报错。
  - **出卡范围 v1＝只对决策类**（判据复用 `decision-context.ts` 的 `isDecisionRequest`，与 A7 抽取同一处定义）。九分区：结论／用户适配／已知／缺失／证据／备选方案／风险／失效条件／下一步；空分区不渲染。
  - **失败回退**：任何异常（模型空、输出不可解析、`conclusion` 为空）只产生 `summary {ok:false,reason}` 弱提示，**正文照旧完整、`done` 照常发出**；异常被卡片阶段自己的 try/catch 兜住，绝不吃掉 `done`。
  - **预算**：卡片调用超时 `8_000ms`；服务端已耗时 `> 150_000ms` 则跳过不出卡（`150s+8s < 客户端 180s deadline`）。不留这条线，接近上限的长回答会因卡片撞上「本条可能不完整」，而那句话本身就成了假话。
  - **边界**：卡片是派生视图，**不参与 LLM 历史**（`getMessages` 透出但 `/api/chat` 组装 `LlmMessage` 逐字段取值，有字面断言测试钉住）；不加索引；不做卡片内链接／图表／交互。

### M5 深度研究引擎（现行 `custom-multichar`；TradingAgents 为历史选型，支撑 M3/M4）

> **读法**：本节 `vendor_adapter` 与「P5 补强」段是 2026-09-12 的 TradingAgents 原方案；2026-09-13 已改 B 计划并落地 `custom-multichar`，**现值以「P5 落地定稿」段为准**。原方案保留作历史，不删。

- **vendor_adapter**（本模块主要开发量，约 150~250 行）：实现 TradingAgents 的 data-access contract（行情、基本面、新闻、指标四类接口），内部全部回读 data-service 统一行情 API → A股/美股/加密一套代码全覆盖
- 新闻/情绪类接口：A股接东财/新浪新闻源（AkShare），美股接其原生 vendor（Alpha Vantage，无 key 降级 yfinance）
- **异步任务队列**：FastAPI BackgroundTasks + 内存任务注册表（task_id → status/result，单机够用，不上 Celery/Redis）；BFF 提交任务时先建 `ResearchReport(status=running)`，轮询 data-service `/tasks/{id}` 完成后取回结果落库
- **10-18 18:0x 现值更正（只增这一行，上面那句原样不回改）**＝**落库实装是反向回调、不是轮询**：ds 收尾时 `_emit_ingest()` POST web 的 `/api/research/ingest` 落库（`data-service/app/research/tasks.py:117-148`，带 `x-ingest-token`），而 `web/lib/research.ts:156` 只 POST `/research/start`；`grep /tasks/ web/lib web/app web/scripts`＝**零命中** ⇒ 「BFF 轮询 `/tasks/{id}`」这一半从未实现。`GET /tasks/{task_id}`（`app/main.py:433`）＝零调用方查询面，与 `/research/latest`·`/research/status`（`:442`／`:454`，只被**未启用**的 MCP server 读＝`mcp_server.py:178,186`）同形＝R13 型"端点在、调用方没"的既有取舍，保留不删；`main.py` 那句自称「PLAN：BFF 轮询」的 docstring 本轮改成字面描述（净零行）。**这条不是缺陷**，是需求语句写的取回方式与实装不同、而没人回来更正——现值以本行为准。
- **成本管控**：现行 `custom-multichar` 为 **5 次 LLM 调用/篇**、分钟级耗时（原 TradingAgents 方案为十几次）→ code+date 去重，每日每标的限 1 次，前端展示进度
- LLM 配置复用全局 `LLM_*`（TradingAgents 原生支持 DeepSeek/Qwen/GLM 及任意 OpenAI 兼容端点）

- **P5 补强（2026-09-12 评估定稿）**：
  - **spike 先行 + 版本冻结**：正式开发前在隔离环境安装依赖并用原生 vendor 跑通最小 demo；spike 失败则启动 B 计划（自研简化多智能体或单 LLM 深度 prompt），不阻塞 P5 其余部分
  - **vendor_adapter 复用链**：A股新闻接口复用 P2 新闻/公告 provider；技术指标接口纳入 P2 阶段划分输出，研报与详情页归因同源
  - **任务熔断**：在 code+date 去重之外，增加单次任务 LLM 调用次数上限与超时自动标记 failed，防止任务挂死
  - **话语体系一致**：研报输出沿用"可能相关"标注 + 免责声明（R11 第二阶段），并引用/扩展 P2 阶段结果而非另起炉灶

- **P5 落地定稿（2026-09-13，A/B 方案执行后同步）**：
  - **引擎采用 B 计划为主力**（`custom-multichar`：技术/基本面/新闻情绪分析师 → 多空辩论 → 研究经理，5 次 LLM 调用/篇）；TradingAgents spike 安装+导入通过（`.venv-spike` 版本冻结），native 后端留作后续增强
  - **新闻备源定版**：A股个股新闻 = 东财 `stock_news_em`（R15 限速/熔断）→ **巨潮公告 cninfo（官方披露，非东财域名）** → 缺口标注；美股 = yfinance news
  - **基本面维度定版**：同花顺财务摘要 `stock_financial_abstract_ths`（主，非东财）→ 东财 `stock_financial_abstract`（备）；取**最新 4 期**（接口按报告期升序，注意排序）；喂入基本面分析师角色
  - **话语约束强化**：缺口角色 view="无法判断"（禁方向性结论）；分析师输出带 `dataBased` 标志，辩论**仅采信有真实数据支撑的角色**；`/api/kline` 响应新增 `phases` 字段（研报与详情页归因同源的契约）
  - **熔断阈值 env 可覆盖**：`RESEARCH_MAX_LLM_CALLS`（默认 12）/ `RESEARCH_TASK_TIMEOUT_S`（默认 480）——超限/超时自动标记 failed，可测
  - 已知限制：研报的财务数据非实时行情口径（报告期滞后）；美股 yfinance 依赖用户网络环境（沙箱内 Yahoo 限流，降级已验证）

### M6 OpenBB 数据 provider（支撑 M2/M3/M5）

- `data-service/app/providers/openbb_provider.py` 封装为**美股 provider**（后端 yfinance）：已实现 `get_quote` / `get_quotes` / `get_kline` / `get_news`，`register_chain(["us"])` 挂入主备链。**⚠️ 2026-10-12 主人给字＝裁剪（本期不做）**：美股**基本面**与**宏观指标（FRED）**不做——原设计要求这两项，但范围已收缩（当时的市场范围校准；**美股主数据后来已由甲改为乙全量，见关键决策，不回退本次基本面/FRED 裁剪**）、且 FRED 宏观**无任何消费方**（无页面／无工具／无研报引用）⇒ 本条从"登记为缺口"改为**本期不做**，不再挂账；将来若要，重新立项。加密行情由独立的 `crypto_provider.py`（CoinGecko）承担，不经本 provider。
- 字段映射到与 AkShare 相同的内部 schema，上层（搜索/图表/TradingAgents）无感知
- **美股主数据（2026-10-04 定案＝甲，落地为 [FIX-LEDGER.md](FIX-LEDGER.md) `CR9-59`）**：此前 `us` 侧**只有行情链 provider、没有列表 provider** ⇒ 库里 `us` 长期只有 1 行，`/product/us/AAPL` 实测 404、搜索 0 结果（不是"数据旧"，是"从来没有过"）。
甲的形态＝**新浪 `US_CategoryService.getList` 有界前 N 页**（该接口 `num` 被服务端硬截到 20 行/页 ⇒ N 页＝20N 只、单夜 N 次请求，域名是新浪**不占东财桶**）＋ **不进分类浏览的类型集合**（主人这轮明确"先不用开美股 tab"，因此美股没有排序/浏览入口，也就不需要给它配陈旧说明）。
**已知不达成**：长尾美股仍搜不到（那是乙的全量 913 次请求）；
`category`（行业）在样本里有 null ⇒ 板块标签对美股会偏薄，实测构成写进列表 note 后再判。
**仍归主人的判**（本轮不替他定）：混进盘子的 ETF/合伙企业/畸形行按什么口径剔——代码只丢"结构上不可用"的行（无 `symbol`／无 `name`），**不按"算不算股票"筛**。
**⇒ 2026-10-04 03:1x 这一格已结清（主人的字＝「剔除没行业的」）**：口径＝**行业标签（`category`）为空的行不进库**，与"结构不可用"那道闸并列成两道。
实测代价他认了（前排 300 行里 121 行无行业、其中 117 行是 META/JPM/V/XOM/PLTR 这一档普通股 ⇒ 名单会缩到 ≈179 只），而**这条筛法不等于"只留普通股"**：带行业的 ETF 照样进来。
note 必须报"剔了多少行"（R16），且**上游请求数不变**（闸在解析之后、翻页之前）。
⚠️ **10-05 更正一句，别把"甲已落地"读成"美股主数据已进库"**：CR9-59 落地后连续两轮夜跑里那 179 行都被 web 侧的**降级缩水闸**挡在门外（字面 `payload shrunk (179 < 300 的 70%)`，库里 `us` 停在改动前的 300 行）——那道闸防的是"备源覆盖度不足"的静默劣化，它分不出"上游劣化"与"我们有意只取子集"。
修好它＝**CR9-63／#35 甲**：`/products` 载荷新增 `intentionalSubset` 显式声明，闸只在收到声明时放行、未声明时原判据不动。
**这条留下的通用纪律＝全量替换语义的守卫至少要"同一口径连跑两轮"才算验收**，第一次绿不代表第二次绿。
- vendor 可插拔：yfinance 免费档起步，可选配 Alpha Vantage/FMP key 增强

### M7 扩展机制：Skills + MCP（支撑 M4，v2 预留挂点）

统一 Agent 的工具注册表升级为 **Tool Gateway**，三类工具源聚合后统一命名空间（如 `builtin:search_products`、`mcp:tavily:search`、`skill:valuation:run`），对 LLM 透明：

**① Skills（技能系统，自研轻加载器）**

- 目录约定沿用 Anthropic Agent Skills 开放格式：`skills/<name>/SKILL.md`（frontmatter 声明 name/description/触发条件 + 正文指令 + 可选 scripts/resources 子文件）
- 加载器行为：启动时扫描 `skills/` 仅注入元信息（name+description）到 system prompt；对话命中某技能时按需注入该技能正文与其声明的工具——控制上下文成本
- 与 Claude 生态**双向可移植**：在 Claude Code 里调试好的金融技能（如"财报分析""估值建模""热点日报生成"）拷入 `skills/` 即用，反之亦然
- 首批内置技能（**2026-09-13 二轮定稿按稳定性重排**）：`hotspot-daily`（热点日报生成，复用 M1 pipeline）→ `tech-indicators`（技术指标解读）→ `fund-report-analysis`（基金定期报告解读，spike 先行）

**② MCP client（接入第三方 MCP server）**

- **实现方式定稿（2026-09-13）**：改用**自研轻量 MCP client**（`web/lib/mcp.ts`，约 200 行，**不引入 `@modelcontextprotocol/sdk`**）——协议即标准 JSON-RPC 2.0 + 换行分隔帧，与官方实现互通；自研的理由：零新依赖（P6 已因依赖升级踩坑）、可完全掌控降级与超时行为、可离线单测。配置文件 `mcp.json` 声明 server 列表（stdio / HTTP(streamable) 两种传输；`sse` 为旧协议，明确拒绝并标注原因）
- 候选第三方 server：Tavily 搜索 MCP（替代/增强 M1 的裸 API 调用）、OpenBB 官方 MCP server、SEC 财报类 MCP（如 Equibles）
- 生命周期：server 连接失败不阻塞主流程，降级为"该源工具不可用"并标注

**③ MCP server（对外暴露自身能力）——⚠️ 定性：已实现但**未启用资产**（2026-09-27 主人拍板贴此标签）**

- **现状（读码实证）**：`data-service/app/mcp_server.py` 代码在、7 项单测在跑（`test_p6_mcp`），但 `docker-compose.yml:88-100` 把它放在 `profiles: [mcp]`（**默认不启动**），而 `web/mcp.json` 白名单里没有它 ⇒ **默认拓扑下没有任何客户端连它**。启用方式：宿主侧 `python -m app.mcp_server --http`，或 `docker compose --profile mcp up`。
- **它不是废弃**：P6 的验收资产（只读约束断言、`list_products` 看门狗 CR7-13、`WEB_API_BASE` 回调）都还在并被门禁跑着；本条只把"未来第三方客户端可直接调用"从**已交付能力**降级为**未启用能力的说明**。
- data-service 用 `fastmcp` 把统一行情 API 暴露为 MCP server
- **暴露范围限定（2026-09-13 二轮定稿）**：只暴露 data-service **自有只读能力**（quote / kline / products / news / research 任务查询）；search 依赖 web 侧 Prisma FTS5，经 MCP 工具**回调 web `/api/search`** 实现——**"data-service 不直连库"铁律不破**
- 价值：未来 Claude Code、其他 agent 或第三方客户端可直接把本项目当"投资数据工具箱"调用，无需另写集成

**M7 二轮补强（2026-09-13 评估定稿，基于 P0–P5 落地事实）**

- **Tool Gateway 轻重构**：现工具注册表为单层平铺（`AGENT_TOOLS = L1+L2`），P6 引入**内部命名空间**（`builtin:` / `skill:` / `mcp:`）做来源管理；**发给 LLM 的工具名保持不变**，验收红线 = `test-p4.mjs` 回归不破（**应跑断言数不在此复述**——按 FIX-LEDGER「验证门槛」口径，权威＝`web/scripts/verify-all.mjs` 的 `PLANNED` 表）
- **Skills 加载器细则**：mtime 热加载免重启；技能正文 token 上限 + 同时激活数上限（防 system prompt 失控）；**技能只允许编排既有 L1/L2 工具，不引入新数据逻辑**（技能 = prompt 指令包 + 工具选择，不是新数据源）
- **首批技能按稳定性重排**：① `hotspot-daily`（读库 digest 生成日报，零新数据逻辑，最稳）→ ② `tech-indicators`（复用 P2 phases 阶段划分）→ ③ `fund-report-analysis` **spike 先行**（基金公告/定期报告数据源未验证，先验证再开发；失败则改做"基金持仓与净值解读"技能）
  - **spike 结论（2026-09-13 已执行）**：✅ **通过**——`fund_announcement_report_em(code)` 返回定期报告披露清单（含季度/半年度/年度报告，按日期**升序**需倒序取最新）、`fund_portfolio_industry_allocation_em(code, year)` 返回行业配置占比；两者均为东财域名（受 R15 限速/熔断约束，暂无备源，冷却期降级为显式缺口）。**按原型开发**，并为技能新增 L1 工具 `get_fund_report`（data-service 端点 `/fund/report`，内存缓存 6h）——技能本身仍只编排工具，不引入新数据逻辑
- **MCP client 务实化**：白名单 `mcp.json`；MVP 只接 **1 个 stdio server**（候选 Tavily MCP，现实形态为 npx stdio）跑通"连接失败 → 降级 → 不阻塞对话"全生命周期；HTTP（streamable）传输保留配置支持但不强制接入

**M7 落地定稿与实现约束（2026-09-13 P6 完成后固化，不得回退）**

- **网关分派**：`web/lib/gateway.ts` 为统一入口；内置工具走 `executeTool`、`mcp_*` 前缀走 MCP 客户端、未知名称返回结构化失败；**内置工具对 LLM 的可见名永不改变**（P4 兼容红线，回归 `test-p4.mjs`；应跑数以 `verify-all.mjs` 的 `PLANNED` 为准）
- **MCP 运行时注册表必须挂 `globalThis`**（`Symbol.for` 键）：Next.js dev HMR 会重建模块作用域，若存模块级变量则每次热重载都会丢失连接并**重复 spawn stdio 子进程（孤儿进程泄漏）**；配套 `process.once("exit")` 统一清理子进程
- **连接过程必须做 in-flight 去重**：运行时持 `connecting` Promise，并发请求共享同一连接过程，避免并发 spawn 多个子进程
- **传输实测覆盖**：stdio（本地 server 真实握手/调用）与 HTTP streamable（127.0.0.1:8765，10 工具可调）均已实测；`sse` 拒绝并给出原因
- **MCP 客户端进程需能直连本机**：客户端所在进程若被代理环境接管（沙箱/系统代理），访问 127.0.0.1 会被代理拦截（观测为 502）→ 需 `NO_PROXY=*`（排障沉淀）
- **技能加载语义**：frontmatter 解析 → 元信息常驻注入、正文命中注入；mtime 热加载免重启；正文 2400 字符上限 / 同时激活 ≤3（env 可覆盖）；未命中不占上下文
- **`/api/tools/status` 为探测式**：如实反映 connected / degraded / disabled 与降级原因；技能只回传元信息，不回传正文；探测结果缓存 30s（防高频轮询反复 spawn）
  - **计数口径与消费方（2026-12-12 补记）**：`namespaces.builtin` 只数 `AGENT_TOOLS`（9 个），**不含** `update_investor_profile`——该工具刻意不进 `AGENT_TOOLS`（P4 兼容红线）而由聊天路由显式追加，执行侧在 `executeAgentTool` 有独立分支；发给 LLM 的实际是 9＋档案工具＋已连接 MCP＋`load_skill`。该端点**没有 UI 面板**，消费方＝端点自身、`web/lib/gateway.test.ts`、`web/scripts/test-p6.mjs`、`web/scripts/eval-skill-router.mjs`
- **O 系列新增公共模块（2026-09-13）**：
  - `web/lib/context-budget.ts`：聊天历史按字符预算裁剪（默认 24K 可配 `CHAT_CONTEXT_BUDGET`），从最早整轮丢弃、不切断 tool_calls 配对
  - `web/lib/lru.ts`：微型 LRU（容量上限 + 访问提升），kline `lastChecked/lastFailed`、events 缓存已换用
  - `web/lib/time.ts`：北京时间工具（`beijingToday()` / `beijingShiftDays()`），替换此前 kline/research/tools/ProductCharts 四处手写 `Date.now()+8*3600_000`
  - `web/lib/quote-enrich.ts`：行情富集公共实现（合并 search.ts / browse.ts 的重复代码）
  - `data-service/app/utils/timeout.py`：外部调用看门狗（守护线程 + join 超时）
  - `data-service/app/utils/num.py`：防御式数值转换（NaN≡缺失，akshare/tencent 共用）
  - `data-service/app/providers/chain.py`：主备源链调用收敛（main.py / mcp_server.py 共用）
- **MCP server 只读**：暴露工具集受"无写/交易类工具"约束（测试断言强制）

**M7 已知优化点（非阻塞，低优先，2026-09-13 体检记录）**

1. **技能触发词为子串匹配**，存在误命中可能（如"日报""季报"出现在无关语境也会激活）；影响面受正文注入上限约束（`SKILL_MAX_BODY_CHARS`）。**结论（2026-09-22 已闭环）**：改为主 LLM 经内置工具 `load_skill` 自主拉取技能正文，子串匹配仅作为 `SKILL_ROUTER=keyword` 回滚档保留。三路线评估理由、验收数据与逐文件明细见 [FIX-LEDGER.md](FIX-LEDGER.md)「OPT-1」与 [history/2026-09-22-opt1-路线C-技能路由改造.md](history/2026-09-22-opt1-路线C-技能路由改造.md)。
2. **状态面板探测超时边界**：探测模式下若某 server 挂起，接口最长阻塞一个 `timeoutMs`（默认 20s）；后续可加探测专用短超时。**2026-09-20 复核：未见修复** → **✅ 已闭环（2026-10-03）**：新增 `MCP_PROBE_TIMEOUT_S`（默认 5s），`mcpStatus({connect:true})` 用 `Promise.race` 只让调用方等到这一档就返回。**边界按"面板限时"而不是"探测判死"实现**：超时**不取消**底层连接、**不改** `state`（仍是 `idle`），只在 `reason` 里写明"探测未在 Ns 内返回（连接仍在后台进行，未据此判降级）"——判成 `degraded` 会吃 `MCP_RETRY_COOLDOWN_MS`（60s）冷却，把一个慢但可用的 server 踢到半分钟无人理。`/api/tools/status` 另出 `namespaces.mcp.probeTimeoutS` 观测位（未探测时为 `null`）。
3. ~~**进程内缓存无上限**：技能缓存、provider 的 `_news_cache` / `_fund_report_cache` 等为无界 Map~~ —— **已闭环（2026-09-19）**：`data-service/app/utils/lru.py` 落地，`akshare_provider` 的 `_news_cache`（`Lru(512)`）/ `_fund_report_cache`（`Lru(256)`）与 `sina_provider._cache` 均已换用

### M8 多源降级与频率控制（横向能力，R15，P2 收尾新增）

- **问题背景（2026-09-12 实测）**：东财为 **IP 级滚动窗口限流**——空闲后单次请求可通过，连续 2+ 请求立即触发惩罚（连正常可用的股票 K 线也一起失败，akshare 官方封装同样失败）；惩罚窗口可达数十分钟。缓存命中的请求不受影响
- **主备源链（自动降级）**：同类数据注册有序 provider 链，按序尝试；任一成功即返回并标注来源；全部失败时显式缺口说明（R10），**用户侧永不空白**
  - **例外（2026-09-26 拍板）**：财经新闻类不走"任一成功即返回"，走 **fusion 多源合并**（R12 第三段）——成功源并集 + 去重 + 择优<br>**⚠️ 10-04 落码状态（主人的字＝执行 `OPT-2`）**：源序反转成**东财 → 财联社 → Tavily**、逐源全部尝试（不再命中即返回）、跨源标题相似度去重后择优（有 url 优先——财联社电报的 `url` 恒空）、`newsSource` 由单值改**数组**（读侧兼容存量裸字符串，无 migration）；**代价要写明（10-04 08:2x 实测② 之后更正这句，原来那句说满了）**：东财新闻从此每次 pipeline 都必**尝试**，但它先过 `eastmoney` 令牌桶——桶在冷却期时 `_EM.acquire` **立刻返回 False**（不等待、不出网、不烧额度），这一家就缺席，缺因进 note/`reasons[]`，而多源到货时 `degraded` 不为真。它与板块成分/快照同抢一个桶 ⇒ "必调之后令牌获取率掉多少"＝`OPT-2` 前置实测 ②：**已跑过一次真 pipeline（08:2x）**，本窗字面 `granted=12 denied=62`（≈16%），但那是**整轮集成门禁的合计**（p1/p2/p5 同窗也在打东财族），与"还没有 fusion"时那枚 `granted=12 denied=134` 的桶态与套间次序都不同 ⇒ **不构成对照**，四条缓解方向（缩短超时／拿不到先跳过／重排调用顺序／微调桶参数）**仍不选**。另记一条实测撞出来的缺口：note 只有"合并后的条数"、没有"合并前逐源条数" ⇒ 相似度阈值（0.5/0.8）的真新闻校准目前**读不出来**（＝`FIX-LEDGER` 待拍板 **#34**，补它是零出网的）。
  - 完整主备源矩阵（含各类别实测结论、港股三行）见 [CONSTRAINTS.md §C-4](CONSTRAINTS.md)
- **港股接入的实测认知与工程约束（2026-09-20 实测，不得回退）**：见 [CONSTRAINTS.md §C-3](CONSTRAINTS.md)
- **转债标的甄别（2026-09-13 重要认知）**：见 [CONSTRAINTS.md §C-1](CONSTRAINTS.md)

- **频率控制（防 ban）**：
  1. **按源族限速**：同一集团多域名（如 *.eastmoney.com）共用一个令牌桶——封禁是 IP 级，按域名分别限速无效
  2. **参数**：最小请求间隔 5s、突发容量 2、稳定速率 每分钟 ≤12 次；超出排队等待，等待超时（默认 20s）直接走备源，不硬等
  3. **熔断冷却**：连续失败 2 次 → 该源进入冷却（起始 180s，指数递增至上限 900s），冷却期内一律走备源
  4. **缓存前置**：KlineDaily 增量缓存 + 内存 TTL（已有）让重复访问零外部请求；R14 快照列避免浏览页全量实时拉取；批量同步（每日低频）沿用自身 0.8s 间隔不受此限速约束
  5. **可观测**：响应携带 `source` 与降级 `note`（如"主源限流，已降级至 tencent"），页面「备注」区展示

- **实时链与主数据链分源（2026-09-27 随 M3「当日实时行情条」定案新增）**：
  - **两条链物理分源，不共享额度**：主数据链（每日同步／快照刷新／板块成分）继续走东财 `PROFILES["eastmoney"]`（12 次/分，全进程共享）；**实时轮询链只打非东财源**（腾讯为主，Yahoo/yfinance、新浪按类补充）。理由：东财桶按 60/N 折算，N=5s 即 12 次/分＝**独占整族**，UI 观感不能拿主数据稳定性去换。
  - **聚合器位置＝ds 链之上的独立只读端点**，进程内点名 provider、自带每源独立短超时（建议 3s）、到点先用已回来的。**红线：不得注册成链上的一个 provider**——那会造成"源里有源"，`chain.py` 的 `provider.source == primary_source` 去重判据失效、`chain_call` 再降级一次。
  - **同源不得充当彼此的第二源**：`yfinance` 就是 Yahoo Finance 的封装，二者比对必然"一致"。任何"独立源数"的判定要先归并到**上游公司**层面（实测计数见 [CONSTRAINTS.md §C-4](CONSTRAINTS.md)）。
  - **一致性哨兵常驻**：**原**「双源核对」按钮的人工比对改由该链每轮自动做，结论常驻显示（按钮与 BFF `/api/quote/verify` 已于 10-17 CR9-115 撤除，不再是当前入口；DS `/quote/verified` 保留但零调用方）；**过不了可信度门的源（格式对、值是空壳，如转债 `今开0.000/成交量0`）不参与取值，但仍出现在 `sources` 里**（R16：不藏）。
  - **跨源拼字段禁止**：现价取 A、量取 B、分时取 C 一律不做——同源内口径都要显式对齐（腾讯分时量额是**累计**、东财是**每分钟增量**即为一例），跨源拼出来的数"看着对、其实错"。

### M9 对话证据链、个人档案与决策上下文（R22，已实施 A1–A9）

- **问题**：聊天只拿研报评级与摘要，工具结果整体截断，会话不保存期限／风险／成本／仓位约束；模型只能在压缩证据上生成通用表述。
- **证据链**：`get_research_report` 有界返回分析师、多空、风险、缺口与 `asOf`；热点、基金持仓、行情补齐来源、披露期与时点；工具结果按字段优先级压缩为合法 JSON，标 `truncated`。
- **全局个人档案**：`UserProfile` 单行保存经验等级、解释方式、回答长度、术语解释、证据／反证展示、明确提供的期限／风险／回撤与白名单表达偏好；`ProfileChange` 记录每次修改。默认新手，只保存用户明确提供或确认的信息；模型推测只进 `pending`，网页正文不得写入档案。
- **档案注入**：每轮压缩为约 800～1500 字符注入 system prompt；优先级为明确约束 > 经验与解释方式 > 可选偏好；档案损坏回退新手默认值。新模块用 `web/lib/investor-profile.ts`，不得覆盖现有产品画像 `web/lib/profile.ts`。
- **会话决策上下文**：`ChatSession.decisionContext` 保存任务、标的、期限、风险、成本、仓位、约束、缺失项与上次结论；只保存用户明确提供的信息，未知仓位不编造，普通查询不触发。
- **输出契约**：先直接结论，再给关键证据、主要反证／风险、条件式行动与数据缺口；简单查询不套模板；不做确定性买卖指令。
- **编排**：深度研究单触发 owner；`load_skill` 不占数据工具轮次；`intent` 改任务状态；研报完成卡片补一条多／空／风险。
- **落地顺序**：A1–A5（信息链、序列化、编排、契约、通知）→ A6 全局档案 → A7 会话决策上下文 → A8 评估集 → A9 温度 A/B。A6／A7 合并一次迁移。完整方案见 [AI-ENHANCEMENTS.md](AI-ENHANCEMENTS.md)。
- **实施状态（2026-12-11）**：A1–A9 代码与离线测试已完成；`UserProfile`／`ProfileChange`／`ChatSession.decisionContext` 随 `20261211090000_r22_investor_memory` 落地。A8 固定 11 条 bad-case（`quality-cases.test.ts` 13 项测试），真实 LLM 评估只留 `web/scripts/eval-answer-quality.mjs` 手动入口；A9 默认 `hybrid`，不把真实 A/B 放进离线 CI。

### M10 五领域标签资讯订阅与情景（R23，已实施 B1–B7；C 等历史）

- **复用**：现有东财／财联社／Tavily fusion、标题去重、LLM 摘要、热点调度、BFF ingest、SSE 与热点 UI；不另起按订阅运行的采集系统。
- **首批领域**：半导体、黄金、AI、稀有金属、红利，共五个；黄金覆盖黄金股、黄金 ETF／基金及影响判断的金价与宏观资讯，但不承诺全球黄金市场完整覆盖。
- **新增事实层**：`NewsItem`＋`NewsObservation` 保存原始资讯与每次来源观察；`Tag`／`TagAlias`／`NewsItemTag` 提供受控标签、别名与父子层级（`ProductTag` 表已建但**零消费方、零行，2026-12-12 定案不做**，见 AI-ENHANCEMENTS §6.3）；`Subscription`／`SubscriptionTag`、`CollectionRun`、`Digest`、`NewsBriefRun`、`ThemeSnapshot`、`Scenario`、`EvidenceLink` 支撑订阅、运行账本、跨期快照与证据回链。
- **采集**：每窗口共享采集一次，URL／内容哈希确定性去重；跨源沿用冻结的 0.5／0.8 阈值；跨日模糊聚类后置；不为每条事件重拉板块成分。
- **调度与预算**：复用热点 08:30／16:30 窗口，资讯阶段独立状态与预算；首期活跃订阅 ≤10（五领域各一个）、每窗口新增简报 LLM ≤2、每日新增 ≤4；无新事件不调用；每领域 ≤20 条事件、单次批量输入 ≤60 条；留存 90 天。
- **输出**：至少 7 天后做周窗口比较，至少 30 天后给「后续情景与观察点」；每条摘要、情景、行动绑定本次输入集合内的证据 ID；服务端校验，引用不合法整条拒绝；初版不输出精确概率，不输出买卖指令。
- **覆盖**：首期只承诺 A 股／股票与股票型／混合型／指数基金资讯，债券基金不在首期；债券、加密、港股、美股标为实验覆盖或暂不支持。完整方案与验收矩阵见 [AI-ENHANCEMENTS.md](AI-ENHANCEMENTS.md)。
- **实施状态（2026-12-11）**：B1–B7 已落地；迁移 `20261211120000_r23_news_subscription`，`web/lib/news*.ts`、`/api/news/*`、`/news` 页面与 DS 截断前事件投影／回调均已接线。预算、去重、证据校验与 90 天清理有单测；阶段 C 只在有 7／30 天真实历史后做，当前不产出趋势或情景。
- **设计稿差异收口（2026-12-12 批 5，零代码）**：`ProductTag`（表已建、零消费方）、`license`（需真实许可事实，不编）、资讯 FTS（无入口消费）、简报三阶段 prepare（两阶段已是终态）、冲突来源（数据模型无此语义）、SSE `id:`／`Last-Event-ID` 续传（服务端不发 `id:`，重拉整 feed 本身就是正确的最终一致行为）——六项全部**定案不做**，逐项理由与证据登记在 [AI-ENHANCEMENTS §6.3](AI-ENHANCEMENTS.md)。这不是「欠账」，是明确取舍；后续若要翻转须另立任务。
- **2026-12-12 批 2 补的两处验收缺口**：① `CollectionRun` 此前**建了表、零写入点**，需求 ② 的「采集运行落库」实际未兑现——现由 `web/lib/news-ingest.ts` 自写（`taskKey = news-collect:<windowEnd>`，同窗口多轮累加），零迁移、零新端点；② 90 天清理此前**只有一个手动 POST 入口**，R24 的「保留 90 天」文案是假话——现挂 16:30 热点轮收尾（`_emit_retention_stage`，只在 `post-market` 跑），失败只写 `result["retention"].error`。分来源失败由 DS `merge_news` 的结构形 `failures` 送出、Web 上屏成独立段落。方案见 [采集账与来源失败上屏方案](history/2026-12-12-采集账与来源失败上屏方案.md)。
- **标签组合口径（2026-12-12 拍板）**：订阅标签必须至少含一个非 `product_type` 标签——产品类型只是覆盖声明，单靠它不参与标题匹配、永不产出。只勾产品类型的组合在保存入口即被校验层拒绝（错误文案「产品类型只是覆盖声明，请至少再选一个领域或主题事件」），资讯页表单同口径先拦。提交 `5027924`。

### M11 最新资讯区块（R24，**已落地 2026-12-12 批 1**）

> **状态**：2026-12-12 实施并离线门禁全绿（`gate1-200-1212-1933.out`，Vitest 1055/1055）；**同日 20:16 已随五批计划装载**（`r23r24-1212-cand`，迁移 15），`/news` 已渲染「最新资讯」区块。同批补齐 `NewsFeed` 的 `AbortController`（C5 后半／C32）。方案见 [最新资讯区块方案](history/2026-12-12-最新资讯区块方案.md)，装载与验收读数见 [装载后验收尾款与执行清单](history/2026-12-12-装载后验收尾款与执行清单.md) §3 B1。

- **问题**：`NewsItem` 已落库并参与证据回链，但 `/news` 只展示按窗口生成的 `Digest`，用户看不到原始资讯。2026-12-12 曾按「无仓库外消费者」精简 `feed.events`（提交 `27c5c9b`）；原始资讯流作为独立产品决定另立 R24，不回填旧字段。
- **数据**：复用 `NewsItem`／`NewsObservation`／`NewsItemTag`，**不新增表、不加迁移、不改 data-service、不新增调度**。
- **排序键**：`COALESCE(publishedAt, fetchedAt) DESC, id DESC`。`publishedAt` 由 `parsePublishedAt` 写入、可为 `null`；SQLite 的 `DESC` 把 `NULL` 排到末尾，单按 `publishedAt` 排序会让无发布时间的新条目永远翻不到 ⇒ 必须有非空兜底。代价是 `COALESCE` 用不上 `NewsItem_publishedAt_idx`，走全表扫描＋排序；当前量级可接受，涨一个量级需手写表达式索引迁移（Prisma schema 表达不了）。
- **分页**：offset（`page`＋`limit`，`limit` 1..50，缺省 1／20）＋`total`／`hasMore`；非法入参 400，不静默兜底；页码越界返回空列表＋正确 `total`，不回落到第 1 页。
- **视图共用**：把 `news-feed.ts` 的 `eventView` 与 `FeedEvent` 原样搬到 `web/lib/news-items.ts`，供简报证据与资讯流共用；`sources` 的 url 回退链与 tags 映射只允许有一份。
- **刷新**：SSE `news-event`／`news-brief` 只在第 1 页自动重拉（`AbortController`＋序号）；第 N 页只提示「有新资讯，回到最新」；切简报日期不触碰资讯流状态。
- **错误隔离**：简报区与资讯流各自 try/catch、各自 `role="alert"`，任一失败不得让对方消失。
- **文案边界**：标题下固定说明「不随上方日期切换、保留 90 天、只有摘录与原文链接、不含模型摘要」；`publishedAt` 为空写「发布时间未知」，不拿 `fetchedAt` 冒充发布时间；空态写「留存期内还没有资讯」，不写「没有消息」。
- **不做**：按日期回看原始资讯（`NewsItem` 无窗口归属，硬做等于自造语义）、领域筛选（订阅已负责筛选）、无限滚动／游标分页／已读收藏／全文检索／LLM 摘要、回填 `/api/news/feed` 字段。
- **完整方案与测试矩阵**：[最新资讯区块方案](history/2026-12-12-最新资讯区块方案.md)。

## 界面与交互约定（贯穿所有页面，P1 期间新增）

以下为讨论中确认的通用交互要求，适用于后续所有页面（P2 起的图表页、P3 热点页、P4 对话页均须遵守）：

| 约定 | 要求 | 已落地实现 |
|---|---|---|
| **加载反馈** | 任何需要等待的操作必须有可见加载态，不允许出现"空白等待"：列表用骨架屏（skeleton）、路由切换用 `loading.tsx`、行内操作（如打开详情）用 pending 文案（如"打开中…"） | `app/components/Skeleton.tsx`；根 `app/loading.tsx`、`/search`、`/watchlist`、`/product/[type]/[code]` 的 `loading.tsx`；聊天会话列表／历史／删除的 pending 与失败重试 |
| **搜索现场保留** | 从搜索结果进入详情后返回，结果与查询条件必须保留（主流搜索体验）：结果缓存（内存 + sessionStorage，60s 内直接复用、过期后台刷新）+ 最近搜索条件恢复 + 路由缓存复用 | `lib/search-cache.ts`、`next.config.ts` 的 `experimental.staleTimes` |
| **导航高亮** | 顶部一级导航按当前路径前缀高亮。**2026-10-01 主人改判（推翻 09-24 CR8-5 的"保留归属"）**：产品详情页 `/product/**` **没有固定父级**，点亮项＝入口带来的**来路**（`?from=search\|home\|chat`，同一个值也驱动「← 返回」）；**无来路时不点亮任何一级**，不再硬编码成"搜索" | `lib/provenance.ts`（来路白名单的唯一来源）+ `app/components/Nav.tsx`（`aria-current="page"`） |
| **~~面包屑~~**（2026-09-24 起作废，CR8-5） | **不再显示面包屑**。原约定「首页 / 一级功能 / 当前项」要求每个页面有固定父级，但产品详情页没有（一只股票不隶属某个一级功能），实现只能把中间那级**硬编码成"搜索"**，于是从任何入口进来都谎报来路（CR8-5）。二级页面改用下三行表达来路与可达性 | ✅ **已落地（09-30 批次一）**：`app/components/Breadcrumbs.tsx` 已删除；4 处调用点成对改完（`search/page.tsx`、`search/loading.tsx`、`product/[type]/[code]/page.tsx`、同目录 `loading.tsx`——**page 与 loading 必须同批改**，否则导航期间面包屑会闪一下）；`Skeleton.tsx` 里的面包屑占位一并删；集成断言锁步（`test-p1` 两条改负向、`test-p2` 一条改名）。状态见 [FIX-LEDGER.md](FIX-LEDGER.md) |
| **返回入口**（2026-09-24 新增，CR8-6） | 二级及以下页面在标题区提供「← 返回」，语义是**返回来源页**而非"上一级"：用 `router.back()` 以保住搜索词与列表滚动位置（与上「搜索现场保留」同向，是其消费端）；无历史记录时（直接敲 URL / 新标签）按**来路**退到对应的来源一级页，没有来路才回首页——10-01 CR8-9 把退化目标从"恒回首页"改成"回来路页" | ✅ **已落地（09-30 批次一 + 10-01 CR8-9 改版）**：`app/components/PageBack.tsx`（客户端组件——详情页是服务端组件拿不到 `history`，无法条件渲染，故**始终渲染、点击时才判**），挂在产品详情页标题区；按钮文案随来路显示「← 返回搜索 / 返回首页 / 返回智能助手」 |
| **一级导航固定**（2026-09-24 新增，CR8-4） | 顶部导航 `sticky`，长页面滚动时一级入口始终可达；页内锚点跳转必须带 `scroll-margin` 补偿，避免目标标题被固定头部压住 | ✅ **已落地（09-30 批次一）**：`app/layout.tsx` 的 header `sticky top-0 z-40`、`Nav.tsx` 的 `aria-current`、`ResearchPanel.tsx` 的 `scroll-mt-24` 锚点补偿 |
| **来源可追溯**（2026-09-24 新增，CR8-3） | 外部来源链接必须**带标题呈现**（列表内截断显示 + 悬浮显示完整标题），不允许渲染成 N 个无差别的"原文"；该条目无来源链接时整行不渲染（不显示空标签） | ✅ **已落地（10-01 批次二）**：`web/lib/hotspots.ts` 的 `sourceUrls: SourceRef[]`（`{url,title}`）＋ `HotspotFeed.tsx` 带标题渲染（无链接整行不渲染）；断言见 `hotspots-ingest.test.ts` |

## 实施阶段

P0–P7 **全部完成**（基线提交 `b22671f`，2026-09-13）。**各阶段的进度状态与验收分数见 [PROGRESS.md](PROGRESS.md) 状态总览，本文件不重复维护。**

| 阶段 | 内容（对应模块） |
|---|---|
| P0 脚手架 | Next.js + TS + Tailwind + Prisma/SQLite 初始化；FastAPI data-service 骨架 + AkShare provider 打通 |
| P1 产品主数据 + 搜索 | M2：全量同步、FTS5、搜索 API 与页面 |
| P2 详情页 | M3：行情接口 + ECharts 各图表 |
| P3 热点 pipeline | M1：搜索 API + LLM 摘要 + dashboard |
| P4 统一 Agent | M4：function calling + L1 工具 + 流式 UI + 会话持久化（工具注册表按 Tool Gateway 结构实现，为 M7 留接口） |
| P5 Harness 整合 | M5/M6：OpenBB provider → vendor_adapter → 异步研报 → L2 工具接入 + 详情页研报视图 |
| P6 扩展机制 | M7：Skills 加载器 + 首批技能 → MCP client 接入第三方 server → fastmcp 暴露行情 API |
| P7 Docker 化 | 双服务 Dockerfile + docker-compose + `.env.example` |

> **P7 的构建/部署细节与"不得回退"约束**见 [CONSTRAINTS.md §D](CONSTRAINTS.md)；三轮补强的完整评估记录见 [history/2026-09-14-ops-容器化记录.md](history/2026-09-14-ops-容器化记录.md)。

## 配置项（.env）

```
# ---- 基础 ----
DATABASE_URL=file:./dev.db
DATA_SERVICE_URL=http://localhost:8000

# ---- LLM（OpenAI 兼容；DeepSeek/GLM 可按 LLM_MODEL 推断 base_url） ----
LLM_BASE_URL=
LLM_API_KEY=
LLM_MODEL=

# ---- 搜索（P3 热点 pipeline；SEARCH_API_KEY 为 TAVILY_API_KEY 的别名） ----
TAVILY_API_KEY=

# ---- P6 扩展机制 ----
SKILLS_DIR=./skills              # 技能目录（默认 ./skills）
MCP_CONFIG=./mcp.json            # 第三方 MCP server 白名单（可空）
SKILL_ROUTER=hybrid              # keyword／llm／hybrid；R22/A9 起默认 hybrid
SKILL_MAX_BODY_CHARS=2400        # 技能正文注入上限（字符，可覆盖）
SKILL_MAX_ACTIVE=3               # 单轮同时激活技能数上限（可覆盖）
MCP_TIMEOUT_MS=20000             # MCP 握手/调用超时
MCP_PROBE_TIMEOUT_S=5            # 状态面板探测的等待上限（秒）：只限时返回，不判降级（M7 优化点 2）
MCP_RETRY_COOLDOWN_MS=60000      # MCP 连接失败后的重试冷却（防 spawn 风暴）

# ---- 落库回调鉴权（P3 起可选；P7 容器化时强制） ----
INGEST_TOKEN=
# 写端点共享口令仍为可选；设值后同步／刷新只认 x-write-token 或 Bearer。
WRITE_TOKEN=
# 跨站来源白名单（反代／改端口时用；不设＝只允许同源）。
ALLOWED_ORIGINS=

# ---- 聊天与 LLM（O 系列新增） ----
CHAT_CONTEXT_BUDGET=24000       # 聊天历史上下文字符预算（lib/context-budget.ts）
CHAT_TEMPERATURE=0.3            # 主聊天温度；R22/A9 手动 A/B 用，范围 0–1.2
LLM_DEBUG=                      # 设 1 时输出 LLM 请求日志（默认静默）

# ---- 出网（W1 起按源族；**不设全局代理**，当前值为空） ----
HTTP_PROXY=                      # 只由海外源消费（CoinGecko／yfinance／Tavily／HKEX）；容器内写 host.docker.internal
HTTPS_PROXY=                     # 同上，优先于 HTTP_PROXY（`utils/http.py` 的 `_env_proxy()`）。**留空＝海外源按直连尝试**，不虚构地址
NO_PROXY=                        # 仅作补充；国内源与容器间调用由 `direct_proxies()`／`direct_session()` 显式直连，**不依赖本变量写得全**

# ---- data-service 侧 ----
WEB_API_BASE=http://localhost:3000   # MCP search_products 回调 web BFF 的地址
MCP_HTTP_HOST=127.0.0.1              # MCP HTTP 仅绑本机
MCP_HTTP_PORT=8765
RESEARCH_MAX_COLLECT_THREADS=4       # 研报采集并发线程上限（utils/timeout.py 信号量）
RESEARCH_COLLECT_ACQUIRE_TIMEOUT=60  # 采集名额等待上限（秒，research/adapter.py）；信号量被挂起线程占满时超时降级，不永久阻塞
US_LIST_PAGES=950                # 美股页预算上限；按稳定声明建立页义务并验证穷尽，异常短页不早停。完整采集后仍过滤无 category 行，"全量"不表示库行数等于上游声明数
```

> 模板见 `web/.env.example`，部署实际生效项以 `docker-compose.yml` 为准；美股 950 页默认以生产代码为准。正式 Docker 切换还须核对 `WRITE_TOKEN`、`WEB_PORT`、`SCHEDULERS_ENABLED`、`SYNC_CATCHUP`、`BACKUP_HOST_DIR`：分别控制写接口口令、回环 Web 端口、三类调度、同步启动补跑及宿主备份目录；不在文档填写真实值。
>
> **⚠️ 11-08 现值更正（只增这一行；下面「已于 16:3x 落进 `data-service/.env`」那句原样不回改）**＝那一行 **11-07 傍晚随工作树重建一起消失了**：`data-service/.env` 与 `web/.env` 的 CreationTime 都是 `2026-11-07 19:57:12`（仓库根 `.git` 是 `11-06 12:57`），而 11-08 00:57 只补回了 `HTTPS_PROXY` ⇒ 现查 `.env` 只有 5 个生效键、`_us_list_pages()` = **15**、库里 `us` = **179**（15 页档的产物）。**已于 11-08 12:59 写回 `US_LIST_PAGES=50` 并重启 ds**（PID 3792→32232，起 `12:59:37` ＞ `.env` mtime `12:59:12`），零出网复测 = **50**；`us 179→≈495` 与「只取前排 50 页」那句 note 由明早 02:00 那条自然腿给出（不手动买那一轮）。见 [FIX-LEDGER.md](FIX-LEDGER.md) 看板 **CR10-19**。

> **10-18 18:1x 现值更正（只增这一段，上面那句原样不回改）**＝那句「全量清单」此前不成立：同一把尺（模板里 `^\s*#?\s*KEY=` 才算一条，分子分母都由脚本逐根扫代码）量出来 **码里读到 52 枚 env 键、模板补前只有 20 枚有条目**。本轮已把 **25 枚**补成注释态条目（`load_env()` 用 `setdefault`，写出空值＝真的把变量设成空串，比不设更糟，所以一律注释＋默认值抄自代码常数）⇒ 覆盖 20→**45**。余下 7 枚＝测试脚手架（`DS_URL`／`BASE`／`PY`／`SMOKE_TIMEOUT_MS`／`TEST_MCP_KEY`）＋`NODE_ENV`＋`SEARCH_API_KEY`（模板只写了"TAVILY_API_KEY 的别名"那句说明、没有独立条目）。⚠️ 顺带记一把尺自己的错：中途那版判据把"键名在模板里出现过"当覆盖，于是我自己写的那句"这两枚不在本块"注释**把它点名的两枚读成了已覆盖**⇒ 判据换成"必须是 `KEY=` 形状的条目"。另＝上面 `:383` 那行 `US_LIST_PAGES=15` 是**甲**当时的默认，主人 10-18 13:3x 定档 **甲+**（50 页）并已于 16:3x 落进 `data-service/.env`＋16:42:36 重启装载；那行的"盘子/913 页"口径同日作废（真实两道夹＝`US_LIST_PAGE_CEILING=50` 与 `US_LIST_WHOLE_TIMEOUT_S=150.0`，整条名单＝**一枚** `_ak_request`）。逐数见 [FIX-LEDGER.md](FIX-LEDGER.md) 门槛区「10-18 16:3x–16:5x」与「10-18 17:5x–18:3x」两行。

## 验证方式

- P1：搜索"贵州茅台"/"600519"/"新能源"均返回合理列表；打分排序（含点击率加权）有单测
- P2：股票/基金/虚拟币各验一个标的，**自定义起止日期**与多标的对比下图表数据正确，页面标注来源与时间；日 K 二次访问命中 `KlineDaily` 缓存（日志可证）；阶段划分的时长/幅度可用 K 线数据复算，大波动日事件标注命中已知事件（如分红除权日），归因文案全部含"可能相关"标注；加密标的降级为仅阶段划分且有缺口说明
- P3：手动触发热点任务，digest 落库且相关产品来自**板块成分映射**而非模糊匹配；SSE 实时推送到达前端；无搜索 key 时降级并标注 `inconclusive`
- P4：问"最近光伏板块有什么热点，相关基金有哪些"，L1 工具链完整、回答含真实行情
- P5：① 聊天中说"深度分析 600519"，验证意图升档 → 异步任务 → 研报落库 → 会话内推送；② 详情页按钮对 AAPL 触发同一链路；③ 确认 TradingAgents 全程只走 vendor_adapter（可断外网数据源验证 A股链路）；④ 无 Alpha Vantage key 时自动降级且响应标注来源
  - **现值更正（10-30，只增这一行；上面 ③ 原句不回改）**＝P5 的实装主力是 **B 计划 `custom-multichar`**（见本文件 M5 段），**native TradingAgents 只跑到 spike 验证、未接入主链路** ⇒ ③ 那句按字面读不到预期行为；它不是欠项，native 版留作后续增强（要重开需新的需求字）。
- P6：① `skills/` 放入一个示例技能，对话命中后确认正文按需注入且未命中时不占上下文；② 接入一个第三方 MCP server（如 Tavily），其工具出现在 Tool Gateway 且可被 Agent 调用，server 挂掉时降级不阻塞对话；③ 用 MCP inspector 连接本项目的 fastmcp server，验证 quote/kline 工具可调
- P7：`docker compose up` 一键起，数据卷持久化验证

**P3–P5 验证增补（2026-09-12）**：

- P3 增补：海外源不可达时自动切换国内新闻源且界面有显式降级标注（R12）；服务重启后缺失 digest 自动补跑
  - **⚠️ 2026-09-24 CR8-1 修订本条口径**：新闻源改为**国内为主**、Tavily 降为回退；降级标注**按分类在页头显示一次**，板块名映射未命中不再对用户显示。原"海外源优先 + 逐卡显式标注"的验收表述作废（见 R12 与「CR8 界面语义批次决策记录」）
- P4 增补："最近为什么涨"类问题命中 `get_phase_analysis` 工具；工具调用过程有可见状态
- P5 增补：任务熔断生效（LLM 调用超限/超时自动标记 failed）；spike 验证记录归档
- P6 增补：技能正文 token 上限与同时激活数上限生效（可测）；技能热加载免重启；`/api/tools/status` 可见 MCP 连接/降级状态；stdio server 不参与容器化部署（HTTP 优先）
- **P6 二轮增补（2026-09-13）**：Tool Gateway 重构后 `test-p4` 回归不破（LLM 侧工具名不变；应跑数以 `verify-all.mjs` 的 `PLANNED` 为准，不在此复述）；技能只编排既有工具、不引入新数据逻辑（代码评审项）；fund-report-analysis 的 spike 结论（数据源可用性）归档后再开发；MCP client 对所接 server 断开时的降级行为有断言
- **P6 三轮增补（2026-09-13 体检）**：MCP **HTTP(streamable) 传输实测**（tools/list 10 工具 + 工具可调）；**并发连接去重**有单测（并发触发生成单一连接）；MCP server 工具集**只读约束**由断言强制；`/api/tools/status` 探测式状态（connected/degraded/disabled + 原因）可测；技能正文不经接口泄漏
- P7 增补：P2 后骨架验证通过（双镜像 build + 卷持久化 + 容器互通）；容器内 TZ 为北京时间（调度时刻正确）；冒烟脚本全绿；ingest 无共享密钥请求被拒
- **P7 二轮增补（2026-09-13）**：requirements.txt 全量锁版本且镜像内不含 tradingagents/OpenBB SDK；备份脚本导出 dev.db 后可恢复到新卷验证；compose 缺 `INGEST_TOKEN` 时服务拒绝启动
- **P7 三轮增补（2026-09-13 体检）**：① 容器内 `WEB_BASE_URL=http://web:3000` 接线验证（hotspot/research ingest 回调与 MCP search 回调在容器网络下可用）；② `/api/health` 重建且 web `service_healthy` 生效（data-service 等 web 就绪）；③ mcp profile 可选启动时宿主机 `127.0.0.1:8765` 可达、默认不启动时不占端口；④ `.dockerignore` 红线核查（镜像内无 `.env`/`dev.db`/`node_modules`）；⑤ 备份脚本产出可恢复到全新卷并冒烟通过

## 风险与备注

- **AkShare/OpenBB 免费接口稳定性**：provider 层隔离 + 异常降级 + `source` 标注；**provider 输出加 schema 契约测试**（快照校验字段），上游接口变字段时 CI 即时暴露；关键行情指标按 R13 做双源交叉验证，差异超阈值显式标注
- **债券数据受限**：信用债个券的公开免费数据源稀缺，MVP 仅承诺可转债 + 国债收益率曲线，后续视数据源情况扩展
- **深度研报成本与延迟**：现行 `custom-multichar` 为分钟级 + 5 次 LLM 调用/篇（原 TradingAgents 为十几次）→ 研报落库去重 + 每日限额 + 异步推送，不阻塞对话
- **A股深度分析数据质量**：依赖研报数据适配层回读的统一数据层（原 vendor_adapter），新闻/基本面覆盖度弱于美股，研报中需标注数据缺口
- **第三方 MCP server 不可信**：其工具描述与返回内容按不可信数据处理，不参与权限扩大；敏感操作（如下单类工具）默认不接入，仅接只读数据类 server
- **Skills 上下文膨胀**：仅注入元信息、命中时才加载正文的机制必须先行，防止技能增多后 system prompt 失控
- **行情实时性**：免费源延迟约 15 分钟级，页面标注数据时间
- **海外 API 可达性（Tavily/OpenBB/CoinGecko）**：~~已实测 CoinGecko 在当前网络不可达~~ → **09-27 更正（CR9-41）：可达，但必须给 data-service 显式 `HTTPS_PROXY`**——`main.py:12` 的 `NO_PROXY=*`（为保护国内源直连）会连带屏蔽 Windows 注册表系统代理，而 CoinGecko 只能走该代理；配好即 `/products?type=crypto` 250 只、BTC 真价。根因**不是"外网不通"**，同类海外源按同一法子和同一判据逐家实测（09-27 另两家：币安 `451` 地区封锁、CoinGecko 10s 间隔即 `429` ⇒ "可达"≠"可高频"）。对策见 R12（本地代理优先 + 自动降级国内源并显式提示）
  - **2026-11-27 现值更正（W1，只增这一条；上一格原句不回改）**＝"必须配 `HTTPS_PROXY` 才可达"不再是普遍事实：现行实现按**源族**分别出网（`data-service/app/utils/http.py`）——海外源读 `HTTPS_PROXY`／`HTTP_PROXY`，**未配时按直连尝试**（当前仓库代理值即为空，CoinGecko／yfinance／Tavily／HKEX 直连可间歇成功、也可能 `SSLEOFError`），国内源与容器间调用一律显式直连。上一格那两句仍成立的部分只有"根因不是外网不通"与"可达≠可高频"。
- **LLM function calling 兼容性**：目标暂定 DeepSeek + GLM（均支持原生 FC）；P4 启动时做双家 FC spike 验证，工具抽象预留"原生 FC / prompt 工具模式"双模式兜底
- **深度研报引擎不确定性（原 TradingAgents 集成）**：依赖重、data-access contract 可能随版本变、分钟级高成本——已按 B 计划落地 `custom-multichar`；native 后端若重开，仍需 spike 先行 + 版本冻结（见 M5），为全项目技术风险最高点
- **东财反爬限流被放大**：P3 板块成分批量调用与 P5 vendor_adapter 回读会放大请求量，P2 的 `KlineDaily` 缓存是前置依赖，必须先行做扎实；**已落地对策（R15/M8）**：按源族限速（东财 IP 级封禁 → 多域名共享令牌桶）+ 连续失败熔断冷却 + 主备源自动降级
- **第三方 MCP server 供应链**：配置白名单制（`mcp.json` 以外一律不连）、不自动安装、仅接只读数据类 server
- **Docker 镜像体积失控**：openbb 依赖树大，若实测 >3GB 拆"核心镜像 + 分析镜像"双 tag；Docker Compose 为最终日常运行形态，Windows 原生仅保留开发用途。**历史瘦身已闭环**：1.62GB → 1.25GB（见 CONSTRAINTS §D）
- **Python 依赖兼容性（2026-09-13 P6 实测教训）**：`fastmcp 4.x` 与 `fastapi<0.126` 要求的 `starlette<0.51` **硬冲突**，装上后 data-service 直接无法启动。完整定版与理由见 [CONSTRAINTS.md §C-2](CONSTRAINTS.md)
- **合规**：所有 Agent 输出与研报附"仅供参考，不构成投资建议"；TradingAgents 官方声明仅用于研究目的

## 决策记录

> 讨论中已定稿、且不属于需求条目的决策集中在此。逐轮代码审查的发现与修复状态不在这里（见 [CODE-REVIEW.md](CODE-REVIEW.md) / [FIX-LEDGER.md](FIX-LEDGER.md)）。

### CR8 界面语义批次决策记录（2026-09-24，主人本地实跑点击驱动）

> 主人实操首页热点卡片流提出 6 项观感问题，逐条回代码取证后判定：**除 CR8-7 外，六项都不是"功能没实现"，而是"实现了但界面对它的表达是错的"**。
> 发现原文、行号锚点与实测证据只在 [CODE-REVIEW.md · CR8](CODE-REVIEW.md)，本表只记结论与理由；实施状态只在 [FIX-LEDGER.md](FIX-LEDGER.md) 看板维护。

| 编号 | 决策 | 理由（一句话） |
|---|---|---|
| **CR8-1** | 新闻源序**反转为国内为主**（可多源、按数据丰富度排序回退）；`degraded` 拆为分类 `reasons[]`，② LLM 退化只在页头显示一次小字，③ 板块名映射未命中**不再显示** | 本机 Tavily 时通时不通，降级是常态而非异常；旧口径把三件事 OR 成一个布尔并逐卡复制，噪声淹没真信号 |
| **CR8-2** | 「深度解读」**改名「去分析 <股票名>」**，不做真解读 | 它本来就只是个链接，不触发分析也不带热点上下文；改名即诚实，真做需另立需求（接口加上下文参数 + 研报缓存键） |
| **CR8-3** | 「原文」改为**独立成行的「相关文章」**，带截断标题 + 悬浮全文 | 标题在 `pipeline.py:553` 被丢弃，前端无从渲染；同时要求国内主源必须选**有链接**的东财快讯而非财联社电报 |
| **CR8-4** | 顶部导航改为 `sticky` 固定 | 长卡片流下滚到底就失去一级入口；配套必须给 `#research` 锚点加 `scroll-mt` |
| **CR8-5** | **撤销面包屑约定**（搜索页 + 详情页都删，`Breadcrumbs.tsx` 随之删除）；Nav 的 `/product`→「搜索」高亮**当时**按主人要求保留（⚠️ 这条"保留"已被 10-01 的 **CR8-9** 推翻，见下表新行） | 详情页没有固定父级，面包屑只能硬编码"搜索"，构成谎报；主人当时明确要保留高亮以维持一级区分 |
| **CR8-6** | 详情页加「← 返回」，用 `router.back()`，无历史时退化为「首页」链接 | 删面包屑后它是唯一回指入口；`back()` 才能保住搜索词，对齐「搜索现场保留」 |
| **CR8-7** | ✅ **已拍板（2026-09-26）：做**，以 `OPT-2` 立项并**并入 CR8 批次二**与 CR8-1/3 同批实施（⚠️ **2026-10-01 校正**：批次二实际只落了 CR8-1/CR8-3，~~**OPT-2 未随批**——前置实测 ②（令牌获取率）至今未跑~~ ⇒ **10-12 改白：OPT-2 已于 10-05 落地＝CR9-62；② 已于 10-04 08:2x 跑过、判「不构成对照」，阈值校准转 #34（亦已落地）**，状态只在 [FIX-LEDGER.md](FIX-LEDGER.md) 看板维护） | 主人明确需求「国内源为主、国外源为辅 + 支持多数据源」——failover 语义满足不了"多源"，fusion 是需求本身；前置实测 ① 已完成（东财「链接」列 200/200 填值，CR8-3 担忧解除），前置实测 ②（令牌获取率）留批次二实施首步；改动面与 CR8-1/3 重叠，拆开必返工 |
| **CR8-9**（2026-10-01 改判） | **推翻 CR8-5 的第二句**：产品详情页不再固定点亮"搜索"，改为**来路驱动**——四个入口各带 `?from=search\|home\|chat` 进 URL，同一个值同时驱动「← 返回」与一级高亮；本会话用 sessionStorage 兜底，两者都没有时**不点亮任何一级** | 主人实点后要求"product 与路由都独立出来：搜索从搜索进、首页从首页进、返回回上一级"。`/product/**` 的四个入口分属三个一级，任何静态前缀归属对至少一部分入口都是谎报（与 CR8-5 删面包屑同因，这次把高亮也一并交出来路）。实施与验收见 [FIX-LEDGER.md](FIX-LEDGER.md) CR8-9 |

**本批不改动项（明确保留）**：蓝色板块标签跳 `/search?q=<板块>` 的设计（板块→成分产品列表）。`Nav.tsx` 的 `/product` 高亮**已从此项移出**——2026-10-01 按 CR8-9 改判为来路驱动（见上表 CR8-9 行）。

### 批次 D 决策记录（2026-09-19，CR6 需求交付缺口处置）

> 第一轮全项目审查（CR6，见 `CODE-REVIEW.md`）列出 7 项需求交付缺口 G1–G7，经主人决策如下。

| 编号 | 缺口 | 决策 | 落地/说明 |
|---|---|---|---|
| **G1** | M1 webhook 推送（企业微信/邮件）未实现 | **显式裁剪** | 站内 dashboard + SSE 实时推送已覆盖核心需求；webhook 与"本地单机"定位不匹配。**需求条目已在上文 M1 划除**；未来如需，重新立项 |
| **G2** | 产品主数据无自动同步 | **实现**（已闭环） | `data-service/app/sync_scheduler.py` + `/sync/status`、`/sync/run`；默认每日 02:00（北京时间），含启动补跑 |
| **G3** | R13 双源交叉验证未落地 | **✅ 已落地；2026-10-17 调整消费入口** | DS 保留 `providers/chain.py#verify_metric` + `/quote/verified`（按需，不叠加普通 /quote）；详情页「双源核对」按钮与 BFF `GET /api/quote/verify` 已随 CR9-115 撤除，不再是当前入口。现行需求与自然观察见 R13 和 [FIX-LEDGER.md](FIX-LEDGER.md) |
| **G4** | M2 FTS 无结果时 LLM 兜底召回未实现 | **实现** | `lib/search.ts#llmFallback` + `lib/llm.ts#chatJson`；LLM 未配置/失败时静默降级 |
| **G5** | Watchlist 只读不通写 | **实现** | `/api/watchlist`（GET/POST/DELETE）+ `app/components/WatchButton.tsx`（详情页）。**2026-11-01 补上另一半**＝清单页缺失（"能存不能看"），见 R18 |
| **G6** | `hk` 类型无 provider | **取数侧实现 + 补备源**；**消费侧已闭环（2026-11-29 现值更正）** | ① `data-service/app/providers/hk_provider.py`（东财直连 + **多 host 降级**，非 akshare 封装）；② **腾讯港股备源**（扩展 `tencent_provider`：`_hk_symbol`/`_symbol_for` + `register_chain(["hk"], …, position=1)`）；③ web 侧 `SYNC_TYPES`、搜索 Tab、行情富集、快照白名单纳入 hk。**原句「消费侧仍有断链（CR7-4）」已不成立**：hk 列表、详情与实时价格此后均已交付并有证据，覆盖率边界见 [FIX-LEDGER.md](FIX-LEDGER.md)「hk 覆盖面」与 CR10-42 行 |
| **G7** | 写接口无鉴权 | **部分实现** ⚠️ | B4 已加 Origin/Referer 校验（拦浏览器跨站简单表单）；**完整身份鉴权留待上云前**补齐 |

**G6 追加记录（2026-09-20）**：排查确认 akshare `stock_hk_spot_em` **硬编码的 `72.push2` 节点不可达**（同族 `push2delay` / `7.push2` 返回 200 真实数据）——根因非"港股被封"。据此重写 `hk_provider` 为直连 + 多 host 降级并补腾讯备源，hk 形成「东财多 host 主源 + 腾讯备源」双层防线。详细约束见 [CONSTRAINTS.md §C-3](CONSTRAINTS.md)。

### 后续增强实施登记（2026-12-11，R22／R23 已实施）

| 项 | 结论 |
|---|---|
| R22 对话 | 先修信息链，再调表达：研报证据有界返回、工具结果结构化压缩、决策型回答契约、全局个人档案、会话级决策上下文、深度研究单触发。单独提高 temperature 不能补回已丢失证据。 |
| R23 资讯 | 复用现有采集、fusion、去重、摘要、调度与回调；新增原始资讯／来源观察、受控标签、订阅、运行账本、跨期快照与证据回链。首批五个领域＝半导体、黄金、AI、稀有金属、红利；不把 `HotspotDigest` 扩成订阅系统。 |
| 已确认 | 五领域、A 股／股票与权益类基金范围、受控标签＋别名＋父子层级、全局档案＋默认新手、预算与 90 天留存、7／30 天趋势门槛。 |
| 已落地 | R22 A1–A9、R23 B1–B7；资讯界面新建 `/news`，个人档案 `/settings/profile`；离线门禁 `gate1-173-1211-1647.out` 全绿。 |
| 剩余待定 | 是否调整五角色研报引擎（默认保留，只改聊天证据与通知）；R23 阶段 C 的启动时间。 |
| 共同边界 | 不输出确定性买卖指令、未经校准的概率或自动交易；不改变个人单机与 Tailscale 访问模式；不制造自然事件、不为验收重复购买上游／LLM。 |
| 阶段 | A 对话证据链与档案 ✅ → B 五领域资讯订阅最小闭环 ✅ → C 跨期趋势与情景（等 7／30 天真实历史）。 |
| 依据 | 代码与 skill 复用评估、现状证据、数据模型、验收样例与成本边界见 [AI-ENHANCEMENTS.md](AI-ENHANCEMENTS.md)。 |

### 个人基金投资收口（2026-12-29，已批准）

- **定位**：本机个人基金研究／决策辅助，不是面向他人的自动投顾，不自动交易。用户只投基金，界面与对话从全资产收口到场外基金；股票、美股、港股、债券产品与旧研报页面只为历史兼容保留在代码中，不再作为一级入口或聊天工具暴露。
- **首期评估范围**：场外开放式股票型、混合型、指数型（含 ETF 联接）、债券型。货币基金只展示事实、不评价；QDII、FOF、REITs、场内 ETF、LOF 与无法可靠判型的基金返回真实净值事实，但标记 `supported=false`，不提供同类比较或适配结论。基金代码仅接受 6 位数字，名称搜索只走基金类型。
- **事实层**（`GET /fund/dossier`，data-service 只取数）：基本资料（名称、类型、成立日、规模、经理、公司、托管、基准、跟踪目标、管理/托管/销售服务费率）、复权业绩（按日增长率链式复权，缺失不填 0；1y／3y／成立来总收益、年化、年化波动、最大回撤与修复、观测数、缺口）、同类**收益**百分位、披露（重仓、行业配置、定期报告清单、人事公告清单与可核验列表页）。每腿独立降级并写 `gaps`/`note`/`sources`；1y 窗口自然日不足 365 天或数据不可算时年化返回 `null`。同类百分位仅描述收益位置，不是风险调整评价。
- **评估与适配分离**：Web 依据事实生成 `fund-facts-v1` 快照，`FundEvaluation` 以 `(code, methodologyVersion, inputHash)` 去重，只存归一化事实；评估规则（数据充分性、缺口、过期）与适配规则（期限、风险偏好、可承受回撤、产品限制、成本集中度）分开重算，不写回事实，不合成单一总分。缺失的费率／经理／规模／基准／同类样本显式写入 caveats；10 个自然日内为新鲜，超时或日期异常阻断适配。
- **条件式建议**：缺少投资期限／风险偏好／可接受回撤或未录入持仓时先询问，空持仓表不等于确认零持仓；风险与权益类冲突、短期限与权益类冲突、历史最大回撤超过用户上限为阻断；同类组不足 20 只只提示不比较；人工录入的成本集中度按成本口径标注，不是市值占比。结论只写条件、反面证据与限制，不写确定性买卖指令或收益保证，历史回撤不保证未来。
- **手动持仓与建议留痕**：`FundPosition` 按基金代码唯一记录份额、可选平均成本和确认时间；Web 是唯一写库方。聊天回答引用 `snapshotId`、`asOf` 与 `/funds/<code>?snapshot=<id>`，工具结果经结构化压缩；“仅供研究参考，不构成投资建议”。
- **对话与界面**：内置聊天工具收口为 `search_funds`／`evaluate_fund`／`get_fund_evaluation`／`get_fund_positions`（另含个人档案工具），不再提供股票行情、五角色研报或 `deep_research`；基金技能改为解读评估快照。首页为基金工作台，一级入口为基金工作台／基金库／智能助手／个人档案。复用既有调度、新闻、对话与档案，不新增调度器，不新增除 `FundEvaluation`／`FundPosition` 之外的表。

### 基金收口实现复核与偏差（2026-12-29）

- **收口完成度（历史复核与同日晚间现状）**：收口主链路当时实现并随正式容器装载（迁移 16）；同日晚间完成体验修复并重建正式容器，追加迁移 `20261229220000_fund_snapshot_verified_at`（现值迁移 17）。收口范围是首页、一级导航、聊天注入工具与基金技能。“旧资产能力仍保留在代码中”不等于旧页面已下线：`/search` 标题仍为“智能搜索”、未带类型时默认全资产标签，旧 `/product/**`、`/watchlist`、`/news` 仍可达且部分可操作；这些只是历史兼容路径，不是当前基金主路径。
- **复核发现的缺陷（同日晚间已修复，守护见 C45）**：持仓面板回填改为北京时间日界、提交北京时间零点；评估复用只允许当前方法版本、`status=ok`、6 小时内核验且未过期，重写同 hash 只刷新 `verifiedAt`，不同事实保留历史快照；事实结构改为深度校验；档案读取失败或降级直接阻断适配并明示三字段不可确认；持仓写接口只将输入校验失败回 400，数据库异常回脱敏 500；DS 事实取数改为五独立腿并发加派生同类腿、80 秒总等待预算、预算内结果才可回写缓存，单腿失败／超时仅可用 24 小时内最近成功值并显式记缺口、缓存年龄／时间／来源，超期不用且失败不续期。**原六项缺陷均已修复、验证并装载；回归测试见 [FIX-LEDGER.md](FIX-LEDGER.md) 本轮章节。**
- **测试与验证边界**：本轮补齐 Web 评估服务、API 路由、两个客户端组件、详情页与首页的守护测试，DS 基金脚本由 52 项增至 60 项（详见 FIX-LEDGER 现值，不在设计正文复制读数）。真实联网仍以 110022 为主并沿用早先 110020、510300 抽样；特殊类型、短历史、多种失败路径、80 秒预算最坏墙钟／压力与真实 LLM 对话仍未实测，不写作已完成。真实缺口已在正式容器自然出现并显式展示，但不外推所有上游故障。

### 智能搜索基金专用收口（2026-12-30，已批准）

- **需求边界**：用户只投基金，要求智能搜索里不再出现基金以外的分类与结果（原分类为全部／股票／基金／债券／虚拟币／港股／美股），同时明确不屏蔽首页热点功能。首页热点区、`HotspotFeed`、热点接口／调度／入口保持原状，不删除、不移动，也不新增或迁入基金工作台；`/news` 等旧兼容页不改。
- **入口与接口分层**：`/search` 只保留基金浏览、查询与排序，无分类切换；结果只可进入 `/funds/<code>`。页面调用专用 `GET /api/funds/search`，该接口在服务端固定基金类型、忽略请求 `type`；共享 `GET /api/search`、搜索库与 `browse` 仍支持全部类型，供 MCP、历史脚本和旧页面兼容。不改变 data-service、数据库结构、鉴权或 LLM。
- **兼容与隔离**：旧 `/search?type=stock` 等深链按基金入口处理，地址只保留 `q`／`sort`／`page`；上次搜索只恢复基金口径且忽略旧 type；旧 `all` 或含非基金结果的缓存视为未命中，刷新与写缓存只保存基金。打开结果时提交的搜索日志类型固定 `fund`，不把历史兼容入口的非基金结果泄露到智能搜索页。


### 基金首页与全站界面重构（2026-12-30 晚，已批准）

- **默认首页改为紧凑热点**：用户要求热点作为首页且只需简单摘要；`/` 读取当日最新热点摘要，最多展示 6 条（接口取 30 条供摘要页），只显示标题、摘要与时间并深链到 `/hotspots#hotspot-<id>`。首页不渲染完整 `HotspotFeed`、SSE、相关基金列表或抓取控制；完整热点列表保留在 `/hotspots`，关联基金仍只链接 `/funds/<code>`，`/news` 等历史兼容页保留。
- **自选与手动持仓合并为自选基金**：`/watchlist` 以基金代码合并 `Watchlist(type=fund)` 与 `FundPosition`，列表展示名称、最新核验的净值与涨跌（缺失显示 `--`，不伪造 0）、关注标记和手动持仓摘要；取消关注不删除持仓，删除持仓不取消关注；支持从基金库添加和移除关注。旧非基金自选保留在库中，不在基金入口展示、不迁移、不删除。基金详情页加入基金自选按钮。
- **评估记录独立**：`/evaluations` 读取最近 50 条 `FundEvaluation` 摘要，按基金代码归并、按最近核验时间倒序；每只基金默认显示最新一条的状态、数据截至、生成与核验时间，可展开同基金历史，并深链到 `/funds/<code>?snapshot=<id>`。基金详情深链仍优先展示指定历史快照，不被“最新”替换。
- **导航与模块拆分**：取消基金工作台作为默认首页，原工作台拆为首页热点摘要、完整热点页、自选基金、评估记录、基金库与基金详情入口；Nav 一级入口顺序为 首页／近期热点／自选基金／评估记录／基金库／智能助手／个人档案，基金详情不强亮一级入口；桌面保留基金搜索框，移动端导航单行横向滚动。
- **全站视觉与智能助手**：参考 B 站网页风格统一品牌蓝 `#00aeec`、强调粉 `#fb7299`、白底圆角卡片、浅灰分隔与紧凑信息层级；保留红涨绿跌、状态提示颜色、焦点与语义标签。智能助手保留左右分栏、会话历史、基金示例与流式回复，统一到同一视觉 token。
- **不变边界**：不改数据库结构、迁移、data-service、评估逻辑、LLM、调度、鉴权或旧非基金数据；旧资产页与 `/news` 保留可达；不自动交易。

### 热点时间窗、智能助手自适应与详情页信息架构（2026-12-31，已批准）

- **首页只展示北京时间今天的消息**：`/` 以 `Asia/Shanghai` 当日为窗口，调用 `listDigests({ date: today, limit: 6, order: "message" })`，展示最多 6 条按消息时间倒序的热点（未知时间排后并显式写“消息时间未知”）；标题改为「今日热点」，不再把更早日期混入“近期热点”。
- **热点页改为滚动 7 天窗口**：`/hotspots` 与刷新请求读取 `days=7`，含今天在内的最近 7 个北京时间自然日，按 digest 日期分组；SSE 与刷新按 id 合并入当前窗口并裁剪窗口外记录，同 id 覆盖最新内容，保留历史列表不再跨日整表替换。`GET /api/hotspots` 新增 `days=1–30`，`date` 与 `days` 互斥（同时传入 400），无参数兼容旧行为。
- **消息时间真实可溯**：`HotspotDigest` 新增可空 `publishedAt`（迁移 18 与 `(date, publishedAt)` 索引），旧行保持 NULL、不回填、不推测；data-service 从热点新闻原始时间解析（带时区按其偏移，无时区按北京时间，转 UTC 存储；仅日期／非法／空为 NULL），topic 取匹配新闻的最新有效时间，每个来源携带自身 `publishedAt`。前端来源折叠区显示来源时间 `MM-DD HH:mm`，缺失不伪造；摘要时间仍为生成汇总时间。
- **智能助手自适应**：`/chat` 容器扩至约 1680px 并随视口弹性撑满，桌面双栏、移动上下排列；消息与输入内层保持约 900px 居中阅读宽度。连续工具步骤合并为「查看取数过程（N 步）」默认折叠、失败显式可见；摘要卡保留「决策要点」核心数字，其余进「更多依据」。系统提示增加呈现契约：直接回答、短标题、短段落、仅 3+ 对象比较用表、正文不泄露工具 JSON／内部字段名／大段快照元数据、末尾数据口径保留快照 ID／asOf／证据链接，并保留反证、缺口、不可信网页边界与免责声明。
- **基金详情页重排信息架构**：首屏合并两张结论卡（资料是否够用／与我的条件是否匹配）与当前区间四个关键指标（区间收益／年化收益／最大回撤／年化波动）及一行风险摘要；六项页内导航（结论／与我的条件／历史表现／持仓与公告／资料与费用／数据与来源，页底保留我的持仓）；披露改为重仓股／行业配置／定期报告／公告四页签并默认首个有数据页签；资料与费用用定义网格，数据质量与来源合并。空态、历史快照、旧方法警示、档案失败隔离、持仓异常、行业混期占比保护、公告白名单全部保留，不改取数、评估与适配计算。
- **验证底线**：DS 时间解析与来源/主题时间单测；Web 热点列表窗口、首页、热点页、API、SSE 合并、工具、ChatUI、基金详情、提示词单测；`tsc --noEmit`、完整 Vitest、DS 离线全套、`docs-scan --selftest` 与标准离线门禁；新增迁移并重建 Web 与 data-service 镜像、健康检查；真实浏览器只读验收 1440×900、1920×1080、390×844，不额外触发真实 LLM 或热点抓取；更新 CONSTRAINTS 追加 C47 更正 C13/C46 冲突口径及 PLAN／FIX-LEDGER／README／PROGRESS；不新增依赖、数据源、评分或图表库，不改评估算法、调度、鉴权或交易。

### 其他已定稿决策

- **O 系列优化 12 项**（2026-09-13 批准并全部执行完成）——明细见 [history/2026-09-13-cr1-全项目审查与O系列明细.md](history/2026-09-13-cr1-全项目审查与O系列明细.md)
- **P5 引擎选型**：B 计划 `custom-multichar` 为主力（见 M5 落地定稿）
- **MCP client 自研**（不引入官方 SDK）：理由见 M7 ②
- **美股甲+→乙全量**（2026-11-12 主人拍板，四项全做之一）：接受夜间预算踩线先盯；执行＝代码默认 950 页上限＋早停按实盘（首跑实测盘子 18,377⇒919 页）、整条预算链八枚同改（ds 看门狗 1500s＜web us 预算 1800s＜传输层 2700s；web sync maxDuration 2400＜ds SCHEDULED 2500）；行业闸（#32 的 (2)）不变 ⇒ 库行数≈3300+ 而非 18000+。**2026-11-21 CR10-40 起「末不满页早停」作废，950 仅为页预算上限，完整性按 M2 的声明页、去重、映射和穷尽空页证明。** **2026-11-28 补：这条「ds 看门狗 1500s」已不是整条美股腿的成败判据——1500s 现为单轮突发采集上限（`us_list_job.py::_burst_timeout_s()`），到期进 `waiting` 并跨轮续采；现行不变量只剩「传输层上限 > 最大单次 ds 预算」与「web 2400 < ds 2500」，见 [CONSTRAINTS.md](CONSTRAINTS.md) C35 之二。** 读数与出网账见 [history/2026-11-12-cr10-20-r20-美股乙轮明细.md](history/2026-11-12-cr10-20-r20-美股乙轮明细.md)
- **PE 分位接受近似口径并如实标注**（2026-11-12 主人拍板）：真 PE 历史分位需历史 peTtm 序列（库里没有、采集成本高得多）；近似＝盈利不变假设下按价格分位折算，屏上标签带「近似」＋整行口径说明 ⇒ R20
- **三枚写入口来源守卫补齐**（2026-11-12 主人拍板，CR10-20）：watchlist DELETE／chat/sessions PUT／chat/sessions/[id] DELETE 补 `checkRequestOrigin`，推翻 CR10-12 账上「外站驱动不到、刻意没挂」那半句（旧拍板原文不回改）；仍不挂 write token（浏览器持不住密钥）；覆盖面尺升级到全部写方法（13 枚 handler＝11 守卫＋2 在册 ingest）
