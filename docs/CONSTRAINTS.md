# 不得回退的知识资产（CONSTRAINTS）

> **职责**：收录"改代码前必须自查、不得回退"的规则与事实。
> 需求与设计见 [PLAN.md](PLAN.md)，执行进度见 [PROGRESS.md](PROGRESS.md)，
> 审查发现见 [CODE-REVIEW.md](CODE-REVIEW.md)，修复状态见 [FIX-LEDGER.md](FIX-LEDGER.md)。
>
> **维护规则**：只收录能对应到代码位置或守护测试的条目；代码注释只写编号引用（如 `见 C17`），
> 规则正文唯一写在本文件。写不出验证方式的条目应标 ⏳ 而不是当作既成事实。
>
> 轮次编号（C1–C34 分别来自哪一次审查）见 [CODE-REVIEW.md](CODE-REVIEW.md) 顶部的「轮次对照表」。

> ⚠️ **11-08 现值更正（只增这一行；上面那句 `C1–C34` 与下面速览里那句「34 条」一律不回改）**＝本文件现已有 **36** 条：C35 立于 11-07（传输层上限必须高于业务预算，CR10-14）、**C36 立于 11-08**（外部名单的业务键唯一性是假设，CR10-15）。两条都是**跨层**约束（一个在传输层、一个在落库键层），因此各自独立成块挂在第五批之后，没有回头改编号。**别把两个数读成矛盾**：`C1–C34` 说的是"按来源审查轮次分五批"的那 34 条，C35／C36 属 CR10 的两枚新发现、不在这五批里。

> ⚠️ **11-28 计数追加（只增这一行；上面两句「36 条」与「现已有 36 条」一律不回改）**＝该轮新增 **C37–C41** 作为第六批，全部来自 CR10 的同步与出网系列（C37 出网按源族、CR10 W1；C38 名单唯一可发布源 fail-closed、W2；C39 自动补试有界、W3；C40 `collecting` 非终态＋幂等收尾＋失败上屏、CR10-49／51／W4；C41 运行态持久化与恢复优先级、CR10-52）。与 C35／C36 同样独立成批、不回头改编号。12-29 已追加 C42–C44，**现值读 C1–C44**。

> ⚠️ **12-29 晚间计数追加（只增这一行；上面「现值读 C1–C44」保留为当轮记录）**＝同日晚间基金体验修复新增 **C45**（独立成批，不改前 44 条正文与编号），**现值读 C1–C45**。

> ⚠️ **12-30 计数追加（只增这一行；上面「现值读 C1–C45」保留为当轮记录）**＝智能搜索基金专用收口新增 **C46**（独立成批，不改前 45 条正文与编号），**现值读 C1–C46**。
>
> ⚠️ **12-31 计数追加（只增这一行）**＝热点时间窗、智能助手自适应与基金详情信息架构新增 **C47**；C47 同时更正 C13／C46 中已过时的热点跨日整表替换与首页“近期热点摘要”口径（旧文原句不回改），**现值读 C1–C47**。

> **12-31 速览现值**：C1–C34 按来源审查轮次分五批，另加跨层的 C35–C47。
>
> **速览**：改代码前必查本文件。§A 是不得回退的工程约束（C1–C34 按来源审查轮次分五批，另加跨层的 C35–C46）；§B 是跨服务/跨语言契约坑（两侧各自解析的参数最易静默出错）；§C 是数据源与外部依赖的实测事实（转债 C-1 / 依赖定版 C-2 / 港股 C-3 / 主备源矩阵 C-4 / 请求扇出 C-5）；§D 是部署与容器化约束。

> **2026-12-29 当前主线**：基金决策只评价 C44 所列场外基金范围；其余历史全资产、股票、五角色研报与旧资讯条目继续约束仍保留的兼容代码，**不代表当前一级入口或基金聊天工具**。通用工程、跨服务契约与部署约束同样适用于基金主线。

## A. 工程约束（C1–C47，不得回退；C13／C46 热点口径以 C47 为准）

### 第一批（C1–C17，来自 CR1 / CR2 / 缺陷修复）

| 编号 | 规则 | 守护位置 / 来源 |
|---|---|---|
| **C1** | **空载荷保护**：`syncType` 全量替换（先删后插）前必须判空——上游返回空列表时**保留旧数据并返回 error**，禁止静默清库 | `web/lib/sync.ts` |
| **C2** | **会话上下文取最近 200 条**：`getMessages` 必须 desc 取再反转时间序；asc+take 会静默丢弃最新对话 | `web/lib/chat.ts` |
| **C3** | **LLM 流必须 flush 尾帧**：最后一帧常无换行结尾（可能携带 finish_reason/tool_calls 分片）；工具调用产出**只看累积结果**，不强依赖 `finish==="tool_calls"` | `web/lib/llm.ts` |
| **C4** | **行情数值缺失一律 null**：禁止 `Number(null)===0` 式转换把"缺价"上报成"现价 0 元" | `web/lib/tools.ts#numOrNull`（**唯一防线**；**09-27 复核：单测已补** = `web/lib/tools-num.test.ts` 4 项，CR7-11/D1 交付，今日实跑全绿） |
| **C5** | **`provider.get_news` 契约 = `list[dict]`**：研报采集链对 dict/list 双兼容（此前东财主源一旦真正返回新闻就 AttributeError 打挂整条研报任务，巨潮备源成死代码） | `data-service/app/research/adapter.py` |
| **C6** | **限速器成功回报时机**：HTTP 状态码校验与 JSON 解析必须在 `_em_request` 闭包**内**完成——5xx/非 JSON 不得清零熔断计数 | `data-service/app/providers/akshare_provider.py` |
| **C7** | **akshare 调用统一看门狗**：所有 provider 内 akshare 调用经 `_em_ak_request` / `_ak_request` 包装（上游挂死时按时返回降级，不永久占住线程池 worker） | `data-service/app/utils/timeout.py` |
| **C8** | **研报完成推送带会话归属**：启动时登记发起会话（`watchResearch`），完成时①落库到发起会话②广播携带 `sessionIds`，前端按当前会话过滤 | `web/lib/research.ts` |
| **C9** | **浏览器只与 web 通信**：禁止前端直连 data-service（P7 容器化后 data-service 不发布端口）；经 `POST /api/hotspots/run` 等 BFF 代理 | 各 `web/app/api/**/route.ts` |
| **C10** | **ingest 结果必须可观测**：research 落库回调失败写回任务状态（`ingestOk`/`ingestNote`），禁止"任务显示成功但研报未落库" | `data-service/app/research/tasks.py:156-166`（**写回侧在此，非 web 侧**——2026-09-24 核对：`ingestOk`/`ingestNote` 在 `web/` 零命中）；消费侧读 `web/lib/research.ts` 的 `ok`/`note` 字段 |
| **C11** | **K 线增量缓存防重复回源**：头部缺口回源失败同样进入失败窗口（`RECHECK_MS` = 30 分钟，`kline.ts:47`）；并发写入的重复行现由 **`INSERT OR IGNORE`** 吸收（`:184`，注释在 `:158` 明写"无需 catch P2002"）——**机制已换，不再是"P2002 按已写入处理"**；P2002 判定现仅存在于 `web/lib/hotspots.ts:44,219`（热点去重路径） | `web/lib/kline.ts:47,157-185,262` |
| **C11 现值更正（10-22 14:5x，只增这一行；上面那格的三个行号原样不回改）** | 那三个锚点已随代码漂移：`RECHECK_MS` 的声明现值在 **`kline.ts:55`**、`INSERT OR IGNORE` 的写库处现值在 **`:217`**（"无需 catch P2002"那句注释同段）⇒ 约束正文一字不改，只把**锚点换准**；判别力零变化（本条约束的行为断言在 `web/lib/kline*.test.ts`，不靠行号） | `web/lib/kline.ts:55,217` |
| **C11 现值更正之二（2026-11-07，只增这一行；上面 C11 那格与 10-22 那行原句一律不回改）** | 那格末句「P2002 判定现仅存在于 `web/lib/hotspots.ts:44,219`」**两个锚都已漂**：`:44` 现在是空行、`:219` 是 `nameByCode.get(...)`；现查（`git grep -n "P2002\|isUniqueViolation" web/lib/hotspots.ts`）＝**定义在 `:94-96`**（`isUniqueViolation`）、**调用点在 `:295-296`**（`ingestDigests` 的 catch 分支）。`kline.ts` 侧那句已收敛成注释（`:191` 的「无需 catch P2002」），`INSERT OR IGNORE` 仍在 `:217` ⇒ **约束语义零变化，只有锚点换准** | `web/lib/hotspots.ts:94-96,295-296` |
| **C11 现值更正之三（2026-11-13，只增这一行；上面 C11 那格与 10-22／11-07 两行原句一律不回改）** | CR10-27 尾部复查把写库改双模：**尾部复查**（`refreshExisting`）用 `INSERT … ON CONFLICT("type","code","date") DO UPDATE` 修正同日 OHLC（`kline.ts:228`，冲突行保留原 id）；**头补／整段**仍 `INSERT OR IGNORE`（`:231`）只写新日期。并发重复吸收语义不变（DO UPDATE 同样吸收冲突，「无需 catch P2002」仍成立）；`RECHECK_MS` 锚漂至 `:56`。行为断言在 `kline-tail-refresh.test.ts` 4 枚＋C34 三钻 | `web/lib/kline.ts:56,221-236` |
| **C12** | **快照刷新失败必须显式**：整批无可用报价计入 `failedBatches`，禁止"0 更新 0 失败"伪装成功 | `web/lib/market-snapshot.ts` |
| **C13** | **界面细节**：热点时间用北京时间（Intl timeZone）；SSE updater 内禁止副作用；热点 digest 跨日期必须整表替换，同日才按 id 去重增量，空行/全重复跨日也切换；ECharts 卸载必须 dispose；搜索 loading 收尾须确认请求未过期；browse 模式 sort/page 从 URL 还原；详情页五路取数并行 | 各前端页面；`web/app/HotspotFeed.tsx` |
| **C14** | **安全基线**：外部抓取链接仅放行 `http(s)`；`/api/health` 不回显异常细节；`/api/tools/status` 不回显服务端路径且探测结果缓存 30s；MCP 工具名截断时附加哈希防碰撞 | `web/lib/*`、`web/app/api/health` |
| **C15** | **FTS 与主表一致性**：`rebuildFts(type)` 必须先做**孤儿清理**（`DELETE FROM Product_fts WHERE productId NOT IN (SELECT id FROM Product)`，与 type 无关），再按 type 重建。**原因**：L1 全量替换会给产品生成全新 id，按"当前 Product 表 id"定位的 DELETE 无法命中旧 id 的 FTS 行 → 每次同步累积与该类型条数相等的孤儿（实测 bond 一次同步即留 1052 行）；L1 的暂存表用完后必须 `DROP TABLE`（不得只 `DELETE`） | `web/lib/sync.ts` + 运维脚本 `web/scripts/fix-fts.mjs` |
| **C16** | **采集线程安全**：`adapter._run_with_timeout` 内对模块级计数器（`_collect_live`/`_collect_inflight`）赋值**必须声明 `global`**（L3 引入时仅声明了 `_collect_live` → `_collect_inflight += 1` 变局部变量 → **UnboundLocalError → 研报引擎全部采集即时崩溃**，且因 test-p5 复用当日已完成研报而未覆盖到）；信号量 `acquire()` **必须有超时** | `data-service/app/research/adapter.py` |
| **C17** | **进程内注册表/单例必须挂 `globalThis`**：Next dev 按需编译 / HMR 会重建模块作用域，**模块级变量随之重置** → "写入方与读取方持有不同实例"的静默故障。已发生两例：① P6 MCP 运行时注册表（每次重载重复 spawn stdio 子进程）；② P3 SSE `clients` Map（事件偶发丢失，test-p3 间歇失败）。规则：任何**跨请求共享状态的进程内单例**（连接表、注册表、缓存、锁）一律用 `Symbol.for("invest-manager.<name>")` 挂 `globalThis` | `web/lib/mcp.ts`、`web/lib/events.ts` |

### 第二批（C18–C23，来自 CR2，2026-09-13）

| 编号 | 规则 | 守护位置 |
|---|---|---|
| **C18** | **每轮工具循环必须重新裁剪上下文**：`chat/route.ts` 的工具循环内**不得**使用循环外一次性计算的裁剪快照——超预算时 `trimContext` 返回新数组，循环内 `messages.push()` 的工具结果不会出现在发给 LLM 的数组 → 多轮 function calling 静默失效；同步修正裁剪边界（**最后一条消息自身超预算时硬截断保留，禁止整条丢弃**） | `web/app/api/chat/route.ts` |
| **C19** | **研报订阅生命周期**：`researchWatchers` 必须挂 globalThis（C17 同类）；且 **failed 分支同样 `takeWatchers` 清理并向发起会话推送失败说明**——否则 Map 无界增长 + 发起会话收不到任何反馈 | `web/lib/research.ts` |
| **C20** | **同步/采集必须单飞**：`syncType` 用**固定名暂存表**，同类型并发同步会互相清空对方暂存行 → 事务拷入不完整集合 → Product 数据丢失；已加按类型 in-flight 单飞；暂存表清理统一放 **finally**（失败路径同样 DROP） | `web/lib/sync.ts` |
| **C21** | **数值序列化安全**：`to_float` 必须过滤**全部非有限值**（NaN 与 ±Inf，`math.isfinite`）；所有 provider 的数值字段（含 yfinance `fast_info` / K 线行）禁止裸 `float()`——非有限值进入 JSON 会因 `allow_nan=False` 抛 ValueError → 500，破坏"失败显式降级"契约 | `data-service/app/utils/num.py` |
| **C22** | **恢复类操作的先验校验与回滚**：`backup_db.py restore` 必须①恢复前对备份做 `integrity_check` + 表结构校验（非法备份拒绝执行，防止把线上库"恢复"成空文件）②清理目标库的 `-wal/-shm` 残留（旧 WAL 会被误应用）③失败自动回滚原库 | `data-service/scripts/backup_db.py`（**全项目唯一破坏性覆盖线上库的脚本**；**09-27 复核：自动化回归已补** = `tests/test_backup_db.py` 今日实跑 `===== 19/19 通过 =====`，含 CR9-15 去掉恒真断言后的失败路径实断，CR7-11/D1 交付。⚠️ 该脚本**无生产调用方**（compose/Dockerfile/web 均不引），只在容器内手工 `exec` 用——见 PLAN §D 与 CR9 的运维定位） |
| **C22 现值更正（2026-11-07，只增这一行；上面 C22 那格末句原样不回改）** | 「该脚本**无生产调用方**」这半句**只对 `restore()` 成立，对 `backup()` 不成立**：10-02 起 `data-service/app/backup_scheduler.py:57` 有 `from scripts.backup_db import backup`，它在 `run_once()` 的 `:300` 被调用，而该调度器由 `app/main.py:22/48` 在 lifespan 里起（每日 03:30＋启动/每小时落后补跑）⇒ **备份腿是生产调用方**。准确口径＝**`backup()` 有生产调用方、`restore()` 没有**（恢复仍只在容器内手工 `exec`，`--source` 语义是"恢复到哪"、省略即覆盖生产库，见 `test-script/restore-verify.py` 写死临时目录的理由）。**约束语义零变化**（C22 管的是 `restore` 那三步），本行只把"谁在生产里调用这个脚本"说准 | `data-service/app/backup_scheduler.py:57,300`＋`data-service/app/main.py:22,48` |
| **C23** | **测试脚本不得污染开发库**：测试内的 `deleteMany({})` 等批量清理**必须限定范围**（按测试会话/标题前缀），禁止无 where 的全库删除；验收断言不得写死单一数据源 `source` 值（多源链下降级属正确行为） | `web/scripts/test-*.mjs`、`data-service/tests/*.py` |

### 第三批（C24–C25，来自 CR3 / P7 落地，2026-09-14）

| 编号 | 规则 | 守护位置 |
|---|---|---|
| **C24** | **依赖归属变更必须同步锁文件**：把包在 `dependencies` / `devDependencies` 之间移动后，**必须重跑 `npm install --package-lock-only`**——`npm ci` 与 `npm prune` 以锁文件为准，仅改 `package.json` 会导致 `--omit=dev` 把运行时必需的包（本次是 `prisma` CLI）裁掉，容器启动时 `migrate deploy` 直接失败 | `web/package-lock.json` + `web/Dockerfile` |
| **C25** | **裁剪必须在独立 stage 完成**：`npm prune` / `rm -rf` **不能在 runner 内"先 COPY 全量再删除"**——被删文件仍留在更早的层里，镜像体积不会下降（实测仍 1.62GB）。正确做法：`FROM build AS prod-deps` 内裁剪 → runner 只 `COPY --from=prod-deps` | `web/Dockerfile` |

### 第四批（C26–C33，来自 CR4，2026-09-15/16）

| 编号 | 规则 | 守护位置 |
|---|---|---|
| **C26** | **跨类型共享实体必须带 type 作用域**：A股与基金/转债代码段大量重叠（如 `000001` = 平安银行 stock 与 华夏成长混合 fund 并存）。凡以 `code` 参与唯一键或查询的实体（`ResearchReport` 等）**必须把 `type` 纳入唯一键与 where 条件**——唯一键已由 `(code,date)` 升级为 `(type,code,date)` | `web/prisma/schema.prisma` |
| **C27** | **进程内缓存/单例一律挂 `globalThis`（C17 补漏）**：C17 的适用范围明确包含**缓存**——`kline.lastChecked/lastFailed`、`events` 缓存亦须挂 `Symbol.for`（dev HMR 重置会使 `lastFailed` 限流窗口失效，叠加回源放大）。**C17+C27 合并口径：任何跨请求共享的进程内单例（连接表、注册表、缓存、锁、watcher）都必须挂 `globalThis`，无例外** | `web/lib/kline.ts`、`web/lib/events.ts` |
| **C28** | **K 线缓存窗口抑制必须双向对称**：`kline.ts` 的**头部缺口补齐分支与尾部增量分支**都必须同时判断 `lastFailed`（失败窗口）与 `lastChecked`（复查窗口），且头部缺口"成功但空响应"同样要写入 `lastFailed`——否则上市不足区间的标的每次加载都整段回源头部缺口 | `web/lib/kline.ts` |
| **C29** | **限速器以"逻辑请求"为单位计次**：多 host/多轮重试的**同一逻辑请求**必须包在**单个** `_em_request` 闭包内，只 `acquire()` 一次、只回报一次成功/失败——按 host 逐次计次会在 `failure_threshold=2` 下被两次抖动触发全源族熔断（第 3 个 host 永远轮不到）；状态码校验与 JSON 解析仍必须在闭包内完成（C6） | `data-service/app/providers/akshare_provider.py` |
| **C30** | **数值转换禁止裸 `float()`（C21 补漏）**：重申适用于 **sina_provider 的 K 线行 / crypto_provider 的 quote+kline / pipeline 板块涨跌幅**等此前漏网处；裸 `float()` 拦不住 NaN（`float(nan)` 不抛异常）会污染缓存与落库文本 | `data-service/app/providers/*.py` |
| **C31** | **长驻进程不以 root 运行，但保持 exec 语义**：data-service 容器默认用户保持 root（`compose exec` 备份/恢复需写 `/backup`、`/data`），仅 **uvicorn 经 `setpriv` 降权到 uid 1000**（与 web 容器 node 用户同号）；`setpriv` 缺失时回退 root 直跑并告警。**⚠️ 此约束的镜像构建/运行验证尚未执行**（主人指示暂不推进 Docker），启用前必须先验证容器内进程 uid、两容器 healthy 与 `compose exec` 备份正常 | `data-service/Dockerfile` |
| **C31 现值更正（2026-11-07，只增这一行；上面 C31 那格末句原样不回改）** | 「此约束的镜像构建/运行验证**尚未执行**」这半句**已过期**：2026-10-31 18:0x 四条判据全部验到（权威载体＝[FIX-LEDGER.md](FIX-LEDGER.md) 看板 **C31 验证**行）＝① 镜像内 `/usr/bin/setpriv` 在；② 容器内 uvicorn **PID 1 UID=1000**（真降权，不只是"存在"）；③ 两容器同时 `healthy`；④ 容器内 `scripts.backup_db` 成功（`integrity_check=ok`）＋web 容器 `id`＝`uid=1000(node)`；**宿主护栏**＝`backups/state.json` md5 前后一致。⇒ **约束本体（怎么降权、缺失时回退并告警）一字不变**，改的只是"验没验过"这一格：**已验过**。⚠️ Docker 暂缓已于 2026-11-14 解除，现为最终日常部署主线；正式空卷、真实外部及自然调度状态另见 FIX-LEDGER，不把本行的历史验证扩写为整轮验收完成 | `data-service/Dockerfile` ＋ [FIX-LEDGER.md](FIX-LEDGER.md) 看板 C31 行 |
| **C32** | **前端在途请求与定时器必须可取消**：① 加载型 fetch（图表区间/对比、搜索）必须用 `AbortController` + 请求序号守卫，**过期响应不得写入状态**，收尾 `setPending(false)` 仅限当前请求；② 轮询 `setInterval` 必须有清理路径与**次数上限**，且 effect 内 `await` 之后设置定时器前须检查 `cancelled` 标志；③ 轮询循环（如热点触发）须挂卸载标志 | `web/app/**/*.tsx` |
| **C33** | **对外接口输入必须白名单校验**：路由层禁止信任 TS 类型（运行时无约束）——`sessions PUT` 的 `role`、`research/start` 的 `type`/`code`、`search` 的 `q` 长度一律显式校验（type 白名单、code `[\w.-]{1,20}`、q ≤100 字符）；`code`/`type` 会拼入研报推送的 markdown 链接，收紧字符集可抑制外链注入面。**✅ 09-27 复核已全覆盖**：`/api/kline`、`/api/quote` 自 CR7-6 起接线，`/api/events` 与内置工具入口自 CR9-10 起过 `checkSubject()`（**09-27 实测**：`web/app/api/kline/route.ts:5`、`web/app/api/quote/route.ts:3` 均 `import { CODE_SET, QUOTE_TYPES } from "@/lib/validate"`） | `web/app/api/**/route.ts`、`web/lib/validate.ts`（**已建，四路由 + events + 工具闸门共用**） |

### 第五批（C34，来自 CR5，2026-09-17）

- **C34 缓存窗口/计数必须与成功路径对称记账**：任何"失败负缓存 / 限流计数 / 熔断计数 / 复查窗口"的写入点，**必须与成功路径成对存在**——只写成功、不写失败的守卫会因此恒假而**静默失效**（代码看起来有防护，实际是死代码）。本次两例：① CR5-1 CoinGecko `_markets_fail_ts` 仅在 `__init__` 与成功路径置 0、失败路径从不写入 → 守卫 `now - fail_ts < COOLDOWN` 恒真失效，不可达时每请求空烧 ~41s；② C28 的 kline `lastFailed`/`lastChecked` 头部缺口分支漏写（CR4-4）。
  **验收要求**：此类修复必须附**反向验证**（临时回退修复，确认对应断言会失败），防止"声称已修实则失效"再次发生。

> **C35 传输层上限必须高于业务预算（2026-11-07 立，CR10-14；来源＝A 股主数据腿每逢真跑必失败）**
>
> **约束**：BFF 侧任何 `fetch` 的**传输层超时**（undici 的 `headersTimeout`／`bodyTimeout`）必须**严格大于**它要保护的**业务预算**（`AbortSignal.timeout(N)`）。
>
> **为什么**：Node 内置 `fetch` 默认 `headersTimeout=300s`，它**先于**调用方的 `AbortSignal` 触发，且抛的是 `TypeError('fetch failed')` + `cause.code=UND_ERR_HEADERS_TIMEOUT`——`name` 既不是 `TimeoutError` 也不是 `AbortError`。两个后果同时发生：**① 任何 N > 300_000 的业务预算都是假的**（`web/lib/sync.ts` 给 `/products` 的 600_000 从未生效过）；**② 超时被误报成「连接被拒绝/网络不可达」**（违 R16）。现场样本＝2026-11-07 stock 腿：`tookMs=303155` 报 unreachable，而同刻直连 ds 是 `HTTP 200 / 5927 只 / 435.8s`。
>
> **落地**：`web/lib/data-service.ts` 的 `TRANSPORT_CEILING_MS = 900_000`（> 全仓最大 ds 预算 600_000，留 1.5 倍）；安装动作住 `web/instrumentation.ts`（Next 服务端启动钩子）。**调大任何一个业务预算时，必须同步看 `TRANSPORT_CEILING_MS`**——`data-service.test.ts` 有一枚断言把它钉死（`expect(TRANSPORT_CEILING_MS).toBeGreaterThan(600_000)`），改小会红。
>
> **三条实现坑（改这个区域前必读）**：① 安装动作**不能**住 `lib/data-service.ts`——该文件同构（`"use client"` 的 `ProductCharts.tsx` → `lib/events.ts` → 它），顶层 `import undici` 会让 webpack 顺着 `undici → node:assert` 报 `UnhandledSchemeError`，整站编译失败；② `instrumentation.ts` **被 edge 与 nodejs 各编译一次**，里面不许出现任何 `node:` 前缀的 import（连 `await import("node:module")` 都不行——edge 那个编译单元在 bundler 阶段就炸，`NEXT_RUNTIME` 的运行期判断来不及跑）；③ `serverExternalPackages: ["undici"]` **救不了 instrumentation**（它有独立编译单元），必须用 `process.getBuiltinModule()` + `createRequire` 这类**运行期**解析。
>
> **验收要求**：断言不许只验"装了没报错"，必须用**本地慢 server + 真 dispatcher** 双向验证（上限调小 ⇒ 在上限处断且成因码正确；上限调大 ⇒ 撑过延迟成功）。参照 `web/lib/data-service.test.ts` 的「传输层上限真的生效」那组。

> **C35 现值更正（2026-11-12，美股乙；上面判据本体只增不改）**＝`TRANSPORT_CEILING_MS` 900_000 → **2_700_000**（1.5×新最大业务预算）；`/products` 预算改按类型取（`productsBudgetMs(type)`，常量住 `web/lib/data-service.ts`）＝**us 1_800_000／其余 600_000**。当时的三层不变量＝ds 看门狗（us 1500s）＜ web 业务预算（us 1800s）＜ 传输层上限（2700s）；另一条＝web sync `maxDuration` 2400 ＜ ds SCHEDULED 回调 2500（「web 先结束」口径不变）。`data-service.test.ts` 那枚断言已从抄死 600_000 改为**从生产常量算** `max(PRODUCTS_BUDGET_MS, US_PRODUCTS_BUDGET_MS, QUOTE_TIMEOUT_MS)`＝钉真不变量。读数见 [history/2026-11-12-cr10-20-r20-美股乙轮明细.md](history/2026-11-12-cr10-20-r20-美股乙轮明细.md)。

> **C35 现值更正之二（2026-11-28，CR10-49；上面两段原句不回改）**＝**「ds 看门狗 us 1500s」不再是美股主路径的失败线**。`US_LIST_WHOLE_TIMEOUT_S=1500` 现读作**单轮突发采集上限**（`us_list_job.py:421-425` 的 `_burst_timeout_s()`，可用 `US_LIST_BURST_TIMEOUT_S` 覆盖）：到期不是整腿失败，而是进 `waiting`、下一轮按页检查点继续。因此现行不变量只有两条：**（a）`TRANSPORT_CEILING_MS` 必须大于全仓最大单次 ds 预算**（现值 2_700_000 > us 1_800_000 > 600_000）；**（b）web sync `maxDuration` 2400 < ds SCHEDULED 回调 2500**。旧的三层链（1500 < 1800 < 2700）作为**兼容预算**仍自洽，但它描述的是单次请求的最坏耗时，不是整条美股腿的成败判据——把 1500s 当"整腿必然失败线"会读错现行设计。

> **C36 外部名单的「业务键唯一性」是假设，不是事实；去重口径必须在所有消费路径同解（2026-11-08 立，CR10-15；来源＝crypto 类长期 0 行）**
>
> **约束**：把上游列表落进带唯一键的表之前，**必须显式处理"上游同一业务键出现多次"这一形**，且处置口径要在**所有**读这份数据的路径上**同解**（列表／单发查询／批量查询）。不许依赖"上游说它是 symbol／代码，所以唯一"。
>
> **为什么**：只撞一次就够让**整张名单一行都写不进**（`Product` 是 `@@unique([type,code])` ＋ 一次事务全量插入 ⇒ 一条重复即整单回滚）。2026-11-08 实测＝CoinGecko 前 250 里 `USDF` 出现两次（`Falcon USD` / `Aster USDF`，两个不同项目），`Raw query failed. Code: 2067`，crypto 类长期 0 行，且曾被误归因为"网络不可达"。
>
> **落地**：`crypto_provider._unique_by_symbol()` 留**首次出现**（＝市值靠前，与 `_market_item` 里 `for` 首匹配的既有语义一致），去重住在 `_fetch_markets()` **缓存层**——一处去重 ⇒ 单发／批量／名单三处自动同解。三个坑：① 去重**不能**只加在 `list_products`（那会让名单留 A、`get_quotes` 留 B——实测过的既有缺陷：`out[symbol]=…` 裸覆盖使同一 `USDF` 两处两个价）；② 丢行**要留痕**但**不许挂 `degraded`**（那是"上游劣化"的键，挂它等于把我们的唯一键说成上游的锅，会每晚往屏上拼一句假降级）；③ 不许顺手改 `@@unique`——唯一键是全站口径。
>
> **验收要求**：必须有 🔁 牙齿证明"换成相反口径（留末次）套件会红"，并单独断言三条消费路径交出同一个 `name`／`price`。参照 `data-service/tests/test_cr10_15_crypto_symbol_dedup.py` 的 ③④ 两组。

### 第六批（C37–C41，来自 CR10 的同步与出网系列，2026-11-27／11-28）

> 这五条都是"改同步、出网或失败展示前必须自查"的跨层约束：一条在出网层、两条在数据可信层、两条在状态机层。与 C35／C36 同理，独立成批、不回头改编号。

> **C37 出网必须按源族声明，禁止全局代理（2026-11-27 立，W1；来源＝11-27 自然轮 crypto/hk/stock 同时降级）**
>
> **约束**：凡是出网，**必须由代码显式声明**这一发属于哪个源族，不许依赖 `NO_PROXY` 是否写得全，也不许设全局代理。国内源（东财 CDN／新浪／腾讯）与容器间调用**强制直连**；海外源（CoinGecko／yfinance／Tavily／HKEX）**读显式代理、未配则按直连尝试**。
>
> **为什么**：本机是"海外源要代理、国内源必须直连"的混合环境。国内源一旦被代理，实测直接从可用变成 `ProxyError`（11-27 探针：`push2.eastmoney.com` 直连 200／3518ms，套同一枚代理即 `ProxyError`），而东财是 IP 级滚动限流、路径错了整条腿就废。反向也不成立——海外源直连会间歇 `SSLEOFError(8)`。中间的"靠 `NO_PROXY` 兜底"更危险：容器里 `NO_PROXY` 默认不含 `web`/`data-service`，一旦填了 `HTTPS_PROXY`，连 `POST http://web:3000/api/sync` 这种内部调用都会被拦。
>
> **落地**：唯一收敛点 `data-service/app/utils/http.py`，两个语义互斥的出口——`direct_proxies()` 返回 `{"http": None, "https": None}`（**不是空字典**：`requests.merge_environment_settings` 对 env 代理用 `setdefault`，只有键已存在且值为 `None` 才压得住，`{}` 会被 env 原样填回来）；`overseas_proxies()` 配了就有、没配返回 `None`。海外请求另用 `trust_env=False` 的共享 Session，因为 `main.py` 默认把 `NO_PROXY` 设为 `*`，`select_proxy` 会因此绕过一切 env 代理 ⇒ 只有显式传 `proxies=` 才真正生效。
>
> **验收要求**：`test_w1_http_egress.py` 用**真 env + 真 merge** 反锁住"`direct_proxies()` 不是空字典"这一条（换成 `{}` 必须红）；断言未配代理时海外源走直连而不是虚构地址；容器间调用在两枚代理变量都填了的情况下仍然直连。

> **C38 名单类数据的「唯一可发布源」失败时必须 fail-closed（2026-11-27 立，W2；来源＝11-27 A 股整类被新浪替换）**
>
> **约束**：名单类数据（`stock`／`us`／`hk`…）在"主源不可用、备源覆盖面不等价"时，**必须返回空候选并显式失败**，不许拿备源整类替换正式数据。备源可保留**诊断计数**，但不得返回产品行。
>
> **为什么**：11-27 自然轮 A 股名单在东财失败后整类换成新浪，行数与代码口径都不同；这类替换在屏上与"上游真是这批"长得一模一样，事后只能翻日志定性。等价的证伪条件写不出来，就不该让它进正式表。
>
> **落地**：`akshare_provider.py::_list_stocks`（`:1182`）里东财 `clist/get` 是**唯一可发布源**；失败时新浪只取计数，返回空候选＋`acquisitionComplete=false`。Web 侧（`web/lib/sync.ts::_syncTypeInner`）见到 `acquisitionComplete=false` 在**读旧库计数、生成行、建暂存表之前**返回失败，正式 `Product` 零写入、旧数据保留。等价备源（如 hk 的 HKEX）必须先证明"完整覆盖＋字段语义＋集合差"才允许接管，见 §C-4。
>
> **验收要求**：`web/lib/sync-shrink.test.ts` 覆盖"不完整候选零写入"与"非产品口径子集拒绝"两枚反例；DS 侧断言备源路径返回空候选而非部分行。

> **C39 自动补试必须有界：只补自然轮的失败类型、只一次、不带 `force`（2026-11-27 立，W3）**
>
> **约束**：自动重试**只能**由自然 `daily` 轮的 `partial_failed` 触发，且必须同时满足：**只一次**、只补失败类型、**排除 `us`**、不带 `force`。`inconclusive`、手动轮、启动补跑一律不繁衍补试。补试**不得改写**自然轮的 `lastAttempt*`／`lastResult`。
>
> **为什么**：没有上界时一次上游抖动会繁衍出一串重试，既烧上游额度，也让"这一夜到底发生了什么"变成不可读的混合账；带 `force` 则绕过 Web 当日幂等闸门。补试若改写自然轮结局，`legStaleness` 等派生判断会跟着算错。
>
> **落地**：`sync_scheduler.py` 的 `retry` 键是**正交于** `lastAttempt*` 的一位（"今天补不补" vs "今天自然轮结局"），`RETRY_TRIGGER="daily-retry"`、`RETRY_DELAY_S=30min`；`_retry_types_from()` 排除 `us`；`_retry_worker` 起动前校验 `lastAttemptTrigger` 仍是 `daily`；幂等靠 `_transition_retry` 的条件迁移，并发到点只有一个能迁。
>
> **验收要求**：断言 `inconclusive`／手动轮／启动补跑都不生成 `retry` 计划；断言补试前后 `lastAttempt*` 一字不变；断言两次到点只产生一次补试。

> **C40 「更新中」不是终态，且失败必须能落到屏上（2026-11-28 立，CR10-49／CR10-51／W4）**
>
> **约束**：① 五类名单收尾而美股持久化任务未完成时，整轮状态记 `collecting`——**它既不是成功也不是失败**，任何判据不得把它读成终态。② `collecting → completed` 的派生收尾必须**幂等**：只回写状态，不重复采集／发布／刷新，写盘前重读 marker 比对。③ 当日失败必须在界面上表现为"历史快照／无数据＋原因"，不得显示成中性或成功；`skipped` 不算失败。
>
> **为什么**：CR10-49 之前 us 是在普通轮里跑的一条腿，整腿超时＝整轮失败；改成持久化任务后，如果还拿"五类收尾"当整轮终态，观测端会在 us 仍在采集时判出一个假的 `completed`。反过来，收尾若不幂等，三个入口（主轮写盘后复查、美股完成通知、DS 启动恢复）会各自触发一次发布／刷新。
>
> **落地**：`sync_scheduler.py::_finalize_collecting_from_us()`（`:385-487`）——进入条件是当日 `daily/collecting`＋`collectingTypes` 含 `us`＋五类无 `failedTypes` 与逐类 `error`＋美股当日已发布并刷新完成；`CHAINED_OUTCOMES` 含 `collecting`。Web 侧 `web/lib/freshness.ts` 四态、`web/lib/sync-state.ts` 读共享卷 marker（不新增外部请求）。
>
> **边界（别扩大解读）**：W4 这套判据**只消费名单同步结果，不消费 `lastRefresh`**——五类行情的 `partial_failed` 不进这条提示链。这是已声明范围，不是漏实现；要补需新的需求字。
>
> **验收要求**：`test_cr10_38_natural_watch.py` 断言 `collecting` 不终态、`completed` 才封存、上一轮刷新不冒充本轮；`test_cr10_52_refresh_state_persist.py` 断言收尾不重复发布／刷新；Web 侧断言 `skipped` 不渲染为失败。

> **C41 运行态持久化：写自己落盘、恢复有优先级、按轮分槽（2026-11-28 立，CR10-52）**
>
> **约束**：观测接口（如 `/sync/status`）**不得隐性依赖另一个服务的健康**。刷新腿收尾必须自己落摘要；重启恢复的优先级是**先读本地摘要、读不到才回落跨服务来源**；同一轮次的结果按 `runId` 分槽保存，不同轮次不得互相覆盖。
>
> **为什么**：CR10-51 的恢复逻辑在内存结果缺失时按 `runId` 只读访问 Web `/api/health`，等于让 DS 的观测面挂在 Web 上——Web 未就绪时观测一起瘸。而"自然轮"与"W3 补试轮"若共用一枚键，02:30 的补试会盖掉 02:00 自然轮的 fund/hk 缺口，正好抹掉要看的东西。
>
> **落地**：`sync_scheduler.py` 写 `runtime/sync-refresh-state.json`（随 `SYNC_STATE_FILE` 隔离），按 `runId` 分槽（自然轮 `daily-<date>`、补试轮 `retry-<date>`），保留 `REFRESH_STATE_KEEP=4` 轮、同 `runId` 重写＝替换。`_recover_last_refresh()` 先读摘要、读不到才回落 Web 持久化进度（兼容路径，来源未删）；新增 `lastRefreshSource=disk|web-progress|null`，`lastRefreshFromWebProgress` 含义一字不动。写盘失败**只告警、不改本腿 `outcome`**——落盘是观测设施，不是业务判据。
>
> **验收要求**：`test_cr10_52_refresh_state_persist.py` 22/22：多轮分槽、跨日与补试轮不冒充自然轮、摘要损坏静默回落、写失败不改结论；候选容器内 `status()` 零网络（`webCalls=[]`）。
>
> **装载状态（2026-12-01 19:05 现查）**：本条代码已随 `819f9ac` 入库，并已包含在正式镜像 `cr1052-1130-cand`（`d804016feed4`）中，**11-30 16:34 装载完成**；旧候选 `cr1052-1128-cand` 缺 `819f9ac`，未使用。**两层自然验证已于 12-01 全部通过**：第一层 02:44 新码自行写出 `/data/runtime/sync-refresh-state.json`（3,644 B，`daily-2026-12-01` 槽）且与 `/sync/status` 逐键全等；第二层 17:21 单次 DS-only `restart` 后 `lastRefreshSource=disk`、`lastRefresh.recoveredFromDisk=true`、`runId`／`weakTypes` 不变、无新 attempt。15:01 宿主重启另提供 `null → disk` 首次恢复证据。读数见 [12-01 报告 §6.3](history/2026-12-01-CR10-52两层验证与Docker自更新扰动.md)。

### 第七批（C42–C43，工程卫生与本地工具边界，2026-12-08）

> **C42 正式 Node 依赖只认 npm 锁文件，pnpm 文件仅限本机（2026-12-08 立）**
>
> **约束**：`web/` 的正式安装、镜像构建与发布**只以 `package.json`＋`package-lock.json`（npm）为准**；`web/pnpm-lock.yaml`、`web/pnpm-workspace.yaml` 是主机的本地工具文件，不得提交、不得用于 Dockerfile／正式构建，也不得以它们替代 `npm ci`。若未来正式迁移 pnpm，必须另立完整迁移任务（锁文件、Dockerfile、CI、回滚一并改），不得顺手切换。
>
> **为什么**：两份锁文件并存会产生“本机能装、镜像装不上”或版本漂移；`web/Dockerfile` 与既有 C24 都按 npm 锁文件记账，正式链路只允许一个事实源。
>
> **验收要求**：`git ls-files web` 中锁文件只应出现 `package-lock.json`；正式构建仍能 `npm ci`；两份 pnpm 文件保持未跟踪且被 `.gitignore` 挡住。

> **C43 离线测试的临时目录必须落在 `.tmp/` 内（2026-12-08 立）**
>
> **约束**：任何会创建临时文件／目录的测试或门禁子进程，必须把 `TEMP`／`TMP`／`TMPDIR` 显式指到仓库内 gitignored 的 `.tmp/`（当前为 `.tmp/gate`），不得依赖宿主 `%TEMP%` 可写，也不得让 Python `tempfile` 回落到仓库根或 `data-service/`。
>
> **为什么**：本机 `%TEMP%` 对子进程不可写时，`tempfile.mkdtemp()` 会按 `TMPDIR → TEMP → TMP → cwd` 回落；历史上一次全量门禁在仓库根与 `data-service/` 留下 2,057 个 `cr*`／`c3-*` 临时目录，既污染 `git status`，也可能把测试夹具 `.env` 混进可提交区。
>
> **落地**：`scripts/gate.mjs` 为 DS 子进程注入 `DS_TEST_ENV`（`TEMP`／`TMP`／`TMPDIR`＝`.tmp/gate`），跑前重建、跑后清理；单个套件自行 `mkdtemp()` 时也应显式传 `dir` 或复用同一环境变量。
>
> **验收要求**：完整 `node scripts/gate.mjs --offline` 通过后，`git status --untracked-files=normal` 不出现新的测试临时目录；仓库根与 `data-service/` 不新增 `cr*`／`c3-*`。

### 第八批（C44，基金决策边界，2026-12-29）

> **C44 基金评估事实、个人适配与建议必须分离，数据不足不得补造结论（2026-12-29 立）**
>
> **约束**：`web/lib/fund-facts.ts` 只从真实 `/fund/dossier` 生成事实评估与数据缺口；`web/lib/fund-evaluation.ts` 将归一化事实快照按 `(code,methodologyVersion,inputHash)` 落库，个人适配在读取时按当前档案与手动持仓重算，**不写回事实快照、不产出单一总分、不自动投顾或交易**。首期评价范围只含场外开放式股票型／混合型／指数型（含 ETF 联接）／债券型，货币仅展示；其余类型即使有真实净值事实也不得输出个人适配。业绩口径必须为分红再投资复权；数据过期、缺 1 年窗口、无数据或类型不支持时返回明确阻碍并拒绝适配；无费率／规模／经理／基准／同类样本时展示为缺口或提示，不补猜测。**空持仓表不等于用户确认零持仓**，缺档案或持仓时先询问；成本集中度只按已知成本计算并标明非市值占比，无成本不当作 0。历史回撤与同类收益位置不得写成未来保证或风险调整结论。
>
> **为什么**：个人基金场景里最危险的是把“有数据”误当“可给建议”，或把读取时的个人适配混进事实账本；伪精确分数和补造数据会让用户误以为结论可追溯。事实与适配分离后，同一快照可按用户变化重新判断，且每个结论都能回溯到快照和真实缺口。
>
> **守护位置**：`web/lib/fund-facts.ts`、`web/lib/fund-evaluation.ts`、`web/lib/fund-portfolio.ts`、`web/lib/fund-positions.ts`、`web/lib/fund-evaluation.test.ts`、`web/lib/fund-portfolio.test.ts`、`data-service/app/fund_dossier.py`、`data-service/tests/test_fund_dossier.py`；聊天只注入 `FUND_TOOLS` 与档案工具见 §B「网关工具集分套」。

### 第九批（C45，基金快照核验与缺口显式，2026-12-29 晚）

> **C45 基金评估不得用陈旧、部分或降级的快照冒充已核验事实，缓存与读取失败不得静默补默认值（2026-12-29 晚立）**
>
> **快照门禁**：Web 仅当最新快照同时满足「当前方法版本 `fund-facts-v1`、事实状态 `ok`、核验时间 `verifiedAt` 距当前不少于 0 且小于 6 小时、`asOf` 未过期」时才复用；`partial`／`insufficient`、旧方法版本、过期或未来核验时间一律不得复用。用户刷新传 `refresh=true`，不得被缓存拦截。响应 `outcome` 只取 `reused`／`created`／`verified`，复用返回 `reused:true`。同 hash 只刷新 `verifiedAt`，不改 `createdAt`；不同事实（含缺口或缓存年龄变化）新建历史快照，不删除旧行。详情页深链不存在、错配、读取异常或旧方法时不得把旧评估当当前结论展示。
>
> **事实与档案**：`assertFundDossier` 必须深度校验嵌套结构与数值／日期（不是只查顶层对象）；坏载荷不得落库或穿透页面。读取档案失败或 `profile.degraded=true` 时，适配一律把期限／风险／回撤作为不可确认并返回 `profile` 阻碍，不以默认值补成 `needs_information` 或可讨论；界面三字段明示读取失败。持仓为空仍不等于确认零持仓。
>
> **DS 预算与缓存回退**：`get_fund_dossier` 总等待预算 80 秒（六腿中五独立腿并发，分类后派生同类腿），到期返回，不等待后台线程；只有预算内完成且响应未关闭的结果可回写成功缓存。单腿失败或超时只可用不超过 24 小时（`FUND_DOSSIER_GRACE_MAX_AGE_S=24*3600`）的最近成功值，并在 `gaps`／`note`／`sources` 显式写原因、缓存年龄、缓存时间（北京时间）及 `cache:<api>` 来源，整体 `status=partial`、`degraded=true`；超过 24 小时不得使用。失败／超时／晚到不续期成功缓存，缓存时间不是事实日期；后台晚到线程不得写缓存或响应。
>
> **接口与日期**：持仓写接口只把输入校验失败（`FundPositionValidationError`）回 400，数据库及未知异常回通用 500 且不泄漏原始信息；GET／DELETE 同样脱敏。评估取数失败回 502，其余未知错误 500；跨站 origin 拒绝 403 不等于鉴权。持仓确认日期的库值是 UTC 瞬间，编辑回填必须按北京时间日界，提交为选定日期 `T00:00:00+08:00`，禁止直接截取 UTC 日期。
>
> **为什么**：这些是事实可信度与失败可见性的边界：旧方法、部分事实、超龄缓存、降级档案若被当作完整新事实，条件式建议会建立在错误前提上；把 DB 故障说成输入错误、把 UTC 前一天写回，都会让用户看到错误数据却以为已保存。
>
> **守护位置 / 测试**：`web/lib/fund-evaluation.ts`、`web/lib/fund-facts.ts`、`web/lib/fund-portfolio.ts`、`web/app/components/FundDecisionClient.tsx`、`web/app/components/FundPositionPanel.tsx`、`web/app/funds/[code]/page.tsx`、`web/app/api/funds/{evaluate,positions}/route.ts`、`data-service/app/providers/akshare_provider.py`；`web/lib/fund-evaluation.test.ts`、`web/lib/fund-evaluation-service.test.ts`、`web/app/api/funds/evaluate/route.test.ts`、`web/app/api/funds/positions/route.test.ts`、`web/app/components/FundDecisionClient.test.tsx`、`web/app/components/FundPositionPanel.test.tsx`、`web/app/funds/[code]/page.test.tsx`、`web/app/page.test.tsx`、`data-service/tests/test_fund_dossier.py`（60 项）。

### 第十批（C46，智能搜索基金专用、热点基金化与首页/导航重构，2026-12-30）

> **C46 智能搜索只展示并进入基金；热点基金关联保留；首页为紧凑热点、自选/评估独立（2026-12-30 立，当晚补充）**
>
> **约束**：`/search` 不提供分类切换，页面与缓存只保留 `type=fund`，基金结果只进入 `/funds/<code>`；专用 `GET /api/funds/search` 由服务端固定 `lockedType="fund"`，忽略请求的 `type`，浏览、查询与排序只返回基金。共享 `GET /api/search` 与 browse/search 库保持全类型默认与显式 type，供 MCP、历史脚本和旧页面兼容，不得收窄为基金。旧搜索深链、旧 `all` 搜索历史与非基金缓存不得绕过过滤展示基金以外结果，刷新及写缓存只存基金；打开结果提交的 type 固定 `fund`。首页默认只呈现紧凑近期热点摘要（最多 6 条，不展开相关基金列表、不挂 `HotspotFeed`／SSE／抓取），摘要可进入独立 `/hotspots` 完整列表；`/hotspots` 保留完整热点能力，热点相关区只展示基金、不混排股票，关联基金按基金名称关键词匹配，文案明确「按基金名称关键词匹配，仅作研究线索，不代表成分、持仓或推荐」，每项进入 `/funds/<code>`。热点接口的 SSE 事件与 `/news` 等历史兼容页保持可用，不得因搜索收口或热点基金化删除、移动或屏蔽；首页紧凑热点不替代完整热点页或基金研究工作台。
>
> 原默认首页基金工作台改为模块独立入口：`/watchlist` 自选基金按基金代码合并关注（`Watchlist type=fund`）与手动持仓（`FundPosition`），两类事实独立，取消关注不删除持仓、删除持仓也不取消关注；旧非基金自选只在库中保留，不在基金入口展示、不迁移、不删除。`/evaluations` 为独立评估记录页，读取最近 50 条并按基金归并：每只基金默认显示最新一条，历史记录折叠可展开，每条可深链回 `/funds/<code>?snapshot=<id>`。Nav 一级入口为 首页／近期热点／自选基金／评估记录／基金库／智能助手／个人档案，基金详情不强亮一级入口；全站统一 B 站风格蓝粉白圆角视觉 token，保留红涨绿跌与无障碍。本约束不改变 C44 评估范围或 C45 事实门禁。
>
> **为什么**：用户只要求智能搜索聚焦基金，并明确不要屏蔽首页热点；同时要求恢复热点对基金的研究线索关联。12-30 晚用户进一步明确首页只要热点简单摘要、完整热点独立成页、取消基金工作台作为默认首页并把自选与持仓合并、评估记录拆出，同时参考 B 站重设计全站 UI。搜索、首页热点摘要、完整热点页、自选基金、评估记录与基金研究是不同入口和职责。服务端固定类型避免前端缓存、深链或手工参数重新带回非基金结果；相关区只展示基金并标明关键词口径，避免把名称匹配误读为成分、持仓或推荐；自选与持仓事实分开，避免取消关注误删持仓；评估按基金归并便于扫读但保留全部历史深链，同时保留共享接口与旧页面兼容调用。
>
> **守护位置 / 测试**：`web/lib/search-api.ts`、`web/app/api/search/route.ts`、`web/app/api/funds/search/route.ts`、`web/app/search/search-client.tsx`、`web/app/search/page.tsx`、`web/app/search/loading.tsx`；`web/lib/hotspot-funds.ts`、`web/lib/hotspots.ts`、`web/app/HotspotFeed.tsx`、`web/app/hotspots/page.tsx`。
>
> **首页与模块重构守护**：`web/app/page.tsx`、`web/app/layout.tsx`、`web/app/globals.css`、`web/app/watchlist/page.tsx`、`web/app/watchlist/FundWatchlistClient.tsx`、`web/app/evaluations/page.tsx`、`web/lib/fund-watchlist.ts`、`web/lib/fund-evaluation-groups.ts`、`web/app/funds/[code]/page.tsx`、`web/app/components/FundDecisionClient.tsx`、`web/app/components/WatchButton.tsx`、`web/app/components/Nav.tsx`；`web/app/api/search/route.test.ts`、`web/app/api/funds/search/route.test.ts`、`web/app/search/search-client.test.tsx`、`web/lib/hotspot-funds.test.ts`、`web/lib/hotspots-ingest.test.ts`、`web/app/HotspotFeed.test.tsx`、`web/app/hotspots/page.test.tsx`、`web/app/page.test.tsx`、`web/app/watchlist/*.test.tsx`、`web/app/evaluations/page.test.tsx`、`web/lib/fund-watchlist.test.ts`、`web/lib/fund-evaluation-groups.test.ts`、`web/app/components/WatchButton.test.tsx`、`web/app/funds/[code]/page.test.tsx`、`web/app/components/Nav.test.tsx`。

### 第十一批（C47，热点时间窗、助手自适应与详情信息架构，2026-12-31）

> **C47 热点按消息时间分窗、助手自适应屏幕、详情页信息层级清晰（2026-12-31 立；更正 C13／C46 已过时口径）**
>
> **约束**：首页只展示北京时间（`Asia/Shanghai`）今天最多 6 条热点，按 `publishedAt`（消息时间）倒序，未知时间排后并显式标注「消息时间未知」，不得把更早日期的热点混入首页；首页仍不渲染 `HotspotFeed`／SSE／抓取。`/hotspots` 展示含今天在内滚动 7 个北京时间自然日，按 digest 日期分组；刷新与 SSE 均按 id 合并入窗口（同 id 以最新内容为准）并裁剪窗口外记录，不再跨日整表替换；窗口外的新事件不提示“收到新热点”。`GET /api/hotspots` 支持 `days=1–30`，`date` 与 `days` 同时传入或 days 非法返回 400；不传参数保留兼容行为。C13 原「热点 digest 跨日期必须整表替换，同日才按 id 去重增量」与 C46 原首页「近期热点摘要（最多 6 条）」的日期范围现由本条更正，C13 其余界面约束与 C46 其余搜索／入口约束继续有效。
>
> **消息时间**：`HotspotDigest.publishedAt` 可空，旧行保持 NULL、不得回填或推测；data-service 解析原始新闻时间，带时区按偏移、无时区按北京时间、转 UTC ISO 存储，仅日期／空／非法为 NULL；topic 时间取匹配新闻的最新有效时间，各来源各自携带 `publishedAt`；无有效时间时前端显示未知，不伪造时间，汇总时间另列。
>
> **智能助手与详情**：`/chat` 随视口弹性撑满（内部消息／输入约 900px 居中阅读宽），桌面双栏、移动上下排列；连续工具步骤默认折叠进「查看取数过程（N 步）」，失败必须可见；摘要卡「决策要点」只留核心，其余进「更多依据」；系统提示必须保留数据口径（快照 ID／asOf／证据链接）、反证、缺口、不可信网页边界与免责声明，正文不得泄露工具 JSON／内部字段名。基金详情首屏同时呈现「资料是否够用」「与我的条件是否匹配」两结论、当前区间四指标（区间收益／年化收益／最大回撤／年化波动）与风险一行；六项页内导航（结论／与我的条件／历史表现／持仓与公告／资料与费用／数据与来源）且页底保留我的持仓；披露用重仓股／行业配置／定期报告／公告四页签并默认首个有数据页签；既有空态、历史快照、旧方法警示、档案失败隔离、持仓异常、行业混期占比保护、公告白名单、不构成投资建议全部保留；不改取数、评估与适配计算。
>
> **为什么**：用户要求首页看“当天最新”，热点页看“最近一段时间”而不是全库或单日；消息时间缺失必须明示，不能用 digest 生成时间冒充事件时间。旧跨日整表替换在滚动窗口下会丢掉窗口内其它日期；对话与详情文字生硬、信息层级混乱，需要稳定排版契约而非改动事实或结论。
>
> **守护位置 / 测试**：`web/lib/hotspots.ts`、`web/lib/hotspot-window.ts`、`web/app/api/hotspots/route.ts`、`web/app/page.tsx`、`web/app/hotspots/page.tsx`、`web/app/HotspotFeed.tsx`、`web/app/chat/page.tsx`、`web/app/chat/ChatUI.tsx`、`web/app/layout.tsx`、`web/lib/gateway.ts`、`web/app/components/FundDecisionClient.tsx`、`web/prisma/schema.prisma`、迁移 `20261231190000_hotspot_digest_published_at`、`data-service/app/hotspot/pipeline.py`；`web/lib/hotspot-window.test.ts`、`web/lib/hotspots-list.test.ts`、`web/lib/hotspots-ingest.test.ts`、`web/app/api/hotspots/route.test.ts`、`web/app/page.test.tsx`、`web/app/hotspots/page.test.tsx`、`web/app/HotspotFeed.test.tsx`、`web/app/chat/ChatUI.test.tsx`、`web/lib/quality-cases.test.ts`、`web/app/components/FundDecisionClient.test.tsx`、`data-service/tests/test_hotspot_published_at.py`。

> **C28 现值更正（2026-10-30，只增这一段；上面 C26–C33 表里 C28 那行原句不回改）**＝C28 正文那句
> 「头部缺口补齐分支与尾部增量分支**都必须同时判断** `lastFailed` 与 `lastChecked`」按现行代码应读成
> **头部专用**：`web/lib/kline.ts:311-340` 的头部缺口分支确实双判（成功写 `lastChecked`、失败/空响应写 `lastFailed`）；
> 而 `:342-358` 的**尾部增量分支用独立的 `lastCheckedTail`**，成功与失败**都写它**（`:354`／`:357`），
> 因此 30 分钟抑制等价于「失败窗口＋复查窗口」合并计时——功能上不违反 C28 与 C34 的对称记账要求，
> 差别只在措辞。**为什么保留这个拆分**：CR-05 刻意把尾部复查窗口从 `lastChecked` 拆开，防的是
> "头部补全成功立刻压制同一请求的尾部增量"；合并双判会让头部失败顺带压住尾部 30 分钟。
> ⚠️ 附带更正一条账上旧判断：`web/lib/kline.ts` **不在** `DS_RESPONSE_FILES`（那五枚都在 `data-service/app/`）
> ⇒ **改它不会点亮闸2 L3**、不需要 `window_contract.py --live --write` 同窗重采。

> **C28 现值更正之二（2026-11-13，只增这一段；上面 10-30 那段原句不回改）**＝CR10-27 后尾部分支条件现值 `kline.ts:360`（`maxCached <= end`，含缓存末日），`lastCheckedTail` 现有**三处写点**——同日顺延 `:369`（本请求已为头部回源且尾部无新日）／成功 `:376`／失败 `:379`，对称记账不变；头部双判语义不变（成功写 `lastChecked`、失败/空响应写 `lastFailed`，`headFetchAttempted` 标记在 `:340`）。CR-05 拆分保留：尾部有新日时头部不压制尾部。

> **P1-1 fresh 例外（2026-12-17，只增这一段；上面 C11/C28/C34 原句不回改）**＝详情页 K 线改走 `getFreshKlineRange` / `getFreshKlineSnapshot`（`web/lib/kline.ts`，内部 `/api/kline?fresh=1`）：仅 `end >= todayIso()` 时每次强制从缓存末日（含同日）尾刷新，`FRESH_WAIT_MS=5_000` 超时即取消回源；失败/超时写独立短退避 `FRESH_BACKOFF_MS=10_000`（键按 `type:code:腿`，挂 `globalThis`），**不写**默认 30 分钟 `lastFailed`，成功清除退避并更新 `lastCheckedTail`；头部缺口仍走原 30 分钟 `lastChecked` 窗口，空响应按「无更早交易日」写 `lastChecked` 而不写 `lastFailed`；尾部返回最大日期早于缓存最大日期视为陈旧、不覆盖缓存；宽窄并行与切片见 [OPTIMIZATION-PLAN.md](OPTIMIZATION-PLAN.md) §3.1。默认 `getKlineRange`（工具/研究/`/api/kline` 不带 fresh）的 C11/C28/C34 语义一字不变。

> **CR5 修复的需求映射**（CR5 未新增需求编号，其修复回填到既有需求）：
> CR5-1 → R15；CR5-2 → R16（新增）；CR5-3 → R17（新增）；CR5-P5 → R5/R16；
> CR5-P1 → C17/C27；CR5-P2/P3/P6 → R10/C33；CR5-D1 → R13（暂不处理）；
> CR5-D2/D3 → M1 webhook / M2 LLM 兜底（暂不处理）；CR5-P4 写接口鉴权 → 上云前必补。

---

## B. 跨服务 / 跨语言契约坑

> 这一节按"踩过的坑"记，不按接口记。每一条都曾造成**静默错误**（不报错、测试也不挂）。

| 契约 | 事实 | 教训 |
|---|---|---|
| **日期格式（web 侧）** | `/api/kline` 的 `normalizeRange`（`web/lib/kline.ts`）**只接受 ISO 带连字符** `/^\d{4}-\d{2}-\d{2}$/` | 不匹配即**静默回落默认值**（`start=today-90`、`end=today`），既不报错也不写 note |
| **日期格式（akshare 侧）** | akshare 入参要**紧凑 8 位** `YYYYMMDD`（如 `ak_stock_disclosures`） | 两个契约方向相反，改代码时极易误伤另一个 |
| **已发生的实例** | `data-service/app/research/adapter.py` 的 `_iso_days_ago`/`_today_iso` 曾用 `strftime("%Y%m%d")` 回读 web `/api/kline` → 被静默回落 → **研报的 K 线/阶段维度永远是 90 日口径**，`days` 参数整个是装饰品，「研报与详情页归因同源」在窗口长度上并不成立 | CR7-2（修复状态见 [FIX-LEDGER.md](FIX-LEDGER.md)）。**两侧都有数据返回，集成测试不会失败**——与 V1 同族 |
| **Prisma DateTime 在 SQLite 的存储** | Prisma 存的是 **Unix 毫秒整数**（实测 `typeof(date)='integer'`） | 原生 `INSERT` 若传 ISO 字符串，该行与 Prisma 生成的 `date >= ? / <= ?`（数字比较）**不匹配** → 带日期范围的查询**静默漏行**。V1 实测污染 3 行，导致 K 线图少一根、缓存天数虚高、R13 交叉验证失败。**规则：原生写入必须传 `dayStart(d).getTime()`** |
| **北京时间口径** | web 侧用北京时间建/查 `(type,code,date)`；data-service 侧曾全部用**本地时区** `date.today()` | TZ≠Asia/Shanghai 时，北京时间 00:00–08:00 区间会出现"回调带 D-1 → D 行永久 running + D-1 重复行"与每日限额错位。**规则：data-service 一律用 `app/utils/timeutil.py` 的 `beijing_*()`，禁用 `date.today()`**（CR-06） |
| **`/api/kline` 的 `phases` 字段** | 研报与详情页归因同源的契约（P5 落地定稿新增） | 改动 `/api/kline` 响应结构时须同步 `research/adapter.py` |
| **provider 的 `currency` 字段** | provider 早已返回（hk=HKD / us=USD / sina-bond=CNY），但 `web/lib/data-service.ts` 的 `Quote` 类型**当时没有该字段**（发现当日全 web 侧 `grep currency` 零命中——**09-27 复核：已不成立，现 12 个文件命中**） | 港股在列表与详情页显示成无单位数字（`100` 实为 100 港币）。CR7-4（修复状态见 [FIX-LEDGER.md](FIX-LEDGER.md)；**09-26 复核：TS 契约已补，但备源侧仍不返回该字段 → 见下一条**） |
| **备源的"标的身份"（09-26 实测）** | 腾讯 `qt.gtimg.cn` 的符号是 `sh/sz + 6 位数字`，**同一 6 位数字在基金与股票/转债两个空间指代两个品种**：`000001` 场外基金=华夏成长混合（净值 1.295）↔ `sz000001`=平安银行；`110022` 场外基金=易方达消费行业（净值 2.78）↔ `sh110022`=交易所品种（140+ 元级序列） | `tencent_provider.py:20-27 _symbol()` **只看数字前缀、不看 `type_`**，却被注册进 `fund` 备源链（`:286`）。主源（天天基金）一冷却就静默换标的返回，且 web 会把它 `upsert` 进 `KlineDaily(type,code,date)` → **持久污染**。**规则：任何按代码前缀猜交易所的映射，都必须先用该类型的权威判据收窄**——场内基金用 `akshare_provider.py:145-147 _is_exchange_traded_fund()`，参照 `sina_provider.py:18-23 _etf_symbol()` 的"不匹配即 `None` → `ProviderNotSupported`"写法。同文件 `_hk_symbol` 的注释早已点破"绝不能复用 `_symbol`"，但只在港股侧规避了。CR9-1 |
| **降级不得丢语义字段** | 主源与备源返回的**字段集合不同**，09-26 实测三例：① `currency` 仅 hk/openbb/sina-bond 返回、腾讯不返回；② `timestamp` 三形态（akshare ISO、腾讯 A股 14 位紧凑串 `20260924161444`、腾讯港股斜杠带空格 `2026/09/18 16:08:32`）；③ 腾讯**日 K 不返回 `amount`** | 东财冷却（本机常态）时：港股价格退化成无单位数字、详情页时间戳变 14 位数字串、`test_p0` 的"volume/amount 非空"必挂。**①② 已于 09-26 在 provider 边界修掉（`000d721`：`CURRENCY_BY_TYPE` + `_ts_iso` 按"只取数字"归一；**① 现由 `tencent_provider.py:25/144` 直接给腾讯补上 `currency`，"腾讯不返回"仅作为当时的实测事实保留**）；③ 也已于 09-26 批次三按"显式声明而非补齐"修掉（`tencent_provider.py:244` `"amount": None` 键恒在 + `:256` note 说明）＝**CR9-29 ✅，不再开放**。**规则：新增/修改备源时逐字段核对是否与主源同形；展示层若依赖某字段，必须断言"备源路径下该字段仍非空"——只测纯函数等于没测**（CR9-6/7/29） |
| **`start/end` 在备源不一定生效** | 腾讯日 K 路径实测忽略请求窗口（要 2026-06 返回 2024 年起的序列） | 上层若信任备源的窗口参数就会静默拿到错区间。取数后须自行按 `start/end` 过滤，或断言返回区间。CR9-1 附带 |
| **列表类降级也必须声明来源（09-27 CR9-31）** | `/products` 的响应契约是 `{type,count,products,source[,degraded,note]}`；provider 侧 `list_products()` 默认可继续返回裸 `list`，**内部自带主备切换的必须改返 `(items, meta)`**，由 `base.py:list_products_with_meta()` 归一（REST 与 MCP `list_products` 两条出口都走它）；**10-05 CR9-63 追加第三个可选键 `intentionalSubset`**＝provider 声明"这批行数天然少于完整集合，且这是**产品口径**而不是上游劣化"，BFF 的降级缩水闸**只在收到它时**放行、未声明时原判据一字不动，`degraded` 仍照旧存在（两件事两个键，不许共用一个布尔） | 09-27 实测：东财冷却时债列表 1059→327，而响应里**没有任何字段说得出这是备源快照**——与"上游真只有 327 只"长得一模一样，BFF 的缩水保护只能写"疑似"，实网断言只能事后翻日志定性。**行情链路早就由 `chain_call` 写 `note`（`chain.py:31-35`），列表链路此前是漏的。规则：多源链的每一条出口都要能回答"这批数据来自哪个上游"**（C23 的另一半：验收断言按源分别取数） |
| **完整候选不得借子集声明发布（2026-11-21 CR10-40）** | `/products` 另以 `acquisitionComplete` 与 `productPolicySubset` 分离采集完整性和产品口径。`acquisitionComplete=false` 时 Web 在读旧库计数、生成行和建暂存表之前失败，哪怕同时返回 `products`/`intentionalSubset` 也不得写正式 Product；`intentionalSubset=true` 且 `productPolicySubset=false` 同样拒绝。只有完整采集后的既定产品口径子集才可进入原 70% 闸，阈值不放宽。正式装载必须同时包含 DS 与 Web，不能只装 DS 而留旧 Web 消费侧 | `data-service/app/providers/akshare_provider.py::_list_us_stocks`、`data-service/app/providers/hk_provider.py::list_products`、`web/lib/sync.ts::_syncTypeInner`；`web/lib/sync-shrink.test.ts` 覆盖不完整候选及非产品子集反例。设计见 [PLAN M2](PLAN.md) |
| **进程内两调度器的让位契约（09-26 CR9-4）** | 同步补跑要让位热点补跑（共用东财令牌桶），但**判据只能是"热点是否已定案"**（`hotspot/scheduler._state["catchUpResolved"] == 今天`），不能是"当日有没有 digest 产出" | `count==0` 有两种完全相反的成因：① 02:00–08:30 启动，热点未到点不会跑；② 热点跑了但落库 0 行（新闻源全挂 / ingest 401）。用产出反推 ⇒ 两种情况都死等到 600s 上限后 `return`，而调度器只在 02:00 触发 ⇒ **当天主数据同步整日不发生**。规则：跨模块的"要不要等待"必须由**对方显式记录的决策状态**决定，不由**外部可观测的产物计数**反推；同理到上限时只有"对方仍在跑"才允许放弃本轮 |
| **改动对运行中的进程不可见（09-26 实证；09-27 加码）** | dev 侧 data-service 以 `python -m uvicorn app.main:app --host 127.0.0.1 --port 8000` 启动，**不带 `--reload`**；且 **Git Bash 的 `pkill -f uvicorn…` 杀不掉 Windows 进程** ⇒ 新实例因端口 `10048` 自行退出，而 `curl :8000/health` 照样 200（响应的是**旧进程**） | 守卫已落码并提交后，直连 `:8000` 仍返回改动前的行为。**规则：任何"实测/终验/手测"证据，只有在确认服务已重启（或附一条证明新行为生效的探针）之后才成立**；09-27 追加可执行判据——**重启后必须核对监听 PID 已变、且新日志里没有 `10048`**（`netstat -ano \| grep ":8000 .*LISTENING"`；杀进程用 `taskkill //PID <pid> //F`）。当天我就因此拿旧进程连测了三轮才察觉（CR9-24）。**10-15 19:0x 现查更正（只增一句、原句留着）**：本行那句 `python -m uvicorn …` 在本机的全局解释器（`E:\python\python.exe`）上**必崩**＝它没有 `apscheduler`，`app/main.py:21` → `app/hotspot/scheduler.py:24` 那句 import 直接 `ModuleNotFoundError`（回执 `data-service/runtime/ds-1015-1855.log`）；可用解释器＝`data-service/.venv/Scripts/python.exe`（已登记为待拍板 **#73**，README「常用命令」那条已按它改）。⚠️ 另记一条：venv 起的进程 `Get-Process .Path` **仍报全局路径**（重定向器）⇒ 解释器只能当场 `-c "import apscheduler"` 判，别拿 `.Path` 当判据 |
| **BFF 的 ds 调用预算必须 ≥ ds 侧一条请求的最坏耗时（10-11 夜 R13 实证；10-12 CR9-88 修）** | BFF 每条 ds 调用都带 `AbortSignal.timeout(ms)`，而 ds 端"慢"有两个**不体现在响应里**的来源：源族限速器排队 `acquire()`（`utils/limiter.py` 默认 **20s**）＋多 host 两轮重试（`akshare_provider.py` 失败路径 3 host × 2 轮 × 每发 15s）⇒ 一条 stock `get_quote` 的最坏耗时**远大于 15s**。`/api/quote` 与详情页 SSR 曾各写死 **15s**（全站 `dsGet` 默认与 `/api/quote/verify` 早已 30s）⇒ 上游抖动时多 host 降级还没跑完就被 BFF 掐断 | 10-11 夜字面 `code=600519 503 in 15792ms`，**同发 ds 侧 12 次全 200**（是 BFF 掐的不是上游挂）；而那条裸 `catch {}` 又把异常回成「data-service unreachable，请确认已启动」——**ds 明明在跑，失败原因说反**（违 R16）。**规则：① 任何 BFF→ds 的超时预算都要按"ds 侧最坏耗时（排队＋重试）"定，不能只按"正常一次多久"；② 分档调用不许比全站默认更短**（此例 15s < 默认 30s）。**修法与全部证据（CR9-88）见 [history/2026-10-12-fix-ledger-待拍板已闭环归档.md](history/2026-10-12-fix-ledger-待拍板已闭环归档.md) 第 63 项**（预算常量、catch 两分、C34 🔁 读数都在那里，本行不复述）。**另注意 `NO_PROXY=*`（§D）保证东财直连但**不影响**这条——超时是本地预算，与代理无关** |
| **provider 边界必须归一异常，chain 不许泛捕（11-13 CR10-28）** | `chain_call` 只捕 `(ProviderError, ProviderNotSupported)`（`chain.py:28`）⇒ provider 裸抛 requests 原始异常会掀掉整个降级循环。真链现查＝`fund=[akshare, tencent, sina]`、`us=[openbb, tencent, sina]`（腾讯**非末源**，逃逸吃掉下一源）；`stock`/`hk` 腾讯是末源 ⇒ 表现为端点崩 | **规则：① 每家 provider 在自己的 I/O 边界把网络/HTTP/非法 JSON 归一为 `ProviderError` 并 `from e` 留因；② 归一只包 I/O＋载荷提取，字段映射与 candle 构造留在包外；③ 不许在 `chain.py` 泛捕 `Exception`，也不许在 provider 边界宽抓——桩与调用方用 `AssertionError` 表达"不该发请求"，宽抓会掩盖编程错误；④ 异常类必须导入期绑定（`from requests.exceptions import RequestException`），因为离线套件把模块的 `requests` 名换成只有 `get` 的替身。** 落地＝`tencent_provider.py:158-171` `_as_provider_error` ＋三处 `with`（`:177`／`:226`／`:355`）；尺＝`tests/test_cr10_28_tencent_error_normalization.py` ⑦ 三枚（**既有套件挡不住宽抓**，D2 钻实测三套仍全绿）。明细＝[history/2026-11-13-cr10-28-腾讯异常归一.md](history/2026-11-13-cr10-28-腾讯异常归一.md) |
| **`/api/news/ingest` 的两个可选诊断字段（2026-12-12 批 2）** | `sourceFailures?: [{source, reason}]` 与 `startedAt?: ISO` 由 DS `hotspot/pipeline.py` 送出、Web `app/api/news/ingest/route.ts` 收；前者落 `CollectionRun.countsJson.sourceFailures` 并上屏「本期来源失败」，后者落 `CollectionRun.startedAt`。**两侧语义必须一致：缺省＝「不知道」，不是「没有」**——Web 侧据 `startedAtSource: "payload" \| "unknown"` 决定是否展示耗时，DS 侧不送时不出现这两个键（不送空数组、不送空串） | 这两个字段是**诊断数据**：Web 侧形状不对时丢弃并照常落库，**绝不 400**（把「字段坏了」升级成「整批资讯没落库」是拿主链陪葬）。反向约束在 DS：`sourceFailures` 与给人看的 `missing` 文案同源同处（`merge_news` 里由同一份 `attempts` 派生），改一处必须同时看另一处；`startedAt` 必须是**采集区间起点**（`run_pipeline` 的 `started`），拿「Web 处理回调的时刻」冒充会让账本耗时少算几个数量级。两侧断言：DS `tests/test_news_brief.py` ⑦⑧、Web `web/app/api/news/routes.test.ts` 与 `web/lib/news-ingest.test.ts` |
| **网关工具集分套，数目不同（2026-12-12；2026-12-29 基金收口改基线）** | `AGENT_TOOLS` 仍保留历史 L1/L2 九枚（兼容旧接口与测试，不再发给聊天 LLM）；聊天实际注入的是 `FUND_TOOLS`（`search_funds`／`evaluate_fund`／`get_fund_evaluation`／`get_fund_positions` 四枚）＋显式追加的 `PROFILE_TOOL`（`update_investor_profile`）＋`load_skill`；基金专注聊天不注入 MCP、旧行情/研报工具。`/api/tools/status` 的 `namespaces.builtin` 只数列当前聊天实际暴露的 `FUND_TOOLS`，现为 **4**，不含档案工具。 | 任何"工具总数"断言都要说清是哪一份：`web/lib/gateway.test.ts` 与 `web/scripts/test-p6.mjs` 锁基金四枚与 `builtin=4`，`web/app/api/chat/route.test.ts` 守卫聊天只发基金四工具与档案，不含 `get_quote`／`get_fund_report`／`deep_research`；技能按推荐工具与基金工具名的交集过滤，只有改写后的 `fund-report-analysis` 进入聊天。`FUND_TOOLS` 独立注册，不拼进 `AGENT_TOOLS`，避免改旧兼容基线；旧页面路由保留可达不等于旧工具重新暴露 |
| **`/fund/dossier` 事实契约（2026-12-29）** | 顶层键固定 `code/asOf/status/degraded/note/source/identity/performance/disclosure/gaps/sources`；业绩 basis 为 `dividend_reinvested_nav_growth`（日增长率链式复权），`maxDrawdownPct` 为正的跌幅百分点，1y 窗口 spanDays<365 时年化为 `null`；`supported=false` 仍返回真实单位净值业绩与 `status=ok`，但 `peer=null` 且有 gap；单腿失败写 `gaps/note` 不阻塞其余事实，Provider 整体失败返回 200＋`status=unavailable`；非法代码 400 | Web 必须经 `assertFundDossier` 深度校验后再落快照；`web/lib/ds-contract.ts` 登记为未采现场契约快照（以 DS 60 项单测与 Web `assertFundDossier` 守护，需人工窗口真实数据重采）；data-service 不写 `FundEvaluation`／`FundPosition`，业务库只由 Web 写。快照去重键 `(code,methodologyVersion,inputHash)`，事实只存一次，适配随当前档案与持仓重算 |
| **`/fund/dossier` 降级与校验现值补充（2026-12-29 晚）** | `get_fund_dossier` 总等待预算 80s，六腿并发（rank 依赖 overview 分类）；响应不得等后台慢腿。单腿失败／超时可用 ≤24h 最近成功缓存兜底并显式记原失败原因、缓存年龄与北京时间，`sources` 追加 `cache:<api>`，整体 `partial/degraded=true`；超过 24h 不用；失败／超时／晚到不续期，晚到结果不得回写；缓存龄不是 `asOf`。成功优先当场写缓存，其他事实仍来自真实响应。Web 深度校验拒绝坏结构，不写入或展示为当前快照 | DS `tests/test_fund_dossier.py` 60 项锁预算、并发、晚到闸门、缓存年龄边界与降级字段；Web `fund-facts` 深度校验、评估服务复用/核验/坏载荷测试；真实上游缺口时页面显式显示来源与缺口。守护见 C45 |

**新增跨语言/跨服务参数的通用规则**：凡是跨进程传递、且两侧各自解析的参数（日期、代码前缀、枚举值），**必须在两侧都写断言**——一侧写错而另一侧静默回落，是本项目已发生两次的错误模式（V1、CR7-2）。

---

## C. 数据源与外部依赖事实

### C-1 可转债链路（2026-09-13 定稿；实现见 `data-service/app/providers/sina_bond_provider.py`）

| 项 | 事实 |
|---|---|
| 行情备源 | 新浪 `ak.bond_zh_hs_cov_spot()` 全量快照（约 320 只沪深转债，含真实成交）。**非东财域名**，绕开东财 IP 级限流。实现要点：快照缓存 60s + 锁内双检 + 看门狗 |
| 列表备源 | 同源 `cov_spot`（东财限流兜底；覆盖度较低，属降级可用） |
| **K 线无备源** | 仅东财一个源。限流时**显式降级即正确行为**（R10/R12），不得当作缺陷去"修" |
| 未上市 / 已退市转债 | 不在 `cov_spot` 列表内（如 113710 四方转债、123285 润禾转02），其行情与 K 线本不可得 → 取数时须报**明确错误**，不得静默缺失。**此前 P2 遗留的"转债 K 线 2 项失败"即因测试动态选中了此类未上市标的，被长期误归因为东财限流** |
| 活跃代码段 | 沪 111/113/118、深 123/127/128（`110xxx` 多为沪市老债/已到期段，通常无行情） |

**已实测排除的 K 线路由 —— 勿重复尝试**：

| 路径 | 排除原因 |
|---|---|
| `ak.bond_zh_hs_cov_daily`（新浪转债日线） | 接口返回空（JS 解码后无数据，已废弃） |
| 腾讯 `fqkline` / `kline` | 转债 `day` 恒为空，不覆盖转债 K 线 |
| 腾讯 `qt.gtimg.cn` | 格式兼容，但非交易时段恒为面值 100.000 / 零成交，不可靠 |
| 新浪通用 K 线（`CN_MarketData.getKLineData`） | 转债返回 null |
| 网易 `chddata` | 沙箱内 502 —— **本机环境待验证，非彻底排除**（**09-27 复核**：本行原写"仍作为候选源记录在 PLAN"是**断指针**——`grep -n "网易\|chddata" docs/PLAN.md` = **0 命中**，PLAN 里没有这条候选。判"未排除"的效力只在本行，不在 PLAN） |

### C-2 依赖定版（`data-service/requirements.txt`，2026-09-20 逐条核对一致）

| 包 | 版本区间 | 为什么钉住 |
|---|---|---|
| `fastmcp` | `>=2.0,<3` | **4.x 依赖 `starlette>=1.0.1`（移除 `on_startup`），与 FastAPI 的 `starlette<0.51` 硬冲突，装上后 data-service 直接起不来** |
| `fastapi` | `>=0.115,<0.126` | 与上一条互锁 |
| `starlette` | `>=0.40,<0.51` | 与上一条互锁 |
| `httpx` | `>=0.27,<1` | `search_products` 工具回调 web BFF 用（fastmcp 4.x 才会拉 httpx2，2.x 用 httpx） |
| `yfinance` | `>=0.2` | M6/P5 美股 provider（`openbb_provider.py` 免费档后端）；此前漏写，全新环境会缺 |

其余直接依赖：`akshare>=1.16`、`pypinyin>=0.53`、`apscheduler>=3.10`、`requests>=2.32,<3`、`pandas>=1.3`。
（`providers` / `hotspot` / `research` 直接 import 这些包，此前靠 akshare 传递依赖，P6 重建 venv 时暴露。）

### C-3 港股（2026-09-20 实测，不得回退）

- **东财 CDN 节点可用性因网络而异，禁止依赖单一节点**：实测 `72.push2.eastmoney.com`（akshare `stock_hk_spot_em` **硬编码**的节点）返回 `RemoteDisconnected`，而 `push2delay.eastmoney.com` / `7.push2.eastmoney.com` 返回 200 真实数据（`89988 阿里巴巴-WR`）。故 `hk_provider` **不套用 akshare 封装**，改为直连东财 + 多 host 按序降级（`HK_SPOT_HOSTS` = push2 / push2delay / 7.push2 / 72.push2；`HK_HIST_HOSTS` = push2his / 33.push2his / 63.push2his），走同一源族限速器 + 看门狗，全失败才抛 `ProviderError`。
  **同理适用于任何复用 akshare 封装的路径**：akshare 硬编码单节点 = 绕过本项目的多 host 降级能力。
- **港股代码为 5 位数字，与 A 股/基金的 6 位不同 → 腾讯符号映射必须按类型显式分派**：`_hk_symbol(code)`（5 位补零 → `hkXXXXX`；非数字或 >5 位返回 `None`）与 `_symbol_for(type_, code)`（`type_=="hk"` 走港股映射，否则走原 `_symbol`）。**禁止复用 A 股的 `_symbol`**——其前缀规则会把 `00700` 误判为 `sz00700`、`89988` 误判为 `sh89988`。**禁止改用"按长度猜类型"的隐式约定**（与 CR-17 同类反模式）。
- **东财港股列表必须分页，且列表接口禁止用于行情路径**：
  - 东财 `clist/get` 对港股**忽略大分页参数**：`pz` 给 100/1000/10000 均只返回 **100 条**；港股 `total≈4707` → 必须按 `total` 分页遍历（约 48 页）。
  - **接口分工红线**：单股行情用 `/api/qt/stock/get`（1 次请求）、批量行情用 `/api/qt/ulist.np/get`（1 次请求）、**全量列表才用 `clist/get` 分页**。**行情路径严禁触发列表分页**——早期版本让 `get_quote` 复用列表快照，实测查询单个港股需拉取 4700 条、耗时约 4 分钟，属设计缺陷（已修正，并由单测 `test_quote_does_not_trigger_list_paging` 锁定）。
  - **同步耗时与其对 BFF 超时的要求**：48 页经源族限速器（最小间隔 5s）→ 实测约 **236s**。故 BFF `lib/sync.ts` 拉取 `/products` 的超时由 180s 放宽至 **600s**（`/api/sync` 的 `maxDuration=800` 覆盖）；**同步期间的其它东财请求会排队**（共享源族额度），属 R15 有意设计，凌晨低峰执行影响可控。

### C-4 主备源矩阵（各类别实测结论）

> ⚠️ **计数红线（09-27，批次七 (d)(e) 定案的依据）**：数"有几个源"必须数**独立上游公司**，不能数我们的 provider 文件或 API 端点——**`openbb_provider` 的后端 `yfinance` 本身就是 Yahoo Finance 的非官方封装**，把"Yahoo 直连"与"yfinance"当成两源会做出一个**永远判定为"一致"的比对器**（同源同错也报一致）。同理：东财多 host（push2/push2delay/7.push2/72.push2）是**一家的四个节点**，不是一个源族里的四个源。**做任何"多源"设计前先回到本表数公司。**

| 数据类别 | 主源 | 备源（已实测） |
|---|---|---|
| A股/场内基金 行情 | 东财 ulist | 腾讯 `qt.gtimg.cn`（✅ 实测 200） |
| A股/场内基金 日K | 东财 push2his | 腾讯 `web.ifzq.gtimg.cn/fqkline`（✅ 43 行）；场内基金再备新浪 `fund_etf_hist_sina`（✅ 3584 行） |
| 板块成分（概念/行业） | 东财 cons_em | **新浪 `stock_sector_spot/detail`（✅ 实测：84 行业+175 概念，成分股可得）**；同花顺成分接口当前 akshare 版本不存在 |
| 财经新闻 | **东财快讯（主，✅ 2026-09-26 实测「链接」列 200/200 填真实 URL，CR8-3 前置疑点解除）**<br>**⚠️ 2026-09-26 拍板升级为 fusion 多源合并（OPT-2，并入 CR8 批次二）**：东财（主）→ 财联社（二）→ Tavily（辅）全部尝试，成功源并集 + 去重 + 择优（R12 第三段），不再"任一源成功即返回"；✅ **代码已改（10-05 起 CR9-62，`pipeline.py:285 merge_news`／`:446 fetch_news`）** | 财联社电报（✅，**但条目无链接**：`_cls_telegraph` 写死 `url=""`，fusion 中供量不供链接）/ Tavily（key 已配置 ✅，供海外视角） |
| 可转债 行情 | 东财 | **新浪 `bond_zh_hs_cov_spot`**（详见 §C-1） |
| 可转债 日K | 东财 | **确认无可用备源** → 限流时降级为显式缺口说明（R10 语义：可用或显式降级，均属正确行为） |
| 可转债 列表 | 东财 `bond_zh_cov`（1052 只，含未上市） | **新浪 cov_spot（约 320 只在交易标的）**——覆盖度较低属降级可用。**09-27 起降级由响应自己声明**：`/products?type=bond` 恒带 `source`，走备源时另带 `degraded=true` + `note`（CR9-31），BFF 不再靠条数猜 |
| 美股 行情 | **`yfinance`**（`openbb_provider.py:80 source = "yfinance"`；后端就是 Yahoo 的非官方封装，**不是 OpenBB SDK**） | **腾讯 `qt.gtimg.cn` us 分支（✅ 09-27 实测 6/6：`苹果~AAPL.OQ~341.07 / ts:'2026-09-25 16:00:01'`）**——**`us` 分支已于 10-03 落地（CR9-52：`tencent_provider.py:88-95` 先判 us／`:396` 注册 position=1）**；**Yahoo 直连不构成第二源**（与主源同一家，比对必然"一致"） |
| 美股 分时 | Yahoo chart（09-27 实测 `ok=6/6 bars:391`，单次 35KB，**需代理**） | **无独立第二源**：腾讯 us 分时实测 `day=`（空归属日）`bars=1` ⇒ 不可用。⇒ 批次七定案：**美股分时按 R16 显式标"仅一家可得、未交叉核对"**，不得显示成"已核对"。**⚠️ 2026-10-17 现值更正：Yahoo 这条腿没有接入当前实时链，主人定档不建常驻 us 分时；`realtime.py` 的 us `intraday=()`，屏上整块不出现。本行只保留历史源能力，不是现行展示承诺；见 PLAN M3** |
| **分时（1m）横向覆盖** | 东财 `klt=1`（全进程共享 12 次/分的桶 ⇒ 实时轮询禁用） | **只有腾讯一家注册了 `_minute_kline`，且完整覆盖仅 3/6**：stock／场内基金／hk ✅（267–332 根）；转债＝空壳（`今开0.000/成交量0/bars=1`，与 §C-1 那条 09-13 排除记录同向＝CR9-44）；美股＝形态异常；场外基金与加密＝`v_pv_none_match` |
| 场外基金净值 | 东财天天基金（独立域名族，限流期间实测可用） | 待补（蛋卷/新浪需验证） |
| 加密 | CoinGecko（R12 代理优先）。**⚠️ 本机前置条件：ds 启动即 `NO_PROXY=*`（`main.py:12`，为让国内源直连）会连带屏蔽 Windows 注册表系统代理，而 CoinGecko 只能走代理 ⇒ 两处都不设时 `coingecko unreachable`（42s 才失败）、加密主数据 0 行；显式给 `HTTPS_PROXY` 后 `/products?type=crypto` **250 只**、详情页 200——这不是"外网不通"（CR9-41）** | **潜在第二源＝`yfinance` 的 `BTC-USD`（与 CoinGecko 确属不同公司，但 09-27 未实测）**；币安 `ok=0/6 ERR=['HTTP 451']`＝**地区封锁，换节点无用**；CoinGecko 自身 **10s 间隔即吃 `HTTP 429`**（09-27 实测 5/6）⇒ 高频轮询不可行。**批次七据此把加密移出首轮**（见 PLAN M3 (d)） |
| 港股 行情 | 东财 `push2` 系（`clist/get` 多 host 降级） | **腾讯 `qt.gtimg.cn`（✅ 2026-09-20 实测：`hk00700` HTTP 200 / 78 字段，字段位置与 A 股一致）**——`tencent_provider` 注册为 hk 备源（position=1） |
| 港股 日K | 东财 `push2his` 系（多 host 降级） | **腾讯 `web.ifzq.gtimg.cn/fqkline`（✅ 2026-09-20 实测：`hk00700,day,...` 返回 day 数组，行格式与 A 股同，`qfqday or day` 回退已覆盖）**；复权口径与主源一致（均前复权） |
| 港股 列表 | 东财 `clist/get`（多 host 降级） | **确认无可用备源**（腾讯无全量港股列表接口）→ 显式降级：已有数据保留（C1 空载荷保护 + 降级缩水保护）+ 同步显式报错（R10 语义） |

> ⚠️ **现值更正（10-22 落 CR10-5，只增这一段；上面那行原句一字不回改＝它是 09-20 那次"腾讯被否掉"的实测陈述，那句到今天仍然成立）**＝"确认无可用备源"这半句在本行**只对"腾讯那一家"成立**，不是"这一格永远填不了"：新浪 `Market_Center.getHKStockData`（`node=qbgg_hk`）10-21 23:5x 探针实测可达（HTTP 200·每页 60 行·`page=2` 能翻），10-22 由主人的选型字（「把 PLAN.md 选型字补上」）落成**港股列表的第二腿**＝`hk_provider._list_products_sina`（按 CR9-31 声明 `source=sina-hk-spot`＋`degraded`；两支都失败仍抛 `ProviderError`＝R10 那句"显式降级、不静默返回空"没被削弱）。三条边界要一起读，别把它当成"覆盖面问题解决了"：**(a)** 每页硬顶 60 行 ⇒ 全量 ≈79 页/夜，而**调用侧预算 120s**（`web/lib/sync.ts:283`／`MCP_LIST_TIMEOUT_S`）⇒ 落地形＝预算内主动停＋`intentionalSubset` 声明，取到的是子集；**(b)** 新浪的名称列是**短名**（00001＝「长和」）＝换源那夜整批名字被改写，与 A 股那枚降级腿当年同一形；**(c)** 它记在 `akshare-obs` 族（`min_interval=1.0`／`burst=4`／`rate_per_min=30`／不熔断，`AK_ACQUIRE_TIMEOUT_S=5.0`）⇒ **不占东财桶，但那一夜该族若被别的路径打满，这一腿会拿不到令牌而失败**（离线钻实测到过一次字面 `sina.hk-list rate-limited (akshare family gate)`）＝它是"多一条腿"，不是"必然到货"。

> ⚠️ **现值更正（10-22 14:3x，主人的字＝四答里那句「抬到全量（推荐）」；上面那段的 (a) 原句一字不回改）**＝(a) 里那句「调用侧预算 120s」**指错了对象**，现查三处源码：web 夜间同步打 `/products` 的真实预算是 **600s**（`web/lib/sync.ts` 的 `dsGet("/products", { type }, 600_000)`，全仓 `/products` 只有这一个运行期调用方）；`sync.ts:283` 的 `timeout: 120_000` 是 **Prisma `$transaction`**；`MCP_LIST_TIMEOUT_S` 只作用于 MCP 工具 `list_products`（`mcp_server.py`），ds 的 `/products` HTTP 路由不走它。⇒ 三条边界里的 (a) 换档：`HK_SINA_SOFT_BUDGET_S` **85→300**、`HK_SINA_WHOLE_TIMEOUT_S` **110→420**、`MCP_LIST_TIMEOUT_S` 默认 **120→450**（外层看门狗必须晚于最慢的内层预算，否则 `run_with_timeout` 放弃后线程杀不掉、仍在花额度）⇒ 到货是**全量**而非"预算内子集"；`HK_SINA_PAGE_CEILING=90` 仍是硬顶，三个数都 < BFF 的 600s。**(b)(c) 两条边界不变。**
>
> ⚠️ **现值更正（2026-11-21 CR10-40；上面「新浪全量交付/第二腿」自此不再是现行设计）**：跑完新浪自己的页序不等于与东财产品集合等价。新浪无声明总数，11-21 诊断读数约 2,806 行，相对正式东财数据约 4,751 行且名称口径不同；当前 `_list_products_sina` 最终抛 `ProviderError`，**不返回产品行或 `intentionalSubset`，不得用于全表替换**。东财主源须校验稳定声明、跨页唯一代码及映射行数；持续失败时保留旧数据并诚实失败。**2026-11-22 CR10-42 已接入港交所官方中英文证券表备源：双表代码唯一、名称/分类非空、日期一致且同代码集合；保留 Equity、REIT、ETP、Debt 四类，重置错误 worksheet dimension，旧表超过 7 天或预发布超过 3 天仍拒绝。新浪继续只作诊断。**后续新独立源仍须先验证覆盖/穷尽条件、字段语义、证券类别和集合差，未通过不得接入。

> ⚠️ **§C-4 现值追加（2026-11-28；上面各段原句不回改）**＝两件事同时变了，别按上表的旧读法执行：
>
> **(1) 出海不再"必须显式配 `HTTPS_PROXY` 才可达"**。现行按源族出网（`app/utils/http.py`，见 §A C37）：海外源读 `HTTPS_PROXY`／`HTTP_PROXY`，**未配时按直连尝试**；当前仓库两枚代理值即为空，CoinGecko／yfinance／Tavily／HKEX 直连可间歇成功、也可能 `SSLEOFError`。上表"加密"那格仍成立的部分只有 `NO_PROXY=*` 会让 env 代理失效这条机制，以及"可达≠可高频"（`429`／`451` 是外部事实，不因出网改造而变）。
>
> **(2) 新浪不再是港股列表的交付腿**。11-21 CR10-40 起它只留诊断计数（无声明总数、覆盖不等价）；11-22 CR10-42 起**港交所官方中英文证券表**才是等价备源。上表"港股 列表"行与本节 10-22／14:3x 两段里"第二腿＝新浪全量"的读法，自 11-21 起作废。

---

### C-5 东财请求扇出：一个"逻辑请求"≠ 一个 HTTP 请求（2026-09-26 实测）

- **事实**：本项目对东财按**源族**限速（`app/utils/limiter.py`：`min_interval=5s / burst=2 / rate_per_min=12 / 连续失败 2 次熔断 180s→900s`），计次口径是 C29 的"**按逻辑请求计次**"。但一个 akshare 函数调用不是 1 个 HTTP 请求：
  - `ak.stock_board_concept_name_em` 内部走 `fetch_paginated_data`（site-packages `akshare/stock/stock_board_concept_em.py:47`），约 900 个板块 ÷ `pz=100` ≈ **9 页请求**；
  - `ak.stock_board_concept_cons_em(名称)` 更甚——若 `symbol` 不是 `^BK\d+`，**先重拉整张板块映射表**（再 ~9 请求，`:421-426`），然后分页取成分（`:440`）。我们的调用点 `hotspot/pipeline.py:258`、`:500` 传的正是**名称**。
  - ⇒ **1 次 `acquire` ≈ 10–20 个真实东财请求**；一次热点 pipeline 是百次级。
- **09-27 直接复测 + 已处置的那一半（CR9-3(a)）**：不读库源码、改在 **requests 层计数**（monkeypatch `HTTPAdapter.send`）实证同一件事——`stock_board_concept_cons_em(symbol="光伏设备")` 发 **9 个** 请求（全打在 `fs=m:90+t:3` 的整表分页上），`symbol="BK0446"` 只发 **1 个**（`fs=b:BK0446` 直取成分）。⇒ `hotspot/pipeline.py` 现把 **板块名→BK 代码**随名单一起缓存（`_board_code()`，6h TTL），`map_board_products()` 有代码就传代码：**映射这一路的冗余整表重拉已消除**；概念/行业**分源记账**，代码形态不符或名单未缓存时自动按名称回退（`test_cr6_pipeline` 有 🔁 用例钉这条回退）。**没变的是计次口径**：`acquire` 仍按逻辑请求计，1 次 acquire 里剩下的多页/多 host 扇出仍属 (b)（未拍板）。
- **为什么重要**：这与 `limiter.py:3-6` 自己记录的实测事实（"连续 2+ 请求即触发惩罚，惩罚覆盖其全部域名"）直接矛盾，是长期熔断、以及 C0 实测"stock 熔断连坐 hk"的**真正来源**（不是"同步和热点抢 10 个令牌"这么简单）。
- **口径规则**：任何"额度是否打满"的测量必须数**真实 HTTP 请求**，不得用 `acquire` 次数或 akshare 调用次数代替——按 acquire 计会得出"额度没满"的假结论（CR8 批次二/OPT-2 的② 尤其注意）。
- **09-27 批次五：逐调用点扇出实测定案（替掉上面那句"1 acquire ≈ 10–20 请求"的估算口径）**。计数方式：monkeypatch `HTTPAdapter.send`，令牌桶 stub 恒放行，与生产同路由（`NO_PROXY=*` 直连）：

  | 调用点（1 次 acquire 内） | 真实 HTTP 请求 | 当日结果 |
  |---|---|---|
  | `_em_ulist` 批量行情（快照 / 搜索富集，**热路径**） | **1**（50 只一批） | 200 ✓ |
  | `get_quote` 单标的 | **2**（1 + 软失败重试 1） | 200 ✓ |
  | `ak.bond_zh_cov` 转债全量列表 | **4**（datacenter 分页） | 200，1059 只 ✓ |
  | 板块成分：冷缓存按名称 / 热缓存传 BK | **23 / 8**（健康态复测 **9 / 1**） | 当日 em 名单全挂，走 sina 回退 |
  | **失败路径** `_em_get`（3 host × 2 轮） | **6** | all-hosts RemoteDisconnected |
  | **失败路径** hk（4 host × 2 轮） | **8** | 同上 |

  ⇒ **结论：计次口径不改（C29 保留"按逻辑请求计次"）**。热路径扇出实测就是 1；余下的多页只出现在**低频列表**与**失败重试**里，而"按真实请求计次"会把 6–8 次重试记成 6–8 次失败——两个 host 抖动即打挂全族，正是 C29 当年要避免的形态。**这条同时是 CR9-3(b) 的定案依据**（详见 FIX-LEDGER「待你拍板」第 9 条）。
- **09-27 批次五连带修掉的两个前提**：① **坑 ① 已不存在**——`get_limiter` 的签名不再接受参数，桶参数唯一来源是 `limiter.py:PROFILES`（CR9-18）；② **快照侧的尝试速率必须落在桶内**，否则是"自己把自己打进熔断"：09-27 A/B（同一批转债标的、各 20 批 × 100 只）实测 **@1.5s 非主源 7/20**（排队 3.4s/批、批 14 起 all-hosts 失败连坐熔断 180s、之后 0.01s 即拒）对比 **@5.5s 非主源 0/20、单批 0.58s**（排队消失）⇒ `web/lib/market-snapshot.ts` 的批间隔取 **5s = 与 `min_interval` 同值**（CR9-9）。**规则：任何"批量打同一源族"的新循环，批间隔都要由桶参数推导并与之同值，不要凭手感填一个小数字。**
- **11-23 CR10-44 限流族归属边界（只增，不改上文）**：`_list_funds()` 的 `ak.fund_name_em` 已从 `_em_ak_request` 改走 `_ak_request`（`akshare-obs` 族，`min_interval=1.0`／`burst=4`／`rate_per_min=30`／不熔断）。理由是它一次性取全量名单、没有等价备源，且与 stock/bond/hk 的成败无关；11-23 fund `tookMs=4` 正是被 stock 的东财熔断连坐。这是“撞桶被拒的是别人”红线的**第四次显式破口**：该发不再占东财桶，东财 `granted` 每天少 1，东财域名压力不再记在东财账上。**不得**据此把其它东财域名调用继续外移，不得放宽 `akshare-obs` 限速或给该族加熔断，不得把无备源腿移回熔断族之后；`SYNC_TYPES` 的 `fund` 首位是失败归因前置，不是闸门放宽。L2-A 不保证上游可用；东财继续封禁时 fund 仍可真实失败，E 保持未通过。

---

## D. 部署与容器化（P7 落地定稿，不得回退）

| 约束 | 内容 |
|---|---|
| **本机 dev 启动环境：data-service 到底读不读 `.env`** | **读两份**——`app/config.py:17-20` 的 `_ENV_FILES = [data-service/.env, ../web/.env]`，`load_env()` 在 import 期执行、用 `setdefault` 灌进 `os.environ`（真实环境变量优先）。**09-27 之前 PLAN 与 `web/.env.example` 写的"data-service 不加载任何 .env"是错的**（A7 探针：`import app.main` 后 web/.env 的 7 个键出现在进程环境；再把 `_ENV_FILES` 指向含 `HTTPS_PROXY=…` 的文件，`crypto_provider._proxies()` 立刻返回该代理）。⇒ `HTTPS_PROXY` 有**两条**生效路径：① 与 uvicorn 同行内联（端到端已实测）② 写进上述任一 `.env`（机制已证、端到端待验）。**改这条措辞时注意它同时存在于 PLAN 配置项与 `web/.env.example` 两处** |
| **Python 版本必须与锁文件一致** | 镜像用 `python:3.12-slim`（对齐开发 venv）。实测教训：曾用 Windows/py3.12 venv 的 freeze 结果去装 3.11 镜像 → `numpy==2.5.3` 要求 Python ≥3.12 → 安装失败。**规则：`requirements-lock.txt` 必须在目标镜像内生成**（`docker run <image> pip install -r requirements.txt && pip freeze`），且不得混入 Windows 专属包（pywin32 等） |
| **web 镜像的 base 阶段禁止设 `NODE_ENV=production`** | 会使 `npm ci` 跳过 devDependencies，而 `@tailwindcss/postcss`（构建必需）与 `prisma` CLI（运行时 `migrate deploy` 必需）都是 devDependency → 构建/启动失败。`NODE_ENV` 只在 runner 阶段设置 |
| **基础镜像走国内镜像源** | docker.io 直连在当前网络被拦截（auth 502）→ 基础镜像走 `docker.m.daocloud.io` 前缀，经 `NODE_IMAGE` / `PY_IMAGE` build args 可覆盖；npm 走 npmmirror + 长超时；pip 走阿里源 + `--timeout 120 --retries 10` |
| **数据卷必须 rw 挂载进 data-service** | 备份用只读 URI 读取，恢复需写入；**恢复前必须 `docker compose stop web`** |
| **全新数据卷只有表结构、无业务数据** | 首次部署需 `POST /api/sync` 同步产品主数据（冒烟脚本会区分"未初始化"与"检索故障"） |
| **启动顺序** | `data-service depends_on web: service_healthy`（其启动补跑与落库回调需要 web 就绪）；web 不反向依赖（避免依赖环） |
| **容器内服务互访接线** | data-service 容器须设 `WEB_BASE_URL=http://web:3000`（hotspot ingest / research ingest / vendor_adapter 回读 web `/api/kline` 三处共用；默认 `http://localhost:3000` 在容器内指向自身必挂）；web 容器须设 `DATA_SERVICE_URL=http://data-service:8000`。**已知小缺陷：回调变量名不统一**（`WEB_BASE_URL`（hotspot/research）vs `WEB_API_BASE`（mcp_server search 回调））——compose 两值同设 + `mcp_server` 读 `WEB_BASE_URL` 兜底 |
| **healthcheck 约束** | slim 镜像无 curl——web 用 `node -e`、data-service 用 `python -c urllib` 探活 |
| **web 镜像需补装 `openssl` + `ca-certificates`** | 骨架验证实测：Prisma 引擎在 slim 镜像的 openssl 探测告警，补装即消 |
| **`.dockerignore` 红线** | 必须排除 `.env`、`prisma/dev.db`、`node_modules`、`.next`、`.venv*`、`__pycache__`；**必须包含 `skills/`、`mcp.json`**（P6 产物随镜像分发） |
| **MCP server 容器化策略** | **默认不进容器**（宿主侧按需 `python -m app.mcp_server --http` 即可）；如需容器化用 compose profile `mcp`——**容器内必须绑 `0.0.0.0`**（绑 127.0.0.1 时宿主机经端口映射也访问不到），宿主机映射 `127.0.0.1:8765:8765` 仅本机暴露 |
| **镜像体积（2026-09-14 实测闭环）** | `docker images` 口径 **1.62GB → 1.25GB（-23%）**；容器内实际占用 **1.29GB → 0.89GB**；精确 `.Size`（压缩后）279MB。**重要认知：devDependencies 不是体积大头**——裁剪后 `node_modules` 仍 833MB，主体是运行时依赖（`@next` SWC 273MB、`next` 156MB、`@prisma` 112MB、`prisma` CLI 67MB、`echarts` 62MB、`@img/sharp` 46MB）；"预期 ~0.9GB"的原估算口径有误（0.89GB 是容器内占用而非 `docker images` 口径） |
| **可选进一步瘦身（未做，评估记录）** | ① 把 `prisma migrate deploy` 拆成独立 one-shot 服务，web 镜像可再省 67MB；② 项目未使用 `next/image`，`@img/sharp` 46MB 理论上可去（需验证 `next start` 不强制加载）；③ musl/wasm 平台变体已在本轮裁剪（省 165MB） |
| **C31 进程降权历史待验项** | 见 §A 第四批 C31：2026-10-31 四条判据已全绿；2026-11-14 起 Docker 解除暂缓并成为最终日常部署主线。这里只保留历史条目，正式空卷和后续验收状态见 FIX-LEDGER |
| **容器 DNS 与 `host.docker.internal`（2026-11-24 CR10-46）** | 正式 Compose 用 gitignored `docker-compose.override.yml` 给 `data-service`/`web` 固定 `dns: [223.5.5.5, 223.6.6.6]`；**自定义 dns 会顶掉 Docker Desktop 的 `host.docker.internal`，必须同时写 `extra_hosts: host.docker.internal:host-gateway`**，否则 crypto/yfinance/Tavily 代理腿整体失效且报错像上游不可用。`.env` 的 `DS_IMAGE/WEB_IMAGE` 仍是旧标签，正式装载须用进程级 `$env:` 覆盖，不得裸跑 `docker compose up -d`。11-24 实测容器 DNS 生效、别名 `192.168.65.254`、国内外域名可解析；DS/Web 健康、Product 43,240、完整性 `ok`，stock 与 crypto 冒烟各 200。 |
| **代理只作用于海外源，且不许设成全局（2026-11-27 W1；见 §A C37）** | compose 把 `HTTP_PROXY`／`HTTPS_PROXY`／`NO_PROXY` 透传给 DS，但**是否用它们由代码按源族决定**：国内源与容器间调用走 `direct_proxies()`／`direct_session()` 强制直连，海外源走 `overseas_session()`（`trust_env=False`）。**当前两枚代理值保持为空**，海外源按直连尝试。若为某海外源配代理，只写 `data-service/.env` 或 compose 的 `environment`，**不要在 shell 里 export 成全局代理**——那会连 `POST http://web:3000/api/sync` 一起拦掉，且 `NO_PROXY` 默认不含 `web`/`data-service`，兜不住。 |
| **`/sync/status` 不得依赖 Web 健康（2026-11-28 CR10-52；见 §A C41）** | 刷新腿收尾自己写 `runtime/sync-refresh-state.json`（随 `SYNC_STATE_FILE` 走隔离卷），重启恢复先读它、读不到才回落 Web 持久化进度。⇒ 观测 DS 不需要 Web 在场；反过来，**Web 未就绪时读到的是"更旧的本地摘要"而不是"观测失败"**，判读时要看 `lastRefreshSource`（`disk`／`web-progress`／`null`）。 |
| **异机／异地备份走宿主机进程，不进容器（2026-12-05 R21）** | restic 外传由**宿主机**脚本执行，**不得**塞进 DS 容器：容器内没有 restic、且加进去会把 `SCHEDULERS_ENABLED` 与 03:30 备份调度耦合，一个失败连累另一个。脚本置于仓库根 `scripts/`——该目录**不在** `data-service/Dockerfile:36,38`（只 COPY `app`／`scripts` 子目录）与 `web/Dockerfile`（构建上下文仅 `web/`）的 COPY 范围内，**改它不触发任何镜像重建**（须在验收中实证：改后两镜像 ID 与容器 `StartedAt` 不变）。 |
| **备份凭据与仓库密码的文件位置约定，值一律不入库（2026-12-05 R21）** | 凭据 `C:\Users\admin\.config\restic\b2-credentials.ps1`（导出 `AWS_ACCESS_KEY_ID`／`AWS_SECRET_ACCESS_KEY`）、仓库密码 `…\b2-password.txt`。**仓库里只允许出现这两个路径约定，禁止出现任何 key、secret 或密码值**；也不得写入 `.env`（那会被打包进配置链）。B2 侧用**桶级受限 key**（非 Master），桶生命周期必须为 `Keep only the last version`，**不得配置任何按时间自动删除的规则**——restic 自行管理对象，桶侧删除会直接毁掉仓库。 |
| **远端只增不删，第一期禁止 `forget`／`prune`（2026-12-05 R21）** | 上一格的生命周期红线的代码侧对应：脚本**不得**调用 `restic forget`／`prune`。保留策略配错、`deleteFiles` 权限误开、或把 `--prune` 与错误的 tag 组合，都可能删掉唯一一份异地副本；而 `restic check` 只证明结构可读、**不证明能恢复**。要清理远端须单独授权并先跑一次取回验证。 |
| **上传前置校验以 `backups/state.json` 为准，不以上传结果倒推（2026-12-05 R21）** | 脚本必须**先读** `state.json` 确认 `ok=true` 且 `outcome=completed`，再对候选 `.db` 做只读 `PRAGMA integrity_check`＋`Product` 行数大于 0，两者都过才允许上传。**不得**因为 upload 成功就把该备份记作"已验证"——2026-12-05 实测取回 31 MiB 需 7m44s、上传仅 50s，两者不对称，**上传成功与可恢复是两件事**。失败只记状态、有界重试、不阻塞次日本机备份。 |
