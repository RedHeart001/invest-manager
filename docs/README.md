# Invest Manager 文档导航

> 统一入口：30 秒知道项目是什么、去哪里找什么。逐项状态只在 [FIX-LEDGER.md](FIX-LEDGER.md) 维护。

## 项目是什么

个人投资理财辅助 Agent：热点推送 / 智能搜索 / 产品详情页 / 金融分析 Agent。

- **web/**：Next.js 15（App Router）+ React 19 + Prisma/SQLite；界面 + BFF，唯一对外端口和唯一写库方。
- **data-service/**：FastAPI 取数服务，**不写业务库**（业务库只有 web 写）；同步状态、美股任务、热点状态与刷新摘要等运行态落在 `.gitignore` 内的 `runtime/`。Compose 网络内 `expose 8000`，不发布到宿主机；采集结果经 HTTP 回调 web 落库。
- **LLM**：OpenAI 兼容端点（DeepSeek/GLM）；深度研报现行走 `custom-multichar` 五角色链，TradingAgents native 未接入。
- **数据源**：akshare（东财/腾讯/新浪）、Tavily、yfinance 等，走多源降级。

## 当前短摘要

> **本页现值的取样时刻＝2026-12-12（源代码与文档基线 `0f8ddb6`；容器、健康、正式库、备份与 Tailscale 未在本次重新实测，运行态沿用 2026-12-11 装载后的记录）。再读本页，先按「常用命令」重查，不要当实时状态。**

- **一句话**：P0–P7 主功能已完成；CR10-56 已收口；**R22 A1–A9 与 R23 B1–B7 已实施、已装载、已真实链路验证**（2026-12-11）。首批五领域＝半导体／黄金／AI／稀有金属／红利；A 股／股票与权益类基金范围；全局个人档案＋默认新手；预算与 90 天留存按设计默认值。12-12 又完成两项源码消重（`/api/quote` 复用 `dsGet`、五条 ingest POST 收敛到 `requireIngestToken`），提交 `0f8ddb6`；提交前门禁 `gate1-188-1212-1400.out` 与本轮文档树复跑 `gate1-189-1212-1430.out` 均六步全绿（Vitest **936/936**、DS **1823/1823**）；**该源码未装载**。R23 阶段 C 仍等 7／30 天真实历史。12-11 `daily` 刷新虽结束，但 stock／fund／bond 有失败批次（E-数据来源健康账，不写全绿）。
- **正式运行**：DS `r22r23-1211-cand`（`0f106ad37086`），Web `r22r23-1211-cand`（`680340914918`）；第一回退＝DS `cr1056-1209-cand`（`32857529887d`）／Web `cr1056-1209-cand`（`7af7318f5163`）。**12-11 17:38／17:34（北京时间）装载后双容器 `healthy`、`RestartCount=0`**；Web `/api/health` 为 `status=ok`、`db=ok`，DS `/health` 为 `ok`。正式库 `integrity=ok`、33 表、迁移 14、`Product=45,972`、`HotspotDigest=173`、`NewsItem=52`、`Digest=4`、`EvidenceLink=18`。`daily-2026-12-11` 于 09:00:26 结束：stock 5,931／更新 4,571／失败 13，fund 30,763／24,585／3，bond 1,068／151／6，crypto 249／248／0，hk 4,618／4,551／0；stock／fund／bond 属 E-数据来源健康账。**12-11 14:02 `tailscale status --json` 为 `BackendState=NoState`、无 Tailscale IP、`Online=false`，`serve status` 报 `No serve config`；异地入口未就绪，12-12 未复验**。
- **当前代码项**：**无开放 CR**。CR10-54、CR10-55、CR10-56 均已装载并复探通过。**R22（对话证据化＋全局个人档案）与 R23（五领域标签资讯订阅）已实施、已装载、已真实链路验证**；资讯界面为 `/news`，个人档案为 `/settings/profile`；五角色研报引擎按既定选择保留。12-12 两项去重已提交 `0f8ddb6`，只证源码与离线测试，**未装载容器**。R23 阶段 C 待 7／30 天真实历史。见 [AI-ENHANCEMENTS.md](AI-ENHANCEMENTS.md)、[FIX-LEDGER](FIX-LEDGER.md)。
- **已闭与边界**：CR10-52 两层（12-01）、CR10-53 真实开机验证（12-05）、周末星期门（12-05）、CR10-54（12-06）、**CR10-55（12-08 装载复探）**、**CR10-56（12-09 装载复探）**均已结清；**CR10-29 只结清跨日判据**（12-03），自然取消／竞态未取得、转被动观察；W1 正式代理决策保持为空，远程 A 12-01 已暂缓；**W4 已由 12-07／12-08 自然命中并由 CR10-55 收口**；R21 准点／连续多日仍属被动观察，不占待办。**12-06 四包已装载，但生产自然分支未验**：WP1 经理失败、WP2 实际 FC 会话归属、WP3 真实事件源失败未取得；WP4 真实 Chrome 取得会话列表、A→B、删除当前会话与空态，根 loading、列表加载失败重试、删除失败分支未取得；CR10-54 两组复现、CR10-55／CR10-56 装载复探均不替代四包自然轮。**旧 verify／accept 栈、容器、测试卷与恢复卷已于 12-08 清理。** **CR10-56 冷却／partial amber 未取得自然窗口，仅单测与契约覆盖，不写“两态均已自然验证”。**
- **异机／异地加密备份（R21，以下为 12-11 记录；12-12 结果未复查）**：B2 ＋ restic 已打通并实证可恢复（12-05 取回 SHA-256 与源全等、独立卷恢复逐表行数全等、零扰动）；宿主机任务 `InvestManager-B2Upload` 每日 **04:30** 上传 03:30 新快照，**只增不删、不做自动恢复演练**。**12-09 09:40 上次成功上传，远端在管 6 份快照；12-10 14:20 与 12-11 08:44 两次补传均失败**，`LastTaskResult=2`，日志为 `python.exe` 未找到（Windows Store 占位符），**12-10 快照尚未上传**；12-12 04:30 为下次计划。运行与恢复步骤见 [backup-runbook.md](backup-runbook.md)。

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

各套件边界与验收条件见 [FIX-LEDGER.md](FIX-LEDGER.md)「验证门槛（权威现值）」。

## 文档维护约定

- 状态只在 [FIX-LEDGER.md](FIX-LEDGER.md) 更新；本文件只留导航与短摘要。
- 普通旧状态由 Git 保存，不再为每次现值重写生成机械归档和指针。
- [history/](history/) 只保留有长期价值的根因、决策、验收、自然窗口、事故报告与前向任务书；重要报告不做摘要重写。
