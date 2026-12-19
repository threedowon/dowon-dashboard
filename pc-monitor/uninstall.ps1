#Requires -Version 5.1
param([string]$ConfigPath = (Join-Path $PSScriptRoot 'pc-monitor.connection.json'))
$ErrorActionPreference = 'Stop'
$config = Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json
if ($config.pcId -notmatch '^[a-f0-9-]{36}$') { throw 'Invalid PC ID.' }
$base = [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'DowonPcMonitor'))
$target = [IO.Path]::GetFullPath((Join-Path $base $config.pcId))
if (!(($target+'\').StartsWith($base+'\',[StringComparison]::OrdinalIgnoreCase)) -or $target -eq $base) { throw 'Invalid installation path.' }
$script = Join-Path $target 'pc-monitor.ps1'
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine.Contains($script) } | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }
$shortcut = Join-Path ([Environment]::GetFolderPath('Startup')) ('Dowon PC Monitor '+$config.pcId+'.lnk')
if (Test-Path -LiteralPath $shortcut) { Remove-Item -LiteralPath $shortcut -Force }
if (Test-Path -LiteralPath $target) {
    if ((Get-Item -LiteralPath $target).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Invalid installation directory.' }
    foreach ($name in 'pc-monitor.ps1','pc-monitor.connection.json','monitor.pid','monitor.log','connection-status.json','uninstall.ps1','uninstall.cmd') {
        $path = Join-Path $target $name
        if (Test-Path -LiteralPath $path -PathType Leaf) { Remove-Item -LiteralPath $path -Force }
    }
    if (!(Get-ChildItem -LiteralPath $target -Force)) { [IO.Directory]::Delete($target) }
}
Write-Output 'Collector and login startup entry removed. Dashboard history is retained.'
