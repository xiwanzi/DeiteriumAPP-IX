[CmdletBinding(SupportsShouldProcess)]
param([Parameter(Mandatory=$true)][ValidateSet('storage','watchdog')][string]$Role)
$ErrorActionPreference='Stop'
$taskName="D9Backup-$Role"
if(Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue){throw 'Task already exists'}
if(-not $PSCmdlet.ShouldProcess($taskName,'Register scheduled task')){return}
if($Role -eq 'storage'){
    $action=New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -Argument "-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File `"$PSScriptRoot\backup.ps1`" tick -Config `"$PSScriptRoot\backup.json`""
    $interval=1
    $limit=120
} else {
    $cfg=Get-Content -LiteralPath "$PSScriptRoot\game.json" -Raw -Encoding UTF8 | ConvertFrom-Json
    $action=New-ScheduledTaskAction -Execute $cfg.python -Argument "-B `"$PSScriptRoot\window.py`""
    $interval=1
    $limit=4
}
$first=(Get-Date).AddMinutes(1)
$trigger=New-ScheduledTaskTrigger -Once -At ($first.Date.AddHours($first.Hour).AddMinutes($first.Minute)) -RepetitionInterval (New-TimeSpan -Minutes $interval)
$settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes $limit)
$account=Get-Credential -Message 'Use the dedicated local task account. Do not enter the repository password.'
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -User $account.UserName -Password $account.GetNetworkCredential().Password
