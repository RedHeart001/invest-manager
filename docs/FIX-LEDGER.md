# 修复账本（FIX-LEDGER）

> 本文件是逐项状态、有效判据与验证门槛的唯一来源；短摘要见 [README](README.md)，里程碑见 [PROGRESS](PROGRESS.md)。当前状态为 2027-01-02 上午只读复核（此前 2027-01-02 凌晨 Code Review 17 项修复已装载并完成正式环境实测）；2026-12-31 晚热点时间窗、智能助手自适应与呈现契约、基金详情信息架构／文案重构及双服务重建验收，12-30 晚首页与全站重设计、智能搜索基金专用收口保留为历史证据。

## 当前状态

- **日期与基线**：2027-01-02 11:12 +08；分支 `dev`，源码基线为 `2fac9f4`（在 `fd16371` 上完成 17 项 Code Review 缺陷修复），已装载到正式环境并完成真实链路验证；本轮为 docs 现状同步与结构评估，由后续 docs 提交承载，提交与推送状态以 `git log`／`git status` 为准。更早历史提交保留。
- **主功能**：个人基金研究／决策辅助主链路已交付并装载；首期支持场外开放式股票型／混合型／指数型（含 ETF 联接）／债券型评价，货币基金仅展示，事实评估与个人适配分开、缺数据显式缺口、手动持仓不自动同步或交易。2026-12-30 完成智能搜索基金专用、取消工作台默认首页、独立 `/watchlist`／`/evaluations` 与全站 B 站风格；2026-12-31 完成：首页只展示北京时间今天最新 6 条热点并按消息时间倒序，`/hotspots` 展示含今天滚动 7 天、最多 200 条，支持 SSE 与手动抓取；`/chat` 自适应视口（最大 1680）、连续工具步骤默认折叠、摘要分层并加入呈现契约；基金详情首屏双结论卡＋当前区间四指标与风险一行、六导航、披露四页签。旧 `/news`、旧资产页与共享 `/api/search` 保留，非基金自选保留库不展示。真实费率／税费与账号鉴权仍是未实施范围而非待修缺陷。
- **2027-01-02 Code Review 修复与装载**：基于 `fd16371` 只读审查并复核确认 17 项（高 1／中 6／低 10），完成源码／测试修复；随后按用户明确授权重建并重启 Web／data-service，在正式环境完成真实网络、真实 LLM 与正式库写入验证。文档同步随本次 docs 提交完成，推送状态以分支为准。不改现有功能、schema／迁移（仍 18）、依赖、工具开放清单、调度、LLM 配置或成功响应结构，C44／C45／C46／C47 保持。修复明细见实现章节，装载与实测证据见 `2027-01-02 凌晨 Code Review 修复装载与正式环境实测` 章节。
- **数据库**：Prisma 迁移 **18** 个；本轮新增迁移 `20261231190000_hotspot_digest_published_at`：`HotspotDigest.publishedAt` 可空 DATETIME（消息时间，旧行 NULL 不回填、不推断）与 `(date, publishedAt)` 索引；沿用 `FundEvaluation.verifiedAt` 等既有结构，未改评估、持仓、自选表。正式库迁移 18 已成功应用且 `integrity_check=ok`。
- **正式运行（2027-01-02 10:00–11:12 +08 现查）**：Docker Compose 仅 Web 与 data-service 两个容器，均 running／healthy；两容器当前启动于 2027-01-02T02:00:43Z（10:00:43 +08），ExitCode=0、OOM=false、RestartCount=0。镜像仍为凌晨部署版本：Web `dc377116f8d00b38fe142b1a5345be6f9811a8f6eb380699a216b10168b41a18`、DS `ccab678d90c155c01b9e3ce4f6f480aeacb08bfcb50762080b0f2514f85fe870`；标签沿用 Web=`hotspot-1219-cand`、DS=`catchup-1226-cand`，**标签不代表代码日期**。迁移 18、无待应用迁移；`/api/health` status ok、db ok。
- **历史回滚镜像（`pre-fund-fix-1229`）**：Web `b9f53c88acc1349038d241b94ed3eb6ddb6a62438be7c64f219838250c4c3c53`、DS `edb3f9a8592694262d4826423dae4f6163657c872d11647c88e883b36244ace4`（旧库结构为迁移 16；当前正式库已迁移 18，回退时须按运维手册同时恢复匹配备份，不能直接配旧 schema）。
- **暴露面**：Web 仅在 `127.0.0.1:3000` 监听并经 Tailscale serve（tailnet only）暴露；DS 只在 Compose 内 `expose 8000`，未发布到宿主机；可选 MCP profile 未启动。
- **正式数据现值（2027-01-02 11:10 +08 只读查询）**：`FundEvaluation` **9 行**（`ok` 2、`partial` 7；110022 8 行、018392 1 行）；`FundPosition` **0 行**；`UserProfile` 1 条；`Watchlist` 2 行（018392、009051）；`SearchClickLog` 10 行；`HotspotDigest` **368 行／41 个日期**；`ChatSession` 1 行；`ChatMessage` 5 行；`integrity_check=ok`。
- **热点与消息时间现值（10:02 +08 完成）**：2027-01-02 自然 `startup-catchup` 新增 5 条摘要，`publishedAt` 均非空；当日共 10 行，`lastResult` 为 date=2027-01-02、trigger=startup-catchup、topics=5、ingested=5、engine=llm、degraded=false。最近 7 天窗口 115 行、7 个有数据日期（01-02:10、01-01:5、12-31:20、12-30:30、12-29:25、12-28:20、12-27:5）。本轮只读，未手工触发 `/api/hotspots/run`。细节见下节。
- **每日同步现值**：`daily-2027-01-02` 于 10:04:02 开始、10:32:25 结束（+08），outcome=completed；stock 5381/5931（失败批次 3）、fund 26724/32231（2）、bond 255/1072（3）、crypto 248/249（0）、hk 4104/4604（5）。日志含 `daily sync partially failed: ok=false failedTypes=['stock', 'bond']`，失败为上游超时／空批次／无有效报价／SSL EOF 等降级；未手动重试。细节见下节。
- **备份状态（时间点，操作规则以 [backup-runbook](backup-runbook.md) 为准）**：本轮复核未新建备份；现有最新备份含 `dev-20270102-010942.db`（85,135,360 bytes，升级前、迁移 18、`integrity_check=ok`），未在升级后演练恢复。早先备份与定时任务保留；恢复旧镜像时不能把已迁移 18 的库直接配旧 schema，需同时恢复匹配备份。
- **源码提交前门禁**：`gate1-261`（2027-01-02 01:01 +08，97s）全绿：`tsc --noEmit` 0 错误、Vitest **1577/1577（136 文件）**、DS 离线 **52 套 2023/2023**、docs NEW=0／KNOWN=0/0、selftest PASS（46 判据）、断链 0；回执 `data-service/runtime/gate1-261-0102-0101.out`。
- **文档同步后门禁**：`gate1-262`（2027-01-02 11:17 +08，99s）全绿：`tsc --noEmit` 0 错误、Vitest **1577/1577（136 文件）**、DS 离线 **52 套 2023/2023**、docs NEW=0／KNOWN=0/0、selftest PASS（46 判据）、断链 0；回执 `data-service/runtime/gate1-262-0102-1117.out`。上一轮 `gate1-256`（1514／1975）历史读数保留在 12-31 章节；`gate1-258`／`gate1-259` 是实现阶段中间红项读数，不冒充最终状态。

## 2027-01-02 上午现值复核（11:10–11:12 +08，只读）

本轮仅做只读核查与 docs 同步：未改业务代码、schema／迁移、依赖或配置，未重启容器、未手工触发同步或热点抓取、未发外网／LLM 请求、未写正式库、未新建备份。以下同步与热点补跑由既有调度／启动流程自然触发。

- **运行与健康**：两容器均 running／healthy，StartedAt=2027-01-02T02:00:43Z（10:00:43 +08），FinishedAt 约同刻、ExitCode=0、OOM=false、RestartCount=0；镜像 ID 与 01:10 部署一致；迁移 18，`integrity_check=ok`；`/api/health` status ok、db ok。
- **每日同步**：runId=`daily-2027-01-02`，startedAt=2027-01-02T02:04:02.797Z，finishedAt=2027-01-02T02:32:25.871Z，outcome=completed；各类型完成数／总数与 failedBatches：stock 5381/5931／3、fund 26724/32231／2、bond 255/1072／3、crypto 248/249／0、hk 4104/4604／5。DS 日志报 `daily sync partially failed: ok=false failedTypes=['stock', 'bond']`；失败批次可见上游超时、空批次、无有效报价或 SSL EOF 等原因，属上游降级观察，不改代码、不重试。
- **热点与消息时间**：DS 于 10:00 后的自然 `startup-catchup` 完成（lastRun=2027-01-02T10:02:05+08:00、lastResult.date=2027-01-02）；topics=5、ingested=5、engine=llm、degraded=false；新闻来源 eastmoney-news／cls／tavily，attempted=3、arrived=3、raw=70、kept=58、mergedAway=12、truncated=33、crossSource=11。当日 10 行 `publishedAt` 全部非空（5 条 createdAt=2027-01-01T17:14:25Z，5 条 createdAt=2027-01-02T02:01:47Z）。
- **最近 7 天窗口**：`GET /api/hotspots?days=7&limit=200` 返回 115 行；日期分布 01-02:10、01-01:5、12-31:20、12-30:30、12-29:25、12-28:20、12-27:5；当日 null 数为 0。
- **只读核查与文档校验**：11:10 直接只读正式库计数为 FundEvaluation 9（ok 2／partial 7）、FundPosition 0、UserProfile 1、Watchlist 2、SearchClickLog 10、HotspotDigest 368 行／41 日期、ChatSession 1、ChatMessage 5。文档改写后的最终离线门禁 `gate1-262`（2027-01-02 11:17 +08，99s）全绿，回执 `data-service/runtime/gate1-262-0102-1117.out`；结果回填本账本后再次运行 `docs-scan --baseline`（NEW=0／KNOWN=0/0）与 `--selftest`（SELFTEST PASS，46 判据）通过。

## 2027-01-02 凌晨 Code Review 修复装载与正式环境实测（已装载）

以下为 2027-01-02 01:17 前后的正式环境实测快照；当前运行与数据现值以上方“当前状态”和“上午现值复核”为准。用户要求（m05901–m05902）在正式环境完成部署与真实测试，测试通过后完整同步 docs 并提交推送；本轮不再改业务代码（装载提交 `2fac9f4`）。以下读数只证明当时实际覆盖路径，不外推为全部边界。

### 装载、备份与健康

- **升级前备份**：`docker compose exec -T data-service python -m scripts.backup_db` 成功生成 `dev-20270102-010942.db`（容器 `/backup/` 对应宿主机 `backups/`，gitignored），85,135,360 bytes，只读 `integrity_check=ok`、迁移 18；本轮未演练从该备份恢复。
- **构建与重建**：`docker compose build web data-service` 成功，随后 `docker compose up -d --force-recreate web data-service`。Web 镜像 ID `dc377116f8d00b38fe142b1a5345be6f9811a8f6eb380699a216b10168b41a18`（标签 `hotspot-1219-cand`），容器启于 2027-01-01T17:10:57Z；DS 镜像 ID `ccab678d90c155c01b9e3ce4f6f480aeacb08bfcb50762080b0f2514f85fe870`（标签 `catchup-1226-cand`），启于 2027-01-01T17:11:03Z；两者 running／healthy。迁移 18、无待应用；`/api/health` 200／status ok／db ok；DS `/health` 200／status ok／version 0.5.0／`abandonedWatchdogs=0`／`limitersDurable.flushFailures=0`，备份定时任务最近一次成功时间 2027-01-01T21:56:33+08。
- **范围**：本轮未改 schema／迁移、依赖、工具开放清单、调度、LLM 配置或成功响应结构；C44／C45／C46／C47 保持。以下真实写入均为用户授权测试产生的正式库副作用。

### 真实环境验证

- **冒烟与慢上游边界**：首次 `node scripts/smoke.mjs` 按默认 `SMOKE_TIMEOUT_MS=30000` 在 `/api/kline?type=stock&code=600519` 超时失败；DS 日志显示该次短历史窗口请求先 502 后 200，属上游慢。设 `SMOKE_TIMEOUT_MS=120000` 重跑 **8/8 通过**（health、quote、kline、search 浏览／关键词／命中、tools/status 三分命名空间、容器内 DS health；MCP local-util=connected、tavily=disabled）。未把默认超时改宽进代码，也不宣称默认 30s 下 K 线稳定。
- **真实 HTTP 安全与校验**：`POST /api/funds/evaluate` 以 `Origin: null`、畸形 Origin、跨站 Origin、无 Origin＋非法 Referer 请求均 403；同源 Origin、合法 Referer、无来源头通过来源守卫并因非法基金代码返回 400。`GET /api/hotspots` 非法日历日期、非整数或越界 limit、date 与 days 同传均 400，合法 date／limit 200；`/api/funds/search?type=stock&q=...` 返回固定 `type=fund` 且结果均为基金（110022 1 条；贵州茅台 3 条均基金）；`/api/hotspots?days=7&limit=200` 返回原 `{date,rows}` 结构且 limit 生效。
- **真实基金评估**：带同源 Origin 请求 `POST /api/funds/evaluate {code:"110022",refresh:true}` 返回 HTTP 200（20.4s、created），新快照 `cmyd94wqa0000od3c12ui7ev6` 为 `partial`（显式记录东财冷却与同业收益表／人事公告缺口），`FundEvaluation` 7→8；随后对话重取产生 `ok` 快照 `cmyd95dif0008od3ceurhjhnw`（8→9），证明失败腿不伪装成功且不写六小时缓存后重新取数可成功。
- **真实 LLM 基金对话**：`POST /api/chat` 同源请求一次，HTTP 200、SSE 15.2s 结束，事件计数 `meta:1／status:2／tool_result:2／delta:166／summary_pending:1／summary:1／done:1`、无 error；模型真实调用 `load_skill(fund-report-analysis)` 与 `evaluate_fund(110022)`，新建并引用 `ok` 快照 `cmyd95dif0008od3ceurhjhnw`。会话 `cmyd956rn0001od3cp2s81by2` 持久化 `ChatSession` 1、`ChatMessage` 5（user、空 assistant 占位、两条 tool、最终 assistant 280 字）；最终回答给出评估状态、适配结论、最大回撤约 57.3%、近一年 -8.3%、持仓未录与申赎费缺口及免责声明。本轮未更新档案、未写持仓；`UserProfile` 1、`FundPosition` 0、`Watchlist` 2、`SearchClickLog` 10 未变。既有 `decisionContext` 将基金代码抽为 `type:"stock"` 属于历史抽取行为，不在本轮 17 项内，未扩展修改。
- **真实页面 SSR 与历史快照**：`/`、`/search?q=110022`、`/hotspots`、`/chat`、`/funds/110022` 均 HTTP 200 且非错误页；带旧快照 `?snapshot=cmyd94wqa0000od3c12ui7ev6` 的详情 HTML 包含「历史评估记录」「查看最新评估」「不是这只基金的最新结果」，最新详情无历史横幅。本轮未重新做真实浏览器视觉验收，交互修复由组件测试覆盖。
- **DS 启动自然补跑（真实副作用）**：DS 重启后于 01:11:09 +08 自动触发 `startup-catchup`，01:14:47 完成，`tookMs=195627`（小于默认 300s 预算）、`budgetExhausted=false`、`skippedStages=[]`；`topics=5`、`ingested=5`、`engine=llm`、`degraded=false`。新闻 3 源尝试 2 源到货（eastmoney-news／cls），`raw=45`、`kept=35`、`mergedAway=10`、`truncated=10`、`news.ingested=14`；Tavily 该轮报连接中断 `RuntimeError: ... api.tavily.com ... Max retries exceeded`，未到货；8 个板块降级新浪。新闻简报 `status=done`、`llmCalls=1`、`eventCount=23`、`generatedCount=4`、`skippedCount=1`（真实 LLM 参与，与 12-31 补跑不同）。`HotspotDigest` 358→363，新增 5 条均为 2027-01-02、带 `publishedAt`：特斯拉 Optimus Gen3／机器人板块、国内金饰克价、车企 2026 成绩单、美国 5 州网络攻击紧急状态、摩根士丹利谈美联储加息与 AI 芯片融资。
- **Tavily 能力直连复核**：容器内 TCP `api.tavily.com:443` 可达（0.15s）；直接调用真实 `_tavily(5)` 成功（6.9s、5 条），`parse_news_time` 将真实 RFC-2822（如 `Fri, 01 Jan 2027 00:00:00 GMT`）解析为 `2027-01-01T00:00:00Z`，共享 session 的两次查询在本进程内可用。该验证证明 P2-4／P3-9 修复与真实凭据链路可用；自然 pipeline 中当轮失败为瞬时连接问题，未重跑整轮或手工触发 `/api/hotspots/run`。
- **未覆盖边界**：未强制自然预算耗尽（硬预算由单测覆盖，真实补跑 195.6s 未耗尽）；Tavily 整轮自然失败一次，仅直接调用成功；K 线首次默认 30s 超时后放宽通过；真实费率／税费、账号鉴权与对外开放限流仍未实施；未做真实浏览器交互复验、未做持续慢线程压力测试。

## 2027-01-02 凌晨 Code Review 缺陷修复与边界加固（实现与离线验证）

用户要求（m05331）对项目做 code review；澄清（m05555）要求在不影响现有功能的前提下优化代码与使用体验；批准计划（m05559）。基线为 `dev@fd16371` 干净工作树，四路只读静态审查并复核后确认 17 项（高 1／中 6／低 10），仅修已确认缺陷与边界，不重写、不新增功能；未改数据库 schema／迁移、依赖、开放工具清单、调度节奏、LLM 配置、成功路径响应结构，保留 C44／C45／C46／C47。

### 修复清单（17 项）

1. **P1-1（高）跨站写保护**：`web/lib/request-origin.ts` 区分“来源头缺失”与“来源头存在但非法”。`Origin: null`、畸形、非 http(s)、带凭据、带路径／查询等一律拒绝；非法 Origin 不再回退 Referer；仅 Origin 缺失时校验 Referer（非法同样拒绝），两者都缺失保持原兼容放行；`ALLOWED_ORIGINS` 解析转小写并与 self host 比较。`web/lib/request-origin.test.ts` 更新原“畸形 Origin 放行”断言并补合法同源／缺失／非法 Referer 用例。
2. **P2-1（中）聊天工具白名单**：`web/app/api/chat/route.ts` 以本轮实际交给模型的 `tools` 名称建立集合，`tool_call` 仅允许执行已提供工具；未开放的 `mcp_*`／股票／通用工具不触达执行器、MCP 或技能加载器，`load_skill` 仅在已提供时执行。`route.test.ts` 覆盖拒绝路径与已开放工具、`load_skill` 成功路径。
3. **P2-5（中）搜索 loading 竞态**：`web/app/search/search-client.tsx` 在防抖外创建请求控制器并固定归属，cleanup 中止并清空引用，所有响应和 finally 按当前归属与 signal 守卫；中止旧查询后立即输入新查询保持新请求 loading，不残留旧结果／错误。
4. **P2-6（中）聊天气泡串流**：`web/app/chat/ChatUI.tsx` 为本次流固定专属正文气泡 id，delta 只合并自己的 assistant 气泡；warn／remember／研报状态改为不落库的 `notice` 项，告警样式只按 `notice` 类型判断而不再看 `⚠️` 前缀，模型正文以 `⚠️` 开头正常渲染。新增交错事件与正文前缀用例。
5. **P2-2（中）基金报告清单失败降级**：`data-service/app/providers/akshare_provider.py` 把报告清单与行业配置错误分开记录（新增 `reportsNote`，保留 `industryNote`），任一步失败不写 6 小时缓存；`get_fund_dossier` 同时识别两类 note，保留已成功腿，把清单失败写入 gaps／failures／note，不把失败伪装成成功空列表；明确返回的合法空报告清单仍算成功并缓存。新增 `data-service/tests/test_review_fund_report.py`。
6. **P2-3（中）热点硬预算**：`data-service/app/hotspot/pipeline.py` 用总 deadline 剩余预算截断所有出网请求、看门狗与限速 `acquire` 等待；到期不再启动新阶段，跳过后续落库／简报／留存，结果显式返回 `budgetExhausted`、`skippedStages`、`note`；到货新闻仍按原规则合并，调度层 `finally` 仍释放 `running`。已完成的 brief 不再被误标 skipped；`data-service/app/utils/timeout.py` 对非正预算不再执行目标函数。新增 `data-service/tests/test_review_hotspot.py`。
7. **P2-4（中）Tavily 消息时间与合并**：热点 Tavily 查询请求 `include_published_date`；`parse_news_time` 保留 ISO 规则并增加 RFC-2822 回退（无时区按 UTC）；`merge_news` 择优替换时若候选无有效时间则保留 incumbent 的有效时间，避免已解析的财联社／东财时间被覆盖为 NULL。
8. **P3-1（低）内部错误不外传**：新增 `web/app/api/_lib/safe-error.ts` 做日志脱敏（密钥、Bearer、URL 凭据、token 等）；`web/lib/llm.ts` 非 2xx 仅服务端记录脱敏后的 base／model／body 摘要并抛固定状态文案；相关 API catch 改为服务端 `logApiError`＋客户端固定中文文案（已知 400／501／502／503／逻辑错误分类与状态码保留），聊天 SSE 错误为固定 `chat_failed` 文案。
9. **P3-2（低）热点查询校验**：`GET /api/hotspots` 的 `limit` 限定 1–200 整数，`date` 校验真实日历日期，非法返回 400；`web/lib/hotspots.ts` 辅助函数同步对 limit 取整钳制、对非法 date 返回空，库层异常 500 用固定文案；保留 date／days 冲突 400 与合法调用。
10. **P3-3（低）基金详情最新快照状态**：`web/app/funds/[code]/page.tsx` 与 `FundDecisionClient.tsx` 将最新评估读取区分 `ok`／`missing`／`error`；error 时显式显示“无法确认是否最新”警示与刷新入口，只有确认最新时才做历史快照判定；旧快照与旧方法警示行为不变。
11. **P3-4（低）自选按钮探测失败**：`web/app/components/WatchButton.tsx` 探测失败保持未知状态并显示可重试错误，不误显成“加自选”或翻转状态；区分已关注、真实未关注、读取失败三态。
12. **P3-5／P3-6（低）首页时间与来源呈现**：`web/app/page.tsx` 按北京时间日期与 `digest.date` 比较，同日显示 `HH:mm`、跨日显示 `MM-DD HH:mm`；`web/app/HotspotFeed.tsx` 渲染全部安全来源（上限 5），使计数与列表一致；取数、排序、日期口径、安全过滤与外链 `rel=noreferrer` 不变。
13. **P3-7（低）搜索页码规范化**：`web/app/search/search-client.tsx` 初始化／URL 同步统一为有限正整数，响应后按总页数钳制并回址，越界重取期间保持 loading；真实空库（`pages=1, items=[]`）仍显示“暂无可浏览的基金数据”，不把空库误判成加载态或越界错误。
14. **P3-8（低）实时缓存 single-flight**：`data-service/app/realtime.py` 在同一把锁内完成新鲜度判定与在飞占位；并发未命中共享一个 leader 的结果或异常，过期缓存仅在存在行情腿且年龄不超过腿数×`LEG_TIMEOUT_S` 时回旧值，超龄等待在飞结果，无腿不回旧值；在飞计数可靠归零并记录峰值。`test_cr9_92_realtime.py` 修正既有跨年日期夹具并新增并发、超龄、无腿、异常共享用例；`test_p2_m8.py` 补限速 flush 用例。
15. **P3-9（低）Tavily 共享 session 生命周期**：`data-service/app/hotspot/pipeline.py` 的 `_tavily` 不再在单次调用 `finally` 关闭共享 `overseas_session()`；会话仅由 `reset_overseas_session` 显式关闭／重建，并发调用互不破坏；`data-service/app/utils/http.py` 仅同步注释。
16. **P3-10（低）限速器 flush 持久化**：`data-service/app/utils/limiter.py` 用 `snapshot_delta` 取增量快照、`commit_snapshot` 仅在写盘成功后推进游标，全程串行 flush；写失败不丢增量，写盘期间新增计数留待下次，无增量不写盘；保留旧 `take_delta` 兼容但 flush 改用快照提交。
17. **P3-1～P3-10 收尾**：`docs/CODE-REVIEW.md` 仅追加本轮发现（不改旧章节）；状态与验证只记本账本；既有 `docs/CONSTRAINTS.md` 正文未发现与修复后契约不一致，未改约束编号或正文。

### 验证与边界

- **最终离线门禁**：`gate1-261`（2027-01-02 01:01 +08，97s）全绿：`tsc --noEmit` 0 错误、Vitest **1577/1577（136 文件）**、DS 离线 **52 套 2023/2023**、docs NEW=0／KNOWN=0/0、selftest PASS（46 判据）、断链 0；回执 `data-service/runtime/gate1-261-0102-0101.out`。此前 `gate1-258`／`gate1-259` 为本轮中间红项读数（新套件直跑入口未输出可解析汇总／UTF-8 编码），修复后不冒充最终状态。
- **新增与定向测试**：本轮每条修复至少补一项回归断言并保留成功路径用例；新增 `data-service/tests/test_review_hotspot.py` 12/12（可直跑并打印 gate 可解析汇总）、`data-service/tests/test_review_fund_report.py` 27/27；Web 新增／更新 request-origin、chat route、各 API route、ChatUI、FundDecisionClient、funds/[code] page、WatchButton、search-client、page、HotspotFeed、llm-stream、hotspots-list 等测试，全量 Vitest 1577 项通过。
- **实现阶段边界（随后已装载）**：实现阶段仅改源码、测试与文档；未改 Prisma schema／migration（仍为迁移 18）、依赖、工具开放清单、调度、LLM 配置、成功响应结构；当时未重建或重启 Docker 容器、未写正式库、未发真实网络或 LLM 请求、未推送。随后按用户明确授权已完成正式装载、真实网络／LLM／正式库写入验证；文档同步随本次 docs 提交完成，推送状态以分支为准，证据见上节。`POST /api/search/click` 的 type／code 白名单与限频属计划中的后置加固，不计入这 17 项，仍保持现状。


## 2026-12-31 晚 热点时间窗、智能助手自适应与基金详情重构（已装载）

用户要求（m04544，批准计划 m04641）：首页显示当天最新几个热点、「近期热点」反映最近一段时间；智能助手占满可用空间并自适应屏幕；对话与基金详情页的信息架构和文案更清楚。本轮不新增依赖、MCP、技能、数据源、评分或图表库，不改基金评估／适配算法、交易或调度；data-service 仅为热点摘要解析消息时间做最小修改。

### 实现与范围

1. **热点时间窗**：首页 `web/app/page.tsx` 调用 `listDigests({date: today, limit: 6, order: "message"})`，只展示北京时间今天，按消息时间倒序、未知排后并标「消息时间未知」，标题「今日热点」，不挂 SSE／抓取。`/hotspots` 使用含今天滚动 7 天（`days=7`）、`limit: 200`，刷新请求 `/api/hotspots?days=7&limit=200`；按 digest 日期分组，同 id 最新内容覆盖、窗口外事件不提示「收到新热点」。`GET /api/hotspots` 支持 `date`、`days` 及 `limit`，`date` 与 `days` 互斥、非法 400，`days` 为 1–30 整数，无参数兼容。真实窗口曾超过 100 行，原上限 100 会静默截断较早日期，因此上限提高到 200 并在副标题写明；当前窗口实际 110 行／6 个有数据日期，全部展示。
2. **消息时间落库与展示**：`data-service/app/hotspot/pipeline.py` 解析带时区 ISO 消息时间，无时区 `YYYY-MM-DD HH:MM[:SS]` 按北京时间，仅日期／非法／空返回 NULL；topic 时间取匹配新闻的最新有效时间，每个来源各自带 `publishedAt`，不回退猜测。新增迁移 `20261231190000_hotspot_digest_published_at` 增加可空 `HotspotDigest.publishedAt` 与 `(date, publishedAt)` 索引；旧行保持 NULL 不回填，读取兼容旧数据。页面卡片和来源分别显示消息时间，未知时显式说明；首页只取今日，因此新行显示 `消息 HH:mm / 汇总 HH:mm`，热点页显示日期。
3. **智能助手**：`web/app/layout.tsx`、`web/app/chat/page.tsx`、`web/app/chat/ChatUI.tsx` 改为撑满可用视口（主区最大 1680），消息与输入内层约 900 居中，移动端上下排列；保留会话历史、流式回复、空态示例与免责声明。连续工具步骤合并进默认收起的 `<details>`「查看取数过程（N 步）」，失败计数与流式当前步可见，正文分隔的工具不合并；摘要卡改为「决策要点」＋可折叠「更多依据」。`web/lib/gateway.ts` 的 `BASE_SYSTEM_PROMPT` 追加呈现契约：直接回答、最多 3～4 个短标题、段落 1～2 句、单层列表、仅 3 个以上对象比较用表格、正文不暴露工具 JSON／内部字段名／大段快照元数据、末尾数据口径含快照 ID／asOf／证据链接，并保留反证、缺口、免责声明与不可信网页边界。
4. **基金详情信息架构与文案**：`web/app/components/FundDecisionClient.tsx` 首屏合并两大结论卡（公开资料是否够用＋与我的条件是否匹配）与当前区间四指标（区间收益／年化收益／最大回撤／年化波动），加风险一行与「怎么看这些数字」折叠；分区导航为结论／与我的条件／历史表现／持仓与公告／资料与费用／数据与来源（无披露时隐藏披露项，持仓仍在页底）；披露改四页签（重仓股／行业配置／定期报告／公告），默认选中首个有数据页签并支持键盘切换；`#facts` 改定义网格，数据质量与来源合并展示。保留空态、历史快照、旧方法警示、档案失败隔离、持仓异常、公告白名单、旧快照行业混期时隐藏占比并提示，以及免责声明与条件式建议口径；不改取数、评估或适配计算。

### 验证与装载

- **测试与门禁**：最终离线门禁 `gate1-256`（2026-12-31 19:13 +08，97s）全绿：`tsc --noEmit` 0 错误、Vitest **1514/1514（135 文件）**、DS 离线 **50 套 1975/1975**、docs NEW=0／KNOWN=0/0、selftest PASS（46 判据）、断链 0；回执 `data-service/runtime/gate1-256-1231-1913.out`。新增 `data-service/tests/test_hotspot_published_at.py` 22/22 通过；Web 新增 `web/lib/hotspot-window.test.ts`、`web/app/api/hotspots/route.test.ts` 并更新首页／热点页／Feed／ingest／list／ChatUI／FundDecisionClient 等测试，定向验证均通过（含上限 200 后 4 文件 41 项、详情 2 文件 42 项），`npx tsc --noEmit` 0 错误。
- **正式重建与迁移**：升级前备份 `dev-20261231-190013.db`（迁移 17、`HotspotDigest` 348 行、完整性 ok）。`docker compose build web data-service` 后重建两容器，正式库应用迁移 18；随后发现真实窗口超过 100 条，将热点页上限调到 200 并只再重建 Web（最终镜像见当前状态）。两容器 healthy，`/api/health` 200／status ok／db ok，迁移 18 无待应用。
- **DS 启动自然补跑（真实副作用）**：DS 重启后因上次尝试与最新摘要均超过 60 分钟，自动触发 `startup-catchup`（`lastAttemptAt=2026-12-31T19:01:52+08:00`，非浏览器验收或手工触发），于 19:04:51 完成（`tookMs=147525`）。这轮是真实新闻抓取与入库：`engine=llm`、`topics=5`、`ingested=5`、`llmCalls=0`，5 条摘要均为降级摘要（note「摘要降级：LLM 未配置或返回空；以下为客观摘录」）；新闻 `raw=70`、`kept=58`、`mergedAway=12`，来源含 eastmoney-news／cls／tavily，`news.ingested=28`、`skipped=6`；过程中部分东财 board 超时后降级新浪，最终 `degraded=false`。**不得宣称本轮未触发真实抓取或未写正式库；也不得宣称实际调用了 LLM 生成内容。**
- **只读浏览器验收**：Chrome headless 在 1440×900、1920×1080、390×844 三视口检查 `/`、`/hotspots`、`/chat`、`/funds/110022`；四页均无横向溢出，仅既有 `favicon.ico` 404，`/api/hotspots/stream`、`/api/hotspots?days=7&limit=200`、`/api/chat/sessions` 均 200。首页「今日热点」仅 6 条：前 5 条带补跑消息时间（18:55／18:45）按时间倒序，其后旧行标「消息时间未知」并显示汇总时间；无更早日期。`/hotspots` 按日期分组为 12-31 20 条、12-30 30 条、12-29 25 条、12-28 20 条、12-27 5 条、12-26 10 条，共 110 条（12-25、12-24 无数据不编造日期组）；无关联基金 22 条显示「暂未匹配到相关基金，仅展示热点内容。」且不禁用抓取；106 个来源折叠；去重 `/funds/<code>` 链接 140 个、产品／股票链接 0；来源展开显示真实消息时间；「刷新」「立即抓取热点」可用且未点击。`/chat` 为空态，三视口布局与无横向溢出已验，但当前没有历史会话，**连续工具步骤折叠的真实浏览器展示未验收，仅由 ChatUI 组件测试覆盖**。`/funds/110022` 核验双结论卡（资料可用／当前条件不适配）、四指标（区间收益 -10.47%、年化收益 暂不可用、最大回撤 25.18%、年化波动 16.63%）、六导航与四页签默认重仓股；点击行业配置后仅切换本地页签并显示旧快照行业混期保护（隐藏占比并提示），无提交、保存或写库。
- **未改边界**：不改评估算法、适配计算、调度、费率税费、账号鉴权或自动交易；不宣称已认证全部基金类型拓扑、真实 LLM 全场景或自然最坏时延。本轮 DS 补跑未实际调用 LLM；`/chat` 工具折叠真实历史展示仅单测覆盖；旧 `gate1-255` 为上限调整前中间读数。`docs/PLAN.md` 记录批准设计，`docs/CONSTRAINTS.md` 追加 C47 并更新索引到 C1–C47，C47 更正 C13 跨日整表替换与 C46 首页旧日期口径，其余约束保持。

## 2026-12-30 晚 首页重构、基金关联热点与全站界面重设计（已装载）

用户要求（m03954；并行延续 m03276／m03380）：取消基金工作台作为默认首页，首页只保留近期热点摘要；自选与持仓合并为独立自选基金；最近评估记录独立；恢复基金关联热点并保留完整热点页；基金详情页重做可读性；参考 B 站网页风格重设计全站 UI。批准计划 m04025。本轮不改数据库 schema／迁移、data-service、评估算法、LLM、费率税费、账号鉴权或调度，不自动交易；旧资产页、`/news` 与共享 `/api/search` 保留可达。

### 实现与范围

1. **首页与热点**：`web/app/page.tsx` 改为“今天市场在关心什么？”紧凑首页，取最近 30 条显示 6 条摘要，只有“完整热点页”入口；不渲染 `HotspotFeed`、不建立 SSE、不在首页触发抓取或同步。`/hotspots` 保留完整 `HotspotFeed`（SSE、刷新、抓取、相关基金、相关文章）并统一外观；热点关联只指向基金详情 `/funds/<code>`，无匹配显示“暂未匹配到相关基金”。未改 Hotspot 接口、调度、数据或 `/news`。
2. **自选基金**：新增 `/watchlist`（`web/app/watchlist/page.tsx`、`FundWatchlistClient.tsx`）与 `web/lib/fund-watchlist.ts`，把基金关注与手动 `FundPosition` 合并在一个页面：基金关注行可看行情与移除，手动持仓区保留新增／修改／删除；行情缺失明确显示“行情缺失”，不伪装为 0。旧非基金自选只在库中保留，不展示、不迁移、不删除。`WatchButton` 新增服务端传入的 `initialWatched`（查询失败为 `null`，不误判），基金详情可加／取消自选，失败不翻转状态。
3. **评估记录**：新增 `/evaluations` 与 `web/lib/fund-evaluation-groups.ts`，最多读取最近 50 条 `FundEvaluation`，按基金代码归并后展示基金数／记录数、最近一次评估入口与可展开的历史核验列表；历史项深链 `?snapshot=<id>` 查看原始记录，不删除、不合并、不改写评估。
4. **基金详情与智能助手**：`/funds/[code]`（`FundDecisionClient.tsx`）首屏改为“先看这两件事”两卡（公开资料是否够用／与你的条件是否匹配），加本页分区导航、近 1 年／近 3 年／成立来切换、评估依据折叠区、历史快照提示与无记录空态；旧口径混期行业数据继续显示警告并隐藏占比。`/chat`（`ChatUI.tsx`）改为桌面上左会话历史／右对话双栏、移动端上下排列，空会话给三个基金示例，保留流式回复、历史会话与不构成投资建议声明。
5. **全站视觉与导航**：`globals.css` 引入 B 站蓝 `#00aeec`／粉 `#fb7299` token 与统一卡片、按钮、标签、空态；`layout.tsx`／`Nav.tsx` 一级入口改为 首页／近期热点／自选基金／评估记录／基金库／智能助手／个人档案，移动端导航横向滚动；`PageBack`、`Skeleton`、各页 loading、`news`、`product`、`search`、`settings/profile` 等统一风格。保留 A 股红涨绿跌与既有语义化结构；不改业务取数逻辑。

### 验证与装载

- **测试与门禁**：最终离线门禁 `gate1-254` 全绿：`tsc --noEmit` 0 错误，Vitest **1465/1465（133 文件）**，DS 离线 **49 套 1953/1953**，docs 基线对账 NEW=0／KNOWN=0/0，selftest PASS（46 判据），断链 0；回执 `data-service/runtime/gate1-254-1230-1855.out`。新增／更新测试覆盖首页、热点、自选基金及合并 helper、评估记录归并、基金详情、自选按钮、导航等。
- **正式重建**：仅重建 Web（`docker compose build web`），新镜像 ID `db11a585e3f7b5683f578ad1508aa73fdddca329c364625bb781a2f9e8209b9e`（tag 仍为 `hotspot-1219-cand`），容器启动于 2026-12-30T10:48:38Z，running／healthy；data-service 未重建（镜像 `4106832840bd379a2ea060a4e0a0fce5791fa972df4e35f7d32204c7917d2784`），running／healthy。迁移 17 且无待应用迁移；真实 `/api/health` 200、status ok、db ok。
- **真实浏览器**（Chrome headless，1440×1200 桌面 10 页、390×844 移动 7 页）：首页只显示 6 条摘要且无 SSE／抓取；`/hotspots` 显示 78 个去重 `/funds/<code>` 链接、0 个产品／股票链接；`/watchlist` 显示 2 只基金与合并持仓区；`/evaluations` 显示“最近 6 条 · 1 只基金”，展开可见 5 条历史快照；`/funds/110022` 两卡、分区导航、窗口切换与旧快照提示正常；`/search` 无分类按钮、共 31232 条基金；`/chat` 空态示例与布局正常；`/settings/profile`、`/news`、`/product/fund/110022` 保留且统一外观。桌面 `scrollWidth=innerWidth=1440`，移动均为 390，无横向溢出；控制台／网络除既有 `favicon.ico` 404 外无报错。
- **降级与边界**：`/watchlist` 当前两只基金行情由 data-service 返回 200 但上游无行情，页面显示“行情缺失”；旧 `/product/fund/110022` 的实时行情刷新在 5 秒预算内未返回，页面显式提示超时且不阻塞静态披露内容。这是既有上游降级行为，本轮未改取数、未宣称上游行情可用。
- **未改边界**：未改 data-service、schema／迁移、评估算法、LLM、真实费率税费、账号鉴权或自动交易；旧非基金自选保留不展示；共享 `/api/search`、旧资产页与 `/news` 仍可达。本轮不宣称已认证真实费率税费、账号鉴权、真实 LLM 全场景或所有基金类型拓扑；历史 `daily-2026-12-30` 同步中断记录保留在 12-30 凌晨章节，本轮未重试或手动触发同步。


## 2026-12-30 凌晨 智能搜索基金专用收口（已装载）

用户明确要求不因搜索收口屏蔽首页热点，且智能搜索只保留基金（原界面列有 7 个分类，见历史会话 m02984／m02986）；批准的计划（m03047）只收窄 `/search` 与对应调用，保留首页热点与 `HotspotFeed`、热点接口／调度／入口及 `/news` 等历史兼容页，不删除、不移动、不屏蔽，也不新增或迁入基金工作台。共享 `/api/search` 与 browse/search 库继续全类型，供 MCP、历史脚本和旧页面兼容；本任务不改 data-service、数据库 schema、鉴权、LLM 或旧的资产页。

### 实现与范围

1. **服务端固定基金类型**：新增 `web/lib/search-api.ts` 的 `handleProductSearch(req, lockedType?)`，集中原 `/api/search` 的参数解析、browse/search 查询、排序与错误处理；`lockedType="fund"` 时直接固定类型，忽略请求 `type`。旧 `GET /api/search` 复用该函数且保留全类型默认与显式 type；新增 `GET /api/funds/search` 调用 `handleProductSearch(req, "fund")`。浏览、查询与排序只返回基金。新增路由测试覆盖专用入口忽略 `type`、排序与 500，以及共享入口全类型／旧 `stock` 兼容。
2. **搜索页与缓存收口**：`web/app/search/search-client.tsx` 移除分类切换和 type 状态，固定请求 `/api/funds/search`、显示与缓存 `type=fund` 结果；旧 `type` 深链与 URL 只保留 `q/sort/page`，旧 `all` 搜索历史、混入非基金的历史缓存按未命中处理，刷新及写缓存只存基金。点击结果固定提交 `{type:"fund"}` 到 `/api/search/click` 并进入 `/funds/<code>`。搜索页、loading、`Nav` 与首页浏览链接文案改为基金；`web/lib/provenance.ts` 仅同步注释。
3. **热点与文档**：未改动任何 Hotspot 实现、接口、调度或入口；当前首页仍是基金工作台，未渲染 `HotspotFeed`，也未新增热点区。`docs/CONSTRAINTS.md` 新增 C46 守护上述边界，`docs/PLAN.md` 记录已批准方案，README／AGENTS 与项目规则同步约束计数到 C1–C46。

### 验证与装载

- **测试与门禁**：`tsc --noEmit` 通过；定向 12 文件 99/99（含搜索页 8、专用路由 3、共享路由 2），其余相关基金页面／接口套件通过。最终离线门禁 `gate1-249` 全绿：Vitest **1300/1300（122 文件）**、DS 离线 49 套 **1952/1952**、docs NEW=0／KNOWN=0/0、selftest PASS（46 判据）、断链 0。
- **正式重建**：仅重建并启动 Web 容器（`docker compose up -d --no-build --no-deps --force-recreate web`），新镜像 ID `c721745c14fc50be52576a8593a71200de755ee3497d9a6220cf5aa9e13f4eaa`，启动于 18:02:17Z；DS 未重建，镜像 `84f29da7ad56dabbeb3aa151bb982add2148ff09c00d827a43860c64c37008f3`，仍启于 16:04:20Z。两容器 running／healthy，迁移 17 且无待应用迁移，真实 `/api/health` 200／status ok／db ok。
- **正式 HTTP 验收**：`/api/funds/search?type=stock&browse-sort=name&order=asc&pageSize=5` 返回 200、browse=true／type=fund／total=31232、5 条均为 fund；带 `type=stock&q=110022` 只返回 110022 基金，`q=贵州茅台` 为 0 条；旧 `/api/search?type=stock&q=贵州茅台` 仍 3 条 stock（含 600519），默认 `/api/search?q=贵州茅台` 仍含股票；旧 browse 仍返回 stock。说明服务端锁定、深链过滤与共享库兼容同时生效。
- **真实浏览器**：Chrome 159 headless 打开 `/search?type=stock&q=110022&sort=relevance`，hydration 后 URL 规范为 `/search?q=110022&sort=relevance`，只展示 1 条基金结果、无分类按钮；点击后真实进入 `/funds/110022`（h1 为基金名与代码），网络请求为 POST `/api/search/click`，body 的 `type` 为 `fund`。另一标签打开浏览深链 `type=stock&sort=changePct:desc&page=2`，URL 去掉 `type`，显示 `共 31232 条`、20 条均为基金且分页正常，无网络失败。
- **热点保留**：`/api/hotspots?limit=3` 返回 200（date/rows，3 行）；`/api/hotspots/status` 200、running=false、runs=1、lastResult 为当日 startup-catchup 已完成（5 主题、engine=llm、degraded=false），盘前／盘后任务仍在。仅证明热点接口与调度状态可用；当次首页没有热点区块，不宣称视觉恢复。
- **真实写入**：真实点击经既有 `/api/search/click` 向正式库 `SearchClickLog` 写入 1 行（query=110022、type=fund、code=110022），该表会参与搜索点击排序权重；未改写评估、持仓或档案。
- **装载副作用**：02:00 的定时 `daily-2026-12-30` 同步由旧 Web 进程（ownerPid 118，18:01Z）启动，02:02 重建 Web 时被中断；`/api/health` 显示 `refresh.outcome=interrupted`、`refresh.persistedOutcome=running`，并提示按中断展示。未擅自重试或手动触发同步。
- **未改边界**：未改 data-service、数据库结构、鉴权、LLM、旧资产页或热点代码；首期基金范围、真实费率／税费与账号鉴权边界不变。本轮没有宣称首页热点区恢复显示，也没有宣称真实库无写入。

## 2026-12-29 夜间 基金残余边界复核与修复（已装载）

用户要求解释上轮列出的五项未闭环边界并评估整改；批准后实施已证实缺陷，不新增费率／税费计算或账号鉴权功能，不加表／端点，不自动交易。正式库仅只读核对；真实 LLM 与实网抽样均在独立过程／临时库完成，不写正式持仓、档案或评估。

### 根因、修复与实测

1. **真实 LLM 基金对话**：前两轮隔离真实模型对话发现，模型收到 `evaluate_fund` 结果却只能推测快照，因为工具载荷超限时删错了字段。`web/lib/serialize-tool-result.ts:187` 的 `dropLowPriority` 按优先级升序从头删，与注释要保留高优先字段相反；改为按反向保留顺位从低优先删起（未列字段最先，最高优先的 `snapshotId`／`evidenceUrl`／`assessment` 等最后），补基金大载荷第 5 个测试，覆盖合法 JSON≤4000、核心字段保留、未知 `debugTrace` 最先删除、仅低优先字段进入 `omitted`。修复后同步到独立副本并核对源码 SHA256，清临时构建缓存，真实 `/api/chat` 1 次：HTTP 200、25.189s、`done=true` 为末事件且 error／warn 各 0；3 次真实工具调用为 `evaluate_fund`／`get_fund_positions`／`load_skill`，`evaluate_fund` 2820 字符合法 JSON，快照、证据链接、适配、条件、日期与三窗口业绩保留，`omitted` 恰为末尾 6 个低优先字段。真实模型另生成可选摘要：上游 JSON 调用 HTTP 200、7.811s、`completion_tokens=2402`；SSE `summary_pending → summary(ok=true,kind=decision,tookMs=7816) → done`，摘要写入隔离库 2204 字符且与 SSE 深比较相等。最终回答 3200 字符，所引快照号、链接、收益／回撤／百分位与工具载荷一致，指出成本集中度按已录成本约 100% 与用户口述 20% 的差异，不编造当前净值或盈亏；最终 assistant 与 SSE delta 拼接、库记录一致，档案／持仓／快照未被改写。累计真实 `/api/chat` 3 次（含前两轮基线与受控注入摘要 HTTP 500 的失败路径），无重试；最后 1 次正常成功路径验证完成。
  回执目录 `web/runtime/fund-llm-e2e-1229/`（gitignored）含 `REPORT.md`、`retest_validation.json`（40/40）与事件／回答摘录。
2. **基金类型实网抽样**：独立两轮、每轮新进程与新 provider、每次缓存为空、共享该轮 limiter，共 **10 类 10 只**真实调用且 10 只均返回 dossier，总墙钟 220.238s；第一轮 4 只、第二轮 6 只，停止时东财处于冷却／受限流约束，未再扩大请求或重试。5 只 supported-schema 样本：000082 股票型、000001 混合型-灵活、000051 指数型-股票（ETF 联接）、000015 债券型-长债，均 `ok／supported=true／gaps=[]`；028004 混合型-偏债为真实短历史样本，修复后复测 20.732s、`ok／degraded=false`，仅保留短历史导致无 1y／3y 的缺口。另 5 只被显式范围拒绝而非评价成功：000198 货币基金（仅展示，真实净值腿失败并记录缺口）、000041 QDII、005215 FOF、160105 LOF、028251 名称含 REITs 的指数基金（数据源分类为指数型-其他，仅确认其触发现有范围拒绝，不认证为纯 REITs 资产）。未新增场内 ETF 实网样本；样本只证明这些对象与路径，不代表每类所有拓扑、短历史或全部缺口组合。回执 `data-service/runtime/fund-live-samples-1229/`（gitignored）。
3. **80 秒预算与慢线程**：`data-service/app/utils/timeout.py` 修复名额提前释放：被放弃线程真正存活期间仍占用 inflight／abandoned 名额，线程 `finally` 在主锁内标记完成并释放一次；线程启动失败由发起方原样返回名额；`join` 超时只放弃等待，不释放名额、不虚假取消。阈值 12／40 与 `/health` 字段不变。真实主应用 ASGI 探针中 12 个受控阻塞请求超时后仍占满 12 名额，`/health` 即时 200、计数归位前拒绝第 13 个且不建线程，释放后名额归零且新请求成功；启动失败单独覆盖。`AkshareProvider` 在真实 `FUND_DOSSIER_BUDGET_S=80.0` 下由受控阻塞腿跑满实际 80.0s，五独立腿均进入后按总预算返回 `partial`，6 条缺口显式，无编造业绩／同业值，晚到结果写缓存被拒且缓存无残留。回执 `data-service/runtime/fund-runtime-probe-1229.json`。这是受控探测跑满真实预算路径，不等同真实上游自然撞满 80s 或持续多请求压力测试；未宣称后者。
4. **实网新发现的空表误计熔断**：`data-service/app/providers/akshare_provider.py` 对东财行业配置空记录表的精确异常（含 `Length mismatch` 与 `Expected axis has`）在请求计数前映射为空；报告与人事公告空表（含 `Expected axis has 0 elements`）改经有界 helper 只映射该已知无记录形态，其他异常仍计入失败。`get_fund_report` 区分正常空报告／行业与真实失败：合法空结果可成功缓存，真实异常仍报错并保留原因。否则正常空表会被当成源故障，触发全局冷却并污染后续基金。028004 修复后全新 provider 实测不再出现该异常及熔断，报告／公告／行业为空无数据行、无虚假缺口；000015 行业真未披露与空表映射的语义区分保留。本轮未重新实网调用 000015 验证计数，由追踪单测守护。

### 验证与边界

- 定向验证：`test_p6_fund_report.py` 23/23、`test_fund_dossier.py` 61/61、`test_cr9_45_inflight_cap.py` 18/18、`test_cr9_45_health_async.py` 22/22、`test_p2_m8.py` 160/160；`serialize-tool-result.test.ts` 5/5，`tsc --noEmit` 通过。
- **最终离线门禁**：`gate1-247`（2026-12-29 22:57 +08，97s）全绿：tsc 0 错误、Vitest 1293/1293（120 文件）、DS 离线逐套 49 套 1952/1952、docs 基线对账 NEW=0／KNOWN=0/0、selftest PASS（46 判据）、断链 0；回执 `data-service/runtime/gate1-247-1229-2257.out`。此前 `gate1-246`（22:40，100s）为中间读数，不冒充最终状态。
- 正式重建与装载：Web 新镜像仅重建该服务，DS 新镜像包含看门狗与 provider 修复；`docker compose up -d --no-build` 后两容器 healthy。只读核对 `/api/health` 200／status ok／db ok，DS `/health` 200／status ok／version 0.5.0／watchdogs 为 0／cap 12／ingest token configured；正式库 `integrity_check=ok`、17 条已完成迁移，仍为 6 条 110022 评估（1 ok、5 历史 partial）、`FundPosition` 0、`UserProfile` 1；首页与最新快照详情页 200。无新正式写入或配置变更。
- **真实费率、销售服务费与税费**：不是取数遗漏的确定性代码 bug，而是尚未建模的财务事实。当前只核验基金层面的部分费用披露，销售服务费可能缺失、申购／赎回／持有期优惠与税率均未按账户真实成交核验，故保留显式 caveat，不填猜测默认值，也不做税前／税后收益、份额批次或跨基金税务。实现需真实合同／费率表、交易规则与适用税制证据，不能以定期报告摘要替代；本轮不擅自扩展。通用基金业绩仍为分红再投资复权净值，不等于投资者到手收益。
- **账号鉴权与限额**：产品当前定位只给本机／Tailscale 自用；Origin 校验与写入 token 是基础保护，不是用户登录、会话隔离、授权或完整限流。正式部署仍只绑定回环／Tailscale，不暴露公网；开放公网、上云或多用户前单独立项补账号、高成本接口限流、访问审计等。本轮不新增半套 auth。
- 其他真实验证限制保留：LLM E2E 只覆盖一个已装载成功场景与先前失败路径，未穷举模型、UI、并发或所有工具；可选摘要不是必达 SLA；实网样本外部依赖可失效；自然 80s、长期高并发慢线程、存储耗尽等未压测。监控名额满时仍会拒绝新请求，需重启恢复，这是现有明确边界。没有因上述残余边界宣称全部实网认证。

## 2026-12-29 个人基金收口（已交付）
## 2026-12-29 晚间 基金体验修复（已装载）

以下保留 2026-12-29 晚间体验修复的历史证据。需求来源：用户批准立即落地基金体验修复、完整验证、更新 Docker 正式容器并提交推送（m01324）。基线 5599677；该轮不改变个人基金研究／决策辅助边界，不新增表、端点或自动交易。

### 本轮修复

1. **快照核验时间与复用门禁**：迁移 `20261229220000_fund_snapshot_verified_at` 为 `FundEvaluation` 增加非空 `verifiedAt`，旧行回填 `createdAt` 且不改变 `createdAt`，保留唯一 `(code,methodologyVersion,inputHash)` 并新增 `(code,verifiedAt)` 索引。仅最新快照同时满足方法为当前 `fund-facts-v1`、`status=ok`、`verifiedAge` 在 `[0, 6h)` 且按事实日期不陈旧才复用；`partial`、旧方法、过期或越界一律重新取数。同事实默认复用返回 `reused:true／outcome=reused`；`refresh:true` 是强制重取并用同一事实只刷新 `verifiedAt`（`outcome=verified`，`createdAt` 与快照 ID 不变）；新事实形成新 hash 并保留旧行（`outcome=created`）。读取按 `verifiedAt` 倒序。
2. **坏快照与降级档案**：`assertFundDossier` 深度校验事实结构，损坏或版本不符的快照由页面显式提示，不能展示旧事实或误当当前；详情深链指定的快照不存在／不属于该基金／读取失败时保留持仓区但隐藏旧快照事实。个人档案读取失败或 `degraded=true` 时，档案适配不得使用默认期限／风险／回撤，三项显示读取失败并阻断适配。
3. **持仓日期时区**：编辑回填与提交统一按北京时间自然日处理，消除东八区零点经 UTC 截取后回退一天；持仓读写失败与输入错误分开提示。
4. **API 错误分类与脱敏**：持仓输入错误由 `FundPositionValidationError` 识别并返回 400；其余保存、读取、删除故障各返回通用 500，不回传底层异常详情。评估取数错误返回 502，其他服务错误 500；原有跨站 Origin 检查保留，但它不是账号鉴权。
5. **DS 事实取数有界并发与缓存降级**：基金事实六腿改为有界并发，五条独立腿先并发，`rank` 在 `overview` 识别支持类型后启动；`FUND_DOSSIER_BUDGET_S=80.0` 为总预算，到期即返回已收集事实，关闭写闸门并取消未完成工作，晚到结果不得写入或续期缓存。仅某腿失败或超时时，可用该腿最近一次成功结果兜底，最大年龄 `FUND_DOSSIER_GRACE_MAX_AGE_S=24*3600`；失败记录、缺口说明缓存年龄和北京时间，来源加 `cache:` 前缀，整包标为 `partial／degraded=true`。超过 24 小时不使用，失败或超时不延长缓存。事件/持仓等缺口显式保留，不冒充完整事实。
6. **工具与技能同口径**：基金工具和技能提示当前方法、最近核验时间、三态结果与旧方法须 refresh；旧方法评估明确提示口径已过期，不能冒充当前。
7. **守护测试**：新增或补齐评估服务、评估与持仓路由、详情决策组件、持仓面板、详情页与首页测试；DS 基金事实原生脚本从 52 项增至 60 项，覆盖并发预算、依赖启动、缓存年龄边界、失败与晚到不回写。Web 新测试为 `fund-evaluation-service.test.ts` 31 项、`api/funds/evaluate/route.test.ts` 26 项、`api/funds/positions/route.test.ts` 26 项、`FundDecisionClient.test.tsx` 9 项、`FundPositionPanel.test.tsx` 2 项、`funds/[code]/page.test.tsx` 6 项、`app/page.test.tsx` 4 项。

### 验证读数

- **最终离线门禁**：`node scripts/gate.mjs --offline` 全绿（`gate1-245`，2026-12-29 22:04:02 +08，98s）：tsc 0 错误、Vitest 1292/1292（120 文件）、DS 49 套 1945/1945、docs `NEW=0／KNOWN=0/0`、selftest PASS（46 判据）、断链 0；回执 `data-service/runtime/gate1-245-1229-2204.out`。原先离线回执 `gate1-244` 是文档同步前读数。定向 DS 脚本 60/60 通过，退出码 0；仅出现预期内的行业截面被阻断日志。
- **真实正式容器全链路**（同一新建镜像，未改配置、未造故障）：首次 21:54:57 评估 110022 耗时约 32.0s，返回 HTTP 200／`ok:true`／`created`，但事实为 `partial／degraded=true`，定期报告腿被东财 DNS 失败阻断，行业配置缺口与失败解释如实返回；21:55:37、21:56:16 及后续至 21:58:16 的请求均在约 0.6–0.8s 返回新 `partial` 快照，报告腿处于上游冷却，公告人事分别以 38、78 等秒年龄的成功缓存兜底，缺口记录缓存年龄与时间，整体不伪装完整。五次 `partial` 均由真实上游结果产生。
- **恢复后完整事实与复用**：上游冷却恢复后，21:59:12.395 发起的评估耗时 5.498s，返回 200／`ok:true`，快照 `cmy8rvhpg0005ln3clf00ew7n`，`createdAt=verifiedAt=2026-12-29T13:59:12.395Z`、`outcome=created`、`reused:false`、`status=ok`、`degraded=false`、`gaps=[]`，七项来源均为真实 akshare（概况、净值、同类排名、持仓、定期报告、行业配置、人事公告）。立即不刷新再评估：28ms，`reused:true／outcome=reused`，同一快照且两时间不变。随后 `refresh:true`：441ms，`outcome=verified`，同一快照、`createdAt` 不变，`verifiedAt=2026-12-29T13:59:23.230Z`，事实仍 `ok` 无缺口。
- **正式库落盘**：验收后正式 `/data/dev.db` 检查 `integrity_check=ok`，17 条迁移已应用；`FundEvaluation` 共 6 行（1 条 `ok`、5 条 `partial`，全部为 110022 真实历史），最新 ID 与上项一致；`FundPosition` 0 行，`UserProfile` 仍只有既有默认 1 行。未删除或改写历史。
- **页面与接口负向探针**：正式首页 200，含最近核验与生成评估入口；最新快照详情页 200，含最近核验、生成评估时间、数据缺口与来源清单，不出现旧缺口、失败兜底或旧方法告警；不存在的快照或把该快照放入其他基金深链，页面以 200 返回明确的不存在／不属于该基金说明且不显示旧事实。评估非法代码、无效 `refresh`、持仓空输入／非法删除代码返回明确 400；跨站 Origin 返回 403；持仓读取为空。上述只读与拒绝请求未制造持仓、未污染正式数据。

### 仍未实测的边界

- 本轮真实联网与容器验收集中在 110022；完整事实、快照复用与强刷、历史留痕已真实走通。其他基金类型、短历史、全部缺口组合仍以合成测试／契约为主，不宣称逐类实网认证；真实 LLM 的基金对话端到端仍未验证。
- 80 秒总预算、后台慢线程持续占用与竞态顺序由受控测试及写闸门保护；真实上游本轮最慢约 32 秒、恢复后 5.5 秒，未把预算自然跑到 80 秒，也未做持续慢请求压力测试。缓存兜底真实发生，但属于上游失败／冷却后的优先成功结果，不等同 80 秒超时已经实测。
- 同事实首次并发的预设结果是数据库仅一行；`persistFundDossier` 仍为先查后 upsert，两个同 hash 首写请求极低概率都汇报 `created`，不改变数据或后续复用。该小竞态本轮未改，属单用户本机低概率残留；不得据此宣称强一致三态分类。
- 申赎费、销售服务费、税费与真实交易成本仍未核验，组合市值／归因／自动交易未实现；无账号鉴权与完整限流的边界不变。此前收口章节的历史交付条件和真实验证读数保留为当时记录，设备数量、镜像标签、数据行数等现值以上文为准。


需求来源：用户将投资评估收口到个人基金（`m00042`），要求收集并评估相关信息、提供投资建议前的条件式分析（`m00167`）；批准方案后实施。提交 `8194e24`（35 files，+4302/−181），未改写历史。

### 交付内容

1. **范围与定位**：首期评价范围限定场外开放式股票型／混合型／指数型（含 ETF 联接）／债券型；货币基金仅展示；QDII、FOF、REITs、场内 ETF、LOF 暂不评价。仅做研究与决策辅助，不自动投顾、不自动交易。
2. **基金事实（DS）**：新增 `GET /fund/dossier`。返回身份、分红再投资复权净值业绩（1 年／3 年／成立以来总收益、年化、年化波动、最大回撤与修复、窗口观测数）、同类收益百分位、持仓／行业配置／定期报告／公告、缺口与来源；单腿失败写缺口不阻塞其余事实，整体失败返回 `status=unavailable`，非法代码 400；不写业务库。
3. **事实评估与个人适配（Web）**：`web/lib/fund-facts.ts` 校验事实并区分完整／部分／不可用；`web/lib/fund-evaluation.ts` 以 `fund-facts-v1` 生成可追溯快照，事实按 `(code, methodologyVersion, inputHash)` 幂等保存；读取时用当前档案与持仓重新计算适配，不回写事实。交付时复用只判创建时间且不区分 partial，同日晚间已改为按当前方法、完整状态、最近核验与新鲜度门禁复用，见晚间章节。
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
- 对话路由与工具注入有单测；**未做真实 LLM 的基金对话 E2E**。收口交付时正式库只有默认个人档案且未录入持仓／评估快照，因此真实用户适配结论尚未产生；晚间真实评估后的正式库现值见「当前状态」。
- 基金整体业务未核验收申赎费率、销售服务费与税费；同类样本按数据源分类，不同基金报告期可能不同；未验证组合市值、收益归因、分红流水或自动交易。
- 无用户账号体系与完整鉴权；仅本机回环与 Tailscale 使用，origin 守卫挡不住本机脚本或 curl。完整鉴权和高成本接口限流仍是对外开放前置。
- 过期的统一判据是北京自然日相差超过 10 天或日期无效／未来；旧快照过期会阻塞适配，但不会自动刷新事实，用户需重新生成评估。

### 收口时复核发现与测试盲区（同日晚间均已修复，保留当时证据）

| 项 | 证据与影响 | 状态 |
|---|---|---|
| 持仓日期编辑回退一天 | `web/app/components/FundPositionPanel.tsx:46` 用 `confirmedAt.slice(0,10)` 取 UTC 日期回填；`:71` 以 `${date}T00:00:00+08:00` 提交。东八区零点换成 UTC 是前一天，保存后再次编辑会逐次少一天 | 已修（晚间第2、7项；FundPositionPanel 组件测试） |
| 快照复用与时间元数据不一致 | `web/lib/fund-evaluation.ts:173-181` 只判 `createdAt` 在 6 小时内且状态非 `insufficient`，不校验 `methodologyVersion`、`asOf` 新鲜度，`partial` 也可复用；同 hash upsert 用 `update:{}` 不刷新 `createdAt`，而 `evaluateFund` 返回 `reused:false`，详情页提示“重新获取并保存”与元数据不符 | 已修（晚间第1、7项；verifiedAt 迁移与评估服务／路由测试） |
| 事实结构校验偏浅 | `web/lib/fund-facts.ts:150` `assertFundDossier` 只查 code／status／gaps／sources／identity／performance 对象与 windows 数组，未校验 disclosure、asOf 类型、窗口数值与 peer／identity 具体字段；上游结构漂移可穿透到页面 | 已修（晚间第2、7项；深度校验及坏快照测试） |
| 档案降级未阻断适配 | `assessFundSuitability` 不消费 `profile.degraded`；默认档案只在界面警告，缺字段仍落到 `needs_information`，用户可能把默认值当成真实条件 | 已修（晚间第2、7项；档案降级阻断适配及组件测试） |
| 持仓写异常误报客户端错误 | `web/app/api/funds/positions/route.ts:17-26` 把全部保存异常（含数据库故障）返回 400，而不是区分输入错误与服务端失败 | 已修（晚间第4、7项；输入错误 400，其余脱敏 500，三路由测试） |
| 事实取数最坏时延未知 | `data-service/app/providers/akshare_provider.py:1187-1319` `get_fund_dossier` 六腿串行，可能超过 Web 请求的 180000ms 超时；全部依赖 akshare，无腾讯／新浪备用链；未做最坏时延实测 | 已修串行与无总预算（晚间第5项：80秒并发预算、依赖启动、24小时缓存兜底与晚到写闸门）；真实最坏墙钟仍未压测 |

- **Web 测试缺口（收口时）**：当时 `web/lib/fund-evaluation.test.ts` 的 11 项只测 `fund-facts.ts` 纯评估／适配，不测 `fund-evaluation.ts` 的取数、复用、hash、upsert；`fund-portfolio.test.ts` 5 项只测输入解析与成本；`/api/funds/**`、`FundDecisionClient`、`FundPositionPanel`、`fund-positions.ts` 无直接测试。DS 基金套件当时为原生脚本 52 项（28 个 `def test_*` 加参数化），`pytest --collect` 为不同收集口径，门禁直接跑脚本。晚间新增的 Web 服务、路由、组件、页面测试与 DS 60 项守护见上一章节。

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
