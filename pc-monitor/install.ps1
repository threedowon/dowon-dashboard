#Requires -Version 5.1
param([string]$ConfigPath = (Join-Path $PSScriptRoot 'pc-monitor.connection.json'), [switch]$NoStart, [string]$ReplaceIds = '')
$ErrorActionPreference = 'Stop'
$config = Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json
if ($config.kind -ne 'pc-monitor' -or $config.pcId -notmatch '^[a-f0-9-]{36}$' -or $config.endpoint -ne 'https://api.3dowon.com') { throw 'Download a valid PC connection file from the dashboard.' }
if ($config.tokenProtected) { $token = [Net.NetworkCredential]::new('',(ConvertTo-SecureString $config.tokenProtected)).Password } else { $token = $config.token }
if ($token -notmatch '^[A-Za-z0-9_-]{40,100}$') { throw 'Invalid PC key.' }
$base = Join-Path $env:LOCALAPPDATA 'DowonPcMonitor'
$target = Join-Path $base $config.pcId
[IO.Directory]::CreateDirectory($base) | Out-Null
if ((Get-Item -LiteralPath $base).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Invalid monitor directory.' }
$lock = [IO.File]::Open((Join-Path $base 'install.lock'),'OpenOrCreate','ReadWrite','None')
try {
$others = @()
foreach ($folder in Get-ChildItem -LiteralPath $base -Directory -Force) {
    if ($folder.Name -notmatch '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') { continue }
    if ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Invalid installation directory.' }
    if ($folder.Name -eq $config.pcId) { continue }
    $file = Join-Path $folder.FullName 'pc-monitor.connection.json'
    if (!(Test-Path -LiteralPath $file)) { continue }
    $old = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json
    if ($old.kind -ne 'pc-monitor' -or $old.pcId -ne $folder.Name) { throw 'Unexpected collector configuration.' }
    if ($folder.Name -notin ($ReplaceIds -split ',')) { throw 'Existing collector found. Use the interactive EXE to confirm replacement.' }
    $others += $file
}
if ($others.Count -and !(Test-Path -LiteralPath (Join-Path $target 'pc-monitor.connection.json'))) {
    # Verify the new registration before replacing a working collector.
    try { & (Join-Path $PSScriptRoot 'pc-monitor.ps1') -ConfigPath $ConfigPath -Once }
    catch { exit 12 }
}
New-Item -ItemType Directory -Path $target -Force | Out-Null
# Restrict the installed configuration to this Windows user and SYSTEM.
$acl = [Security.AccessControl.DirectorySecurity]::new(); $acl.SetAccessRuleProtection($true,$false)
foreach ($sid in @([Security.Principal.WindowsIdentity]::GetCurrent().User,[Security.Principal.SecurityIdentifier]::new('S-1-5-18'))) { $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')) }
[IO.Directory]::SetAccessControl($target, $acl)
$installedScript = Join-Path $target 'pc-monitor.ps1'
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine.Contains($installedScript) } | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }
foreach ($file in @('pc-monitor.ps1','uninstall.ps1','uninstall.cmd')) { $source = Join-Path $PSScriptRoot $file; $destination = Join-Path $target $file; if ([IO.Path]::GetFullPath($source) -ne [IO.Path]::GetFullPath($destination)) { Copy-Item -LiteralPath $source -Destination $destination -Force } }
$installed = @{version=1;kind='pc-monitor';pcId=$config.pcId;projectId=$config.projectId;name=$config.name;endpoint=$config.endpoint;intervalSeconds=15;tokenProtected=(ConvertFrom-SecureString (ConvertTo-SecureString $token -AsPlainText -Force))}
$installed | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $target 'pc-monitor.connection.json') -Encoding utf8
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "'+$installedScript+'"'
$startup = [Environment]::GetFolderPath('Startup'); $shortcutPath = Join-Path $startup ('Dowon PC Monitor '+$config.pcId+'.lnk')
$shell = New-Object -ComObject WScript.Shell; $shortcut = $shell.CreateShortcut($shortcutPath); $shortcut.TargetPath=$powershell; $shortcut.Arguments=$arguments; $shortcut.WorkingDirectory=$target; $shortcut.WindowStyle=7; $shortcut.Description='Dowon PC health collector (starts at Windows login)'; $shortcut.Save()
$statusPath = Join-Path $target 'connection-status.json'
if (Test-Path -LiteralPath $statusPath) { Remove-Item -LiteralPath $statusPath -Force }
if (!$NoStart) { Start-Process -FilePath $powershell -ArgumentList $arguments -WindowStyle Hidden }
foreach ($file in $others) {
    & (Join-Path $PSScriptRoot 'uninstall.ps1') -ConfigPath $file
}
} finally { $lock.Dispose() }
Write-Output ('Installed: '+$target)
Write-Output 'Starts automatically at Windows login for this user. Player and Signal Tester can be closed.'
Write-Output 'Keep the downloaded connection file private; remove that downloaded copy after installation.'
Write-Output 'To remove the collector and login startup entry, run uninstall.cmd in the installed folder.'
