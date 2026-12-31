# Invest Manager

个人基金研究／决策辅助助手（2026-12-29 起收口到场外基金：今日热点首页、自选基金、可追溯评估快照、手动持仓与条件式对话参考）。需求与设计见 [docs/PLAN.md](docs/PLAN.md)，执行进度见 [docs/PROGRESS.md](docs/PROGRESS.md)。

## 文档

| 文件 | 内容 |
|---|---|
| [docs/PLAN.md](docs/PLAN.md) | 需求与设计（单一来源）：R 需求、M1–M11 模块、实施阶段、配置项、验证方式、决策记录（含 12-29 基金收口章节） |
| [docs/PROGRESS.md](docs/PROGRESS.md) | 执行进度账本：P0–P7 里程碑、当前里程碑与真实阻塞 |
| [docs/CONSTRAINTS.md](docs/CONSTRAINTS.md) | 改代码前必自查：C1–C47 约束、跨服务契约坑、数据源事实、部署约束 |
| [docs/CODE-REVIEW.md](docs/CODE-REVIEW.md) | 各轮代码审查历史发现原文不改写，已闭发现可归档；当前状态只认 [FIX-LEDGER](docs/FIX-LEDGER.md) |
| [docs/FIX-LEDGER.md](docs/FIX-LEDGER.md) | 每项修了没、怎么验的；未闭环看板置顶 |
| [docs/history/](docs/history/) | 长期价值事件报告与前向任务书；当前状态不在此复制 |
| [docs/backup-runbook.md](docs/backup-runbook.md) | 异机／异地 B2 备份的每日流程、确认方式、恢复命令与故障处置 |

> **约束计数口径**：C1–C34 按来源审查轮次分五批；C35–C36 是 CR10 的跨层发现；C37–C41 是同步与出网系列；C42–C43 是 12-08 的锁文件与离线测试临时目录卫生；C44 是 12-29 的基金产品边界（事实与适配分离、缺口不补造、空持仓表不等于确认零持仓、不自动投顾或交易）；C45 是基金快照核验与缺口显式；C46 是 12-30 的智能搜索基金专用与首页热点保留；C47 是 12-31 的热点时间窗、智能助手自适应与基金详情重构（并更正 C13／C46 旧热点口径） ⇒ 现读 **C1–C47**（见 [docs/CONSTRAINTS.md](docs/CONSTRAINTS.md)）。另：`web/instrumentation.ts` 是 Next 启动钩子（只装 undici 传输层上限），`npm run dev`／`next build` 自动加载，**不需要**改启动命令。

## 结构

```
web/           Next.js（App Router + TS + Tailwind + Prisma/SQLite）
web/skills/    技能目录（Anthropic Agent Skills 格式：skills/<name>/SKILL.md）
web/mcp.json   第三方 MCP server 白名单（不自动安装）
data-service/  Python FastAPI（AkShare/OpenBB 数据适配层，不写业务库；运行态落 runtime/）
               app/mcp_server.py 把统一行情能力暴露为 MCP server
scripts/       冒烟、离线门禁、docs 扫描、隔离 Compose 验证与 B2 上传脚本
```

主要页面：`/`（今日热点）、`/hotspots`（近期热点）、`/watchlist`（自选基金）、`/evaluations`（评估记录）、`/search`（基金库，固定基金专用）、`/funds/[code]`（基金评估与手动持仓）、`/chat`（基金助手）、`/settings/profile`（个人档案）；`/product/[type]/[code]`、`/news` 等历史页面仍可达且部分可操作。共享 `/api/search` 保持全类型兼容；搜索页、一级导航与基金聊天工具已收口为基金，不宣称站点所有旧资产代码已删除。资讯与档案的边界见 [docs/AI-ENHANCEMENTS.md](docs/AI-ENHANCEMENTS.md) §6.1：`/news` 只展示已入库事件与简报，`/settings/profile` 只保存你明确提供或确认的信息。

## 本地启动

> **本地开发先起 web、后起 ds**：ds 启动后热点调度会读磁盘 `lastAttemptAt`，并 `GET` web 的 `/api/hotspots?limit=1` 取最新 digest 的 `createdAt`；任一在 60 分钟内就跳过启动补跑，两者都缺失或陈旧才触发一次 `startup-catchup`。web 不可达或查询失败时跳过且不自动重试（原因写入 `catchUpSkipReason`）；已有当天正常 `08:30`／`16:30` 轮或刚补跑过不会重复抓取。
> 权威配方见 [docs/README.md](docs/README.md) 的「常用命令」。ds 侧四条必要条件：`SYNC_CATCHUP=off`（只关同步启动补跑，不影响每日 cron，也不关闭热点启动补跑）、`PYTHONPATH=.`、解释器用 `.venv/Scripts/python.exe`、**不带** `--reload`；**不要手设** `NO_PROXY`。

```bash
# 1) web（终端 1）—— 必须先起
cd web
npm install
npx prisma migrate deploy    # 应用已有迁移（建库/升级本地库）
npm run dev                  # http://localhost:3000

# 2) data-service（终端 2）
cd data-service
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt          # Windows
SYNC_CATCHUP=off PYTHONPATH=. .venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
# PowerShell 写法：
#   $env:SYNC_CATCHUP="off"; $env:PYTHONPATH="."
#   .venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

> **代理只在需要海外源时才配，且不做全局代理**：海外源（CoinGecko／yfinance／Tavily／HKEX）读 `HTTPS_PROXY`／`HTTP_PROXY`，未配时按直连尝试；国内源与容器间调用一律显式直连，不依赖 `NO_PROXY` 是否写得全（`data-service/app/utils/http.py`）。当前仓库的代理值保持为空，海外源直连实测可用；要配就写进 `data-service/.env`（`config.py` 会加载），**不要**在 shell 里 export 成全局代理。

### MCP（P6，可选）

```bash
# 本项目的行情能力对外暴露为 MCP server（只读）
cd data-service
.venv/Scripts/python -m app.mcp_server            # stdio（供 Claude Code 等本地客户端）
.venv/Scripts/python -m app.mcp_server --http     # 仅 127.0.0.1:8765（streamable-http）

# Tool Gateway 状态（内置工具 / 技能 / MCP 连接与降级）
curl http://localhost:3000/api/tools/status
```

> 第三方 MCP server 走 `web/mcp.json` 白名单：只连接其中声明的 server，**不自动安装**任何东西；
> 密钥用 `${ENV_VAR}` 占位注入，不写进配置。连接失败只降级为"该源工具不可用"，不影响对话。
> **依赖约束**：`fastmcp` 必须锁 `<3`（4.x 依赖 starlette>=1.0.1，与 FastAPI 的 starlette<0.51 冲突，会导致 data-service 起不来）。
>
> **12-29 基金口径**：基金助手不注入 MCP；以上仅保留为历史兼容／探测能力，当前对话工具集是四个基金工具＋个人档案工具（另由技能加载），连接失败降级文案不适用于当前基金对话配置。

## 容器化部署（P7）

```bash
cp .env.example .env         # 填 INGEST_TOKEN / WRITE_TOKEN、LLM_*、TAVILY_API_KEY
docker compose build         # 首次约 10~20 分钟（npm ci + pip 依赖树）
docker compose up -d
node scripts/smoke.mjs       # 冒烟 6 段 / 基础 7 条断言（库内已同步时 8 条）；详见脚本抬头

docker compose ps            # 双服务应均为 healthy
docker compose logs -f web
docker compose down          # 停止（保留数据卷）
```

**要点**

| 项 | 说明 |
|---|---|
| 暴露面 | 仅 web 绑定回环 `127.0.0.1:${WEB_PORT:-3000}`；data-service **不发布端口**，只在 compose 网络内可达 |
| 数据 | SQLite 存于命名卷 `prisma-data`（`docker compose down` 不会丢；`down -v` 才会） |
| 迁移 | web 容器入口自动 `prisma migrate deploy`（空卷首次启动即建库） |
| 时区 | TZ=Asia/Shanghai（APScheduler 盘前 08:30 / 盘后 16:30 不错时） |
| 密钥 | 一律经 `.env` 注入，不进镜像；`INGEST_TOKEN` / `WRITE_TOKEN` 未设置或为空时 compose 拒绝启动 |
| 镜像源 | docker.io 直连受限，默认走 `docker.m.daocloud.io` 前缀（可用 `NODE_IMAGE` / `PY_IMAGE` 覆盖） |
| 代理 | R12 海外源：需要代理时在 `.env` 里设 `HTTPS_PROXY=http://host.docker.internal:<port>`；**容器内代理只作用于海外源，国内源与容器间调用走显式直连**，不靠 `NO_PROXY` 兜底（当前代理值为空，海外源按直连尝试） |

**MCP HTTP（可选 profile）**

```bash
docker compose --profile mcp up -d     # 宿主机 127.0.0.1:8765 可访问（仅本机）
```

**数据库备份 / 恢复**（SQLite 在线备份 API，WAL 安全，无需停服）

```bash
docker compose exec -T data-service python -m scripts.backup_db            # 备份到 ./backups
docker compose exec -T data-service python -m scripts.backup_db --list     # 列出备份
docker compose stop web                                                    # 恢复前停应用
docker compose exec -T data-service python -m scripts.backup_db --restore /backup/dev-<时间戳>.db --source /data/dev.db
docker compose start web
```

> 提示：data-service 须在**自己的终端**前台启动（WorkBuddy 等 Agent 工具的后台沙箱会改写代理环境变量并拦截境外连接，导致 R12 海外源失效——国内源不受影响）。

## 配置

复制 `web/.env.example` 为 `web/.env`；LLM/搜索 API key 按阶段启用（见 [docs/PLAN.md](docs/PLAN.md) 配置项）。

## 测试

**离线门禁（不需要起服务、零出网）**：

```bash
node scripts/gate.mjs            # 一条命令跑完：tsc --noEmit／vitest／ds 离线逐套／docs 闸
node scripts/gate.mjs --offline  # 同上，显式标注离线
```

抬头会写它对着哪一棵树与已跟踪 diff；回执落在 `data-service/runtime/gate1-*.out`。**③④ 要买上游额度，不在这一条里**（定档＝人工到场）。

**双服务启动后运行的验收脚本**：

```bash
cd web
npm test                        # Vitest 全部单测（含基金事实/评估/持仓、网关/聊天、资讯与档案）
node scripts/test-db.mjs        # 数据库结构断言
cd ../data-service
.venv/Scripts/python tests/test_fund_dossier.py  # 基金事实契约与计算（52 项，离线）
.venv/Scripts/python tests/test_p2_m8.py         # 多源降级与限速（离线）
```

仓库还保留 `web/scripts/test-p1.mjs`～`test-p6.mjs`、`data-service/tests/test_p6_mcp.py` 等历史验收脚本；它们不属于离线门禁，部分依赖实网、LLM 或写库，只能在获授权且确认目标的隔离实例运行。2026-12-29 基金收口的离线守护是 `web/lib/fund-evaluation.test.ts`、`web/lib/fund-portfolio.test.ts`、网关／聊天上下文测试与 `data-service/tests/test_fund_dossier.py`（原生脚本 52 项）；**不含** `web/app/api/funds/**` 路由测试、评估服务复用／upsert 测试与持仓界面组件测试，缺口见 [docs/FIX-LEDGER.md](docs/FIX-LEDGER.md)。全量离线门禁也见该文「验证门槛」。

注意：东财对短时高频请求限流（连接被重置），验收失败若为 502/空 K 线，先冷却几分钟再重试；测试脚本已内置节流与退避。
