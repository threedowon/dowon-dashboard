#Requires -Version 5.1
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$output=Join-Path $root 'downloads\pc-monitor-setup.exe'
$iconSource=Join-Path $root 'pc-monitor\MonitorIcon.cs'
$generator=Join-Path $env:TEMP ("DowonIcon-"+[guid]::NewGuid()+".exe")
$icon=[IO.Path]::ChangeExtension($generator,'.ico')
try {
    & $compiler /nologo /define:BUILD_ICON /reference:System.Drawing.dll "/out:$generator" $iconSource
    if($LASTEXITCODE){throw 'Icon compilation failed.'}
    & $generator $icon
    if($LASTEXITCODE){throw 'Icon generation failed.'}
    & $compiler /nologo /target:winexe /platform:anycpu /optimize+ /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll /reference:System.Management.dll /reference:System.Security.dll /reference:Microsoft.CSharp.dll "/win32manifest:$(Join-Path $root 'pc-monitor\setup.manifest')" "/win32icon:$icon" "/out:$output" $iconSource (Join-Path $root 'pc-monitor\Setup.cs') (Join-Path $root 'pc-monitor\Monitor.cs')
    if($LASTEXITCODE -ne 0){throw 'PC monitor compilation failed.'}
} finally {
    Remove-Item -LiteralPath $generator,$icon -Force -ErrorAction SilentlyContinue
}
Compress-Archive -LiteralPath $output,(Join-Path $root 'pc-monitor\README.md'),(Join-Path $root 'pc-monitor\Install-BootReporter.ps1'),(Join-Path $root 'pc-monitor\BootReporter.cs') -DestinationPath (Join-Path $root 'downloads\pc-monitor-windows.zip') -Force
Write-Output ('Built '+$output)
