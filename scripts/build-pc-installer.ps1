#Requires -Version 5.1
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$files=@('install.ps1','install.cmd','pc-monitor.ps1','uninstall.ps1','uninstall.cmd','README.md') | ForEach-Object { Join-Path (Join-Path $root 'pc-monitor') $_ }
$zip=Join-Path $root 'downloads\pc-monitor-windows.zip'
Compress-Archive -LiteralPath $files -DestinationPath $zip -Force
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$output=Join-Path $root 'downloads\pc-monitor-setup.exe'
& $compiler /nologo /target:winexe /platform:anycpu /optimize+ /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll "/win32manifest:$(Join-Path $root 'pc-monitor\setup.manifest')" "/resource:$zip,payload.zip" "/out:$output" (Join-Path $root 'pc-monitor\Setup.cs')
if($LASTEXITCODE -ne 0){throw 'PC installer compilation failed.'}
Write-Output ('Built '+$output)
