[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][string] $Agent,
    [Parameter(Mandatory)][string] $Config,
    [Parameter(Mandatory)][string] $MySqlService,
    [Parameter(Mandatory)][string] $McsmService
)

$ErrorActionPreference = 'Stop'
$Agent = (Get-Item -LiteralPath $Agent).FullName
$Config = (Get-Item -LiteralPath $Config).FullName
if ($Agent -match '["\r\n]' -or $Config -match '["\r\n]') { throw 'Invalid service path.' }
if ($MySqlService -notmatch '^[a-zA-Z0-9_-]+$' -or $McsmService -notmatch '^[a-zA-Z0-9_-]+$' -or $MySqlService -eq $McsmService) {
    throw 'Provide distinct exact service names.'
}
$db = Get-Service -Name $MySqlService
$mcsm = Get-Service -Name $McsmService
$name = 'DeuteriumBackupAgent'
if ($db.StartType -ne 'Automatic' -or $mcsm.StartType -ne 'Automatic' -or $mcsm.ServicesDependedOn.Name -notcontains $MySqlService) {
    throw 'Configure the MySQL and MCSManager automatic startup dependency first.'
}
if (Get-Service -Name $name -ErrorAction SilentlyContinue) {
    throw 'Backup agent is already registered.'
}

function Invoke-ServiceControl {
    param([Parameter(ValueFromRemainingArguments)][string[]] $Arguments)
    & sc.exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "SCM returned $LASTEXITCODE." }
}

if ($PSCmdlet.ShouldProcess($name, 'Register delayed automatic Windows service')) {
    $command = '"' + $Agent + '" -config "' + $Config + '" serve'
    Invoke-ServiceControl create $name 'binPath=' $command 'start=' 'delayed-auto' 'depend=' "$MySqlService/$McsmService"
    Invoke-ServiceControl failure $name 'reset=' '86400' 'actions=' 'restart/10000/restart/30000/restart/60000'
}
