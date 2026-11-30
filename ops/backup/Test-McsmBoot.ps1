[CmdletBinding()]
param(
    [Parameter(Mandatory)][string] $InstanceConfigDirectory,
    [Parameter(Mandatory)][string] $AllowlistPath,
    [switch] $WaitForMySql
)

$ErrorActionPreference = 'Stop'
$expected = @('Velocity', 'Login', 'Amiya', 'Odyssey')
$allow = Get-Content -Raw -LiteralPath $AllowlistPath | ConvertFrom-Json
$values = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($node in $expected) {
    $id = [string]$allow.$node
    if ($id -notmatch '^[0-9a-fA-F-]{32,36}$' -or !$values.Add($id)) {
        throw "Missing or invalid MCSManager instance ID for $node."
    }
}
$seen = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($file in Get-ChildItem -File -Filter '*.json' -LiteralPath $InstanceConfigDirectory) {
    $instance = Get-Content -Raw -LiteralPath $file.FullName | ConvertFrom-Json
    if (!$instance.eventTask -or $instance.eventTask.autoStart -isnot [bool]) {
        throw "Unrecognized eventTask configuration for $($file.Name)."
    }
    if ($values.Contains($file.BaseName)) {
        $role = $expected | Where-Object { [string]$allow.$_ -eq $file.BaseName }
        if ($instance.nickname -cne $role -or $instance.eventTask.autoStart -ne $true) {
            throw "Allowlisted instance $($file.Name) does not match the required nickname and startup settings."
        }
        $null = $seen.Add($file.BaseName)
    } elseif ($instance.eventTask.autoStart -or $instance.eventTask.autoRestart) {
        throw "Startup or restart enabled for a non-allowlisted instance $($file.Name)."
    }
}
if ($seen.Count -ne $expected.Count) { throw 'MCSManager startup allowlist incomplete.' }

if ($WaitForMySql) {
    $deadline = [DateTime]::UtcNow.AddMinutes(2)
    do {
        $client = [Net.Sockets.TcpClient]::new()
        try {
            if ($client.ConnectAsync('127.0.0.1', 3306).Wait(1500) -and $client.Connected) { return }
        } catch [AggregateException] {
            # SCM can report running before MySQL binds its port.
        } finally {
            $client.Dispose()
        }
        Start-Sleep -Seconds 2
    } while ([DateTime]::UtcNow -lt $deadline)
    throw 'MySQL TCP endpoint did not become ready.'
}
