#Requires -Version 5.1
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$output=Join-Path $root 'downloads\pc-monitor-setup.exe'
$iconSource=Join-Path $root 'pc-monitor\MonitorIcon.cs'
$generator=Join-Path $env:TEMP ("DowonIcon-"+[guid]::NewGuid()+".exe")
$reporter=[IO.Path]::ChangeExtension($generator,'.service.exe')
$icon=[IO.Path]::ChangeExtension($generator,'.ico')
try {
    & $compiler /nologo /define:BUILD_ICON /reference:System.Drawing.dll "/out:$generator" $iconSource
    if($LASTEXITCODE){throw 'Icon compilation failed.'}
    & $generator $icon
    if($LASTEXITCODE){throw 'Icon generation failed.'}
    & $compiler /nologo /target:exe /platform:anycpu /optimize+ /reference:System.ServiceProcess.dll "/out:$reporter" (Join-Path $root 'pc-monitor\BootReporter.cs')
    if($LASTEXITCODE){throw 'Boot reporter compilation failed.'}
    & $compiler /nologo /resource:"$reporter,BootReporter.exe" /reference:System.ServiceProcess.dll /target:winexe /platform:anycpu /optimize+ /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll /reference:System.Management.dll /reference:System.Security.dll /reference:Microsoft.CSharp.dll "/win32manifest:$(Join-Path $root 'pc-monitor\setup.manifest')" "/win32icon:$icon" "/out:$output" $iconSource (Join-Path $root 'pc-monitor\BootIntegration.cs') (Join-Path $root 'pc-monitor\Setup.cs') (Join-Path $root 'pc-monitor\Monitor.cs')
    if($LASTEXITCODE -ne 0){throw 'PC monitor compilation failed.'}
    $assembly=[Reflection.Assembly]::Load([IO.File]::ReadAllBytes($output))
    $stream=$assembly.GetManifestResourceStream('BootReporter.exe')
    if(!$stream){throw 'Missing embedded boot reporter.'}
    try{
        if((Get-FileHash -InputStream $stream -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $reporter -Algorithm SHA256).Hash){throw 'Embedded boot reporter mismatch.'}
    }finally{$stream.Dispose()}
} finally {
    Remove-Item -LiteralPath $generator,$icon,$reporter -Force -ErrorAction SilentlyContinue
}
Compress-Archive -LiteralPath $output,(Join-Path $root 'pc-monitor\README.md') -DestinationPath (Join-Path $root 'downloads\pc-monitor-windows.zip') -Force
Write-Output ('Built '+$output)
