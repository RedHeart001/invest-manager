# 项目执行进度（Invest Manager）

> 本文件只记录里程碑和真实阻塞。需求与设计见 [PLAN.md](PLAN.md)；逐项状态、验收欠账和有效判据只在 [FIX-LEDGER.md](FIX-LEDGER.md) 维护。

## 建设里程碑

| 阶段 | 内容 | 状态 | 完成日期 | 备注 |
|---|---|---|---|---|
| P0 | Next.js + Prisma/SQLite + FastAPI 骨架 | ✅ 完成 | 2026-09-10 | 全链路已验证 |
| P1 | 产品主数据 + 智能搜索（M2） | ✅ 完成 | 2026-09-11 | 历史库内数量不是现值；hk 等到货与后续覆盖差见账本 |
| P2 | 产品详情页 + 图表（M3） | ✅ 完成 | 2026-09-13 | 转债 K 线遗留已闭环 |
| P3 | 热点 pipeline + dashboard（M1） | ✅ 完成 | 2026-09-12 | 成分映射经备源闭环 |
| P4 | 统一 Agent + L1 工具（M4） | ✅ 完成 | 2026-09-12 | 含 function calling E2E 与多轮上下文历史验收 |
| P5 | 深度研究引擎（M5，现行 `custom-multichar`） | ✅ 完成 | 2026-09-13 | 建设完成；P5 空表受控验收已闭，真实研报与真实 LLM 边界见账本 |
| P6 | Skills + MCP（M7） | ✅ 完成 | 2026-09-13 | 建设完成；p6 含真实报价请求，不属离线套件 |
| P7 | Docker 化 | ✅ 完成 | 2026-09-13 | 建设与历史部署验收完成；最新 Compose 验收尾款见账本 |

## 当前里程碑

| 层级 | 现值 | 证据 / 边界 |
|---|---|---|
| 主功能 | P0–P7 建设完成；round4 七套、真实 LLM／研报、E-调度 11-25 与 11-30 四项已过；**R22 A1–A9 与 R23 B1–B7 代码＋离线测试完成** | 见上表与 [FIX-LEDGER.md](FIX-LEDGER.md)；旧读数不冒充现值。R22／R23 只有离线证据，未跑真实采集与真实 LLM，也未重新装载容器 |
| 正式运行 | DS `cr1056-1209-cand`（`32857529887d`），Web `cr1056-1209-cand`（`7af7318f5163`）；第一回退＝DS `wp1-4-1206-cand`（`ae125dbd52f9`）／Web `cr1055-1208-cand`（`d2e2de1d3bfb`） | **12-11 13:24:40 双容器重启后均 `healthy`、`RestartCount=0`**；Web `/api/health` `status=ok`／`db=ok`，DS `/health` `ok`、`abandonedWatchdogs=0`。正式库 `integrity=ok`、16 表、`Product=45,972`、`HotspotDigest=158`、迁移 12。12-09 装载记录中的 `Product=45,925`／`HotspotDigest=143` 是当时读数，不是现值。`daily-2026-12-11` 09:00:26 结束，stock／fund／bond 有失败批次，属 E-数据来源健康账。**14:02 Tailscale `BackendState=NoState`、无 IP、`Online=false`、`No serve config`；异地入口本轮未复验。** |
| 当前代码项 | **无开放 CR**；CR10-56 已装载并复探通过，CR10-54、CR10-55 已闭 | CR10-56：DS 定向 160/160＋21/21、Web 定向 51/51、全量 Web 787/787、tsc 0，`gate1-170-1209-1910.out` 全绿；C34 五条反向验证精确翻红后还原；正式 DS／Web `cr1056-1209-cand`。CR10-55：单类页只报本类，`cr1055-1208-cand` 装载复探通过。CR10-54：`8dc72d6`，真实 Chrome 两组通过。见 [12-09 CR10-56](FIX-LEDGER.md#2026-12-09-cr10-56-基金空态与行业配置-partial已装载并复探) |
| 后续增强 | **R22 A1–A9、R23 B1–B7 已实施（2026-12-11）；R23 阶段 C 等 7／30 天真实历史** | R22：对话证据链、结构化工具序列化、决策型回答契约、**全局个人档案＋默认新手**、会话级决策上下文、深度研究单触发均已落地；A8 真实 LLM 评估只留手动脚本。R23：**五领域＝半导体／黄金／AI／稀有金属／红利**、受控标签＋别名＋父子层级、原始资讯与来源观察、订阅与运行账本、证据校验、90 天清理已落地；`ThemeSnapshot`／`Scenario` 只建表，跨期趋势与条件式情景等真实历史。见 [AI-ENHANCEMENTS.md](AI-ENHANCEMENTS.md) §6.1 |
| 验收尾款 | 12-06 四包已装载，生产自然分支未验；CR10-54、CR10-55、CR10-56 已闭；**W4 已由 12-07／12-08 自然命中**；CR10-29 取消／竞态转被动观察；R21 准点与连续多日被动观察 | round4 不覆盖四包新分支；WP1 经理失败、WP2 实际 FC 会话归属、WP3 真实事件源失败未取得；WP4 真实 Chrome 已取得会话列表、A→B、删除当前会话与空态，根 loading、列表加载失败重试、删除失败分支未取得；CR10-56 的冷却／partial amber 未取得自然窗口，仅单测与契约覆盖；装载复探均不替代四包自然轮；不制造条件 |
| 对外开放前置 | 完整用户鉴权、高成本接口限流 | **11-30 已定只给自己用**：经 Tailscale／Cloudflare Access 访问，应用账号体系不做；公网反代、上云或多人使用才触发鉴权与限流。**12-01 追加拍板：远程 A 暂不做** |

## 当前基线

- **最新门禁**：`node scripts/gate.mjs --offline` 回执 `gate1-173-1211-1647.out`，对工作区 `dev 6c28152`（R22／R23 五个代码提交）＋docs 改动（`dirty=7`）出具，六步全绿——tsc 0、Vitest **908/908**（91 文件）、DS **48 套 1823/1823**、docs `NEW=0／KNOWN=0/0`、断链 0、selftest PASS **46** 判据；docs 收口后提交树 `f0c9104`（`dirty=0`）回执 `gate1-174-1211-1650.out` 同样六步全绿。旧回执 `gate1-170-1209-1910.out`（787/787、46 套）与 `gate1-164-1206-2039.out` 保留为历史读数。该门禁只覆盖离线路径：**未跑真实采集、真实 LLM、真实研报、热点、备份与 B2 上传，也未重新构建或装载容器**；正式服务仍是 `cr1056-1209-cand`，本轮代码不在运行中的容器里。
- **12-11 现值复核**：改动前 `HEAD=9eead73`、`dev...origin/dev`、工作区干净。13:24:40 双容器重启后均 `healthy`、`RestartCount=0`；Web `/api/health` `status=ok`／`db=ok`，DS `/health` `ok`、`abandonedWatchdogs=0`。正式库 `integrity=ok`、16 表、迁移 12、`Product=45,972`、`HotspotDigest=158`、`ChatSession=2`、`ChatMessage=57`、`ResearchReport=1`。`daily-2026-12-11` 09:00:26 结束：stock 5,931／4,571／失败 13，fund 30,763／24,585／3，bond 1,068／151／6，crypto 249／248／0，hk 4,618／4,551／0；stock／fund／bond 属 E-数据来源健康账，不写成六类全绿。**14:02 Tailscale `BackendState=NoState`、无 IP、`Online=false`、`No serve config`；异地入口本轮未复验。** 本轮未触发同步、热点、备份、恢复、研报或 LLM。docs 检查：`docs-scan --baseline` 为 `NEW=0／KNOWN=0/0`，`--selftest` PASS（46 判据）。
- **装载**：12-06 19:47 DS／Web 同刻切到 `wp1-4-1206-cand`；20:55 Web-only `force-recreate` 切到 `cr1054-1206-cand`（`327ab5cb…`），DS 镜像与启动时刻未变。前置 9/10（第 8 条因当日 03:30 未开机、只有 11:18 补备而 STOP，经主人批准作一次性回退安全点，不冒充 `daily`）；隔离 35/35、冒烟 8/8；`compare` 18 PASS／2 FAIL（Web 有意切换、CR10-53 第 11 条前提不成立）。**12-08 15:35 Web-only 切到 `cr1055-1208-cand`**（`d2e2de1d3bfb`）：DS 容器与启动时刻未动，Web `healthy`、`RestartCount=0`，迁移无待应用；复探两条 API 判据通过，冒烟 8/8。**12-09 18:53／19:00 双服务切到 `cr1056-1209-cand`**（DS `32857529887d`／Web `7af7318f5163`）：前置 9 PASS／1 STOP，第 8 条以 12-09 00:01 `startup-catchup` 备份（`dev-20261209-000104.db`，SHA-256 `8303f145…`）作一次性回退安全点，不冒充 `daily`；隔离 35/35、冒烟 8/8；装载后 `Product=45,925`、`HotspotDigest=143`、六类行数与 `runs=0` 未变，未触发同步／热点／备份／恢复；`compare` 18 PASS／2 FAIL（Web 有意切换、CR10-53 第 11 条旧前提，`sync-refresh-state.json` 为 09:34:03 装载前文件）。
- **真实浏览器**：正式 `/chat` 上完成 A 流式中切到 B、删除流式中当前会话两组；旧流均 `ERR_ABORTED`，B 与空态未被迟到事件改写。A 的服务端生成随 aborted 连接停止，只留下工具消息、最终 assistant 为空；不把这写成取消后一定完整回答。
- **R21 备份**：宿主机任务 `InvestManager-B2Upload` 每日 04:30 上传 03:30 新快照；12-06 11:29:56 首次开机补传 `9f95f5c5…`；12-08 14:43 补传 12-07 快照 `4f26b9d2…` 后复核被旧脚本误杀，15:14 由加固脚本复核通过；**12-09 09:40 上次成功上传，远端在管 6 份快照**。**12-10 14:20:58 与 12-11 08:44:50 两次补传失败**，`LastTaskResult=2`，日志为 `python.exe` 未找到（Windows Store 占位符），EXIT 2；**12-10 快照 `dev-20261210-141607.db` 尚未上传**，下次计划 12-12 04:30。密码已确认独立保存；**准点 04:30 与连续多日尚未取得自然证据，不占待办**；不做自动 prune、不做自动恢复演练。本轮未触发上传、未改脚本。
- **Git**：R22／R23 实施前 `HEAD=056d3a3`（`dev`，与 `origin/dev` 同步）。本轮按明确路径分批提交：`2beba70`（R22 A1–A5／A8–A9）、`30610b8`（R22 A6–A7＋迁移）、`778a12b`（R23 B1 迁移）、`90053f2`（R23 B2–B7）、`6c28152`（DS 投影与回调），随后 docs 一笔；全程未用 `git add -A`，未提交 `.env`、数据库、B2 凭据、`web/pnpm-lock.yaml`、`web/pnpm-workspace.yaml` 与测试产物。

## 近期事件指针

| 日期 | 事件 | 现值读法 |
|---|---|---|
| 12-01 | CR10-52 两层自然验证；CR10-44 十枚契约重采 | 02:44 落盘与接口逐键全等；17:21 DS-only `restart` 后仍 `disk`、`recoveredFromDisk=true`；契约 10/10、`capturedAt` 为 12-01。见 [12-01 报告](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md)、[重采报告](history/2026-12-01-CR10-44十枚契约重采.md) |
| 12-03 | CR10-29 跨日取得 | 08:30 自然盘前轮 5/5、65.4s，SSE digest `date=2026-12-03`、`digestChangedDate=true`。**只结清跨日**；取消／竞态四次均 `anyCanceled=false`，转被动观察。见 [12-03 记录](history/2026-12-03-CR10-29跨日取得.md) |
| 12-04／05 | CR10-53 装载与真实开机验证 | 12-04 16:36 DS-only 装载 `cr1053-1203-cand`；12-05 08:43 `catchupDnsWaitS=29.0`、`catchupDnsReady=true`，fund／bond／crypto／hk 成功，stock 因东财 `RemoteDisconnected` 失败（非 DNS）⇒ 结清。见 [12-05 验证](history/2026-12-05-CR10-53启动补跑DNS竞态验证.md)、[12-04 装载](history/2026-12-04-CR10-53装载记录.md) |
| 12-05 | 周末星期门自然验证；R21 调用层落地 | 22:30 宿主重启后 `catchUpSkipReason="weekend（Saturday）"`、`lastRun`／磁盘 `lastAttemptDate` 仍 12-04 ⇒ 零 pipeline；R21 脚本、计划任务、七场景与首次恢复实证。见 [12-05 报告](history/2026-12-05-R21备份调用层落地与周末星期门自然验证.md) |
| 12-06 | 四包装载；一致性审计；CR10-54 修复、装载与真实浏览器复现 | 四包已装载但生产自然分支未验；审计未发现四包主功能缺失并立案 CR10-54；同日 `8dc72d6` 完成流序号＋`AbortController` 修复，20:55 Web-only 切到 `cr1054-1206-cand`，真实 Chrome A→B 与删除流式中当前会话两组通过；**CR10-54 已闭**。见 [四包装载记录](history/2026-12-06-研报终态与会话反馈四包装载记录.md)、[审计归档](history/2026-12-06-全项目一致性与文档现值审计.md)、[装载与复现](history/2026-12-06-CR10-54装载与真实浏览器复现.md) |
| 12-07 | 自然同步 `partial_failed`；W4 单类页误报复现 | 行情刷新 `weakTypes=[fund,bond,hk]`；单类页 `/api/search?type=hk` 读到 stock／bond `unavailable`，全量页 stock `failed`、`since=2026-11-30`。见 [12-08 记录](history/2026-12-08-W4单类页误报修复与B2上传加固.md) |
| 12-08 | 自然同步 `partial_failed`；W4 连续复现；CR10-55 修复装载；B2 补传与脚本加固；旧栈清理 | 同步 14:38 `partial_failed`（stock／bond 失败，hk 走 HKEX 4,607，us 后台 925/925 页后发布 3,343）；15:2x 单类页仍报 stock／bond `unavailable`。CR10-55 定向 57/57、全量 Web 777/777、tsc 0；15:34 构建 `cr1055-1208-cand`，15:35 Web-only 装载，15:36 两条 API 判据通过、冒烟 8/8。B2 旧脚本 14:43 上传成功但复核被误杀，15:14 加固脚本复核通过并前移台账。同日清理旧 verify／accept 栈、容器与卷。见 [12-08 记录](history/2026-12-08-W4单类页误报修复与B2上传加固.md) |
| 12-09 | CR10-56 基金空态与行业配置 partial 修复、装载与复探；Tailscale 台式机侧入口 | `018392` 旧页面两处 amber；修复后 `/fund/holdings` 返回结构化空态、`/fund/report` 行业真未披露无 `industryNote`；akshare 空表 `Length mismatch` 映射为明确答空。DS 定向 160/160＋21/21、Web 定向 51/51、全量 787/787、tsc 0，`gate1-170-1209-1910.out` 全绿。18:53／19:00 双服务切到 `cr1056-1209-cand`，隔离 35/35、冒烟 8/8；`018392` 本机与 Tailscale 入口均两处灰色。Tailscale 1.106.4 装到 `E:\Tailscale`，`tailscale serve` 仅 tailnet；笔记本待登录验证。见 [FIX-LEDGER §12-09](FIX-LEDGER.md#2026-12-09-cr10-56-基金空态与行业配置-partial已装载并复探) |
| 12-11 | 现值复核；R22／R23 定稿与实施；R21 补传失败与 Tailscale 未就绪 | 双容器 `healthy`、`RestartCount=0`；正式库 `Product=45,972`、`HotspotDigest=158`；`daily-2026-12-11` completed 但 stock／fund／bond 有失败批次。同日完成 R22 A1–A9、R23 B1–B7 全部代码与离线测试，门禁 `gate1-173-1211-1647.out` 全绿（Web 908/908、DS 48 套 1823/1823）；**R23 阶段 C 等 7／30 天真实历史**。R21 12-10／12-11 两次补传 `LastTaskResult=2`（`python.exe` 未找到），上次成功 12-09 09:40、远端 6 份；Tailscale `NoState`、无 IP、`No serve config`。见 [AI-ENHANCEMENTS.md](AI-ENHANCEMENTS.md) 与 [FIX-LEDGER §12-11](FIX-LEDGER.md#2026-12-11-r22r23-实施与离线门禁) |

## 真实阻塞与边界

- **CR10-54（已闭，不再阻塞）**：代码用流序号＋`AbortController` 修复，正式 Web 已装载，真实 Chrome A→B 与删除流式中当前会话两组通过；迟到事件不再写入新界面。A 的服务端生成在本次 abort 后停止，只留下工具消息、最终 assistant 为空；不承诺取消后一定完整回答。
- **CR10-55（已闭，不再阻塞）**：单类页误报根因已定位并修复；12-08 15:34 构建 `cr1055-1208-cand`，15:35 Web-only 装载，15:36 两条 API 判据通过（`hk` 页不再出现他类 `unavailable`，全量页仍报 stock／bond `failed`），冒烟 8/8。该复探只证展示层，不替代四包生产自然轮。
- **CR10-56（已闭，不再阻塞）**：基金持仓空态与行业配置 partial 降级已修复；12-09 18:53／19:00 双服务切到 `cr1056-1209-cand`，隔离 35/35、冒烟 8/8；`018392` 当前不冷却态实测两处灰色空态，本机与 Tailscale 入口一致。冷却／partial amber 未取得自然窗口，仅单测与契约覆盖，不写“两态均已自然验证”。
- **R21 补传失败与 Tailscale 未就绪（12-11 运维边界，不是代码回归）**：`InvestManager-B2Upload` 在 12-10 14:20:58、12-11 08:44:50 两次补传均 `LastTaskResult=2`，日志为 `python.exe` 未找到（Windows Store 占位符）；上次成功 12-09 09:40，远端在管 6 份，12-10 快照未上传。Tailscale 服务进程在，但 14:02 `BackendState=NoState`、无 IP、`Online=false`、`No serve config`；异地入口本轮未复验。两项均未在本轮修复，不写“已恢复”。
- **R22／R23 只有离线证据（12-11 交付边界）**：R22 A1–A9、R23 B1–B7 的验收全部来自 `gate1-173-1211-1647.out`（tsc、Vitest 908/908、DS 48 套 1823/1823、docs 闸）。**没有**跑真实采集、真实 LLM、真实研报，也**没有**重建／装载容器；正式 DS／Web 仍是 `cr1056-1209-cand`，本轮代码尚未进入运行中的服务。真实 LLM A/B 与 bad-case 评估只留 `web/scripts/eval-answer-quality.mjs` 手动入口，不进离线 CI；R23 阶段 C 需 7／30 天真实历史，当前只建表不产出。
- **四包生产自然分支（交付边界，不是代码阻塞）**：WP1 真实经理失败、WP2 实际 function calling 会话归属、WP3 真实事件源失败未取得；WP4 真实 Chrome 已取得会话列表、A→B、删除当前会话与空态，根 loading、列表加载失败重试、删除失败分支未取得。round4 已通过的真实 LLM／完整研报不覆盖这些新分支；CR10-54 的两组复现也不替代 WP4 其余分支；不为验证 WP1 制造经理失败。
- **被动观察（2026-12-01 拍板）**：CR10-6、CR10-8①、OPT-3、C1、C3、bond 仪器盲区、E-数据健康账、CR10-29 取消／竞态、R21 准点与连续多日——**都不是待办**，不排期、不设截止、不占前向计划；撞上即记，撞不上写“未出现”。**W4 已由 12-07／12-08 自然命中并由 CR10-55 装载复探收口**，不再单列。不得制造故障、注入延迟或重复购买上游。
- **对外开放前置**：完整用户鉴权与高成本接口限流仍待对外开放前完成；**11-30 已定只给自己用**，远程 A 已于 12-01 暂缓，B 的触发条件不变。见 [三项边界决策](history/2026-11-30-三项决策-调度-OPT2-远程部署.md)。
- **延期与授权**：旧 verify／accept 栈、容器、测试卷与恢复卷已于 12-08 清理；远程 A 重开需新需求或决策；R21 远端清理需 `deleteFiles` 单独授权。不得为追求全绿制造故障、重复购买上游请求或把外部全源失败伪造成完成。

## 后续执行分类

1. **CR10-54 已收尾**：代码修复 `8dc72d6`、ChatUI 12/12、全量 Web 772/772、完整离线门禁 `gate1-164-1206-2039.out`、正式 Web `cr1054-1206-cand` 装载与真实 Chrome 两组复现均已完成；不再排期，也不把这两组复现外推为四包自然验证。
2. **CR10-55 已收尾**：代码与离线测试完成后，12-08 15:34 构建 `cr1055-1208-cand`、15:35 Web-only 装载，单类页与全量页两条 API 判据通过，冒烟 8/8；不再排期，也不把装载复探外推为四包自然验证。
3. **CR10-56 已收尾**：代码与离线测试完成后，12-09 18:53／19:00 双服务切到 `cr1056-1209-cand`，隔离 35/35、冒烟 8/8；`018392` 当前不冷却态两处灰色空态，本机与 Tailscale 入口一致；冷却／partial amber 不制造窗口，撞上再补记。
4. **四包自然观察**：真实使用时记录 WP1 经理失败、WP2 实际 FC 会话归属、WP3 事件源失败、WP4 真实 Chrome 交互；未出现就写“未出现”，不制造条件、不把 jsdom 或受控档冒充生产。
5. **被动观察项**：撞上即记时间、读数与判据位；不排自动化、不设截止。W4 已命中并收口，不再单列；CR10-29 取消／竞态与 R21 准点／连续多日继续被动观察。
6. **部署与运维**：对外开放前补鉴权与限流；远程 A 已暂缓，重开需新需求或决策；Tailscale 台式机侧 12-09 已配 `tailscale serve`，但 12-11 14:02 为 `NoState`／`No serve config`，待下次登录后复核；R21 保持只增不删、手动恢复抽查，12-10／12-11 补传失败待修解释器解析或 PATH。
7. **工程卫生已收尾（12-08）**：清理 2,057 个合成测试临时目录；门禁 DS 子进程临时目录统一到 `.tmp/gate` 并跑后清理；npm／pnpm 锁文件边界与测试临时目录纪律登记为 C42／C43。完整门禁 `gate1-166-1208-1824.out` 全绿，跑后仓库根与 `data-service/` 新增测试目录均为 0，不再作为待办。
8. **R22／R23 已实施（12-11）**：五领域＝半导体／黄金／AI／稀有金属／红利；A 股／股票与权益类基金范围；受控标签＋别名＋父子层级；全局个人档案＋默认新手；预算与 90 天留存按设计默认值。A1→A9、B1→B7 代码与离线测试完成，门禁 `gate1-173-1211-1647.out` 全绿。**下一步只剩 R23 阶段 C**：至少 7 天做周窗口比较、30 天做主题快照，当前无历史，不产出趋势或情景，也不用合成事件补齐。真实 LLM 采集与容器装载需另行授权后单独验。

## 已解除的旧阻塞

转债行情/K线、L2 镜像瘦身、FTS 孤儿行、dev/build 冲突、crypto 代理配置、备份 restore、自选清单页面、11-12 partial 对账等均已闭，不再作为当前阻塞复述。相关根因与证据见 [CONSTRAINTS.md](CONSTRAINTS.md)、[FIX-LEDGER.md](FIX-LEDGER.md) 已闭索引及 [history/README.md](history/README.md)。
