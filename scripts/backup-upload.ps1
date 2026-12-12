<#
.SYNOPSIS
    把本机 SQLite 备份增量上传到异机／异地 restic 仓库（B2 S3 兼容）。

.DESCRIPTION
    R21 的调用层（docs/PLAN.md）。**只做上传**，不做远端删除、不做自动恢复。

    链路（每一步要么过、要么停）：
        1. 读 backups/state.json，要求 ok=true 且 outcome=completed
        2. 定位该轮产出的快照文件（state.json **不记文件名**，靠名称时刻与 lastRun 对齐）
        3. 只读校验：PRAGMA integrity_check=ok 且 Product 行数 > 0
        4. restic backup 单个 .db（加固定 tag/host）
        5. restic snapshots --json 复核该快照确实在远端（有限重试）
        6. 落本地台账 backups/upload-state.json；复核失败则记 pendingVerification

    **刻意不做的事**（见 docs/CONSTRAINTS.md §D 的四条）：
    - 不调用 `restic forget`／`restic prune`。远端只增不删。
        理由：保留策略配错、deleteFiles 误开、tag 组合写错都可能删掉唯一一份异地副本；
        而 `restic check` 只证明结构可读，**不证明能恢复**。
    - 不做自动恢复演练。2026-12-05 实测取回 31 MiB 要 7m44s（约 165 KB/s），
        不适合每天跑；恢复验证仍是手动抽查。
    - 不碰 DS 容器内的 SCHEDULERS_ENABLED 与 03:30 备份调度。本脚本是宿主机进程，
        与容器调度解耦，一个挂掉不连累另一个。
    - 不把密钥／密码写进仓库。只约定文件路径，值在项目外。

    2026-12-08 加固（12-08 14:43 计划任务 exit 1 的复盘）：
    - 原生 stderr 隔离：restic 的 “TLS handshake timeout / retrying” 是警告，不是终止信号。
        旧实现用 `$ErrorActionPreference='Stop'` 直接重定向 stderr，PowerShell 会把第一行
        stderr 当成 NativeCommandError，在 restic 自己重试成功之前就把脚本杀掉。
    - 复核有限重试：上传成功但 `snapshots --json` 遇到瞬时网络失败时，重试几次再判失败。
    - `pendingVerification`：上传成功、复核未通过时把快照 ID 与错误落台账并 exit 1；
        下一轮先复核这份快照，不重复上传（restic 虽会去重，但台账必须说清“已上传待复核”）。
    - 持久日志：每次运行追加到 `backups/upload.log`，不再只留计划任务事件日志。

    2026-12-12 两处改动（R21 补传连续失败后的修复，见
    docs/history/2026-12-12-R21补传解释器修复.md）：
    - `Resolve-Python` 改为**实证式**：逐个候选跑 `-c "import sqlite3"`，退出码 0 才采用。
       旧实现 `Get-Command python` 命中的是 Windows Store 的 App Execution Alias 占位符，
       非交互调用直接退出码 9009，于是前置检查放行、校验步骤必败 —— 12-10／12-11 三次
       计划任务全部 exit 2，12-10 那份快照至今没上传。占位符在实证阶段被自然淘汰。
    - 新增 `-SpecificSnapshot <文件名>`：手工补传指定快照，跳过「与 lastRun 对齐」那一步，
       其余护栏一律不放宽。**担保降一档**：`state.json` 的 `ok=true` 只担保最新一轮，
       不为历史文件作证，故该路径只认命名合规+存在+`integrity_check=ok`+`Product>0`。

.EXAMPLE
    # 日常：由计划任务调用
    pwsh -File scripts/backup-upload.ps1

.EXAMPLE
    # 只体检不上传
    pwsh -File scripts/backup-upload.ps1 -DryRun

.EXAMPLE
    # 手工补传一份历史快照（先 DryRun 看清校验结果再真传）
    pwsh -File scripts/backup-upload.ps1 -DryRun -SpecificSnapshot dev-20261210-141607.db
    pwsh -File scripts/backup-upload.ps1 -SpecificSnapshot dev-20261210-141607.db

.NOTES
    退出码：0 = 已上传并复核通过，或按规则跳过（无待传/已传过）；
            1 = 上传/复核失败（含“已上传待复核”）；
            2 = 前置校验不通过（状态位、文件、凭据、台账形状）。
#>
[CmdletBinding()]
param(
    # restic 仓库地址。桶名与端点不是机密，固化成默认值，便于半年后按仓库内容重建。
    [string]$Repo = 's3:https://s3.us-east-005.backblazeb2.com/Leo-invest-manager-restic',

    # B2 凭据文件（导出 AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY）。只读路径，绝不打印内容。
    [string]$CredentialsFile = 'C:\Users\admin\.config\restic\b2-credentials.ps1',

    # restic 仓库密码文件。
    [string]$PasswordFile = 'C:\Users\admin\.config\restic\b2-password.txt',

    # restic 可执行文件；留空则依次尝试 PATH、winget 安装目录。
    [string]$ResticExe = '',

    # 快照标签与 host，固定值以便 `restic snapshots --tag` 精确复核。
    [string]$Tag = 'invest-manager-db',
    [string]$SnapshotHost = 'invest-manager',

    # state.json 的 lastRun 与文件名时刻之间允许的偏差（秒）。
    # state.json 在 backup() 完成后才写，故文件名时刻恒 <= lastRun；30 分钟容差足够宽。
    [int]$MatchToleranceSeconds = 1800,

    # 远端复核的重试次数与每次等待基数（第 n 次失败后等 n * 基数秒）。
    # 只重试只读复核，不重试上传本身：上传是否有副作用由 restic 的退出码与 summary 说话。
    [int]$VerifyMaxAttempts = 4,
    [int]$VerifyDelaySeconds = 10,

    # 只体检（校验 + 定位 + 算哈希），不上传、不访问远端。
    [switch]$DryRun,

    # 忽略本地台账，强制再传一次（restic 会去重，重复内容新增 0 B）。
    [switch]$Force,

    # 手工补传指定快照文件（只取文件名，不接任意路径）。留空＝按 state.json 自动定位，
    # 即每日流程的正常行为。2026-12-12 新增：计划任务连续漏传后补账要用，
    # 详见 docs/history/2026-12-12-R21补传解释器修复.md。
    # 语义差别（有意为之）：给了这个参数就**跳过「与 lastRun 对齐」那一步**，
    # 因为要传的本来就不是 lastRun 描述的那份；但只读校验、幂等跳过、
    # pendingVerification 优先级、远端复核全部照旧，一件都不放宽。
    #
    # 名字不叫 $SnapshotFile：PowerShell 变量名不区分大小写，会和下面的
    # `$snapshotFile`（FileInfo）撞成同一个变量，参数的类型约束再把对象强转成字符串，
    # 结果 `.Name` 读不到（2026-12-12 改这一版时当场踩到）。
    [string]$SpecificSnapshot = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# ── 常量 ────────────────────────────────────────────────────────────────────
# 与 data-service/app/backup_scheduler.py 的 SNAPSHOT_NAME 保持一致。
$SnapshotPattern = '^dev-\d{8}-\d{6}\.db$'
$StateFileLeaf   = 'state.json'          # DS 写的状态位；本脚本只读
$LedgerLeaf      = 'upload-state.json'   # 本脚本写的台账；DS 不认识，也不会被 rotate/purge 删
$LogLeaf         = 'upload.log'          # 本脚本追加的持久日志；只在 backups/ 内，不提交

# ── 小工具 ──────────────────────────────────────────────────────────────────
$script:LogPath = $null

function Write-LogLine([string]$Line) {
    if ($script:LogPath) {
        try { Add-Content -Path $script:LogPath -Value $Line -Encoding UTF8 -ErrorAction SilentlyContinue } catch { }
    }
}

function Write-Step([string]$Message) {
    $line = ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $Message)
    Write-Host $line
    Write-LogLine $line
}

function Write-Warn2([string]$Message) {
    $line = ("[{0}] WARN {1}" -f (Get-Date -Format 'HH:mm:ss'), $Message)
    Write-Host $line -ForegroundColor Yellow
    Write-LogLine $line
}

function Fail([string]$Message, [int]$Code = 1) {
    $line = ("[{0}] FAIL {1}" -f (Get-Date -Format 'HH:mm:ss'), $Message)
    Write-Host $line -ForegroundColor Red
    Write-LogLine $line
    Write-LogLine ("[{0}] EXIT {1}" -f (Get-Date -Format 'HH:mm:ss'), $Code)
    exit $Code
}

function Get-Optional($Object, [string]$Name) {
    if ($null -ne $Object -and ($Object.PSObject.Properties.Name -contains $Name)) {
        return $Object.$Name
    }
    return $null
}

function Get-TextTail([string]$Text, [int]$Max = 2000) {
    if (-not $Text) { return '' }
    $t = $Text.Trim()
    if ($t.Length -le $Max) { return $t }
    return '…' + $t.Substring($t.Length - $Max)
}

# 原生命令统一入口：stderr 只落临时文件，退出码与 stdout 分开取。
# 关键点：调用期间把 $ErrorActionPreference 降到 Continue。PowerShell 5.1 会把原生
# stderr 包装成 NativeCommandError；在 Stop 下这会变成终止错误，根本轮不到我们看
# `$LASTEXITCODE`。restic 的网络重试警告正是这样把 12-08 那轮计划任务杀掉的。
function Invoke-Native {
    param(
        [Parameter(Mandatory = $true)][string]$Exe,
        [Parameter(Mandatory = $true)][string[]]$Arguments
    )
    $errFile = Join-Path ([IO.Path]::GetTempPath()) ("native-err-" + [Guid]::NewGuid().ToString('N') + '.log')
    $oldEap = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        # stdout 走 PowerShell 管道；stderr 必须单独落文件，不能与 --json 的输出混在一起。
        $stdout = @(& $Exe @Arguments 2> $errFile)
        $exitCode = $LASTEXITCODE
        $stderr = if (Test-Path $errFile) { Get-Content $errFile -Raw -ErrorAction SilentlyContinue } else { '' }
    } finally {
        $ErrorActionPreference = $oldEap
        Remove-Item $errFile -Force -ErrorAction SilentlyContinue
    }
    return [pscustomobject]@{
        ExitCode = $exitCode
        StdOut   = $stdout
        StdErr   = if ($null -eq $stderr) { '' } else { [string]$stderr }
    }
}

# `restic snapshots --json` 正常是一整段 JSON 数组；个别版本/包装可能逐行输出。
# 两种都试，解析不了就返回 $null（调用方据此判失败，不把空列表当“远端没有”）。
function ConvertFrom-ResticSnapshots([string[]]$Lines) {
    $text = (@($Lines) -join "`n").Trim()
    if (-not $text) { return @() }
    try {
        $parsed = $text | ConvertFrom-Json
        if ($null -eq $parsed) { return @() }
        return @($parsed)
    } catch {
        $items = @()
        foreach ($line in @($Lines)) {
            if ([string]::IsNullOrWhiteSpace($line)) { continue }
            try { $items += ($line | ConvertFrom-Json) } catch { return $null }
        }
        return @($items)
    }
}

function Save-Ledger($LastUpload, [object[]]$History, $Pending) {
    [pscustomobject]@{
        lastUpload          = $LastUpload
        history             = @($History)
        pendingVerification = $Pending
    } | ConvertTo-Json -Depth 8 | Set-Content -Path $LedgerPath -Encoding UTF8
}

# Python 只用于 sqlite3 只读校验（PowerShell 没有内置 SQLite）。
#
# 2026-12-12 加固（R21 补传连续 3 次失败，详见 docs/history/2026-12-12-R21补传解释器修复.md）：
# 旧实现见 'python' 就返回，但这台机器 `Get-Command python` 命中的是
# `C:\Users\admin\AppData\Local\Microsoft\WindowsApps\python.exe` —— Windows Store 的
# **App Execution Alias 占位符**，只有交互式 shell 会弹安装提示，非交互调用直接
# 退出码 9009 并往 stderr 写 “Python was not found”。于是前置检查放行、校验步骤必失败，
# 12-10／12-11 三次计划任务全部 exit 2，12-10 快照至今没上传。
#
# 改法：**能跑通才算解释器**。逐个候选实证 `-c "import sqlite3"`，退出码 0 才采用。
# 候选顺序：项目 venv → PATH 上的 python/python3/py → 常见安装位置。
# 占位符会在实证阶段被自然淘汰，不需要按路径名做特判（路径名会变，实证不会骗人）。
function Resolve-Python {
    param([Parameter(Mandatory = $true)][string]$RepoRoot)

    $candidates = New-Object System.Collections.Generic.List[string]

    # ① 项目 venv：版本与 DS 一致，sqlite3 一定可用。
    $venvPython = Join-Path $RepoRoot 'data-service\.venv\Scripts\python.exe'
    if (Test-Path $venvPython) { $candidates.Add($venvPython) }

    # ② PATH。`py` 是启动器，没有 Store 占位符问题，作最后一档兜底。
    foreach ($name in @('python', 'python3', 'py')) {
        $cmd = Get-Command $name -ErrorAction SilentlyContinue
        if ($cmd -and $cmd.Source) { $candidates.Add([string]$cmd.Source) }
    }

    # ③ 常见安装根目录（PATH 被裁剪的计划任务环境里仍能找到）。
    foreach ($root in @($env:LOCALAPPDATA, $env:ProgramFiles, ${env:ProgramFiles(x86)})) {
        if (-not $root) { continue }
        $guess = Join-Path $root 'Programs\Python'
        if (-not (Test-Path $guess)) { continue }
        foreach ($dir in @(Get-ChildItem $guess -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending)) {
            $exe = Join-Path $dir.FullName 'python.exe'
            if (Test-Path $exe) { $candidates.Add($exe) }
        }
    }

    $seen = @{}
    foreach ($candidate in $candidates) {
        if (-not $candidate) { continue }
        if ($seen.ContainsKey($candidate)) { continue }
        $seen[$candidate] = $true
        if (-not (Test-Path $candidate)) { continue }

        # 实证：不是"文件存在"，是"能起进程并 import sqlite3"。
        $probe = Invoke-Native -Exe $candidate -Arguments @('-c', 'import sqlite3,sys;sys.stdout.write(sqlite3.sqlite_version)')
        if ($probe.ExitCode -eq 0) {
            $ver = (@($probe.StdOut) -join '').Trim()
            Write-LogLine ("[{0}] python 采用 {1}（sqlite {2}）" -f (Get-Date -Format 'HH:mm:ss'), $candidate, $ver)
            return [pscustomobject]@{ Exe = $candidate; Sqlite = $ver }
        }
        Write-LogLine ("[{0}] python 淘汰 {1}（退出码 {2}）：{3}" -f (Get-Date -Format 'HH:mm:ss'), `
            $candidate, $probe.ExitCode, (Get-TextTail $probe.StdErr 200))
    }

    return $null
}

function Resolve-Restic {
    param([string]$Explicit)
    if ($Explicit) {
        if (-not (Test-Path $Explicit)) { Fail "指定的 restic 不存在：$Explicit" 2 }
        return $Explicit
    }
    $cmd = Get-Command restic -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    # winget 安装位置不在 PATH 时兜底
    $winget = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages'
    if (Test-Path $winget) {
        $hit = Get-ChildItem $winget -Recurse -Filter restic.exe -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if ($hit) { return $hit.FullName }
    }
    return $null
}

# ── 0. 路径定位与日志 ───────────────────────────────────────────────────────
$RepoRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$BackupDir = Join-Path $RepoRoot 'backups'
$StatePath = Join-Path $BackupDir $StateFileLeaf
$LedgerPath = Join-Path $BackupDir $LedgerLeaf
$script:LogPath = Join-Path $BackupDir $LogLeaf

if (-not (Test-Path $BackupDir)) { Fail "备份目录不存在：$BackupDir" 2 }
if (Test-Path $script:LogPath) {
    $logItem = Get-Item $script:LogPath -ErrorAction SilentlyContinue
    if ($logItem -and $logItem.Length -gt 2MB) {
        Move-Item -Path $script:LogPath -Destination ($script:LogPath + '.1') -Force -ErrorAction SilentlyContinue
    }
}
Write-LogLine ''
Write-LogLine ("===== {0} start =====" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss zzz'))
Write-LogLine ("PS={0} repo={1} dryRun={2} force={3} verify={4}x{5}s" -f `
    $PSVersionTable.PSVersion.ToString(), $Repo, [bool]$DryRun, [bool]$Force, $VerifyMaxAttempts, $VerifyDelaySeconds)

if (-not (Test-Path $StatePath)) { Fail "状态位不存在：$StatePath（DS 还没备份过？）" 2 }
if ($VerifyMaxAttempts -lt 1) { Fail 'VerifyMaxAttempts 必须 >= 1' 2 }
if ($VerifyDelaySeconds -lt 0) { Fail 'VerifyDelaySeconds 不能为负' 2 }

# ── 1. 凭据与工具前置检查（缺一件就不动手） ──────────────────────────────────
if (-not (Test-Path $CredentialsFile)) { Fail "凭据文件不存在：$CredentialsFile" 2 }
if (-not (Test-Path $PasswordFile))    { Fail "仓库密码文件不存在：$PasswordFile" 2 }

$Restic = Resolve-Restic -Explicit $ResticExe
if (-not $Restic) { Fail '找不到 restic.exe（PATH 与 winget 目录都没有）' 2 }

$PythonResolution = Resolve-Python -RepoRoot $RepoRoot
if (-not $PythonResolution) {
    # 一条能直接照做的报错：说清"看到了但没有一个能跑"，而不是只说"找不到"。
    Fail ('找不到可用的 python（校验快照需要 sqlite3 只读访问）。' +
          '已试：项目 venv、PATH 上的 python／python3／py、%LOCALAPPDATA%\Programs\Python。' +
          '常见原因：PATH 只命中了 Windows Store 的 App Execution Alias 占位符。' +
          '修法：安装真实 Python，或确认 data-service\.venv\Scripts\python.exe 存在。') 2
}
$Python = $PythonResolution.Exe
Write-Step ("解释器 {0}（sqlite {1}）" -f $Python, $PythonResolution.Sqlite)

. $CredentialsFile
if (-not $env:AWS_ACCESS_KEY_ID -or -not $env:AWS_SECRET_ACCESS_KEY) {
    Fail '凭据文件未导出 AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY' 2
}

Write-Step "仓库 $Repo"
$versionRun = Invoke-Native -Exe $Restic -Arguments @('version')
if ($versionRun.ExitCode -eq 0 -and $versionRun.StdOut.Count -gt 0) {
    Write-Step "restic $($versionRun.StdOut[0])"
} else {
    Write-Warn2 ("restic version 返回 {0}：{1}" -f $versionRun.ExitCode, (Get-TextTail $versionRun.StdErr 800))
}

# ── 2. 读状态位：只认 ok=true 且 outcome=completed ──────────────────────────
try {
    $state = Get-Content $StatePath -Raw | ConvertFrom-Json
} catch {
    Fail ("状态位无法解析：{0}" -f $_.Exception.Message) 2
}
$stateOk = ($state.PSObject.Properties.Name -contains 'ok') -and ($state.ok -eq $true)
$stateDone = ($state.PSObject.Properties.Name -contains 'outcome') -and ($state.outcome -eq 'completed')

if (-not ($stateOk -and $stateDone)) {
    # StrictMode 下直接读不存在的属性会抛异常（2026-12-05 合成测试踩到），
    # 这里按键取值，缺键就给 $null，保证"失败备份不上传"这条护栏本身不会先崩。
    $skipReason = if ($state.PSObject.Properties.Name -contains 'skippedReason') { $state.skippedReason } else { $null }
    $stateOutcome = if ($state.PSObject.Properties.Name -contains 'outcome') { $state.outcome } else { $null }
    $stateOkVal = if ($state.PSObject.Properties.Name -contains 'ok') { $state.ok } else { $null }
    Write-Warn2 ("状态位不是成功完成：ok={0} outcome={1} skippedReason={2}" -f `
        $stateOkVal, $stateOutcome, $skipReason)
    Write-Step 'SKIP 本轮不上传（失败的备份不得外传）'
    Write-LogLine ("[{0}] EXIT 0" -f (Get-Date -Format 'HH:mm:ss'))
    exit 0
}

$lastRunRaw = if ($state.PSObject.Properties.Name -contains 'lastRun') { $state.lastRun } else { $null }
if (-not $lastRunRaw) { Fail '状态位缺少 lastRun，无法定位快照' 2 }
try {
    $lastRun = [DateTimeOffset]::Parse($lastRunRaw).LocalDateTime
} catch {
    # 状态位被写坏时不能带着一个非法时刻继续往下跑（2026-12-05 合成测试踩到）
    Fail ("状态位 lastRun 无法解析：{0}" -f $lastRunRaw) 2
}
$stateKept = if ($state.PSObject.Properties.Name -contains 'kept') { $state.kept } else { $null }
Write-Step ("状态位 ok=true outcome=completed lastRun={0} kept={1}" -f $lastRunRaw, $stateKept)

# ── 3. 定位快照（默认按 state.json 时刻对齐；-SnapshotFile 用于手工补传） ────
$candidates = Get-ChildItem $BackupDir -File |
    Where-Object { $_.Name -match $SnapshotPattern } |
    ForEach-Object {
        $stamp = $_.Name -replace '^dev-(\d{8})-(\d{6})\.db$', '$1$2'
        [pscustomobject]@{
            File     = $_
            NameTime = [DateTime]::ParseExact($stamp, 'yyyyMMddHHmmss', $null)
        }
    } |
    Sort-Object NameTime -Descending

if (-not $candidates) { Fail "backups/ 下没有符合 $SnapshotPattern 的快照" 2 }

if ($SpecificSnapshot) {
    # 手工补传：跳过"与 lastRun 对齐"。要传的那份本来就不是 lastRun 描述的文件。
    # 仍然必须以这个名字存在于 backups/ 下，且符合命名规则——不接任意路径，防止传错东西。
    $wantName = [IO.Path]::GetFileName($SpecificSnapshot)
    if ($wantName -notmatch $SnapshotPattern) {
        # 不用 -f：$SnapshotPattern 里的 `{8}`／`{6}` 会被当成格式占位符（实测报 FormatError）。
        Fail ('-SpecificSnapshot 必须是 ' + $SnapshotPattern + ' 形式的文件名：' + $SpecificSnapshot) 2
    }
    $chosen = $candidates | Where-Object { $_.File.Name -eq $wantName } | Select-Object -First 1
    if (-not $chosen) { Fail ("backups/ 下没有这份快照：{0}" -f $wantName) 2 }
    $snapshotFile = $chosen.File
    $drift = [Math]::Abs(($lastRun - $chosen.NameTime).TotalSeconds)
    Write-Warn2 ("手工补传指定快照 {0}（与 state.json 的 lastRun 相差 {1:N0}s，本轮不做对齐校验）" -f `
        $snapshotFile.Name, $drift)
    # 必须说清担保范围：state.json 的 ok=true 只担保**最新一轮**产出，
    # 担保不了这份更早的文件。所以这条路径的判据降为「命名合规 + 文件存在 +
    # integrity_check=ok + Product>0」，比每日流程弱一档。补传是人工动作，
    # 人本来就该知道自己在补哪一份；脚本不假装有更强的证据。
    Write-Warn2 '补传模式的担保弱于每日流程：state.json 不为这份历史文件作证，只靠只读校验'
    Write-Step ("目标快照 {0}  {1:N0} B" -f $snapshotFile.Name, $snapshotFile.Length)
} else {
    $newest = $candidates | Select-Object -First 1
    $drift = [Math]::Abs(($lastRun - $newest.NameTime).TotalSeconds)

    if ($drift -gt $MatchToleranceSeconds) {
        Write-Warn2 ("最新快照 {0} 的时刻与 lastRun {1} 相差 {2:N0}s，超出容差 {3}s" -f `
            $newest.File.Name, $lastRunRaw, $drift, $MatchToleranceSeconds)
        Write-Step 'SKIP 状态位描述的不是盘上这份文件，不猜、不上传'
        Write-LogLine ("[{0}] EXIT 0" -f (Get-Date -Format 'HH:mm:ss'))
        exit 0
    }

    $snapshotFile = $newest.File
    Write-Step ("目标快照 {0}  {1:N0} B  (与 lastRun 偏差 {2:N0}s)" -f `
        $snapshotFile.Name, $snapshotFile.Length, $drift)
}

# ── 4. 只读校验：完整性 + 非空壳 ────────────────────────────────────────────
# 对应 CONSTRAINTS §D「以 state.json 为准，不以上传结果倒推」。
# integrity_check=ok 但 Product=0 的空壳在历史上真实出现过（2026-11-08），两条都要过。
$pyProbe = Join-Path ([IO.Path]::GetTempPath()) ("b2chk-" + [Guid]::NewGuid().ToString('N') + '.py')
@'
import json, sqlite3, sys
path = sys.argv[1]
try:
    c = sqlite3.connect('file:' + path.replace('\\', '/') + '?mode=ro&immutable=1', uri=True)
    try:
        integrity = c.execute('PRAGMA integrity_check').fetchone()[0]
        try:
            rows = c.execute('SELECT COUNT(*) FROM "Product"').fetchone()[0]
        except sqlite3.Error:
            rows = -1
        mig = c.execute('SELECT COUNT(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL').fetchone()[0]
    finally:
        c.close()
    print(json.dumps({'integrity': integrity, 'product': rows, 'migrations': mig}))
except Exception as e:
    print(json.dumps({'error': str(e)}))
'@ | Set-Content -Path $pyProbe -Encoding UTF8

try {
    $probeRun = Invoke-Native -Exe $Python -Arguments @($pyProbe, $snapshotFile.FullName)
} finally {
    Remove-Item $pyProbe -Force -ErrorAction SilentlyContinue
}

if ($probeRun.ExitCode -ne 0) {
    Fail ("快照校验进程退出码 {0}：{1}" -f $probeRun.ExitCode, (Get-TextTail $probeRun.StdErr 1200)) 2
}
$probeText = (@($probeRun.StdOut) -join "`n").Trim()
if (-not $probeText) { Fail '快照校验没有输出' 2 }

try {
    $probe = $probeText | ConvertFrom-Json
} catch {
    Fail "快照校验输出无法解析：$probeText" 2
}

if ($probe.PSObject.Properties.Name -contains 'error') {
    Fail ("快照读取失败：{0}" -f $probe.error) 2
}
if ($probe.integrity -ne 'ok') {
    Fail ("integrity_check={0}，拒绝上传" -f $probe.integrity) 2
}
if ($probe.product -le 0) {
    Fail ("Product 行数={0}（空壳或不可读），拒绝上传" -f $probe.product) 2
}
Write-Step ("校验通过 integrity={0} Product={1} migrations={2}" -f `
    $probe.integrity, $probe.product, $probe.migrations)

$sha = (Get-FileHash $snapshotFile.FullName -Algorithm SHA256).Hash
Write-Step "sha256=$sha"

# ── 5. 台账：已传过就跳过；有 pendingVerification 则先复核、不重传 ──────────
$ledger = $null
if (Test-Path $LedgerPath) {
    try { $ledger = Get-Content $LedgerPath -Raw | ConvertFrom-Json } catch {
        Write-Warn2 ("台账无法解析，按空台账继续（不会覆盖历史，写入时会重建）：{0}" -f $_.Exception.Message)
        $ledger = $null
    }
}

$history = @()
if ($ledger -and ($ledger.PSObject.Properties.Name -contains 'history')) {
    $history = @($ledger.history)
}

$lastUpload = Get-Optional $ledger 'lastUpload'
$lastFile = Get-Optional $lastUpload 'file'
$lastSha = Get-Optional $lastUpload 'sha256'
$lastId = Get-Optional $lastUpload 'snapshotId'

if (-not $Force -and $lastFile -eq $snapshotFile.Name -and $lastSha -eq $sha) {
    Write-Step ("SKIP 该快照已上传过（snapshot {0}）" -f $lastId)
    Write-LogLine ("[{0}] EXIT 0" -f (Get-Date -Format 'HH:mm:ss'))
    exit 0
}

$pending = Get-Optional $ledger 'pendingVerification'
$pendingFile = Get-Optional $pending 'file'
$pendingSha = Get-Optional $pending 'sha256'
$pendingId = Get-Optional $pending 'snapshotId'
$pendingAdded = Get-Optional $pending 'dataAdded'
$pendingUploadedAt = Get-Optional $pending 'uploadedAt'
$resumePending = (-not $Force) -and $pending -and ($pendingFile -eq $snapshotFile.Name) -and ($pendingSha -eq $sha)

if ($resumePending -and -not $pendingId) {
    Fail '台账 pendingVerification 缺少 snapshotId，无法复核；不猜、不重传' 2
}

if ($resumePending -and $DryRun) {
    Write-Step ("DRY-RUN 发现上次已上传待复核的快照 {0}（snapshot {1}），未做远端复核" -f $pendingFile, $pendingId)
    Write-LogLine ("[{0}] EXIT 0" -f (Get-Date -Format 'HH:mm:ss'))
    exit 0
}

if ($DryRun) {
    Write-Step 'DRY-RUN 体检完毕，未上传'
    Write-LogLine ("[{0}] EXIT 0" -f (Get-Date -Format 'HH:mm:ss'))
    exit 0
}

# ── 6. 上传（或复用上次已上传、待复核的快照） ───────────────────────────────
$env:RESTIC_REPOSITORY = $Repo
$env:RESTIC_PASSWORD_FILE = $PasswordFile

if ($resumePending) {
    $snapshotId = [string]$pendingId
    $addedBytes = if ($null -eq $pendingAdded) { -1 } else { $pendingAdded }
    $uploadedAt = if ($pendingUploadedAt) { [string]$pendingUploadedAt } else { (Get-Date).ToString('yyyy-MM-ddTHH:mm:sszzz') }
    Write-Step ("上次已上传但复核未通过，跳过重传，直接复核 snapshot={0}" -f $snapshotId)
} else {
    Write-Step '开始 restic backup（stderr 警告不会中止；退出码与 summary 为准）'
    $backupRun = Invoke-Native -Exe $Restic -Arguments @(
        'backup', $snapshotFile.FullName, '--tag', $Tag, '--host', $SnapshotHost, '--json'
    )

    if ($backupRun.StdErr.Trim()) {
        # restic 会在内部重试 TLS/网络错误；退出码 0 时这些只是警告，必须留痕但不判失败。
        $level = if ($backupRun.ExitCode -eq 0) { 'WARN' } else { 'FAIL' }
        Write-LogLine ("[{0}] {1} restic backup stderr: {2}" -f `
            (Get-Date -Format 'HH:mm:ss'), $level, (Get-TextTail $backupRun.StdErr 4000))
        if ($backupRun.ExitCode -eq 0) {
            Write-Warn2 ("restic backup 有 stderr 警告（退出码 0，按成功继续）：{0}" -f (Get-TextTail $backupRun.StdErr 800))
        }
    }

    if ($backupRun.ExitCode -ne 0) {
        Fail ("restic backup 退出码 {0}`n{1}" -f $backupRun.ExitCode, (Get-TextTail $backupRun.StdErr 4000))
    }

    # --json 每行一条对象，最后一条是 summary
    $summary = $null
    foreach ($line in @($backupRun.StdOut)) {
        if ([string]::IsNullOrWhiteSpace($line)) { continue }
        try {
            $obj = $line | ConvertFrom-Json
            if ((Get-Optional $obj 'message_type') -eq 'summary') { $summary = $obj }
        } catch { continue }
    }

    if (-not $summary) { Fail ("restic 未返回 summary，原始输出：`n{0}" -f (Get-TextTail ((@($backupRun.StdOut) -join "`n")) 4000)) }

    $snapshotId = [string](Get-Optional $summary 'snapshot_id')
    $addedBytes = Get-Optional $summary 'data_added'
    if ($null -eq $addedBytes) { $addedBytes = -1 }
    $uploadedAt = (Get-Date).ToString('yyyy-MM-ddTHH:mm:sszzz')

    if (-not $snapshotId) { Fail 'restic 未返回 snapshot_id，无法复核' }
    Write-Step ("上传完成 snapshot={0} 新增存储 {1:N0} B" -f $snapshotId, $addedBytes)
}

# ── 7. 远端复核：这份快照确实在仓库里（有限重试） ──────────────────────────
$verified = $false
$verifiedCount = 0
$verifyError = $null

for ($attempt = 1; $attempt -le $VerifyMaxAttempts; $attempt++) {
    $listRun = Invoke-Native -Exe $Restic -Arguments @('snapshots', '--json', '--tag', $Tag)
    if ($listRun.ExitCode -ne 0) {
        $verifyError = ("restic snapshots 退出码 {0}：{1}" -f $listRun.ExitCode, (Get-TextTail $listRun.StdErr 1200))
    } else {
        $remote = ConvertFrom-ResticSnapshots -Lines $listRun.StdOut
        if ($null -eq $remote) {
            $verifyError = 'restic snapshots 输出无法解析为 JSON'
        } else {
            $verifiedCount = @($remote).Count
            $shortId = $snapshotId.Substring(0, [Math]::Min(8, $snapshotId.Length))
            $found = @($remote | Where-Object {
                ($_.PSObject.Properties.Name -contains 'short_id') -and ($_.short_id -eq $shortId)
            })
            if ($found.Count -gt 0) {
                $verified = $true
                break
            }
            $verifyError = ("远端列表中没有 snapshot {0}（共 {1} 份该 tag 快照）" -f $snapshotId, $verifiedCount)
        }
    }

    if ($attempt -lt $VerifyMaxAttempts) {
        $delay = [Math]::Max(0, $VerifyDelaySeconds * $attempt)
        Write-Warn2 ("远端复核第 {0}/{1} 次未通过：{2}；{3} 秒后重试" -f `
            $attempt, $VerifyMaxAttempts, $verifyError, $delay)
        Start-Sleep -Seconds $delay
    }
}

if (-not $verified) {
    $pendingEntry = [pscustomobject]@{
        file         = $snapshotFile.Name
        bytes        = $snapshotFile.Length
        sha256       = $sha
        product      = $probe.product
        migrations   = $probe.migrations
        snapshotId   = $snapshotId
        dataAdded    = $addedBytes
        uploadedAt   = $uploadedAt
        repo         = $Repo
        verifyAttempts = $VerifyMaxAttempts
        lastError    = $verifyError
        updatedAt    = (Get-Date).ToString('yyyy-MM-ddTHH:mm:sszzz')
    }
    Save-Ledger -LastUpload $lastUpload -History $history -Pending $pendingEntry
    Write-Warn2 ("已上传待复核：snapshot={0} 已写入台账 pendingVerification；下一轮先复核不重传" -f $snapshotId)
    Fail ("上传成功但远端复核未通过：{0}" -f $verifyError) 1
}

Write-Step ("远端复核通过，仓库内共 {0} 份该 tag 快照" -f $verifiedCount)

# ── 8. 落台账：复核通过才把 lastUpload 前移 ─────────────────────────────────
$entry = [pscustomobject]@{
    file       = $snapshotFile.Name
    bytes      = $snapshotFile.Length
    sha256     = $sha
    product    = $probe.product
    migrations = $probe.migrations
    snapshotId = $snapshotId
    dataAdded  = $addedBytes
    uploadedAt = $uploadedAt
    verifiedAt = (Get-Date).ToString('yyyy-MM-ddTHH:mm:sszzz')
    repo       = $Repo
}

# 注意括号：不加外层 @() 时，`@($entry) + $history | Select-Object` 会先管道再相加，
# 导致 history 退化成单个对象（2026-12-05 首次运行实测到）。
$history = @(@($entry) + @($history) | Select-Object -First 30)
Save-Ledger -LastUpload $entry -History $history -Pending $null

Write-Step "台账已更新 $LedgerPath"
Write-Step 'DONE'
Write-LogLine ("[{0}] EXIT 0" -f (Get-Date -Format 'HH:mm:ss'))
exit 0
