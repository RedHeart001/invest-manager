# Invest Manager 文档导航

> 统一入口：30 秒知道项目是什么、去哪里找什么。逐项状态只在 [FIX-LEDGER.md](FIX-LEDGER.md) 维护。

## 项目是什么

个人基金研究／决策辅助 Agent（2026-12-29 起收口到场外基金）：首页今日热点、近 7 天热点页、自选基金（关注与手动持仓合并）、评估记录与基金详情、基金对话建议；`/news` 是旧五领域资讯页，仍可达但非基金专属。其他资产的历史页面与取数能力仍在代码中，部分页面可操作，不是全面下线。

- **web/**：Next.js 15（App Router）+ React 19 + Prisma/SQLite；界面 + BFF，唯一对外端口和唯一写库方。
- **data-service/**：FastAPI 取数服务，**不写业务库**；同步状态、美股任务、热点状态与刷新摘要等运行态落在 `.gitignore` 内的 `runtime/`。Compose 网络内 `expose 8000`，不发布到宿主机；采集结果经 HTTP 回调 web 落库。
- **LLM**：OpenAI 兼容端点（DeepSeek/GLM）。基金助手默认只挂基金工具与个人档案工具，按基金技能注入；旧的 `custom-multichar` 五角色研报链仅保留为历史兼容研报路径，不是当前基金决策路径，也不进基金聊天工具集。
- **数据源**：akshare（东财/腾讯/新浪）、Tavily、yfinance 等，走多源降级。基金事实（复权净值、披露、同类样本）由 data-service 经 akshare 等来源取数，缺口与降级显式返回。

## 当前短摘要

> 本页只留稳定摘要；逐项状态、验收欠账、自然轮读数、镜像与迁移现值只在 [FIX-LEDGER.md](FIX-LEDGER.md)。**不要从本页读实时运行状态**。

- **阶段**：P0–P7 建设完成；R22／R23、12-12 五批计划、12-17 优化项、12-19 简讯卡片／热点进度与跨日热点列表、12-26 启动补跑新鲜度、**2026-12-29 个人基金收口**主链路均已实施并装载；同日晚间基金体验修复已装载；**2026-12-30 智能搜索基金专用收口**已实现并装载；12-30 晚完成自选基金／评估记录独立入口与全站 B 站风格重设计；**2026-12-31 完成首页今日热点、近 7 天热点窗口、智能助手自适应与呈现契约、基金详情信息架构／文案重构**，双服务镜像与迁移 18 已装载（现值以 FIX-LEDGER 为准）。基金首期范围与当前边界见下；R23 阶段 C 仍是历史被动设计，不是当前待办。
- **运行与验收**：2026-12-31 晚正式 Web 与 data-service 均已重建并健康（Web 2026-12-31 19:07 +08 启动，DS 19:01 +08 启动），迁移 18（热点摘要增加可空消息时间与日期／时间索引）；镜像标签沿用 `catchup-1226-cand`／`hotspot-1219-cand`。DS 重启后自然触发了一次启动热点补跑并写入 5 条降级摘要（未实际调用 LLM），时间窗与只读验收读数、具体镜像 ID、回退目标与剩余边界以 [FIX-LEDGER.md](FIX-LEDGER.md) 为准。里程碑见 [PROGRESS.md](PROGRESS.md)。
- **首期基金边界**：场外开放式股票型／混合型／指数型（含 ETF 联接）／债券型可评价，货币基金仅展示；QDII、FOF、REITs、场内 ETF、LOF 暂不评价。评估事实与个人适配分开，缺数据或受限产品不补造分数，空持仓表不等于确认零持仓；不自动投顾、不自动交易。
- **搜索、热点与入口**：智能搜索 `/search` 只展示基金并进入 `/funds/<code>`，无分类切换；专用 `/api/funds/search` 由服务端固定基金类型，共享 `/api/search` 仍供历史兼容调用。首页只展示北京时间今天的最新 6 条热点（按消息时间排序，未知显式标注），不挂 SSE／抓取；`/hotspots` 展示含今天在内的滚动 7 天、最多 200 条，支持 SSE 与手动抓取，无关联基金仍展示热点并轻量说明；热点接口、调度与 `/news` 保留，热点相关区只关联基金。一级入口为 首页／近期热点／自选基金／评估记录／基金库／智能助手／个人档案；`/watchlist` 合并基金关注与手动持仓，`/evaluations` 按基金归并评估记录并可深链回历史快照。旧非基金自选只在库中保留，不展示、不迁移、不删除。
- **其他边界**：个人本机使用，仅回环与 Tailscale 访问；完整用户鉴权与高成本接口限流仍是对外开放前置；四包生产自然分支、A4 摘要卡等历史被动项保持真实未验状态。

近期事件、根因与验收证据见 [history/](history/) 的 [索引](history/README.md)。

## 文档地图

| 你要做什么 | 读哪个文件 | 说明 |
|---|---|---|
| 改需求/设计 | [PLAN.md](PLAN.md) | 需求与设计唯一来源（含 12-29 个人基金收口、12-30 智能搜索收口、12-31 热点时间窗／助手自适应／详情重构已批准章节；更早章节为历史基线） |
| 改代码 | [CONSTRAINTS.md](CONSTRAINTS.md) | 不得回退的 C1–C47 约束（C47 更正 C13 跨日整表替换与 C46 首页旧日期口径；其余保持）、跨服务契约、数据源事实和部署约束 |
| 查功能状态与验收欠账 | [FIX-LEDGER.md](FIX-LEDGER.md) | 逐项状态、有效判据、验证门槛的唯一来源 |
| 查里程碑与真实阻塞 | [PROGRESS.md](PROGRESS.md) | P0–P7、基金收口与当前剩余边界，不复制逐项状态 |
| 查审查发现 | [CODE-REVIEW.md](CODE-REVIEW.md) | 各轮发现原文与误报排除表；只增历史，现值状态只认 FIX-LEDGER |
| 回顾重要事件 | [history/](history/) | 根因、决策、验收、自然窗口与事故报告；[索引](history/README.md) |
| 评估候选优化 | [BACKLOG-PLAN.md](BACKLOG-PLAN.md) | 候选项的可行性、落地方案与代价，不是当前状态账本 |
| 查性能与冗余优化方案 | [OPTIMIZATION-PLAN.md](OPTIMIZATION-PLAN.md) | 2026-12-16 只读审查产出的优化项、已实施记录与剩余候选（P3-4 未立项）；不是当前状态账本 |
| 评估 AI 对话与资讯订阅 | [AI-ENHANCEMENTS.md](AI-ENHANCEMENTS.md) | 2026-12-11 的 R22／R23 设计基线，保留实施与验收记录；资产范围与工具集已被 12-29 基金收口取代，现值以 FIX-LEDGER 为准 |
| 查旧收尾计划 | [END_PLAN.md](END_PLAN.md) | 2026-10-23 历史快照，不是现值；其中行号和计数不采信 |
| 跑备份／做恢复 | [backup-runbook.md](backup-runbook.md) | 异机／异地加密备份的运行手册：每日流程、确认方式、恢复命令（含 `--source` 陷阱）、出事处置 |

## 常用命令

- **起 DS**：`cd data-service && SYNC_CATCHUP=off PYTHONPATH=. .venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000`。解释器须为 `.venv/Scripts/python.exe`；dev 不加 `--reload`；**不要手设** `NO_PROXY`（海外源出网由 `app/utils/http.py` 按源族决定，当前代理值为空）。`SYNC_CATCHUP=off` 只关同步启动补跑，不影响每天 02:00 的 cron，也不关闭热点启动补跑；起 DS 前仍须按任务书检查热点／同步状态和备份新鲜度，避免未授权外部任务。**启动顺序是先 web 后 ds**：ds 起来约 5s 后会读盘上 `lastAttemptAt` 并 `GET` web 的 `/api/hotspots?limit=1`（最新 digest 的 `createdAt`）；任一在 60 分钟内即跳过启动补跑，两者都陈旧或缺失才触发一次 `startup-catchup`；web 不可达或查询失败时跳过且不重试（`catchUpSkipReason` 有原因）。
- **起 Web**：`cd web && npm run dev`。
- **离线门禁**：`node scripts/gate.mjs --offline`。
- **Web 测试**：`cd web && npx tsc --noEmit && npx vitest run`。
- **基金定向测试**：`cd web && npx vitest run lib/fund-facts.test.ts lib/fund-evaluation.test.ts lib/fund-evaluation-service.test.ts lib/fund-portfolio.test.ts app/api/funds app/components/FundDecisionClient.test.tsx app/components/FundPositionPanel.test.tsx app/funds app/page.test.tsx lib/gateway.test.ts lib/gateway-context.test.ts app/api/chat/route.test.ts`；`cd data-service && .venv/Scripts/python tests/test_fund_dossier.py`（离线，原生脚本 60 项；pytest 收集口径不同）。覆盖事实校验、快照复用／核验、API、页面与组件、网关；真实上游与 LLM 未覆盖边界见 FIX-LEDGER。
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
- 设计稿（AI-ENHANCEMENTS、BACKLOG-PLAN、OPTIMIZATION-PLAN）与旧快照（END_PLAN）是历史资料；若与当前基金口径冲突，以本页、FIX-LEDGER 与 12-29 交付报告为准。
