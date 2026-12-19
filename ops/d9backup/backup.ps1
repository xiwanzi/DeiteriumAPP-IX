[CmdletBinding()]
param([Parameter(Mandatory=$true)][ValidateSet('init','connect','policy','status','tick','run','restore','verify','maintenance','accept','save-password')][string]$Action,
      [string]$Value, [string]$Config)
if (-not $Config) { $Config = Join-Path $PSScriptRoot 'backup.json' }
$ErrorActionPreference='Stop'
$OutputEncoding=[Text.UTF8Encoding]::new($false)
$cfg=Get-Content -LiteralPath $Config -Encoding UTF8 -Raw | ConvertFrom-Json
$root=(Resolve-Path -LiteralPath $cfg.root).Path
if ((Get-Item -LiteralPath $root).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected storage link'}
$acl=Get-Acl -LiteralPath $root
foreach($entry in $acl.Access){
    $sid=$entry.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value
    if($entry.AccessControlType -eq 'Allow' -and $sid -in @('S-1-1-0','S-1-5-11','S-1-5-32-545')){
        throw 'Refusing a shared repository. Review ACLs for Everyone, Users and Authenticated Users.'
    }
}
$protected=Join-Path $root 'kopia.dpapi'
if($Action -eq 'save-password'){
    if(Test-Path -LiteralPath $protected){throw 'Credential already exists. Never replace it without a tested offline copy.'}
    $first=Read-Host 'Enter the agreed Kopia recovery password' -AsSecureString
    $second=Read-Host 'Repeat the password' -AsSecureString
    if($first.Length -eq 0 -or [Net.NetworkCredential]::new('a',$first).Password -cne [Net.NetworkCredential]::new('b',$second).Password){throw 'Mismatch'}
    $first | ConvertFrom-SecureString | Set-Content -Encoding ascii -LiteralPath $protected
    return
}
$wrapped=Get-Content -LiteralPath $protected | ConvertTo-SecureString
$parameters=@('-B',"$PSScriptRoot\runner.py",'--config',$Config,$Action)
if($Value){$parameters+=$Value}
[Net.NetworkCredential]::new('vault',$wrapped).Password | & $cfg.python @parameters
if($LASTEXITCODE){throw "Backup command failed (exit $LASTEXITCODE)"}
