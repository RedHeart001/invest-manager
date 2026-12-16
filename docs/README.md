# Invest Manager 文档导航

> 统一入口：30 秒知道项目是什么、去哪里找什么。逐项状态只在 [FIX-LEDGER.md](FIX-LEDGER.md) 维护。

## 项目是什么

个人投资理财辅助 Agent：热点推送 / 智能搜索 / 产品详情页 / 金融分析 Agent。

- **web/**：Next.js 15（App Router）+ React 19 + Prisma/SQLite；界面 + BFF，唯一对外端口和唯一写库方。
- **data-service/**：FastAPI 取数服务，**不写业务库**（业务库只有 web 写）；同步状态、美股任务、热点状态与刷新摘要等运行态落在 `.gitignore` 内的 `runtime/`。Compose 网络内 `expose 8000`，不发布到宿主机；采集结果经 HTTP 回调 web 落库。
- **LLM**：OpenAI 兼容端点（DeepSeek/GLM）；深度研报现行走 `custom-multichar` 五角色链，TradingAgents native 未接入。
- **数据源**：akshare（东财/腾讯/新浪）、Tavily、yfinance 等，走多源降级。

## 当前短摘要

> **本页现值的取样时刻＝2026-12-14 16:35（12-14 08:30 盘前自然轮：B1 第 4 条／A2／A3 三项全过；16:30 盘后自然轮：A1 通过；04:40 R21 第二日＋D2 已回填。容器仍 `r23r24-1212-cand`、双 healthy，但 11:19:59 主机重启与 14:41 整组容器重启（原因未取得）已发生——本轮只改文档，未重新装载）。再读本页，先按「常用命令」重查，不要当实时状态。**

- **阶段**：P0–P7 主功能已完成；**R22 A1–A9 与 R23 B1–B7 已实施、已装载并完成一次真实链路验证**（2026-12-11）；**12-12 五批计划（摘要卡／最新资讯区块／采集账与来源失败上屏／LLM 用量账本／设计稿差异收口）已实施并装载**（正式 DS／Web `r23r24-1212-cand`，迁移 15，冒烟 8/8）。12-13 04:40 首格复核全过：R21 修复后首个自然复跑通过（准点、`EXIT 0`、远端 11 份、`sha256` 一致）；D2 消解（自然 `daily`、`ok=true`）。12-13 02:00 同步 `partial_failed`（stock 断连、补试 `exhausted`），按来源健康账入账。**12-14 08:30 盘前自然轮**：B1 第 4 条（22/22 PASS：停留第 2 页不刷回、出现「有新资讯，回到最新」、点击回第 1 页）、A2（`NewsBriefRun` 新行 `llmCalls=1`、input 4294／output 5098）、A3（`CollectionRun=1`、`startedAtSource="payload"`、`/api/news/feed` 的 `collection` 非 `null`）三项全过。**12-14 16:30 盘后自然轮**：A1 通过（`retention.ok=true`、有 `cutoff`、`trigger=post-market`，四类计数 0 属预期）⇒ **尾款 8/9，只剩 A4（被动）**。**12-14 04:40**：R21 连续第二日通过（`EXIT 0`、远端 12 份）、D2 继续 `daily/ok`；`Product` 45,962→46,002（fund +41/-1，`004076` 下榜），46,002 为新基线。逐项读数见 [执行清单 §9.7](history/2026-12-12-装载后验收尾款与执行清单.md#97-唤醒回执)。
- **正式运行**：DS／Web 均为 `r23r24-1212-cand`（Web `9b18df613236`／DS `6e6959d5a08c`，均 healthy、restarts 0，迁移 15）；第一回退为 `r22r23-1211-cand`。镜像、健康、正式库读数、门禁、备份与 Tailscale 的当前状态与证据见 [FIX-LEDGER.md](FIX-LEDGER.md) 及对应历史记录。
- **边界**：R23 阶段 C 需 7／30 天真实历史，当前不产出趋势或情景；四包生产自然分支、装载后 A 类自然证据（A4）与异地入口仍未闭环，以账本为准。R21 补传已于 12-12 深夜修完并补上（远端 6→10 份），12-13／12-14 04:30 连续自然复跑通过（现 12 份）。

近期事件、根因与验收证据见 [history/](history/) 的 [索引](history/README.md)；逐项开放／半闭／观察项与有效判据见 [FIX-LEDGER.md](FIX-LEDGER.md)；里程碑与真实阻塞见 [PROGRESS.md](PROGRESS.md)。

## 文档地图

| 你要做什么 | 读哪个文件 | 说明 |
|---|---|---|
| 改需求/设计 | [PLAN.md](PLAN.md) | 需求与设计唯一来源 |
| 改代码 | [CONSTRAINTS.md](CONSTRAINTS.md) | 不得回退的约束、跨服务契约、数据源事实和部署约束 |
| 查功能状态与验收欠账 | [FIX-LEDGER.md](FIX-LEDGER.md) | 逐项状态、有效判据、验证门槛的唯一来源 |
| 查里程碑与真实阻塞 | [PROGRESS.md](PROGRESS.md) | P0–P7 与当前里程碑，不复制逐项状态 |
| 查审查发现 | [CODE-REVIEW.md](CODE-REVIEW.md) | 各轮发现原文与误报排除表；近期发现另见 history，现值状态只认 FIX-LEDGER |
| 回顾重要事件 | [history/](history/) | 根因、决策、验收、自然窗口与事故报告；[索引](history/README.md) |
| 评估候选优化 | [BACKLOG-PLAN.md](BACKLOG-PLAN.md) | 候选项的可行性、落地方案与代价，不是当前状态账本 |
| 查性能与冗余优化方案 | [OPTIMIZATION-PLAN.md](OPTIMIZATION-PLAN.md) | 2026-12-16 只读审查产出的优化候选项、最小安全修法与验证方式；不是当前状态账本 |
| 评估 AI 对话与资讯订阅 | [AI-ENHANCEMENTS.md](AI-ENHANCEMENTS.md) | R22／R23 的设计基线、skill 复用边界、全局档案、五领域标签、实施记录与验收样例；A1–A9／B1–B7 已装载并真实链路验证，阶段 C 等历史 |
| 查旧收尾计划 | [END_PLAN.md](END_PLAN.md) | 2026-10-23 历史快照，不是现值；其中行号和计数不采信 |
| 跑备份／做恢复 | [backup-runbook.md](backup-runbook.md) | 异机／异地加密备份的运行手册：每日流程、确认方式、恢复命令（含 `--source` 陷阱）、出事处置 |

## 常用命令

- **起 DS**：`cd data-service && SYNC_CATCHUP=off PYTHONPATH=. .venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000`。解释器须为 `.venv/Scripts/python.exe`；dev 不加 `--reload`；**不要手设** `NO_PROXY`（海外源出网由 `app/utils/http.py` 按源族决定，当前代理值为空）。`SYNC_CATCHUP=off` 只关启动补跑，不影响每天 02:00 的 cron；起 DS 前仍须按任务书检查热点日键、同步状态和备份新鲜度，避免未授权外部任务。**启动顺序是先 web 后 ds**：ds 起来约 5s 后会 `GET` web 的 `/api/hotspots/ingest`，web 不在时当天热点补跑直接跳过且不重试。
- **起 Web**：`cd web && npm run dev`。
- **离线门禁**：`node scripts/gate.mjs --offline`。
- **Web 测试**：`cd web && npx tsc --noEmit && npx vitest run`。
- **完整集成**：`node web/scripts/verify-all.mjs`。会写库并可能触发真实行情、热点、研报或 LLM，只能按授权在隔离实例运行，不得直接对开发实例执行。
- **健康检查**：`curl :8000/health`、`curl :3000/api/health`。
- **docs 检查**：`data-service\.venv\Scripts\python.exe scripts\docs-scan.py`、`... --selftest`（本机 `python` 当前是 Windows Store 占位符，直接跑会报 not found）。
- **真实浏览器验收**：`node test-script/news-browser-b1.mjs`（只读，连本机正式栈；`--wait-sse <秒>` 等真实 `news-event`，等不到如实 SKIP）。
- **回退演练**：`node scripts/verify-rollback-rehearsal.mjs`（会建隔离 compose project 与命名卷，本轮盘不碰正式容器与正式库；`--cleanup <id>` 收拾）。

各套件边界与验收条件见 [FIX-LEDGER.md](FIX-LEDGER.md)「验证门槛（权威现值）」。

## 文档维护约定

- 状态只在 [FIX-LEDGER.md](FIX-LEDGER.md) 更新；本文件只留导航与短摘要。
- 普通旧状态由 Git 保存，不再为每次现值重写生成机械归档和指针。
- [history/](history/) 只保留有长期价值的根因、决策、验收、自然窗口、事故报告与前向任务书；重要报告不做摘要重写。
