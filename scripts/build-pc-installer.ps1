#Requires -Version 5.1
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$output=Join-Path $root 'downloads\pc-monitor-setup.exe'
& $compiler /nologo /target:winexe /platform:anycpu /optimize+ /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll /reference:System.Management.dll /reference:System.Security.dll /reference:Microsoft.CSharp.dll "/win32manifest:$(Join-Path $root 'pc-monitor\setup.manifest')" "/out:$output" (Join-Path $root 'pc-monitor\Setup.cs') (Join-Path $root 'pc-monitor\Monitor.cs')
if($LASTEXITCODE -ne 0){throw 'PC monitor compilation failed.'}
Compress-Archive -LiteralPath $output,(Join-Path $root 'pc-monitor\README.md') -DestinationPath (Join-Path $root 'downloads\pc-monitor-windows.zip') -Force
Write-Output ('Built '+$output)
