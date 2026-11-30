[CmdletBinding()]
param(
    [Parameter(Mandatory)][string] $Agent,
    [Parameter(Mandatory)][string] $Config,
    [Parameter(Mandatory)][ValidatePattern('^b_[0-9]{8}_[0-9]{6}$')][string] $Batch,
    [Parameter(Mandatory)][ValidateSet('full','incremental')][string] $RunKind,
    [Parameter(Mandatory)][string] $Report
)

$ErrorActionPreference = 'Stop'
$Agent = (Get-Item -LiteralPath $Agent).FullName
$Config = (Get-Item -LiteralPath $Config).FullName
$Report = [IO.Path]::GetFullPath($Report)
if (Test-Path -LiteralPath $Report) { throw 'Report already exists. Use a new output path.' }
$null = Get-Item -LiteralPath ([IO.Path]::GetDirectoryName($Report))
$cfg = Get-Content -Raw -LiteralPath $Config | ConvertFrom-Json
if ($cfg.host -ne 'windows' -or $cfg.worldPrototype -ne $true -or $cfg.root -notmatch '^E:\\') {
    throw 'An enabled world prototype on the isolated Windows E: volume is required.'
}
$root = (Resolve-Path -LiteralPath $cfg.root).Path
$nodes = 'amiya', 'odyssey'
$runId = "world-$Batch"
$receiptPaths = @{}
$requestPaths = [Collections.Generic.List[string]]::new()
$stopPath = Join-Path ([IO.Path]::GetDirectoryName($Report)) "world-perf-$([guid]::NewGuid().ToString('N')).stop"
$deadline = [DateTimeOffset]::UtcNow.AddMinutes(49).ToUnixTimeMilliseconds()

function Wait-Receipt {
    param([string] $Path, [string] $RunId, [int] $TimeoutSeconds)
    $until = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
    do {
        if (Test-Path -LiteralPath $Path -PathType Leaf) {
            try {
                $line = Get-Content -Raw -LiteralPath $Path
                if ($line -and $line.Trim().Split(' ')[0] -ceq $RunId) { return $line.Trim() }
            } catch [IO.IOException] {
                # The producer may be replacing the receipt atomically.
            }
        }
        Start-Sleep -Milliseconds 150
    } while ([DateTime]::UtcNow -lt $until)
    throw "Timed out waiting for $RunId receipt at $Path."
}

$sampler = Start-Job -ArgumentList $stopPath, $deadline -ScriptBlock {
    param([string] $StopPath, [long] $Deadline)
    $ErrorActionPreference = 'Stop'
    $volume = Get-CimInstance -ClassName Win32_Volume -Filter "DriveLetter = 'E:'" -OperationTimeoutSec 5
    if (!$volume) { throw 'E: volume is unavailable.' }
    $prev = $null
    while (!(Test-Path -LiteralPath $StopPath) -and [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -lt $Deadline) {
        $disk = Get-CimInstance -ClassName Win32_PerfRawData_PerfDisk_LogicalDisk -Filter "Name = 'E:'" -OperationTimeoutSec 5
        $diffStore = @(Get-CimInstance -ClassName Win32_ShadowStorage -OperationTimeoutSec 5 | Where-Object {
            $_.Volume.DeviceID -eq $volume.DeviceID
        })
        if (!$disk) { throw 'Logical disk performance counters for E: are unavailable.' }
        $used = [long](($diffStore | Measure-Object -Property UsedSpace -Sum).Sum)
        $transfers = $null
        $latencyMs = $null
        if ($prev -and $disk.Frequency_PerfTime -gt 0) {
            $baseDelta = [long]$disk.AvgDisksecPerTransfer_Base - [long]$prev.AvgDisksecPerTransfer_Base
            $counterDelta = [long]$disk.AvgDisksecPerTransfer - [long]$prev.AvgDisksecPerTransfer
            $transfers = ($baseDelta + 4294967296) % 4294967296
            $duration = ($counterDelta + 4294967296) % 4294967296
            if ($transfers -gt 0) {
                $latencyMs = 1000.0 * $duration / $disk.Frequency_PerfTime / $transfers
            }
        }
        [pscustomobject]@{
            utc = [DateTimeOffset]::UtcNow.ToString('o')
            avg_transfer_ms = $latencyMs
            transfers = $transfers
            vss_used_bytes = $used
        }
        $prev = $disk
        Start-Sleep -Milliseconds 500
    }
}

$result = $null
$agentExit = $null
$failure = $null
$mspt = @{}
$started = [DateTimeOffset]::UtcNow
try {
    $until = [DateTime]::UtcNow.AddSeconds(20)
    while (!(Receive-Job -Job $sampler -Keep -ErrorAction Stop | Select-Object -First 1)) {
        if ($sampler.State -in 'Completed','Stopped','Failed' -or [DateTime]::UtcNow -ge $until) {
            throw 'Windows disk and VSS sampling did not start.'
        }
        Start-Sleep -Milliseconds 250
    }

    foreach ($node in $nodes) {
        $control = Join-Path $root "world-control/$node"
        $null = Get-Item -LiteralPath $control
        $request = Join-Path $control 'measurement-request'
        if (Test-Path -LiteralPath $request) { throw "Measurement already requested for $node." }
        $receiptPaths[$node] = Join-Path $control 'measurement-result'
        foreach ($name in 'measurement-ready','measurement-result') {
            $prior = Join-Path $control $name
            if (Test-Path -LiteralPath $prior -PathType Leaf) {
                $priorId = ((Get-Content -Raw -LiteralPath $prior).Trim().Split(' '))[0]
                if ($priorId -ceq $runId) { throw "The rehearsal batch was already measured on $node." }
            }
        }
        $tmp = Join-Path $control "measurement-$([guid]::NewGuid().ToString('N')).tmp"
        try {
            [IO.File]::WriteAllText($tmp, "$runId $deadline")
            [IO.File]::Move($tmp, $request)
            $requestPaths.Add($request)
        } finally {
            if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp }
        }
    }
    foreach ($node in $nodes) {
        $null = Wait-Receipt (Join-Path $root "world-control/$node/measurement-ready") $runId 25
    }

    $started = [DateTimeOffset]::UtcNow
    $global:LASTEXITCODE = 0
    $lines = & $Agent -config $Config -batch $Batch run world
    $agentExit = $LASTEXITCODE
    $resultLine = $lines | Where-Object { $_ -match '^\{' } | Select-Object -Last 1
    if ($resultLine) { $result = $resultLine | ConvertFrom-Json }
    if ($agentExit -ne 0 -or $result.id -cne $runId -or $result.status -ne 'SUCCEEDED') {
        throw "World capture failed. Agent exit code $agentExit."
    }
} catch {
    $failure = $_.Exception.Message
} finally {
    $finished = [DateTimeOffset]::UtcNow
    foreach ($path in $requestPaths) {
        if (Test-Path -LiteralPath $path -PathType Leaf) { Remove-Item -LiteralPath $path }
    }
    [IO.File]::WriteAllText($stopPath, '')
    try {
        if (!(Wait-Job -Job $sampler -Timeout 15)) { Stop-Job -Job $sampler }
        $rows = @(Receive-Job -Job $sampler -ErrorAction Stop | Select-Object utc,avg_transfer_ms,transfers,vss_used_bytes)
    } catch {
        if (!$failure) { $failure = $_.Exception.Message }
        $rows = @()
    } finally {
        Remove-Job -Job $sampler -Force
        Remove-Item -LiteralPath $stopPath
    }
}

if (!$failure) {
    foreach ($node in $nodes) {
        try {
            $line = Wait-Receipt $receiptPaths[$node] $runId 20
            $fields = $line.Split(' ')
            if ($fields.Count -ne 4 -or [int]$fields[1] -lt 1 -or [long]$fields[2] -lt 0 -or [long]$fields[3] -lt 0) {
                throw "Empty or invalid tick sample from $node."
            }
            $mspt[$node] = @{
                ticks = [int]$fields[1]; p95_ms = [long]$fields[2] / 1000.0; p99_ms = [long]$fields[3] / 1000.0
            }
        } catch {
            $failure = $_.Exception.Message
        }
    }
}

$runRows = @($rows | Where-Object { [DateTimeOffset]$_.utc -ge $started -and [DateTimeOffset]$_.utc -le $finished })
$latency = @($runRows | Where-Object { $null -ne $_.avg_transfer_ms })
$peak = if ($runRows.Count) { [long](($runRows | Measure-Object -Property vss_used_bytes -Maximum).Maximum) }
$avgLatency = $null
if ($latency.Count) {
    $count = ($latency | Measure-Object -Property transfers -Sum).Sum
    $sum = ($latency | ForEach-Object { $_.avg_transfer_ms * $_.transfers } | Measure-Object -Sum).Sum
    $avgLatency = $sum / $count
}
if (!$failure -and ($latency.Count -eq 0 -or $null -eq $peak -or $peak -le 0)) {
    $failure = 'The run did not produce usable E: latency and VSS used-space samples.'
}
$reportValue = [ordered]@{
    batch = $Batch
    run_kind = $RunKind
    started_utc = $started.ToString('o')
    finished_utc = $finished.ToString('o')
    freeze_ms = $result.metrics.freezeMs
    mspt = $mspt
    e_disk_avg_transfer_ms = $avgLatency
    vss_peak_used_bytes = $peak
    e_disk_samples = $runRows
    agent_exit = $agentExit
    agent_receipt = $result
    error = $failure
}
$json = $reportValue | ConvertTo-Json -Depth 16
[IO.File]::WriteAllText($Report, $json)
if ($failure) { throw "Evidence saved at $Report. $failure" }
Write-Output $Report
