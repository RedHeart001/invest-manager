# Invest Manager 文档导航

> 统一入口：30 秒知道项目是什么、去哪里找什么。逐项状态只在 [FIX-LEDGER.md](FIX-LEDGER.md) 维护。

## 项目是什么

个人基金研究／决策辅助 Agent（2026-12-29 起收口到场外基金）：基金工作台与评估快照、手动持仓、基金资讯与对话建议；其他资产仅保留历史页面与取数能力。

- **web/**：Next.js 15（App Router）+ React 19 + Prisma/SQLite；界面 + BFF，唯一对外端口和唯一写库方。
- **data-service/**：FastAPI 取数服务，**不写业务库**（业务库只有 web 写）；同步状态、美股任务、热点状态与刷新摘要等运行态落在 `.gitignore` 内的 `runtime/`。Compose 网络内 `expose 8000`，不发布到宿主机；采集结果经 HTTP 回调 web 落库。
- **LLM**：OpenAI 兼容端点（DeepSeek/GLM）；深度研报现行走 `custom-multichar` 五角色链，TradingAgents native 未接入。
- **数据源**：akshare（东财/腾讯/新浪）、Tavily、yfinance 等，走多源降级。

## 当前短摘要

> 本页只留稳定摘要；逐项状态、验收欠账、自然轮读数、镜像与迁移现值只在 [FIX-LEDGER.md](FIX-LEDGER.md)。**不要从本页读实时运行状态**。

- **阶段**：P0–P7 建设完成；R22 A1–A9、R23 B1–B7、12-12 五批计划、12-17 优化项、12-19 简讯卡片／热点进度与跨日热点列表、12-26 启动补跑新鲜度方案 A 均已实施并装载。R23 阶段 C（7／30 天趋势与情景）待真实历史。
- **运行与验收**：正式镜像、迁移版本、健康、回退目标及最近验收结论以 [FIX-LEDGER.md](FIX-LEDGER.md) 与 [执行清单](history/2026-12-12-装载后验收尾款与执行清单.md) 为准；里程碑与真实阻塞见 [PROGRESS.md](PROGRESS.md)。
- **边界**：个人本机使用，仅回环与 Tailscale 访问；完整用户鉴权与高成本接口限流仍是对外开放前置；四包生产自然分支、A4 摘要卡等被动项保持真实未验状态，不当作已完成。

近期事件、根因与验收证据见 [history/](history/) 的 [索引](history/README.md)。

## 文档地图

| 你要做什么 | 读哪个文件 | 说明 |
|---|---|---|
| 改需求/设计 | [PLAN.md](PLAN.md) | 需求与设计唯一来源 |
| 改代码 | [CONSTRAINTS.md](CONSTRAINTS.md) | 不得回退的约束、跨服务契约、数据源事实和部署约束 |
| 查功能状态与验收欠账 | [FIX-LEDGER.md](FIX-LEDGER.md) | 逐项状态、有效判据、验证门槛的唯一来源 |
| 查里程碑与真实阻塞 | [PROGRESS.md](PROGRESS.md) | P0–P7 与当前里程碑，不复制逐项状态 |
| 查审查发现 | [CODE-REVIEW.md](CODE-REVIEW.md) | 各轮发现原文与误报排除表；现值状态只认 FIX-LEDGER |
| 回顾重要事件 | [history/](history/) | 根因、决策、验收、自然窗口与事故报告；[索引](history/README.md) |
| 评估候选优化 | [BACKLOG-PLAN.md](BACKLOG-PLAN.md) | 候选项的可行性、落地方案与代价，不是当前状态账本 |
| 查性能与冗余优化方案 | [OPTIMIZATION-PLAN.md](OPTIMIZATION-PLAN.md) | 2026-12-16 只读审查产出的优化项、已实施记录与剩余候选（P3-4 未立项）；不是当前状态账本 |
| 评估 AI 对话与资讯订阅 | [AI-ENHANCEMENTS.md](AI-ENHANCEMENTS.md) | R22／R23 的设计基线、skill 复用边界、全局档案、五领域标签、实施记录与验收样例 |
| 查旧收尾计划 | [END_PLAN.md](END_PLAN.md) | 2026-10-23 历史快照，不是现值；其中行号和计数不采信 |
| 跑备份／做恢复 | [backup-runbook.md](backup-runbook.md) | 异机／异地加密备份的运行手册：每日流程、确认方式、恢复命令（含 `--source` 陷阱）、出事处置 |

## 常用命令

- **起 DS**：`cd data-service && SYNC_CATCHUP=off PYTHONPATH=. .venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000`。解释器须为 `.venv/Scripts/python.exe`；dev 不加 `--reload`；**不要手设** `NO_PROXY`（海外源出网由 `app/utils/http.py` 按源族决定，当前代理值为空）。`SYNC_CATCHUP=off` 只关同步启动补跑，不影响每天 02:00 的 cron；起 DS 前仍须按任务书检查热点／同步状态和备份新鲜度，避免未授权外部任务。**启动顺序是先 web 后 ds**：ds 起来约 5s 后会读盘上 `lastAttemptAt` 并 `GET` web 的 `/api/hotspots?limit=1`（最新 digest 的 `createdAt`）；任一在 60 分钟内即跳过启动补跑，两者都陈旧或缺失才触发一次 `startup-catchup`；web 不可达或查询失败时跳过且不重试（`catchUpSkipReason` 有原因）。
- **起 Web**：`cd web && npm run dev`。
- **离线门禁**：`node scripts/gate.mjs --offline`。
- **Web 测试**：`cd web && npx tsc --noEmit && npx vitest run`。
- **完整集成**：`node web/scripts/verify-all.mjs`。会写库并可能触发真实行情、热点、研报或 LLM，只能按授权在隔离实例运行，不得直接对开发实例执行。
- **健康检查**：`curl :8000/health`、`curl :3000/api/health`。
- **docs 检查**：`data-service\.venv\Scripts\python.exe scripts\docs-scan.py`、`... --selftest`（本机 `python` 当前是 Windows Store 占位符，直接跑会报 not found）。
- **真实浏览器验收**：`node test-script/news-browser-b1.mjs`（只读，连本机正式栈；`--wait-sse <秒>` 等真实 `news-event`，等不到如实 SKIP）。
- **回退演练**：`node scripts/verify-rollback-rehearsal.mjs`（会建隔离 compose project 与命名卷，不碰正式容器与正式库；`--cleanup <id>` 收拾）。

各套件边界与验收条件见 [FIX-LEDGER.md](FIX-LEDGER.md)「验证门槛（权威现值）」。

## 文档维护约定

- 状态只在 [FIX-LEDGER.md](FIX-LEDGER.md) 更新；本文件只留导航与短摘要，不复制逐项状态和验收计数。
- 普通旧状态由 Git 保存，不再为每次现值重写生成机械归档和指针。
- [history/](history/) 只保留有长期价值的根因、决策、验收、自然窗口、事故报告与前向任务书；重要报告不做摘要重写。
