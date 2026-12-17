# 性能与冗余优化方案（2026-12-16）

> **来源**：基于一次只读代码审查（基线 `dev @ b46e9ad`，工作区干净）整理的性能与冗余清理方案。
> **状态**：部分实施。P1-1（含 P3-3）、P1-3、P3-2、P2-2、P1-2、P2-1、P2-3、P2-4、P3-1 已于 2026-12-17 实施并离线验证，同日随 `opt-1217-cand` 装载正式容器，详见 §3.1／§3.3／§3.9／§3.5／§3.2／§3.4／§3.6／§3.7／§3.8 与 [FIX-LEDGER.md](FIX-LEDGER.md)；P3-4 保持暂不立项，先取得只读工具分类与真实调用分布证据，均不构成已修结论。
> **边界**：本文件只放优化候选项、最小安全修法、必须保留的语义与验证方式；不替代 [FIX-LEDGER.md](FIX-LEDGER.md) 的逐项状态账本，也不替代 [PLAN.md](PLAN.md) 的需求口径。
> **行号口径**：下列行号均为 `b46e9ad` 时现查；开始实施前请重新核对当前代码行号与测试接线。
> **约束**：实施时必须遵守 [CONSTRAINTS.md](CONSTRAINTS.md) C1–C43；已避开 [CODE-REVIEW.md](CODE-REVIEW.md) 附录误报清单与 [FIX-LEDGER.md](FIX-LEDGER.md) 已闭环项。

---

## 1. 范围与原则

- 本方案只收录能用静态代码证据确认的重复开销与冗余路径；**未做本地数据库 EXPLAIN、运行耗时或真实外部请求测量**，因此不写具体毫秒数或请求节省百分比。
- 优先级按“真实重复开销 → 可量化收益 → 低回归风险”排序；P1 为固定路径上最确定的冗余，P2 为高价值但需要保留更多语义的收敛，P3 为低频或条件候选。
- 任何修法不得改变现有功能与既有契约：降级、失败负缓存、幂等键、唯一冲突跳过、预算限制、限流/令牌桶、deadline、审计与计数语义都必须保留。
- 每项落地前先写或更新能捕获问题的测试；改动后跑定向测试，再按项目门禁跑离线检查。禁止用真实外部请求、写业务库测试或生产同步来验证本次优化。

---

## 2. 总览与推荐顺序

| 编号 | 优先级 | 位置 | 确定性问题 | 收益方向 | 回归风险 |
|---|---|---|---|---|---|
| **P1-1** | P1 | `web/app/product/[type]/[code]/page.tsx:67-91,122` | stock 详情并行两次取重叠 K 线窗口，随后重复 `detectPhases`；暖缓存 30 分钟内不刷新最新 | 详情页每次加载刷新最新、失败回退缓存；图表与 PE 共享快照并去掉重复阶段计算 | 中，改 fresh 取数层、路由参数与接线测试 |
| **P1-2** | P1 | `web/lib/news-ingest.ts:411-473` | 单批最多 60 条事件逐条串行写库与查询 | 收敛 N+1 往返 | 中，需守恒计数与幂等 |
| **P1-3** | P1 | `web/lib/kline.ts:274-281,389-396` | 暖缓存无写入时同条件 `findMany` 执行两次 | 固定少一次 DB 读 | 低 |
| **P2-1** | P2 | `web/lib/news-brief.ts:402-427,493-515` | 活跃订阅查询串行，evidenceLink 逐条串行创建 | 缩短批处理墙钟时间 | 中，预算与幂等待保护 |
| **P2-2** | P2 | `web/app/api/chat/route.ts:121-122` | 每请求两次扫描技能目录 | 去掉同步目录扫描的一半 | 低 |
| **P2-3** | P2 | `web/lib/news-feed.ts:86-132` | `/news` 独立查询串行 await | 缩短首屏查询瀑布 | 低，需保住降级 |
| **P2-4** | P2 | `data-service/app/hotspot/pipeline.py:1040-1056` | 同一板块跨 topic 重复映射与外呼 | 减少重复外部请求与统计虚高 | 中，需保 deadline 与统计 |
| **P3-1** | P3 | `web/lib/hotspots.ts:196-236,266-306` | 热点条目逐条查询并创建 digest | 批量预取查询 | 低 |
| **P3-2** | P3 | `web/app/news/page.tsx:15-27` | 两段独立取数串行 | 首屏少一段等待 | 低 |
| **P3-3** | P3 | `web/app/product/[type]/[code]/page.tsx:122` | 重复计算 `detectPhases` | 去掉一次 O(n) 计算 | 低 |
| **P3-4** | P3 候选 | `web/app/api/chat/route.ts:287-317` | 多工具调用逐个 await | 仅只读工具可评估 | 高，暂不直接改 |

**执行顺序**（2026-12-17 定）：P1-1（并入 P3-3，已完成）→ P1-3（已完成）→ P3-2（已完成）→ P2-2（已完成）→ P1-2（已完成）→ P2-1（已完成）→ P2-3（已完成）→ P2-4（已完成）→ P3-1（已完成）；每项落地后按 §6 验证并登记状态。P3-4 暂不立项。

---

## 3. 逐项方案

### 3.1 P1-1 详情页 K 线 fresh 取数（2026-12-17 拍板）

**位置**：`web/app/product/[type]/[code]/page.tsx:67-91,122`，`web/lib/kline.ts:420-425`。

**现状证据**：
- `page.tsx:67` 的默认 `normalizeRange(null, null)` 得到 90 天窗口；`:73` 为 stock 生成近 3 年 `peRange`。
- `:75-91` 的 `Promise.allSettled` 中，`:77` 与 `:90` 两次调用 `getKlineRange`，两区间尾部相同且 90 天完全包含于 3 年窗口。
- 每次 `getKlineRange` 都执行至少两次同窗口 DB 读取（`kline.ts:274-281`、`:389-396`），并各自执行一次 `detectPhases`。
- `:122` 又对 `kline.candles` 再调用一次 `detectPhases`，而 `getKlineRange` 已返回 `phases`（`kline.ts:420-425`）。

**影响**：冷缓存时同一请求可并发触发两条重叠的东财 K 线回源/写库（源码注释已承认“冷缓存首访＝2 发东财 K 线”）；暖缓存时仍有 4 次同范围 DB 读取与 3 次阶段计算。此外暖缓存 30 分钟内直接读缓存，盘中/收盘后的最新 bar 最多可能旧 30 分钟；失败后 30 分钟负缓存也会阻止恢复后立即重试。

**拍板结论（2026-12-17）**：

| 决策点 | 结论 |
|---|---|
| 范围 | 只给详情页 fresh：首屏 SSR、1W/1M/3M/6M/1Y、自定义区间与叠加对比。`/api/kline` 默认调用、工具、研究保持原 30 分钟复查与失败窗口；验证无问题后再讨论扩面 |
| 首屏 | 同步刷新 + 等待上限 `FRESH_WAIT_MS = 5_000`；超时立即回退缓存并标注「刷新超时，数据截至 X」，无缓存则明确空态；成功后更新缓存与现有成功复查时间 |
| 失败退避 | 刷新失败/超时进入 `FRESH_BACKOFF_MS = 10_000` 短退避：10 秒内再加载直接用缓存并标注，超过 10 秒立即重试，成功清除；不复用也不污染默认 30 分钟 `lastFailed` |
| 宽失败回退 | 并行。暖缓存 stock 只发 1 发 3 年宽刷新，图表切片与 PE 用同一快照；冷缓存 stock 同时发 3 年宽与 90 天窄（2 发）：宽成功则图表/PE 都用宽快照，宽失败/超时则用已并发在途的窄结果出图、PE 为空；两者都失败才显示空态。非 stock 详情页只有图表腿，冷/暖都只发窄窗口 |

**具体方案**：

1. `web/lib/kline.ts`：保留 `getKlineRange` 默认行为不动；新增 fresh 取数层与两个导出入口 `getFreshKlineRange`、`getFreshKlineSnapshot`。`getFreshKlineSnapshot` 返回图表 `KlineResult` 与 PE 用的宽窗口 `candles`。
2. fresh 尾刷新：`end >= todayIso()` 时每次强制从缓存末日（含同日）回源到 `end`，沿用 `refreshExisting` 的 `ON CONFLICT DO UPDATE`；`end < todayIso()` 的历史自定义区间不强制每次重刷，避免终点落在周末时每次加载空打上游。传入 `fetchDs` 的超时取 `FRESH_WAIT_MS`，到点即取消本次回源，不留下后台任务继续刷新。
3. 宽窄并行与切片：stock 快照先判断图表窗口是否有缓存；暖缓存只发宽刷新，冷缓存并行发宽与窄。图表优先用宽快照切片；宽失败时用窄结果。切片重算 `flatOhlc`/`valueOnly`/`phases`；`cachedDays`/`fetchedDays` 不沿用宽窗口总数（无法准确归属时置 0，不虚报）。
4. 短退避与单飞：fresh 失败/超时写独立短退避表，键按 `type:code` 与腿区分；成功清除。同范围并发 fresh 请求用挂在 `globalThis`（C27）的单飞表合并，settle 即删，不做跨请求结果缓存。所有新增进程内状态挂 `Symbol.for`。
5. 数据保护与缺口：尾部返回的最大日期早于缓存最大日期时视为陈旧响应，不覆盖缓存。fresh 头部缺口仍走原 30 分钟头补窗口、不强制每次刷新；头部缺口空响应按「没有更早交易日」处理，不写失败。
6. `web/app/product/[type]/[code]/page.tsx`：stock 的图表与 PE 改为一次 `getFreshKlineSnapshot`，非 stock 仍一次 fresh 取数；删除页面重复的 `detectPhases`，直接使用结果的 `phases`；PE 在 `peView=null` 时的隐藏口径不变。
7. `web/app/api/kline/route.ts` 与 `ProductCharts.tsx`：前者识别内部 `fresh=1` 并分派 fresh 取数，默认调用仍走 `getKlineRange`；后者主图、切档、自定义与对比请求都带 `fresh=1`。
8. `web/lib/metrics.test.ts`：同步更新第 7 腿源码接线断言到新快照接线，保留 `computePePercentile`、`peView=null` 与口径说明断言。
9. 文档：实施时在 `CONSTRAINTS.md` 记录 fresh 对 C11/C28/C34 的显式例外与对称记账，并更新 `PLAN.md` R20、`BACKLOG-PLAN.md` 中「暖缓存 0 发」的现值表述。

**必须保留**：
- 默认 `getKlineRange` 的全部分支与 C11/C28/C34 既有语义：30 分钟 `RECHECK_MS`、头尾失败窗口、成功/失败对称记账、`INSERT OR IGNORE` 与 `ON CONFLICT DO UPDATE`。
- fresh 失败只写独立短退避，不写默认 30 分钟失败窗口；fresh 成功更新缓存与现有成功复查时间。
- 不新增表、字段、端点；只新增内部查询参数 `fresh=1` 与 `globalThis` 进程内表。
- 降级语义：有缓存绝不空白；宽失败图表仍可用窄结果；PE 数据不足或宽失败时 `peView=null`，不伪造；超时/失败 note 含「超时」等可被 `klineEmptyReason` 识别的字样。
- 不把宽窗口缓存/拉取天数带入 90 天切片；不新增未被要求的 UI 或开关。

**验证方式**：
- fresh 单测：暖缓存二次加载仍触发尾刷新；失败/超时回退缓存并标注截至日期；10 秒内不重复回源、过期立即重试、成功清除退避；头部缺口空响应不判失败。
- 并行与切片：冷缓存宽成功时图表与 PE 同快照；宽失败/超时窄成功仍出图且 PE 为空；全失败显式空态；切片重算 `flatOhlc`/`valueOnly`/`phases` 且计数不泄露宽窗口总数。
- 并发与保护：并发相同 fresh 请求单飞只发 1 次；陈旧快照不覆盖更新缓存；自定义历史终点不强制尾刷新。
- 回归：默认 `getKlineRange` 的 kline 测试全部通过；`metrics.test.ts` 更新后通过；`/api/kline` 不带 `fresh` 行为不变。
- 门禁：`cd web && npx tsc --noEmit && npx vitest run`；收尾跑 `docs-scan.py` 与 `--selftest`。

**扩面条件**：本次只落详情页 fresh。上线后先观察一轮真实请求量、超时回退率、东财限流排队与耗时，确认没有明显增加上游压力后，再讨论是否把 fresh 扩到工具或 `/api/kline` 默认调用。

---

### 3.2 P1-2 `ingestNewsItems` 逐事件串行 N+1 读写

**位置**：`web/lib/news-ingest.ts:411-473`（上限常量 `:22-24`）。

**现状证据**：
- 单批选中事件上限 `MAX_EVENTS_PER_INGEST = 60`，单域上限 `MAX_EVENTS_PER_DOMAIN = 20`。
- `:411-422` 对每个事件、每个来源串行 `newsSource.upsert`，异常捕获后不阻塞资讯落库。
- `:424` 串行 `newsItem.findUnique`；`:428-447` 创建撞唯一键 P2002 时回读；`:453-460` 已存在时逐条 update `lastSeenAt`。
- `:462-464` 每个来源串行 `observe`；`:466-472` 每个 tag slug 串行 `tagLink`。
- 按 60 条上限与每事件 sources/tags 数量推导，单次请求可形成数百次串行 DB 往返（静态推导，非实测）。

**影响**：采集批处理耗时随事件数线性叠加，增大 SQLite 锁竞争窗口，重复 `findUnique` 与逐条写入放大明显。

**最小安全修法**：
1. 一次性按 `urlHash in [...]` 预取已存在事件，建立 `urlHash → row` 映射，替代逐条 `findUnique`。
2. 来源台账先查询已存在来源名，只对缺失来源写入；来源写入失败仍逐条捕获，不阻塞主流程。
3. `observe` 与 `tagLink` 按唯一键去重后批量写入；若 Prisma/SQLite 批量写入不能忽略已有冲突，则保留逐条 `create` 作为 P2002 回退。
4. 并发 ingest 撞唯一键后的回读逻辑、`inserted/skipped/observations/invalid` 计数、`itemIds` 顺序全部保留。

**必须保留**：
- 来源台账失败不阻塞资讯落库（`:419-421`）。
- 并发唯一键冲突回读，不产生重复原文（`:443-447`）。
- 同一原文多来源各自 `observe` 计数；tag 关联唯一冲突跳过。
- `collectionRun` 在 `broadcast` 之前写入（`:477-479`），且账本写入失败不反向破坏已入库结果。
- 不新增表、字段、端点或开关。

**验证方式**：
- 复用并扩展 `web/lib/news-ingest.test.ts`：P2002 观察去重、skipped/invalid 分类、collectionRun 失败降级。
- 增加 mock 调用次数断言，确认批量后写入次数下降且返回计数逐项一致。
- 覆盖同批重复 `urlHash`、同事件多来源、来源台账失败路径。

---

### 3.3 P1-3 `getKlineRange` 暖缓存无写入时重复 `findMany`

**位置**：`web/lib/kline.ts:274-281,389-396`。

**现状证据**：
- 函数开头按 `type/code/date` 查询 `cached`。
- 当整段缓存已命中、头尾均被 30 分钟复查窗口抑制（或尾部仅顺延记录）时，中间没有任何 `upsertCandles` 写入；末尾仍以完全相同的 `where/orderBy` 再查一次 `rows`。
- 即便发生回源但 `fetched === 0`，当前也不判断是否真的写过。

**影响**：暖缓存页面、研报与接口每次 `getKlineRange` 多一次同条件 SQLite 读，属于纯冗余。

**最小安全修法**：
- 在函数内维护 `writeAttempted`（或 `mayHaveWritten`）标记；只有调用过 `upsertCandles` 后才重新 `findMany` 获取 `rows`，否则令 `rows = cached`。
- `cached.length === 0` 且最终无写入的路径也可复用 `cached=[]`；若 `upsertCandles` 抛错或可能部分写入，保守视为“可能已写”并重查。
- 不改变 `fetched/cachedDays/source` 计算与 `phases` 生成。

**必须保留**：
- 整段回源、头部缺口补齐、尾部复查、空响应进入失败窗口等所有分支。
- `lastChecked/lastCheckedTail/lastFailed` 的对称写入与 30 分钟窗口。
- `INSERT OR IGNORE` 进位写作与尾部 `ON CONFLICT DO UPDATE` 的行为。
- 排序仍按日期升序，返回行内容与当前一致。

**验证方式**：
- 新增暖缓存无写入测试：断言 `klineDaily.findMany` 只调用一次。
- 覆盖冷缓存写入、头补成功、尾补成功、空响应、异常五类分支，确认查询结果与当前一致。
- 不修改 C11/C28/C34 已有守护测试口径。

---

### 3.4 P2-1 `runNewsBriefs` 订阅查询与证据链接写入串行

**位置**：`web/lib/news-brief.ts:402-427,493-515`。

**现状证据**：
- `activeSubscriptionsMax = 10`（`web/lib/news-tags.ts:274`）；`subs` 拿到后 `:420-427` 逐个 `await eventsForSub`，各订阅查询互不依赖。
- 每个 digest 创建后，`:507-515` 对 `evidenceIds` 逐条 `await prisma.evidenceLink.create`，单条唯一冲突被跳过。

**影响**：活跃订阅较多时，只读查询在 JS 层完全串行；证据链接数增加时写往返线性增长。LLM 批循环本身不能并行，但查询与证据写入可收敛。

**最小安全修法**：
- `subs` 查询后使用有界并发（如 4）并行执行 `eventsForSub`，按 `subs` 原顺序组装 `withEvents`，保证 `skippedCount`、`eventCount` 与输出顺序不变。
- LLM 批循环保持串行；不改 `callsLeft` 递减、批边界、`NEWS_BUDGET` 预算与 `runBatch` 调用计数。
- `evidenceIds` 先去重后批量 `createMany`；若 SQLite/Prisma 对已有冲突不支持忽略，则保留逐条 `create` 的 P2002 回退，保持已有链接跳过语义。
- `digest.create` 唯一冲突跳过、`skippedCount` 累加、token 全有或全无记账（`:536-542`）不变。

**必须保留**：
- 幂等 taskKey 申领与并发唯一冲突跳过。
- `NEWS_BUDGET` 的 `activeSubscriptionsMax`、`subscriptionsPerBatch`、`eventsPerBatch`、`llmCallsPerWindow`、`llmCallsPerDay` 语义。
- 每日/每窗口预算耗尽时的降级摘录与 `budgetReason`。
- token 记账全有或全无：`tally.unknown` 时不写部分和。
- 每批 LLM 调用与 `generatedCount/skippedCount/eventCount` 保持一致。

**验证方式**：
- `web/lib/news-brief.test.ts` 增加：并发查询后 digest 顺序不变；预算耗尽时批次数与 LLM 调用数不变；digest 唯一冲突仍跳过；重复 evidenceLink 不导致 digest 失败。
- 补 token 记账回归断言。

---

### 3.5 P2-2 `/api/chat` 每请求重复扫描技能目录

**位置**：`web/app/api/chat/route.ts:121-122`，`web/lib/skills.ts:149-173,206`，`web/lib/gateway.ts:80`。

**现状证据**：
- `createSkillLoader()` 默认参数调用 `loadSkills()`（`skills.ts:206`）。
- `buildSystemPrompt()` 内部再次调用 `loadSkills()`（`gateway.ts:80`）。
- `loadSkills()` 每次同步 `fs.readdirSync`，对每个技能目录 `existsSync` 并 `statSync` 判断 mtime。

**影响**：每轮对话请求固定做两次同步目录扫描；技能目录越大，对事件循环的阻塞越明显。

**最小安全修法**：
- `buildSystemPrompt(message, contextPrompt, all = loadSkills())` 增加可选第三参，默认值保持旧调用兼容。
- `route.ts` 改为：`const all = loadSkills(); const loader = createSkillLoader(all); const sys = buildSystemPrompt(message, contextPrompt, all);`。
- 保持每请求一次实时 mtime 检查，不引入跨请求技能缓存或全局单例。

**必须保留**：
- 每请求 loader 隔离与 `loadedNames` 闭包状态（C17/C27 同类隔离口径）。
- dev HMR 下模块重载不导致跨请求状态污染。
- 技能删除后的缓存清理逻辑（`skills.ts:169-171`）。
- `SKILL_ROUTER` 各档位行为与工具定义不变。

**验证方式**：
- mock `loadSkills` 断言单次 chat 请求只调用一次。
- `skills.test.ts`、`gateway.test.ts`、`route.test.ts` 既有默认参数调用通过。
- 增加技能文件变更后下一次请求读到新内容的测试。

---

### 3.6 P2-3 `getNewsFeed` 多个独立查询形成串行瀑布

**位置**：`web/lib/news-feed.ts:86-132`。

**现状证据**：
- `:86` 先 await `listSubscriptions()`；`:90` 决定 `windowEnd`（其内部 `latestWindow` 已并行两个查询）。
- `:91-97` 查 `digests`；`:99-106` 等 digestIds 后查 `evidenceLink`。
- `:115-120` 再查 `runRow`；`:124-132` 再查 `collectionRun`（内部 try/catch 降级 `null`）。
- `runRow` 与 `collectionRun` 只依赖 `windowEnd`，不依赖 `digests/links`；无显式窗口时 `listSubscriptions` 与 `latestWindow` 也互不依赖。

**影响**：每次 `/news` SSR 或接口读取把可并行的独立读串成多段等待，放大首屏长尾延迟。

**最小安全修法**：
- 无显式 `windowEnd` 时并行启动 `listSubscriptions()` 与 `latestWindow()`。
- 确定 `windowEnd` 后并行执行 `digests`、`runRow`、`collectionRun`；`evidenceLink` 等 `digestIds` 返回后执行。
- 显式 `windowEnd` 时立即并行订阅、digests、run、collection（links 仍依赖 digests）。
- `collectionRun` 的 try/catch 封装在并行任务内部并返回 `null`，避免读取失败变成未处理拒绝；`runRow` 失败行为保持原样。

**必须保留**：
- `windowEnd` 精确匹配、`date` 按北京时间日历日取当天最新窗口、当天无数据时 `windowEnd:null` 的约定。
- `collectionRun` 读失败降级 `null`，不影响 feed 返回。
- `digests` 按 `createdAt asc`、返回字段顺序与 `byDigest` 组装顺序不变。
- 不新增缓存或全局状态。

**验证方式**：
- `web/lib/news-feed.test.ts` 现有窗口、日期、最新回落与 `collectionRun` 失败测试全部保留。
- 新增延迟 promise 测试：断言 `digests` 未完成前已发起 `collectionRun`/`runRow` 查询；失败路径仍返回 `collection:null`。

---

### 3.7 P2-4 `hotspot/pipeline.py::build_items` 重复映射同一板块

**位置**：`data-service/app/hotspot/pipeline.py:1040-1056`，契约测试 `data-service/tests/test_cr6_pipeline.py:88-112,642-656`。

**现状证据**：
- 每个 topic 最多取 2 个 board，循环内直接调用 `map_board_products(board)`，没有跨 topic 去重。
- 多个 topic 指向同一热门板块时会重复触发外部请求并消耗东财令牌桶，同时重复累加 `pathForms` 与 `legOutcomes`。
- 现有测试明确要求统计口径是“每一次真发出去的成分请求”：不同板块 10 次映射对应 `byCode == 10`，且 `boardPaths` 从状态事件链路可读。

**影响**：热点集中到少数板块时出现同轮重复外呼、限速排队与统计虚高。

**最小安全修法**：
- 在单次 `build_items` 调用内建立 `mappedCache: dict[str, dict]`，按原始 board 字符串缓存 `map_board_products` 返回值。
- 保留每个 board 迭代前的 deadline 检查顺序；即使缓存命中，也先执行当前 deadline 判断，维持超时即停与每个 topic 仍产出语义。
- `forms.extend` / `legs.extend` 仅在实际调用 `map_board_products` 时执行，缓存命中不重复统计，保持 `byCode + byName == 真实发出的成分请求次数`。
- 每个命中 board 仍按原逻辑把 stocks 追加到该 topic 的 `related`，保留 `boardTags`、`related[:12]` 与降级 note；note 重复策略需由测试锁住且不得丢失降级说明。

**必须保留**：
- `deadline` 超时后不发起外部映射、每个 topic 仍产出、note 标注降级。
- `boardPaths` 的 `byCode/byName/savedRequestsEstimate/emCodeRows/legs` 口径与测试断言。
- C29 逻辑请求计次与东财令牌桶语义；不绕过限速/熔断。
- 新闻 fusion 的按源序尝试、部分到货、deadline、共享令牌桶及统计语义不改。

**验证方式**：
- 保留 `test_cr6_pipeline.py` 现有断言。
- 新增重复板块跨 topic 用例：映射函数只调用一次、每个 topic 仍拿到相关成分、统计只记一次、deadline 过期仍不调用。
- 补 `boardPaths` 状态事件链路读值断言。

---

### 3.8 P3-1 `ingestDigests` 每个热点 item 串行查询与创建

**位置**：`web/lib/hotspots.ts:196-236,266-306`。

**现状证据**：每个 item 调 `resolveRelated`，先查一次 stock `findMany`，再按 `boardTags.slice(0,2)` 最多两次 fund `findMany`，然后串行 `hotspotDigest.create`。这些查询在 item 间存在重复模式。

**最小安全修法**：
- 循环前收集全部 item 的 stock codes 一次查询建映射。
- 收集全部唯一 `boardTags`（保持每 tag `take:3, orderBy code asc`）一次查询建 `tag → funds` 映射。
- 循环内保持原顺序 push 股票 → 基金 → `slice(0,16)`，保留 `isDelistedName`、标题截断到 200、`(date,title)` 去重与 `isUniqueViolation` 跳过。

**必须保留**：
- 标题去重口径与 200 字截断。
- 并发 ingest 的 P2002 跳过与 `existTitles.add(title)`。
- `relatedCodes` 截断到 16 的稳定顺序与每板块基金最多 3 只。
- 整批共享 `newsSourcesJson` 与返回值/SSE 行结构。

**验证方式**：扩展 `hotspots-ingest.test.ts`，断言重复 tag 跨 item 查询次数下降、标题重复/P2002 仍跳过、`inserted/skipped/rows` 不变、relatedCodes 顺序与截断一致。

---

### 3.9 P3-2 `/news` 页面两段独立数据串行

**位置**：`web/app/news/page.tsx:15-27`。

**现状证据**：`getNewsFeed()` 与 `getNewsLatest({ page: 1 })` 两段各自 try/catch，但顺序 await；注释明确要求二者失败不能互相连坐。

**最小安全修法**：改为 `Promise.allSettled([getNewsFeed(), getNewsLatest({ page: 1 })])`，按结果填充 `initialFeed/initialLatest` 与各自错误消息；保留非 `Error` 抛出的固定文案“资讯加载失败”与“最新资讯加载失败”。

**必须保留**：错误隔离、`LatestNews` 位置与 `initialError` 渲染、调用参数 `{ page: 1 }`。

**验证方式**：`web/app/news/page.test.tsx` 现有错误隔离与调用参数用例全部保留，并增加并行启动断言。

---

### 3.10 P3-3 详情页重复 `detectPhases`

**位置**：`web/app/product/[type]/[code]/page.tsx:122`，对照 `web/lib/kline.ts:420-425`。

**现状证据**：`getKlineRange` 已基于同一 `candles` 计算 `phases`；页面再次对 `kline.candles` 执行 `detectPhases`。

**最小安全修法**：`const phases = kline ? kline.phases : [];`。`getKlineRange` 内部已按 `interval === "1d" && candles.length >= 2` 返回空数组或结果，条件等价。

**必须保留**：`pickEventDates` 与 `ProductCharts` 输入、空 K 线降级时 `phases=[]`。

**验证方式**：现有阶段/事件标注/图表测试通过；可加 spy 断言页面不再额外调用 `detectPhases`。

---

### 3.11 P3-4（条件候选）chat 多工具调用串行

**位置**：`web/app/api/chat/route.ts:287-317`。

**现状证据**：同一轮 `toolCallsThisRound` 逐个 await 执行并逐条 `safeAppend`；SSE 按序发送 `status`/`tool_result`，`load_skill` 使用每请求闭包计数，必须与写操作及未知工具隔离。

**当前判断**：证据不足以直接并行。先确认工具注册面的只读/可重入分类与真实调用分布，再决定是否优化；在此之前不改。

**若后续实施必须保留**：
- SSE `status`/`tool_result` 顺序与结果对应关系。
- `messages` 中 assistant tool_calls 与 tool 消息的 `tool_call_id` 顺序。
- `load_skill` 串行调用与计数、每请求隔离。
- 写工具、研究启动、LLM 调用继续串行；`safeAppend` 容错不改变。

**验证方式**：先新增只读工具分类与顺序/计数测试，再用延迟 promise 证明并行只发生在只读集合且输出顺序不变。

---

## 4. 建议实施批次

### 批次 A：低风险、独立提交

1. P1-3 `getKlineRange` 重复 `findMany`。
2. P3-3 详情页复用 `phases`。
3. P3-2 `/news` 页面并行取数。
4. P2-2 chat 技能单次扫描。

每项单独提交、单独跑定向测试；不改业务契约。

### 批次 B：批处理与查询收敛

1. P1-2 `ingestNewsItems` N+1 收敛（先预取、再按需批量，保留 P2002 回退）。
2. P2-1 `runNewsBriefs` 订阅查询并行与 evidenceLink 收敛。
3. P2-3 `getNewsFeed` 查询分层并行。
4. P2-4 `build_items` 单轮板块缓存。

批次内可拆分为独立提交；每次改动前后保留对应测试断言，尤其是 C34 对称记账与预算/幂等用例。

### 批次 C：需拍板或改接线断言

1. P1-1 详情页 K 线 fresh 取数：按 §3.1 已拍板方案实施，先补 fresh 专项测试与失败隔离测试，再同步更新 `metrics.test.ts` 接线断言；默认 `getKlineRange` 与既有 30 分钟窗口测试保持不动。
2. P3-1 `ingestDigests` 查询预取。
3. P3-4 仅在工具只读分类与调用证据齐备后另行立项。

---

## 5. 明确排除与未验证候选

以下不纳入本方案实施项：

- `docs/CODE-REVIEW.md` 附录已核验误报清单与 `docs/FIX-LEDGER.md` 已闭环项，不重提。
- 既有取舍按原口径保留：默认 K 线路径的 `page.tsx` 冷缓存 2 发东财背景与 30 分钟复查/双向失败窗口（详情页 fresh 为 §3.1 拍板的显式例外）、`news-ingest` 来源台账失败降级、`news-brief` 幂等键/并发唯一冲突跳过/预算、`news-feed` 的 `collectionRun` 失败降级为 `null`、chat `trimContext`/工具循环收尾/assistant 单落库、pipeline 新闻 fusion 逐源尝试与令牌桶、`mcp` 单飞/连接缓存等。
- 未验证候选，暂不列入确定改动：
  - `web/lib/search.ts:160-179` `llmFallback` 最多 3 次串行 `scoreQuery`：仅 FTS/LIKE 无结果且 LLM 可用时触发，缺少触发频率与延迟证据。
  - `web/app/api/profile/route.ts` 等低频读路径顺序 await / 串行审计记录：未确认热点价值。
  - `data-service/app/research` LLM 角色链与 adapter 顺序取数：按既有流程与调用预算保留，未有测量不按普通串行缺陷处理。

---

## 6. 验证与收尾

- **定向测试**：每项按其“验证方式”补充会先红后绿的断言；不得用真实 DB/真实外部请求替代单测。
- **Web 门禁**：涉及 web 的批次运行 `cd web && npx tsc --noEmit && npx vitest run`；不得在 `next dev` 运行时执行 `npm run build`。
- **Data Service 门禁**：涉及 pipeline 的批次运行对应离线测试（至少 `data-service/tests/test_cr6_pipeline.py` 与相关套件），不出网。
- **docs 检查**：每轮收尾运行
  - `data-service\.venv\Scripts\python.exe scripts\docs-scan.py`
  - `data-service\.venv\Scripts\python.exe scripts\docs-scan.py --selftest`
- **状态登记**：只有在主人确认启动实施、对应改动落地并有验证证据后，才按项目规则更新 `docs/FIX-LEDGER.md` 的逐项状态；本文件本身不充当状态账本。
- **本次落笔边界**：本次仅将优化方案整合入 docs 目录，未改代码、未运行会写库的测试、未运行同步/备份/热点/LLM/真实外部请求。
