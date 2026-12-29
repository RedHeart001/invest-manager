# 异机／异地加密备份操作手册（2026-12-05）

> **这是什么**：R21 落地后的运行手册。回答"备份怎么跑、怎么确认、怎么恢复、出问题怎么办"。
>
> **不是什么**：不是状态账本。逐项状态只认 [FIX-LEDGER.md](FIX-LEDGER.md)，需求见 [PLAN.md](PLAN.md) R21，约束见 [CONSTRAINTS.md](CONSTRAINTS.md) §D。
>
> **生命周期**：**长期有效**。配置或链路变更时同步更新本文；不在本文写"已完成"结论。

## 1. 一句话说明

主流程是每天 03:30 由 DS 生成 SQLite 快照 → **04:30 由宿主机计划任务**把它加密增量推到 Backblaze B2；DS 启动时还有启动补备（`state.json` 的 `label=startup`／`trigger=startup-catchup`），会更新最新备份与 `lastRun`。上传脚本按最新 `state.json` 定位并对齐文件名时刻，因此最新一份不一定是 03:30 定时产出。**只增不删**，恢复靠手动抽查。

## 2. 组成

| 件 | 位置 | 说明 |
|---|---|---|
| 本机快照 | `backups/dev-YYYYMMDD-HHMMSS.db` | DS 调度生成，保留 7 份／30 天 |
| 备份状态位 | `backups/state.json` | **DS 写**，本流程只读 |
| 上传脚本 | `scripts/backup-upload.ps1` | 宿主机执行，入库 |
| 上传台账 | `backups/upload-state.json` | 脚本写，gitignored；含 `lastUpload`／`history`／`pendingVerification` |
| 上传日志 | `backups/upload.log` | 脚本追加，gitignored；超过 2 MB 轮转 `.1` |
| B2 仓库 | `s3:https://s3.us-east-005.backblazeb2.com/Leo-invest-manager-restic` | 加密，restic 仓库 ID `d1135bc0a0` |
| B2 凭据 | `C:\Users\admin\.config\restic\b2-credentials.ps1` | **项目外**，不入库 |
| 仓库密码 | `C:\Users\admin\.config\restic\b2-password.txt` | **项目外**，不入库 |
| 计划任务 | `InvestManager-B2Upload` | 每日 04:30 |

## 3. 每日流程（自动，无需干预）

```text
03:30  DS 生成快照 → 写 state.json
04:30  InvestManager-B2Upload
         ├─ 读 state.json：ok=true 且 outcome=completed？ 否 → SKIP 退出 0
         ├─ 定位快照：文件名时刻须与 lastRun 相差 ≤1800s，否则 SKIP
         ├─ 只读校验：integrity_check=ok 且 Product>0，否则 FAIL 退出 2
         ├─ 查台账：同文件同 SHA-256 已传过？ 是 → SKIP
         ├─ 有 pendingVerification 且同一份快照？ 是 → 跳过重传，直接复核
         ├─ restic backup → 取回 snapshot_id
         ├─ restic snapshots --json 复核该快照在远端（最多 4 次、10s 递增）
         ├─ 复核失败 → 记 pendingVerification、退出 1；下一轮先复核不重传
         └─ 复核通过 → 写 upload-state.json；每次运行追加 upload.log
```

**关键设计**：前置校验任何一步不满足都**停下**，不猜、不补。**失败的备份绝不上传**——这是这套流程最重要的一条，比“每天都有备份”更重要。只读复核允许有限重试；上传本身不重试，是否有副作用以 restic 退出码与 summary 为准。restic 的 stderr 警告（如 `TLS handshake timeout` 后自行重试）不再被当成终止信号。

## 4. 日常确认

```powershell
# 任务本身
Get-ScheduledTaskInfo -TaskName "InvestManager-B2Upload" |
    Select-Object LastRunTime, LastTaskResult, NextRunTime

# 台账（最近一次上传了什么）
Get-Content backups\upload-state.json -Raw | ConvertFrom-Json | Select-Object -ExpandProperty lastUpload

# 是否有“已上传待复核”
(Get-Content backups\upload-state.json -Raw | ConvertFrom-Json).pendingVerification

# 持久日志尾部
Get-Content backups\upload.log -Tail 30

# 只体检（校验 + 定位 + 算哈希；不访问远端、不上传）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\backup-upload.ps1 -DryRun
```

`LastTaskResult` 含义：`0` 成功或按规则跳过；`1` 上传或复核失败（含“已上传待复核”）；`2` 前置校验不通过。

> **迁移后确认**：数据库执行新迁移后，下一份成功备份生成前，现有最新备份仍是旧 schema。恢复前先确认该备份是否包含所需迁移及新表数据；迁移以后写入的数据不会出现在旧备份里。遇到历史残留的 `.db-shm`／`.db-wal` 边文件先只读记录，不当作可恢复备份，也不要在未确认连接状态时随手删除。

> **注意**：SKIP 与成功同样是 `0`。要区分是否真的传了，看台账的 `uploadedAt`／`verifiedAt` 有没有变。出现 `pendingVerification` 时先看 `upload.log` 的 `WARN`／`FAIL` 行，下一轮会自动先复核这份快照，不会重复上传。

## 5. 手动跑一次

```powershell
# 只体检，不上传
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\backup-upload.ps1 -DryRun

# 正常上传
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\backup-upload.ps1

# 强制重传（restic 会去重，重复内容几乎不增体积）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\backup-upload.ps1 -Force
```

### 5.1 补传一份历史快照

计划任务漏传后要补账时用。先 `-DryRun` 看清校验结果，再真传：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\backup-upload.ps1 -DryRun -SpecificSnapshot dev-20261210-141607.db
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\backup-upload.ps1 -SpecificSnapshot dev-20261210-141607.db
```

**它与每日流程的差别只有一处**：跳过「文件名时刻须与 `lastRun` 对齐」那一步。

**担保弱一档，必须知道**：`state.json` 的 `ok=true` 只担保**最新一轮**产出，担保不了更早的文件。所以这条路径只认「命名合规 + 文件存在 + `integrity_check=ok` + `Product>0`」，脚本运行时会打一条 WARN 明说。要传的历史快照**必须自己确认当时是成功备份**（查 `backups/state.json` 的历史或 DS 日志），脚本不替你判断。

其余护栏一件不放宽：命名必须匹配 `^dev-\d{8}-\d{6}\.db$`（不接任意路径）、已传过则 `SKIP`、`pendingVerification` 优先复核、远端复核照旧。

⚠️ **必须用 `powershell`，不是 `pwsh`**：这台机器只有 Windows PowerShell 5.1。脚本文件带 UTF-8 BOM，5.1 缺 BOM 会把中文按 ANSI 读坏、整个脚本解析失败。这条对上面所有命令都适用。

## 6. 恢复（手动，按需）

### 6.1 取回到临时目录

```powershell
. C:\Users\admin\.config\restic\b2-credentials.ps1
$env:RESTIC_REPOSITORY = "s3:https://s3.us-east-005.backblazeb2.com/Leo-invest-manager-restic"
$env:RESTIC_PASSWORD_FILE = "C:\Users\admin\.config\restic\b2-password.txt"
$restic = "C:\Users\admin\AppData\Local\Microsoft\WinGet\Packages\restic.restic_Microsoft.Winget.Source_8wekyb3d8bbwe\restic.exe"

& $restic snapshots                      # 查 snapshot ID
& $restic restore <ID> --target C:\restore-tmp
```

**实测耗时：31 MiB 约 7m44s（约 165 KB/s）。** 不是配置问题，是国内到 B2 的真实链路质量。

### 6.2 核对取回文件

```powershell
(Get-FileHash <取回的.db> -Algorithm SHA256).Hash
```

应与台账 `upload-state.json` 里对应条目的 `sha256` **完全相同**。不同即判失败，不要继续。

### 6.3 恢复到一次性独立卷

```powershell
docker volume create invest-restore-manual
docker run --rm `
  -v "invest-restore-manual:/data" `
  -v "<取回文件所在目录>:/backup:ro" `
  --entrypoint python `
  invest-manager-data-service:catchup-1226-cand `
  -m scripts.backup_db --restore "/backup/<文件名>" --source /data/dev.db
```

> 以上镜像名是 2026-12-29 正式 DS 标签（内容已重建；旧示例曾写 `cr1053-1203-cand`）。实际恢复时换成本机当前正式标签；**待恢复库与镜像必须版本兼容**，恢复旧备份要选能配套升级／读取该库的镜像，恢复后按 §6.4 核对完整性与迁移状态，不直接启动服务。

⚠️ **`--source` 的语义是"恢复到哪个路径"，不是"来源"**。省略它会覆盖默认库，把线上数据冲掉。**任何手工恢复命令都必须显式写全 `--source /data/dev.db`。**

### 6.4 核对恢复结果

```powershell
docker run --rm -v "invest-restore-manual:/data" --entrypoint python `
  invest-manager-data-service:catchup-1226-cand `
  -c "import sqlite3;c=sqlite3.connect('file:/data/dev.db?mode=ro',uri=True);print(c.execute('pragma integrity_check').fetchone()[0]);print(c.execute('select count(*) from Product').fetchone()[0])"
```

判据：`ok` 且 `Product` 行数 > 0。**不要启动该卷上的 Web／DS**——那会产生调度与外部请求。

## 7. 明确不做的事

| 不做 | 原因 |
|---|---|
| `restic forget` / `prune` | 保留策略配错、权限误开、tag 组合写错都可能删掉唯一一份异地副本 |
| 自动恢复演练 | 取回太慢（7m44s/31MiB），不适合每日跑；改为手动抽查 |
| 桶侧按时间自动删除 | restic 自行管理对象，桶侧删除会直接毁掉仓库。生命周期须保持 `Keep only the last version` |
| 把脚本塞进 DS 容器 | 容器内没有 restic；塞进去会把备份调度与上传耦合，一个失败连累另一个 |
| 上传 `.env`／密钥／Docker 卷 | 备份范围只含 `backups/dev-*.db` |

## 8. 出事怎么办

| 现象 | 含义 | 处置 |
|---|---|---|
| 任务 `LastTaskResult=2` | 前置校验没过 | 读任务输出与 `upload.log`；多半是 `state.json` 不是成功态，或快照损坏。**不要 `-Force` 绕过** |
| `python.exe` 未找到／Windows Store 占位符 | 解释器前置检查失败，脚本在读写快照前主动退出 2 | **2026-12-12 已修**：`Resolve-Python` 改为实证式（跑通 `import sqlite3` 才采用），候选含项目 venv。若仍报到这条，读 `upload.log` 里 `python 淘汰 …` 的退出码与 stderr，按它指的位置修。**不要用 `-Force` 绕过校验**；见 [R21 补传解释器修复](history/2026-12-12-R21补传解释器修复.md) |
| `SKIP 状态位不是成功完成` | 当天备份失败 | 正常行为。查 DS 日志为什么没备份成功，不要强传 |
| `SKIP ... 相差 N s，超出容差` | `state.json` 描述的与盘上文件不一致 | 查是否被手工改动过。**不猜、不传** |
| `SKIP 该快照已上传过` | 幂等生效 | 正常 |
| `pendingVerification` 非空、`LastTaskResult=1` | 上传已成功，远端复核未过 | 已落台账；下一轮先复核、不重传。先看 `upload.log` 的 `lastError`，确认是网络瞬时态还是凭据／仓库问题 |
| 日志出现 `TLS handshake timeout` 但退出码 0 | restic 自行重试成功 | 正常；stderr 警告已隔离，不再终止脚本 |
| `401` / `403` | B2 凭据失效 | 去 B2 控制台确认桶级 key 状态，更新 `b2-credentials.ps1` |
| `repository does not exist` | 桶名或端点写错，或仓库被删 | 核对仓库地址；**不要重新 `init`**，那会覆盖 |
| 密码丢失 | **灾难恢复失败** | 无解。restic 无后门，B2 也帮不了。这正是密码必须异地保管的原因 |

## 9. 密码保管（这条是硬要求）

restic 密码的本机副本在 `C:\Users\admin\.config\restic\b2-password.txt`；**2026-12-06 主人已确认在项目外手动独立保存（至少一份）**。若只剩本机这一份：

> 硬盘损坏／失窃／火灾时，B2 里的数据完好无损，但**永远打不开**。异地备份等同不存在。

**运行手册仍建议在至少两个不在这台电脑上的地方各留一份**（密码管理器＋纸质件／离线介质）；抄完实测能解锁，抄错一个字符等于没存。

## 10. 已实测的数据（便于日后对照）

| 项 | 值 |
|---|---|
| 源快照 | `dev-20261205-084153.db`，78,909,440 B |
| SHA-256 | `149BBB6977B11AB959F8D4F3DEB1FE8F9C062CE8563344569526A82D39C65DB1` |
| 上传耗时 | 50s |
| 压缩后存储 | 31.17 MiB（约 41%） |
| 取回耗时 | 7m44s |
| 重复上传增量 | 296 B（去重生效） |
| 换一份旧快照增量 | 约 1.07 MiB |
| 恢复后核对 | `integrity=ok`、16 表、`Product=45,906`、迁移 12、逐表行数全等 |
| 12-07 快照 | `dev-20261207-205459.db`，80,629,760 B；SHA-256 `4AE1A0F9…AC1A`；`integrity=ok`、`Product=45,924`、迁移 12 |
| 12-08 补传 | snapshot `4f26b9d2…`，`dataAdded=80,643,486 B`；复核 `2026-12-08T15:14:35+08:00` 通过；远端该 tag 共 5 份 |
| 12-12 解释器修复＋补传 | 修掉 Python 占位符缺陷后补传 4 份（12-10／12-11×2／12-12）。远端该 tag **6 → 10 份**；`dev-20261211-173221.db` 增量仅 2,803,430 B（去重生效）。逐份 snapshot 与读数见 [R21 补传解释器修复](history/2026-12-12-R21补传解释器修复.md) §4.3 |
| 免费额度 | B2 前 10 GB 永久免费；按当前增量，长期零费用 |
