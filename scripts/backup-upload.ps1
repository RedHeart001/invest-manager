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
        5. restic snapshots --json 复核该快照确实在远端
        6. 落本地台账 backups/upload-state.json

    **刻意不做的事**（见 docs/CONSTRAINTS.md §D 的四条）：
    - 不调用 `restic forget`／`restic prune`。远端只增不删。
        理由：保留策略配错、deleteFiles 误开、tag 组合写错都可能删掉唯一一份异地副本；
        而 `restic check` 只证明结构可读，**不证明能恢复**。
    - 不做自动恢复演练。2026-12-05 实测取回 31 MiB 要 7m44s（约 165 KB/s），
        不适合每天跑；恢复验证仍是手动抽查。
    - 不碰 DS 容器内的 SCHEDULERS_ENABLED 与 03:30 备份调度。本脚本是宿主机进程，
        与容器调度解耦，一个挂掉不连累另一个。
    - 不把密钥／密码写进仓库。只约定文件路径，值在项目外。

.EXAMPLE
    # 日常：由计划任务调用
    pwsh -File scripts/backup-upload.ps1

.EXAMPLE
    # 只体检不上传
    pwsh -File scripts/backup-upload.ps1 -DryRun

.NOTES
    退出码：0 = 已上传或按规则跳过（无待传/已传过）；1 = 失败；2 = 前置校验不通过。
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

    # 只体检（校验 + 定位 + 算哈希），不上传。
    [switch]$DryRun,

    # 忽略本地台账，强制再传一次（restic 会去重，重复内容新增 0 B）。
    [switch]$Force
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# ── 常量 ────────────────────────────────────────────────────────────────────
# 与 data-service/app/backup_scheduler.py 的 SNAPSHOT_NAME 保持一致。
$SnapshotPattern = '^dev-\d{8}-\d{6}\.db$'
$StateFileLeaf   = 'state.json'          # DS 写的状态位；本脚本只读
$LedgerLeaf      = 'upload-state.json'   # 本脚本写的台账；DS 不认识，也不会被 rotate/purge 删

# ── 小工具 ──────────────────────────────────────────────────────────────────
function Write-Step([string]$Message) {
    Write-Host ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $Message)
}

function Write-Warn2([string]$Message) {
    Write-Host ("[{0}] WARN {1}" -f (Get-Date -Format 'HH:mm:ss'), $Message) -ForegroundColor Yellow
}

function Fail([string]$Message, [int]$Code = 1) {
    Write-Host ("[{0}] FAIL {1}" -f (Get-Date -Format 'HH:mm:ss'), $Message) -ForegroundColor Red
    exit $Code
}

# Python 只用于 sqlite3 只读校验（PowerShell 没有内置 SQLite）。
function Resolve-Python {
    foreach ($candidate in @('python', 'py')) {
        $cmd = Get-Command $candidate -ErrorAction SilentlyContinue
        if ($cmd) { return $cmd.Source }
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

# ── 0. 路径定位 ─────────────────────────────────────────────────────────────
$RepoRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$BackupDir = Join-Path $RepoRoot 'backups'
$StatePath = Join-Path $BackupDir $StateFileLeaf
$LedgerPath = Join-Path $BackupDir $LedgerLeaf

if (-not (Test-Path $BackupDir)) { Fail "备份目录不存在：$BackupDir" 2 }
if (-not (Test-Path $StatePath)) { Fail "状态位不存在：$StatePath（DS 还没备份过？）" 2 }

# ── 1. 凭据与工具前置检查（缺一件就不动手） ──────────────────────────────────
if (-not (Test-Path $CredentialsFile)) { Fail "凭据文件不存在：$CredentialsFile" 2 }
if (-not (Test-Path $PasswordFile))    { Fail "仓库密码文件不存在：$PasswordFile" 2 }

$Restic = Resolve-Restic -Explicit $ResticExe
if (-not $Restic) { Fail '找不到 restic.exe（PATH 与 winget 目录都没有）' 2 }

$Python = Resolve-Python
if (-not $Python) { Fail '找不到 python（校验快照需要 sqlite3 只读访问）' 2 }

. $CredentialsFile
if (-not $env:AWS_ACCESS_KEY_ID -or -not $env:AWS_SECRET_ACCESS_KEY) {
    Fail '凭据文件未导出 AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY' 2
}

Write-Step "仓库 $Repo"
Write-Step "restic $((& $Restic version 2>$null | Select-Object -First 1))"

# ── 2. 读状态位：只认 ok=true 且 outcome=completed ──────────────────────────
$state = Get-Content $StatePath -Raw | ConvertFrom-Json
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

# ── 3. 定位本轮快照（state.json 不记文件名，靠时刻对齐） ────────────────────
$candidates = Get-ChildItem $BackupDir -File |
    Where-Object { $_.Name -match $SnapshotPattern } |
    ForEach-Object {
        $stamp = $_.Name -replace '^dev-(\d{8})-(\d{6})\.db$', '$1$2'
        [pscustomobject]@{
            File    = $_
            NameTime = [DateTime]::ParseExact($stamp, 'yyyyMMddHHmmss', $null)
        }
    } |
    Sort-Object NameTime -Descending

if (-not $candidates) { Fail "backups/ 下没有符合 $SnapshotPattern 的快照" 2 }

$newest = $candidates | Select-Object -First 1
$drift = [Math]::Abs(($lastRun - $newest.NameTime).TotalSeconds)

if ($drift -gt $MatchToleranceSeconds) {
    Write-Warn2 ("最新快照 {0} 的时刻与 lastRun {1} 相差 {2:N0}s，超出容差 {3}s" -f `
        $newest.File.Name, $lastRunRaw, $drift, $MatchToleranceSeconds)
    Write-Step 'SKIP 状态位描述的不是盘上这份文件，不猜、不上传'
    exit 0
}

$snapshotFile = $newest.File
Write-Step ("目标快照 {0}  {1:N0} B  (与 lastRun 偏差 {2:N0}s)" -f `
    $snapshotFile.Name, $snapshotFile.Length, $drift)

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
    $probeRaw = & $Python $pyProbe $snapshotFile.FullName 2>&1
} finally {
    Remove-Item $pyProbe -Force -ErrorAction SilentlyContinue
}

try {
    $probe = $probeRaw | ConvertFrom-Json
} catch {
    Fail "快照校验输出无法解析：$probeRaw" 2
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

# ── 5. 台账去重（同一份文件+同一哈希已传过就跳过） ──────────────────────────
$ledger = $null
if (Test-Path $LedgerPath) {
    try { $ledger = Get-Content $LedgerPath -Raw | ConvertFrom-Json } catch { $ledger = $null }
}

if (-not $Force -and $ledger -and ($ledger.PSObject.Properties.Name -contains 'lastUpload')) {
    $prev = $ledger.lastUpload
    $prevFile = if ($prev.PSObject.Properties.Name -contains 'file') { $prev.file } else { $null }
    $prevSha = if ($prev.PSObject.Properties.Name -contains 'sha256') { $prev.sha256 } else { $null }
    $prevId = if ($prev.PSObject.Properties.Name -contains 'snapshotId') { $prev.snapshotId } else { $null }
    if ($prevFile -eq $snapshotFile.Name -and $prevSha -eq $sha) {
        Write-Step ("SKIP 该快照已上传过（snapshot {0}）" -f $prevId)
        exit 0
    }
}

if ($DryRun) {
    Write-Step 'DRY-RUN 体检完毕，未上传'
    exit 0
}

# ── 6. 上传 ─────────────────────────────────────────────────────────────────
$env:RESTIC_REPOSITORY = $Repo
$env:RESTIC_PASSWORD_FILE = $PasswordFile

$errFile = Join-Path ([IO.Path]::GetTempPath()) ("restic-err-" + [Guid]::NewGuid().ToString('N') + '.log')
try {
    $jsonLines = & $Restic backup $snapshotFile.FullName --tag $Tag --host $SnapshotHost --json 2> $errFile
    $exit = $LASTEXITCODE
    $stderr = if (Test-Path $errFile) { Get-Content $errFile -Raw } else { '' }
} finally {
    Remove-Item $errFile -Force -ErrorAction SilentlyContinue
}

if ($exit -ne 0) {
    Fail ("restic backup 退出码 {0}`n{1}" -f $exit, $stderr)
}

# --json 每行一条对象，最后一条是 summary
$summary = $null
foreach ($line in $jsonLines) {
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    try {
        $obj = $line | ConvertFrom-Json
        if ($obj.message_type -eq 'summary') { $summary = $obj }
    } catch { continue }
}

if (-not $summary) { Fail "restic 未返回 summary，原始输出：`n$($jsonLines -join "`n")" }

$snapshotId = if ($summary.PSObject.Properties.Name -contains 'snapshot_id') { $summary.snapshot_id } else { $null }
$addedBytes = if ($summary.PSObject.Properties.Name -contains 'data_added') { $summary.data_added } else { -1 }

if (-not $snapshotId) { Fail 'restic 未返回 snapshot_id，无法复核' }

Write-Step ("上传完成 snapshot={0} 新增存储 {1:N0} B" -f $snapshotId, $addedBytes)

# ── 7. 远端复核：这份快照确实在仓库里 ──────────────────────────────────────
$listRaw = & $Restic snapshots --json --tag $Tag 2>$null
if ($LASTEXITCODE -ne 0) { Fail 'restic snapshots 复核失败' }

$remote = @()
foreach ($line in $listRaw) {
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    $remote += ($line | ConvertFrom-Json)
}

$found = $remote | Where-Object {
    ($_.PSObject.Properties.Name -contains 'short_id') -and ($_.short_id -eq $snapshotId.Substring(0, [Math]::Min(8, $snapshotId.Length)))
}

if (-not $found) {
    Fail ("远端未找到刚上传的 snapshot {0}，不得记为成功" -f $snapshotId)
}
Write-Step ("远端复核通过，仓库内共 {0} 份该 tag 快照" -f $remote.Count)

# ── 8. 落台账 ──────────────────────────────────────────────────────────────
$entry = [pscustomobject]@{
    file       = $snapshotFile.Name
    bytes      = $snapshotFile.Length
    sha256     = $sha
    product    = $probe.product
    migrations = $probe.migrations
    snapshotId = $snapshotId
    dataAdded  = $addedBytes
    uploadedAt = (Get-Date).ToString('yyyy-MM-ddTHH:mm:sszzz')
    repo       = $Repo
}

# 注意括号：不加外层 @() 时，`@($entry) + $history | Select-Object` 会先管道再相加，
# 导致 history 退化成单个对象（2026-12-05 首次运行实测到）。
$history = @()
if ($ledger -and ($ledger.PSObject.Properties.Name -contains 'history')) {
    $history = @($ledger.history)
}
$history = @(@($entry) + $history | Select-Object -First 30)

[pscustomobject]@{
    lastUpload = $entry
    history    = $history
} | ConvertTo-Json -Depth 6 | Set-Content -Path $LedgerPath -Encoding UTF8

Write-Step "台账已更新 $LedgerPath"
Write-Step 'DONE'
exit 0
