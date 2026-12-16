#Requires -Version 5.1
param([string]$ConfigPath = (Join-Path $PSScriptRoot 'pc-monitor.connection.json'), [switch]$Once, [switch]$SampleOnly)
$ErrorActionPreference = 'Stop'
function Read-PcSample {
    $cpu = $null; $total = $null; $available = $null; $disks = @()
    try { $value = Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'" -OperationTimeoutSec 5; if ($null -ne $value.PercentProcessorTime) { $cpu = [Math]::Min(100, [Math]::Max(0, [double]$value.PercentProcessorTime)) } } catch {}
    try { $os = Get-CimInstance Win32_OperatingSystem -OperationTimeoutSec 5; $total = [double]$os.TotalVisibleMemorySize * 1024; $available = [double]$os.FreePhysicalMemory * 1024 } catch {}
    try { $disks = @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' -OperationTimeoutSec 5 | Where-Object { $_.Size -gt 0 } | ForEach-Object { @{name=$_.DeviceID;total=[double]$_.Size;free=[double]$_.FreeSpace} }) } catch {}
    return @{hostname=$env:COMPUTERNAME;cpuPercent=$cpu;memoryTotal=$total;memoryAvailable=$available;disks=$disks;sampledAt=[DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ss.fffZ')}
}
if ($SampleOnly) { Read-PcSample | ConvertTo-Json -Depth 5; exit 0 }
$config = Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json
if ($config.kind -ne 'pc-monitor' -or $config.pcId -notmatch '^[a-f0-9-]{36}$' -or $config.endpoint -ne 'https://api.3dowon.com') { throw 'Invalid PC monitor configuration.' }
$token = $config.token
if ($config.tokenProtected) { $secure = ConvertTo-SecureString $config.tokenProtected; $token = [System.Net.NetworkCredential]::new('', $secure).Password }
if ($token -notmatch '^[A-Za-z0-9_-]{40,100}$') { throw 'Invalid PC monitor key.' }
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$mutex = [Threading.Mutex]::new($false, ('Local\DowonPcMonitor-' + $config.pcId))
$owns = $false
try { $owns = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $owns = $true }
if (!$owns) { $mutex.Dispose(); if ($Once) { throw 'PC monitor is already running.' }; exit 0 }
$session = [guid]::NewGuid().ToString(); $sequence = 0
$directory = Split-Path -Parent $ConfigPath
$log = Join-Path $directory 'monitor.log'
function Write-MonitorLog([string]$message) {
    try { if ((Test-Path -LiteralPath $log) -and (Get-Item -LiteralPath $log).Length -gt 262144) { Move-Item -LiteralPath $log -Destination ($log+'.previous') -Force }; Add-Content -LiteralPath $log -Value ([DateTime]::UtcNow.ToString('o')+' '+$message) -Encoding utf8 } catch {}
}
try {
    Set-Content -LiteralPath (Join-Path $directory 'monitor.pid') -Value $PID -Encoding ascii
    Write-MonitorLog 'Collector started. Sampling every 15 seconds.'
    do {
        $sample = Read-PcSample; $sample.pcId = $config.pcId; $sample.sessionId = $session; $sample.sequence = $sequence; $sequence++
        try {
            $result = Invoke-RestMethod -Method Post -Uri ($config.endpoint+'/native/operations/pc-heartbeat') -ContentType 'application/json; charset=utf-8' -Headers @{Authorization=('Bearer '+$token)} -Body ([Text.Encoding]::UTF8.GetBytes(($sample | ConvertTo-Json -Depth 5 -Compress))) -TimeoutSec 10
            if ($Once) { Write-Output ('Heartbeat accepted: '+$result.accepted) }
            if (!$result.accepted) { Write-MonitorLog 'Sample superseded by a newer sample. Check for duplicate installations.' }
        } catch {
            $http = 0; if ($_.Exception.Response) { $http = [int]$_.Exception.Response.StatusCode }
            Write-MonitorLog ('Heartbeat failed. HTTP '+$http+'. Check network, PC clock and registration.')
            if ($Once) { throw ('Heartbeat failed. HTTP '+$http) }
            if ($http -eq 401) { Write-MonitorLog 'Key revoked. Collector stopped; reinstall with a new connection file.'; break }
        }
        # Never replay queued metrics after an outage: the next attempt samples again.
        if (!$Once) { Start-Sleep -Seconds 15 }
    } while (!$Once)
} finally { $mutex.ReleaseMutex(); $mutex.Dispose() }
