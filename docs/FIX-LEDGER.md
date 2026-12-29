# 修复账本（FIX-LEDGER）

> 本文件是逐项状态、有效判据与验证门槛的唯一来源；短摘要见 [README](README.md)，里程碑见 [PROGRESS](PROGRESS.md)。本轮只同步文档与记录，不改业务代码、数据库或容器。

## 当前状态

- **日期与基线**：2026-12-29 21:24 +08；分支 `dev`，代码基线 `8194e24`（基金收口），前后历史提交保留；本轮为 docs-only 同步，提交与推送结果见 `git log`。
- **主功能**：个人基金研究／决策辅助主链路已交付并装载：基金工作台、`/funds/[code]` 评估详情、基金事实评估快照、手动持仓、基金专用四工具与档案接入、基金技能。旧 `/product`、`/watchlist`、`/news` 仍可达且部分可操作；`/news` 非基金专属，旧搜索仍默认全资产标签。**已知缺陷待修，见下文专节**。
- **数据库**：Prisma 迁移 **16** 个，新增 `FundEvaluation`（基金评估快照）与 `FundPosition`（手动持仓，`code` 唯一）；`prisma migrate status` 显示 schema up to date。
- **正式运行（21:10–21:15 现查）**：Docker Compose 仅 Web 与 data-service 两个容器，均 running／healthy、RestartCount=0，已重建为基金收口版本；镜像沿用标签 DS=`catchup-1226-cand`（内容 ID `edb3f9a8592694262d4826423dae4f6163657c872d11647c88e883b36244ace4`，20:58 构建）、Web=`hotspot-1219-cand`（`b9f53c88acc1349038d241b94ed3eb6ddb6a62438be7c64f219838250c4c3c53`，20:23 构建），**标签不代表代码日期**；参考回退镜像 `opt-1217-cand`、`ui-1219-cand` 仍在本机。
- **暴露面**：Web 仅在 `127.0.0.1:3000` 监听并经 Tailscale serve（tailnet only）暴露；DS 只在 Compose 内 `expose 8000`，未发布到宿主机；可选 MCP profile 未启动。
- **交付时数据边界（21:13 现查）**：`FundEvaluation` 与 `FundPosition` 均已建表但为 **0 行**，正式库没有基金评估快照与手动持仓；真实评估与持仓增删只在临时调试库完成（`dev.db` 可留一条 110022 快照，不纳入 Git）。时点数仅为读数：Product 46,405、HotspotDigest 298、NewsItem 839、ChatMessage 120；`UserProfile` 只有 1 条既有默认档案，不表示用户已确认期限／风险／回撤条件。
- **备份状态（时间点，操作规则以 [backup-runbook](backup-runbook.md) 为准）**：最新本地备份为 12-29 09:11 的启动补备 `dev-20261229-091121.db`，09:14–09:15 已补传并远端复核通过；该备份生成于代码提交 `8194e24` 与迁移 16 之前，只含迁移 15。下一次定时备份为 12-30 03:30、上传任务 04:30；迁移 16 后尚无新的离线备份，备份目录有三组历史 `.db-shm`／`.db-wal` 边文件未清理。
- **本轮复核（21:25 最终门禁）**：`node scripts/gate.mjs --offline` 全绿（`gate1-243`，96s；前轮 `gate1-242` 106s）：tsc 0、Vitest 1179/1179、DS 49 套 1937/1937、docs `NEW=0／KNOWN=0/0`、断链 0、selftest PASS；回执 `data-service/runtime/gate1-243-1229-2125.out`。本次只改文档；实现审计发现见下「已知缺陷」，未修改业务代码。收尾仅回填读数与索引并跑了 docs 扫描；提交与推送结果见 git log 与 [12-29 报告](history/2026-12-29-个人基金收口交付与复核.md)。

## 2026-12-29 个人基金收口（已交付）

需求来源：用户将投资评估收口到个人基金（`m00042`），要求收集并评估相关信息、提供投资建议前的条件式分析（`m00167`）；批准方案后实施。提交 `8194e24`（35 files，+4302/−181），未改写历史。

### 交付内容

1. **范围与定位**：首期评价范围限定场外开放式股票型／混合型／指数型（含 ETF 联接）／债券型；货币基金仅展示；QDII、FOF、REITs、场内 ETF、LOF 暂不评价。仅做研究与决策辅助，不自动投顾、不自动交易。
2. **基金事实（DS）**：新增 `GET /fund/dossier`。返回身份、分红再投资复权净值业绩（1 年／3 年／成立以来总收益、年化、年化波动、最大回撤与修复、窗口观测数）、同类收益百分位、持仓／行业配置／定期报告／公告、缺口与来源；单腿失败写缺口不阻塞其余事实，整体失败返回 `status=unavailable`，非法代码 400；不写业务库。
3. **事实评估与个人适配（Web）**：`web/lib/fund-facts.ts` 校验事实并区分完整／部分／不可用；`web/lib/fund-evaluation.ts` 以 `fund-facts-v1` 生成可追溯快照，事实按 `(code, methodologyVersion, inputHash)` 幂等保存；当前实现会在 6 小时内复用非 `insufficient` 快照（未校验新鲜度与 partial，见已知缺陷）；读取时用当前档案与持仓重新计算适配，不回写事实。
4. **手动持仓与界面**：`GET/PUT/DELETE /api/funds/positions` 管理手动份额、可选成本、确认时间与备注；`POST /api/funds/evaluate` 触发评估（可指定绕过复用）。工作台显示最近快照；详情页分开展示数据评估、个人适配、缺口与免责声明，不显示单一总分。首页改为基金工作台。
5. **对话与技能**：聊天实际注入 `FUND_TOOLS` 四枚（`search_funds`、`evaluate_fund`、`get_fund_evaluation`、`get_fund_positions`）＋`update_investor_profile`＋`load_skill`，基金技能按工具交集过滤，旧行情／研报／深度研究工具与 MCP 不再注入基金助手；兼容用 `AGENT_TOOLS` 仍保留在网关。
6. **数据模型**：`FundEvaluation` 存归一化事实 JSON、方法版本、输入哈希与状态；`FundPosition` 存手动持仓。未新增自动交易、组合市值、收益归因或用户账号表。

### 计算与决策规则

- 业绩口径为 `dividend_reinvested_nav_growth`（日增长率链式复权），不是单看单位净值；最大回撤为正的跌幅百分点；窗口跨度不足一年时年化为 `null`。
- 同类百分位仅表示不同窗口的总收益位置（严格低于＋半个等于的比例），不是风险调整排名；同类样本不足时留缺口。
- 数据评估优先级：身份缺失／不支持、无业绩、无 1 年窗口或 1 年总收益不可算 ⇒ `insufficient`；缺 3 年或成立来窗口、部分缺口、降级数据 ⇒ `partial`；否则 `ok`。不支持类型仍可返回真实净值业绩，但不给个人适配。
- 个人适配状态：`insufficient_data`（事实不足）、`not_suitable`（已知期限／风险／回撤上限冲突）、`needs_information`（缺档案／持仓、数据过期或过期边界）、`can_discuss_conditions`（信息齐且无硬冲突）。缺 `investmentHorizon`、`riskTolerance`、`maxDrawdownPct` 或持仓为空时先询问；空持仓表不等于确认零持仓。
- 短期期限与权益类（含股票／混合／指数／联接）冲突；保守风险与权益类冲突；可用窗口最差历史回撤超过用户上限则拒绝；历史回撤不保证未来。产品限制逐条提示人工核对。成本集中度只按已知成本计算且标明非市值占比，无成本不伪造为 0。
- 输出只列原因、缺口与待补信息；建议不单独落库，在对话中生成并引用快照 ID／日期。未核对申赎费、销售服务费等交易成本。

### 交付时验证读数

- **离线门禁**：`gate1-240` 全绿；tsc 0 错误，Vitest **1179/1179**，data-service **49 套 1937/1937**，docs `NEW=0／KNOWN=0/0`、断链 0、`docs-scan --selftest` PASS。DS 基金事实套件 **52/52**（含在 49 套内）。
- **真实取数抽样**：110022 首次 17.69s，`status=ok`、`gaps=[]`、3 个窗口；1 年总收益 −10.47%、3 年 −10.11%（年化 −3.49%）、成立来 +209.09%（年化 +7.14%）、最大回撤 57.33%；同类股票型样本 1102，1／3 年／成立来百分位约 57.31／17.14／94.60。110020（ETF 联接 A）24.94s，`status=ok`，识别为指数型，1 年 −12.92%、3 年 +22.03%、成立来 +62.02%，同类样本 4741。510300 场内 ETF `status=ok` 但 `supported=false`、`peer=null`，保留真实业绩并写缺口。非法代码返回 400。二次 110022 约 5s（缓存命中）。
- **Web 链路**：临时实例评估接口首次约 5s、二次复用 0.24s；详情页返回 200；持仓曾以一次性代码 999999 走通 PUT→读取→DELETE 并恢复 0 条。正式容器重建后 `/api/health` 200、`/api/funds/positions` 空，容器内 `/fund/dossier?code=110022` 返回 `ok`／`asOf=2026-12-28`／3 窗口／0 缺口；Web 日志无 Error。
- **方案验收对应**：已验证来源与版本写入、复权计算、缺数据／过期／不匹配／非基金拒绝、评估事实与适配分离、手动持仓往返和容器部署。未虚构任何成功路径。

### 运行态读数与观察（非基金收口代码范围）

- **调度（21:10–21:15 现查）**：`SCHEDULERS_ENABLED=1`；`daily-product-sync` 下一轮 12-30 02:00；热点 `pre-market` 08:30、`post-market` 16:30。12-29 20:58 DS 重启触发了 `startup-catchup`，热点 20:58:33 outcome=completed、ingested=5、engine=llm；当天常规热点轮 21:00:25 也 completed。上午启动补跑的产品同步为 `partial_failed`，失败类型 stock／bond（东财冷却限流，旧数据保留），us 刷新 09:32 完成。
- **待单独排查的摘要降级**：20:58 启动补跑产出的 5 条热点摘要 `degraded=true`、`llmCalls=0`，原提示“摘要降级：LLM 未配置或返回空”，但两容器内 `LLM_BASE_URL`／`LLM_API_KEY`／`LLM_MODEL` 均存在且非空；12-28 也出现过同型。当前只能登记为**未归因观察**，不能断定“未配置”，也不影响基金事实评估／适配代码路径，后续单独复核 LLM 调用与返回。
- **数据源健康**：东财限流仍可见（例如 granted=62／denied=150、部分板块 RemoteDisconnected 后退新浪），上游自然批次失败按历史被动项处理，不制造请求。

### 已知边界（不当作已完成）

- 真实联网仅抽样 110022、110020、510300 三只；货币基金仅展示、QDII／FOF／REITs／LOF／短历史／缺窗口／上游单腿失败等路径只有合成测试或代码契约覆盖，未逐类实网认证。
- 对话路由与工具注入有单测；**未做真实 LLM 的基金对话 E2E**。正式库只有默认个人档案且未录入持仓／评估快照，因此真实用户适配结论尚未产生。
- 基金整体业务未核验收申赎费率、销售服务费与税费；同类样本按数据源分类，不同基金报告期可能不同；未验证组合市值、收益归因、分红流水或自动交易。
- 无用户账号体系与完整鉴权；仅本机回环与 Tailscale 使用，origin 守卫挡不住本机脚本或 curl。完整鉴权和高成本接口限流仍是对外开放前置。
- 过期的统一判据是北京自然日相差超过 10 天或日期无效／未来；旧快照过期会阻塞适配，但不会自动刷新事实，用户需重新生成评估。

### 已知缺陷与测试盲区（2026-12-29 文档复核发现，未修）

| 项 | 证据与影响 | 状态 |
|---|---|---|
| 持仓日期编辑回退一天 | `web/app/components/FundPositionPanel.tsx:46` 用 `confirmedAt.slice(0,10)` 取 UTC 日期回填；`:71` 以 `${date}T00:00:00+08:00` 提交。东八区零点换成 UTC 是前一天，保存后再次编辑会逐次少一天 | 未修；无组件测试 |
| 快照复用与时间元数据不一致 | `web/lib/fund-evaluation.ts:173-181` 只判 `createdAt` 在 6 小时内且状态非 `insufficient`，不校验 `methodologyVersion`、`asOf` 新鲜度，`partial` 也可复用；同 hash upsert 用 `update:{}` 不刷新 `createdAt`，而 `evaluateFund` 返回 `reused:false`，详情页提示“重新获取并保存”与元数据不符 | 未修；无服务测试 |
| 事实结构校验偏浅 | `web/lib/fund-facts.ts:150` `assertFundDossier` 只查 code／status／gaps／sources／identity／performance 对象与 windows 数组，未校验 disclosure、asOf 类型、窗口数值与 peer／identity 具体字段；上游结构漂移可穿透到页面 | 未修 |
| 档案降级未阻断适配 | `assessFundSuitability` 不消费 `profile.degraded`；默认档案只在界面警告，缺字段仍落到 `needs_information`，用户可能把默认值当成真实条件 | 未修；界面警告不等同规则拒绝 |
| 持仓写异常误报客户端错误 | `web/app/api/funds/positions/route.ts:17-26` 把全部保存异常（含数据库故障）返回 400，而不是区分输入错误与服务端失败 | 未修 |
| 事实取数最坏时延未知 | `data-service/app/providers/akshare_provider.py:1187-1319` `get_fund_dossier` 六腿串行，可能超过 Web 请求的 180000ms 超时；全部依赖 akshare，无腾讯／新浪备用链；未做最坏时延实测 | 未验风险；现场契约快照也未采 |

- **Web 测试缺口**：`web/lib/fund-evaluation.test.ts` 的 11 项只测 `fund-facts.ts` 纯评估／适配，不测 `fund-evaluation.ts` 的取数、复用、hash、upsert；`fund-portfolio.test.ts` 5 项只测输入解析与成本；`/api/funds/**`、`FundDecisionClient`、`FundPositionPanel`、`fund-positions.ts` 无直接测试。DS 基金套件为原生脚本 52 项（28 个 `def test_*` 加参数化），`pytest --collect` 为不同收集口径，门禁直接跑脚本。

## 历史未闭与被动观察项

以下不是基金收口待办；不排期、不制造故障或重复购买上游。撞上就记时间、读数和判据位；没撞上写“未出现”。

| 项 | 当前状态 | 剩余判据 |
|---|---|---|
| **CR10-56** | 已装载并复探通过（12-09）；仅单测覆盖冷却／partial amber | 真实自然窗口中的冷却与 partial amber 未取得；十枚旧契约仍在 `KNOWN_STALE_SNAPSHOTS` 待人工窗口重采销账 |
| **12-06 四包** | 已装载；WP4 真实 Chrome 已取得会话列表、A→B、删除当前会话与空态 | WP1 真实经理失败、WP2 实际 FC 会话归属、WP3 真实事件源失败未取得；WP4 根 loading、列表加载失败重试、删除失败未取得。不得以 jsdom／受控档／round4 外推 |
| **R21 补传** | 12-12 根因修复并补传，12-13／12-14 准点通过 | 连续多日继续被动；Tailscale 异地入口待登录复核；不自动 prune |
| **CR10-6** | 腾讯备源窄窗修复已装载，现场判据 inconclusive | 等真实窄窗证据，不制造 |
| **CR10-8①** | 半闭；修复已装载 | 等一次真实 crypto 快照失败，读 `failedHttp/failedNoAnswer/failedEmpty/failedWrite/failNote` |
| **CR10-29** | 跨日已于 12-03 结（`digestChangedDate=true`，5 行） | 自然取消与竞态未取得；人工观察 `anyCanceled=false` |
| **12-12 尾款 A4** | 8/9 已结，只剩 A4（`summaryJson` 非空） | 12-14 16:30 仍为 0，继续被动观察；不排期、不合成触发。其余 C1/C2/C3 工具缺陷、B1 真实浏览器、B2 回退演练、A1 留存清理、A2 usage、A3 采集账已结 |

### 长期被动边界

- **OPT-3**：需真实 `diverged`／`stale`；`agree`／`noSecondSource` 已验。
- **数据源**：C1③ 美股主源 yfinance 429；C3 少于三位分析师的真研报；港股覆盖差（新浪到货量不等于完整名单，备源 HKEX）；基金自然批次失败；债券仪器盲区未立案（11-03 大量未更新而 `failedBatches=0`）；东财限流等外部事件。
- **容错**：无备源腿与同族熔断只做前置、基金归 `akshare-obs`，不放宽阈值；SSE 跨日已修。

## 延期与不做

- **R22／R23 阶段 C**：已装载的前置不等同产出；7 天周窗口比较与 30 天主题快照需真实历史，`ThemeSnapshot`／`Scenario` 只建表，不用合成事件补齐。该设计属于历史多资产资讯／对话基线，**不是基金收口当前待办**。
- **OPT-2**：阈值 0.5／0.8 冻结，刀 4 不做。
- **W1**：正式代理保持空。
- **CR10-48**：不做 `r_` 全量。
- **调度**：凌晨同步 02:00、备份 03:30 不改期；重开条件见 [11-30 三项决策](history/2026-11-30-三项决策-调度-OPT2-远程部署.md)。
- **R21**：restic／B2 已可恢复，不自动 prune；删除远端快照需 `deleteFiles` 单独授权。

## 对外开放边界

- 只给自己用：仅回环与 Tailscale，无应用账号；完整用户鉴权和高成本接口限流仅在未来公网／上云／多人时启动。
- `WRITE_TOKEN` 未设时只在本机放行；`checkRequestOrigin` 只挡跨站写请求，挡不住 curl 或本机脚本。远程 A 12-01 暂缓，B 触发条件不变。

## 验证门槛（权威判据，保留）

### 通用证据规则

独立退出码为准；区分历史已绿、外部真实依赖、仪表读数和本轮回归；同一测试最多重试 3 次，超限写未通过；生产／正式镜像构建不使用 dev；C34 负向测试不省略。自然窗口未取得就写未取得，任何人工观察都不能冒充自然轮。

### 闸 1：离线门禁

命令 `node scripts/gate.mjs --offline`。通过＝tsc 0 错误、Vitest 无失败、data-service 按真实文件名逐套运行无非零、docs 扫描 `NEW=0／KNOWN=0/0`、断链 0、`docs-scan --selftest` PASS。docs 断链扫描范围是 `docs/*.md` 与 `docs/history/README.md`，不扫 history 日期正文。DS 禁止用 `tests/test_*.py` 通配；p0／p1／p6 等需实网、写库或付费的套件由离线闸明确摘出，不算离线。

### 闸 2：契约快照

修改 `DS_RESPONSE_FILES` 须同轮运行 `window_contract.py --live --write`，或在 `KNOWN_STALE_SNAPSHOTS` 登记待重采。`/products` 为昂贵接口，仅显式 `--only /products` 且预算 600s。十枚契约于 12-01 重采过；12-09 旧十枚又登记待重采，不能把登记当作已重采。`/fund/dossier` 也登记为未采现场契约快照，由 DS 52 枚单测与 Web `assertFundDossier` 守护，真实重采仍是人工窗口。

### 闸 3：外部集成

p0／p1 需 uvicorn 与上游源；重定向单独写文件并记退出码；美股主源格只被动观察。测试前确认目标实例和授权，不能把实网脚本当作离线门禁。

### 闸 4：完整集成

`node web/scripts/verify-all.mjs` 完整七套在隔离实例运行，逐套 exit 0、末行 `ALL DONE`／缺口 0，且无套件非零或 `GATE FAILED`；期间不编辑 `web/**`。p3 会写库，p4／p5／p6 可能触发真实 LLM；不得对开发或正式库运行。round4 的 `ALL DONE` 只是历史基线，不冒充本轮结果。

### 闸 5：服务重启与探针

dev 的 uvicorn 不加 `--reload`；改动后必须有改后探针；重启确认监听 PID 变化且新日志无 `10048`，首请求不算探针。调度 misfire grace 时间 1800s。无新证据不写“已验证”。

### 历史完成定义

P0–P7 为历史建设完成；CR10 修复轮代码项已闭，自然分支另账；四包与 CR10-56 未全部经自然轮取得前，不得写“全部经自然轮验证”。基金收口按本轮提交范围与上述边界单独记账。

## 已闭索引（历史 + 基金收口）

| 主题 | 结论 | 证据入口 |
|---|---|---|
| 基金收口 F1（2026-12-29） | 工作台、事实评估快照、手动持仓、基金对话与容器部署已交付；边界见上 | [12-29 交付与复核](history/2026-12-29-个人基金收口交付与复核.md) |
| 启动补跑新鲜度方案 A（12-26） | 周末真实触发、60 分钟内重启冷却跳过；已取代旧星期门 | [装载记录](history/2026-12-26-启动补跑新鲜度装载记录.md) |
| 12-19 热点列表／简讯与进度 UI | 按时间最新列表、简讯卡片与跨日；已装载 | [列表](history/2026-12-19-热点列表按时间最新装载记录.md)、[UI](history/2026-12-19-简讯与热点进度UI装载记录.md) |
| 12-17 优化项 | 9 项已装载；OPT-2 阈值冻结、P3-4 未立项 | [装载记录](history/2026-12-17-优化项装载记录.md)、[OPTIMIZATION-PLAN](OPTIMIZATION-PLAN.md) |
| 12-12 五批计划（R23/R24） | 摘要卡、资讯区块、采集账、usage、差异收口已装载；迁移 15→16 前的基线 | [装载记录](history/2026-12-12-五批计划装载记录.md) |
| R21 补传失败（12-12） | Windows Store 解释器占位符已排除；实证解析并补传；12-13／14 自然通过 | [R21 修复](history/2026-12-12-R21补传解释器修复.md)、[备份手册](backup-runbook.md) |
| CR10-56（12-09） | 已装载、复探通过；自然分支另账 | [history 索引](history/README.md) |
| CR10-55／W4 与 B2（12-08） | 单类页误报修复与上传加固；已闭 | [记录](history/2026-12-08-W4单类页误报修复与B2上传加固.md) |
| CR10-54 与四包（12-06） | 已装载；WP4 真实浏览器部分取得，其余自然分支另账 | [四包装载](history/2026-12-06-研报终态与会话反馈四包装载记录.md)、[CR10-54](history/2026-12-06-CR10-54装载与真实浏览器复现.md) |
| CR10-53／CR10-52（12-01～12-05） | 启动补跑 DNS 竞态与刷新状态持久化已验证 | [CR10-53](history/2026-12-05-CR10-53启动补跑DNS竞态验证.md)、[CR10-52](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md)、[十枚重采](history/2026-12-01-CR10-44十枚契约重采.md) |
| P0–P7、P5 空表受控、旧 CR10-1～56 代码项、W1～W5、OPT-1／OPT-4 等 | 建设／修复完成；自然观察项单列 | [history 索引](history/README.md) |
