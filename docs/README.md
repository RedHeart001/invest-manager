# Invest Manager 文档导航

> 统一入口：30 秒知道项目是什么、去哪里找什么。逐项状态只在 [FIX-LEDGER.md](FIX-LEDGER.md) 维护。

## 项目是什么

个人投资理财辅助 Agent：热点推送 / 智能搜索 / 产品详情页 / 金融分析 Agent。

- **web/**：Next.js 15（App Router）+ React 19 + Prisma/SQLite；界面 + BFF，唯一对外端口和唯一写库方。
- **data-service/**：FastAPI 取数服务，**不写业务库**（业务库只有 web 写）；同步状态、美股任务、热点状态与刷新摘要等运行态落在 `.gitignore` 内的 `runtime/`。Compose 网络内 `expose 8000`，不发布到宿主机；采集结果经 HTTP 回调 web 落库。
- **LLM**：OpenAI 兼容端点（DeepSeek/GLM）；深度研报现行走 `custom-multichar` 五角色链，TradingAgents native 未接入。
- **数据源**：akshare（东财/腾讯/新浪）、Tavily、yfinance 等，走多源降级。

## 当前短摘要

> **本页现值的取样时刻＝2026-12-08 18:25（工程卫生收尾门禁后；容器身份与正式库读数沿用 15:45 现查）。再读本页，先按「常用命令」重查，不要当实时状态。**

- **一句话**：P0–P7 主功能已完成；round4 七套、真实 LLM／研报、E-调度 11-25 与 11-30 四项已过；E-数据转来源健康账。最新完整门禁 `gate1-166-1208-1824.out` 全绿——tsc 0、Vitest 777/777（77 文件）、DS 46 套 1771/1771、docs `NEW=0／KNOWN=0/0`、断链 0、selftest PASS 46。CR10-55 已装载并复探通过；CR10-54 已完成正式装载与真实浏览器两组复现。工作区已清理 2,057 个测试临时目录，离线门禁的临时文件统一收进 `.tmp/gate`（C43）。
- **正式运行**：DS `wp1-4-1206-cand`（`ae125dbd52f9`），Web `cr1055-1208-cand`（`d2e2de1d3bfb`）；第一回退＝DS `cr1053-1203-cand`（`87f6e07eda57`）／Web `cr1054-1206-cand`（`327ab5cb851a`）。**12-06 19:47 四包双服务装载；12-08 15:35 Web-only 切到 CR10-55 候选**；均 `healthy`、`RestartCount=0`，DS 启动时刻未变；正式库 `integrity=ok`、16 表、`Product=45,924`、`HotspotDigest=123`、迁移 12；装载后冒烟 8/8；CR10-55 两条 API 判据通过。12-06 的隔离 35/35、`compare` 18 PASS／2 FAIL（Web 有意切换、CR10-53 第 11 条）为切换前读数。
- **当前代码项**：**CR10-55 单类页误报已装载并复探通过**——`staleNotes` 增 `scope`，单类页只报本类，全量页行为不变；定向 57/57、全量 Web 777/777、tsc 0，负向验证可精确翻红；12-08 15:34 构建 `cr1055-1208-cand`、15:35 Web-only 装载，`hk` 单类页不再串他类、全量页仍报 stock／bond `failed`，冒烟 8/8。**CR10-54 已闭**：`8dc72d6`，ChatUI 12/12、全量 Web 772/772、门禁 `gate1-164-1206-2039.out` 全绿，正式 Web `cr1054-1206-cand`，A→B 与删除流式中当前会话两组通过。见 [12-08 记录](history/2026-12-08-W4单类页误报修复与B2上传加固.md)、[CR10-54 装载与复现](history/2026-12-06-CR10-54装载与真实浏览器复现.md)。
- **已闭与边界**：CR10-52 两层（12-01）、CR10-53 真实开机验证（12-05）、周末星期门（12-05）、CR10-54（12-06）、**CR10-55（12-08 装载复探）**均已结清；**CR10-29 只结清跨日判据**（12-03），自然取消／竞态未取得、转被动观察；W1 正式代理决策保持为空，远程 A 12-01 已暂缓；**W4 已由 12-07／12-08 自然命中并由 CR10-55 收口**；R21 准点／连续多日仍属被动观察，不占待办。**12-06 四包已装载，但生产自然分支未验**：WP1 经理失败、WP2 实际 FC 会话归属、WP3 真实事件源失败未取得；WP4 真实 Chrome 取得会话列表、A→B、删除当前会话与空态，根 loading、列表加载失败重试、删除失败分支未取得；CR10-54 两组复现与 CR10-55 装载复探均不替代四包自然轮。**旧 verify／accept 栈、容器、测试卷与恢复卷已于 12-08 清理。**
- **异机／异地加密备份（R21）**：B2 ＋ restic 已打通并实证可恢复（12-05 取回 SHA-256 与源全等、独立卷恢复逐表行数全等、零扰动）；宿主机任务 `InvestManager-B2Upload` 每日 **04:30** 上传 03:30 新快照，**只增不删、不做自动恢复演练**。12-06 补传 `9f95f5c5…`；12-08 14:43 补传 12-07 快照 `4f26b9d2…` 后复核被旧脚本误杀，15:14 由加固脚本复核通过并前移台账，远端 **5 份**快照。加固含原生 stderr 隔离、复核重试、`pendingVerification` 与 `backups/upload.log`。运行与恢复步骤见 [backup-runbook.md](backup-runbook.md)。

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
| 查旧收尾计划 | [END_PLAN.md](END_PLAN.md) | 2026-10-23 历史快照，不是现值；其中行号和计数不采信 |
| 跑备份／做恢复 | [backup-runbook.md](backup-runbook.md) | 异机／异地加密备份的运行手册：每日流程、确认方式、恢复命令（含 `--source` 陷阱）、出事处置 |

## 常用命令

- **起 DS**：`cd data-service && SYNC_CATCHUP=off PYTHONPATH=. .venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000`。解释器须为 `.venv/Scripts/python.exe`；dev 不加 `--reload`；**不要手设** `NO_PROXY`（海外源出网由 `app/utils/http.py` 按源族决定，当前代理值为空）。`SYNC_CATCHUP=off` 只关启动补跑，不影响每天 02:00 的 cron；起 DS 前仍须按任务书检查热点日键、同步状态和备份新鲜度，避免未授权外部任务。**启动顺序是先 web 后 ds**：ds 起来约 5s 后会 `GET` web 的 `/api/hotspots/ingest`，web 不在时当天热点补跑直接跳过且不重试。
- **起 Web**：`cd web && npm run dev`。
- **离线门禁**：`node scripts/gate.mjs --offline`。
- **Web 测试**：`cd web && npx tsc --noEmit && npx vitest run`。
- **完整集成**：`node web/scripts/verify-all.mjs`。会写库并可能触发真实行情、热点、研报或 LLM，只能按授权在隔离实例运行，不得直接对开发实例执行。
- **健康检查**：`curl :8000/health`、`curl :3000/api/health`。
- **docs 检查**：`python scripts/docs-scan.py`、`python scripts/docs-scan.py --selftest`。

各套件边界与验收条件见 [FIX-LEDGER.md](FIX-LEDGER.md)「验证门槛（权威现值）」。

## 文档维护约定

- 状态只在 [FIX-LEDGER.md](FIX-LEDGER.md) 更新；本文件只留导航与短摘要。
- 普通旧状态由 Git 保存，不再为每次现值重写生成机械归档和指针。
- [history/](history/) 只保留有长期价值的根因、决策、验收、自然窗口、事故报告与前向任务书；重要报告不做摘要重写。
