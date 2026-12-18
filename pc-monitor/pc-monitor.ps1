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
function Write-ConnectionStatus([string]$state, [string]$message, [int]$http = 0) {
    try { @{state=$state;message=$message;http=$http;at=[DateTime]::UtcNow.ToString('o')} | ConvertTo-Json -Compress | Set-Content -LiteralPath (Join-Path $directory 'connection-status.json') -Encoding utf8 } catch {}
}
function Write-MonitorLog([string]$message) {
    try { if ((Test-Path -LiteralPath $log) -and (Get-Item -LiteralPath $log).Length -gt 262144) { Move-Item -LiteralPath $log -Destination ($log+'.previous') -Force }; Add-Content -LiteralPath $log -Value ([DateTime]::UtcNow.ToString('o')+' '+$message) -Encoding utf8 } catch {}
}
try {
    Set-Content -LiteralPath (Join-Path $directory 'monitor.pid') -Value $PID -Encoding ascii
    Write-MonitorLog 'Collector started. Sampling every 15 seconds.'
    Write-ConnectionStatus 'starting' '서버 연결을 확인하고 있습니다.'
    do {
        $retrySeconds = 15
        $sample = Read-PcSample; $sample.pcId = $config.pcId; $sample.sessionId = $session; $sample.sequence = $sequence; $sequence++
        try {
            $result = Invoke-RestMethod -Method Post -Uri ($config.endpoint+'/native/operations/pc-heartbeat') -ContentType 'application/json; charset=utf-8' -Headers @{Authorization=('Bearer '+$token)} -Body ([Text.Encoding]::UTF8.GetBytes(($sample | ConvertTo-Json -Depth 5 -Compress))) -TimeoutSec 10
            if ($result.accepted) { Write-ConnectionStatus 'connected' '서버 수신 확인 완료 · PC 상태를 정상적으로 전송하고 있습니다.' 200 }
            else { Write-ConnectionStatus 'error' '다른 수집기의 최신 기록이 있습니다. 같은 PC 설정을 여러 컴퓨터에 설치했는지 확인하세요.' 200 }
            if ($Once) { Write-Output ('Heartbeat accepted: '+$result.accepted) }
            if (!$result.accepted) { Write-MonitorLog 'Sample superseded by a newer sample. Check for duplicate installations.' }
        } catch {
            $http = 0; if ($_.Exception.Response) { $http = [int]$_.Exception.Response.StatusCode }
            $code = ''; try { $code = ($_.ErrorDetails.Message | ConvertFrom-Json).code } catch {}
            $message = switch ($http) {
                401 { '전송 키가 만료되었거나 PC가 삭제되었습니다. 새 EXE를 발급받아 다시 설치하세요.' }
                400 { 'PC 시계 또는 수집 값이 올바르지 않습니다. Windows 시간 동기화를 확인하세요.' }
                503 { if ($code -eq 'OPERATIONS_DAILY_LIMIT') { '서버 DB의 하루 사용 한도를 초과했습니다. 오전 9시(KST) 초기화 또는 요금제 변경 후 자동 재시도합니다.' } else { '서버가 일시적으로 수신할 수 없습니다. 자동으로 재시도합니다.' } }
                0 { '서버에 연결하지 못했습니다. 인터넷·방화벽을 확인하세요. 자동으로 재시도합니다.' }
                default { '서버 수신에 실패했습니다 (HTTP '+$http+'). 자동으로 재시도합니다.' }
            }
            Write-ConnectionStatus 'error' $message $http
            Write-MonitorLog ('Heartbeat failed. HTTP '+$http+'. '+$message)
            if ($http -eq 503 -or $http -eq 429) { $retrySeconds = 60 }
            if ($Once) { throw ('Heartbeat failed. HTTP '+$http) }
            if ($http -eq 401) { Write-MonitorLog 'Key revoked. Collector stopped; reinstall with a new connection file.'; break }
        }
        # Never replay queued metrics after an outage: the next attempt samples again.
        if (!$Once) { Start-Sleep -Seconds $retrySeconds }
    } while (!$Once)
} finally { $mutex.ReleaseMutex(); $mutex.Dispose() }
