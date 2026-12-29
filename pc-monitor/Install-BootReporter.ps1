#Requires -RunAsAdministrator
#Requires -Version 5.1
param([switch]$Remove)
$ErrorActionPreference='Stop'
if(Test-Path -LiteralPath 'HKLM:\SOFTWARE\3Dowon\PlayerBoot'){throw 'Manage the integrated boot service from PC Monitor.'}
$name='DowonPlayerBoot'
$dir=Join-Path $env:ProgramFiles '3Dowon Player Boot'
$exe=Join-Path $dir 'BootReporter.exe'
$cfg=Join-Path $dir 'boot.dat'
$service=Get-Service -Name $name -ErrorAction SilentlyContinue
if($Remove){
    if($service){
        Stop-Service -Name $name
        & sc.exe delete $name
        if($LASTEXITCODE){throw 'Service removal failed'}
    }
    foreach($item in @($exe,$cfg)){if(Test-Path -LiteralPath $item){Remove-Item -LiteralPath $item}}
    return
}
Add-Type -AssemblyName System.Security
$connection=Join-Path $env:LOCALAPPDATA 'DowonPcMonitor\connection.dat'
$bytes=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($connection),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
$pc=[Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json
if(!$pc.token -or !$pc.pcId){throw 'Pair PC Monitor first'}
function Get-PlayerBootDigest([string]$Value){
    $sha=[Security.Cryptography.SHA256]::Create()
    try{return [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Value))).Replace('-','').ToLowerInvariant()}
    finally{$sha.Dispose()}
}
$key=Get-PlayerBootDigest ('player-boot-v1:'+(Get-PlayerBootDigest $pc.token))
if($service){Stop-Service -Name $name}
New-Item -ItemType Directory -Path $dir -Force | Out-Null
if((Get-Item -LiteralPath $dir).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected directory link'}
& icacls.exe $dir /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-19:(OI)(CI)RX' | Out-Null
if($LASTEXITCODE){throw 'Unable to secure service folder'}
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /define:LEGACY_BOOT_FILE /target:exe /reference:System.ServiceProcess.dll "/out:$exe" (Join-Path $PSScriptRoot 'BootReporter.cs')
if($LASTEXITCODE){throw 'Boot reporter build failed'}
[IO.File]::WriteAllLines($cfg,[string[]]@(([guid]$pc.pcId).ToString(),$key))
if(!$service){
    $quoted='"'+$exe+'"'
    if($PSVersionTable.PSVersion.Major -lt 7 -or $PSNativeCommandArgumentPassing -ne 'Standard' -and $PSNativeCommandArgumentPassing -ne 'Windows'){$quoted=$quoted.Replace('"','\"')}
    & sc.exe create $name binPath= $quoted start= auto obj= 'NT AUTHORITY\LocalService'
    if($LASTEXITCODE){throw 'Service installation failed'}
}
Start-Service -Name $name
