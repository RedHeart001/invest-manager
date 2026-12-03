# Invest Manager 文档导航

> 统一入口：30 秒知道项目是什么、去哪里找什么。逐项状态只在 [FIX-LEDGER.md](FIX-LEDGER.md) 维护。

## 项目是什么

个人投资理财辅助 Agent：热点推送 / 智能搜索 / 产品详情页 / 金融分析 Agent。

- **web/**：Next.js 15（App Router）+ React 19 + Prisma/SQLite；界面 + BFF，唯一对外端口和唯一写库方。
- **data-service/**：FastAPI 取数服务，**不写业务库**（业务库只有 web 写）；同步状态、美股任务、热点状态与刷新摘要等运行态落在 `.gitignore` 内的 `runtime/`。Compose 网络内 `expose 8000`，不发布到宿主机；采集结果经 HTTP 回调 web 落库。
- **LLM**：OpenAI 兼容端点（DeepSeek/GLM）。
- **数据源**：akshare（东财/腾讯/新浪）、Tavily、yfinance 等，走多源降级。

## 当前短摘要

**一句话**：P0–P7 主功能已完成，round4 完整七套与真实 LLM／研报已通过；11-25 起 E-调度闭环、E-数据转来源健康账。**CR10-52 于 11-30 装载、12-01 完成两层自然验证（落盘＋重启恢复）**，该主线已结清；**CR10-29 跨日已于 12-03 08:30 取得（`digestChangedDate=true`）并结清**——已无专门排期的观察项，其余观察项被动、不占待办；**CR10-53 已落码、离线验证完成；12-03 装载前置第 8 条 STOP，暂缓装载**。

> **本页现值的取样时刻＝2026-12-03 15:45（容器读数 15:44 现查；09:05 装载前置核验与同日 `force` 补跑均未重建/重启容器，15:35 宿主开机为 Docker Desktop 自动带回；本次提交后 `HEAD` 请用 `git rev-parse HEAD` 现查）**。容器身份、调度时刻、代理为空等读数均在该时刻用 `docker inspect`、`/sync/status` 与 `/hotspots/status` 现查；再读本页，先按「常用命令」重查一遍，不要当实时状态。

- **正式运行**：DS `cr1052-1130-cand`（`d804016feed4`），Web `w1w4-1127-accept`（`8a8e397ef8a0`，未重建）。第一回退点＝`cr1051-1128-accept`（`41651e9cd259`）。12-03 08:40 现查：DS／Web `StartedAt=2026-12-02T23:32:24Z`、`RestartCount=0`，均 healthy（07:32 开机由 Docker Desktop 带回，镜像未变）；**09:48 关机、15:35 再开机后，DS／Web 于 15:36:33 重新拉起**（`StartedAt=2026-12-03T07:36:33Z`，镜像未变），启动补跑按当日 marker 跳过，未重复买列表。
- **已装载**：CR10-52 与 11-29 周末修复 `819f9ac`。候选按当时的 `origin/dev`（`5053415`）重建，镜像内 `app/*.py` 与工作区 33/33 逐字节一致；旧候选 `cr1052-1128-cand`（`115e11e08cc1`）缺 `819f9ac`，**未使用**。
- **CR10-52 两层已于 12-01 结清**：第一层 02:44（新码自行写出 `daily-2026-12-01` 摘要，与 `/sync/status` 逐键全等、补试另槽未覆盖）；第二层 17:21（单次 DS-only `restart` 后 `lastRefreshSource=disk`、`recoveredFromDisk=true`、`runId`／`weakTypes` 不变，无新 attempt）。15:01 宿主重启另提供 `null → disk` 首次恢复证据。**11-30 与 12-01 的自然窗口均全过**（11-30 同步六类 43,997 且 `collecting → completed`、备份与恢复、08:30／16:30 热点各 5/5；12-01 同步 `partial_failed`、stock 被 W2 fail-closed、备份与两条热点通过）；**12-02 02:00 未发生（未开机）**；14:58 启动补跑 `partial_failed`（stock/bond；us 候选 `18459 < 18460` 被拒、旧快照保留），热点补跑 15:00 生成 12-02 digest 5 条；16:30 自然盘后轮 5/5、57.4s；12-03 07:32 开机，08:30 自然盘前轮 5/5、65.4s，SSE digest 落 `2026-12-03` ⇒ **跨日取得、CR10-29 结清**；同日 07:32 同步启动补跑因 DNS 未就绪 4 秒内全类失败，旧数据保留。见 [12-01 报告](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md)、[12-02 记录](history/2026-12-02-未开机与启动补跑及盘后观察.md) 与 [12-03 记录](history/2026-12-03-CR10-29跨日取得.md)。
- **CR10-53（启动补跑 DNS 竞态，代码与离线验证完成，未装载）**：12-03 07:32 开机瞬间容器 DNS 未就绪，启动补跑约 4 秒内五类全 `NameResolutionError` 并写掉当天 marker；11-24 15:33 同类。修法只在启动补跑 `run_now` 前加有界 DNS 就绪等待（三个上游任一可解析，最多 120s、每 5s 探一次；等不到仍起跑），不改 02:00 cron、W3 补试、手动轮与 us；新增 `catchupDnsWaitS`／`catchupDnsReady`。定向 19/19＋35/35；全量门禁 `gate1-153-1203-0855.out` 全绿（DS 45 套 1744/1744）。**未重建镜像、未装载**；正式 DS 仍跑旧码。12-03 09:05 装载前置 9/10，第 8 条 STOP（最新备份为 12-02 `startup-catchup` 而非 `daily`），用户决定暂缓；同日经授权 `force` 补跑：fund／bond／crypto／hk 名单成功，stock 名单失败（东财冷却，旧数据保留），行情刷新 `weakTypes=[stock,fund]`，us 名单任务 09:44 发布新快照并收尾。**12-03 晚用户改为保持开机**：12-04 02:00／03:30 自然跑，03:30 自然备份成功后第 8 条才过；完整前置要等 12-04 16:30 盘后热点收尾（第 6 条要求当日热点已终态），装载仍需单独授权。见 [12-03 记录](history/2026-12-03-CR10-53启动补跑DNS竞态修复.md) 与 [装载暂缓与手动补跑记录](history/2026-12-03-CR10-53装载暂缓与手动补跑.md)。
- **W1**：隔离实网验证已过（11-29），正式实例代理仍为空；**12-01 决策结案：正式代理保持为空，不再作为欠账等自然证据**；不得写成“正式已启用代理”。
- **独立验收尾款**：**CR10-29 已于 12-03 08:30 结清**——11-30、12-01、12-02、12-03 四次观察器均取得真实 `running=true` 与自然 digest 1 条；12-03 基线 `2026-12-02` → digest `2026-12-03`，`digestChangedDate=true` 判据成立。取消竞态四次均 `anyCanceled=false`（请求在 digest 到达前 200 收尾），属运气项，照记、不制造延迟、不再排窗口。B2 正式实例真实 Chrome 补验已于 11-29 通过（44＋7＋3 断言、0 失败）。完整用户鉴权与高成本接口限流属对外开放前置。
- **其余观察项（2026-12-01 拍板：一律被动）**：CR10-6、CR10-8①、OPT-3、C1、C3、bond 仪器盲区、E-数据健康账、周末星期门、W4 四态展示——**都不是待办**，不排期、不设截止、不占前向计划、不构成项目未完成；撞上即记，撞不上写"未出现"。W4 只在失败**当天**出字（次日看口径就变了），故顺手收；星期门下个周末正常开机时启动一次读 `catchUpSkipReason=weekend` 即可。不制造失败、不注入延迟、不重复买上游。三档力度见 [FIX-LEDGER](FIX-LEDGER.md#自然观察与外部边界)。
- **三项边界（11-30 拍板）**：凌晨调度不改；OPT-2 阈值 0.5／0.8 冻结、刀4 不启用，**12-01 零出网复盘已做、结案维持现状**；远程部署只给自己用，先家里＋Tailscale、后 VPS＋同一套 Compose，**Vercel 不适配当前架构**，**12-01 追加拍板 A 暂不做**。见 [决策记录](history/2026-11-30-三项决策-调度-OPT2-远程部署.md) 与 [12-01 报告 §6.4](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md)。

**已闭里程碑（只留指针）**：CR10-40～52 的装载／验收、E3 唯一实例、收益率曲线、实时有数据窗口、fund 自然账本、CR10-41 跨日混行、CR10-29 的 B2 正式浏览器补验等已逐项闭环；证据在 [11-25 自然窗口](history/2026-11-25-自然窗口全过与E-调度闭环.md)、[E3 与解绑验收](history/2026-11-25-E3唯一实例与解绑验收.md)、[CR10-49 装载任务书](history/2026-11-26-CR10-49装载与IPv6默认值收敛任务书.md)、[11-28 复核](history/2026-11-28-同步collecting终态收尾修复与自然轮复核.md)、[B2 验收](history/2026-11-29-B2正式环境真实浏览器验收.md) 与 [12-01 报告](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md)。11-27／11-28 的门禁、镜像与回执身份细节留在 history，不在本页展开。

**装载结果（已执行）**：CR10-52 于 11-30 16:34–16:37 在 `D-1` 安全窗口装载，`D=2026-12-01`；前置十条与 §6 十一条全过，Web 未重建，02:00～03:30 内未做任何切换。**装载只证明新码可运行、未扰动业务；两层自然验证另账，已于 12-01 结清（见上）。** 见 [装载与前窗口切换任务书](history/2026-11-28-CR10-52装载与前窗口切换任务书.md)、[11-30 报告 §10](history/2026-11-30-自然窗口与CR10-51收尾验收.md) 与 [12-01 报告](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md)。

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
