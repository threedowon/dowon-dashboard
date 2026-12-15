$ErrorActionPreference = 'Stop'
$secureValue = Read-Host 'Current bot token from @BotFather (hidden)' -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureValue)
$response = $null
$reader = $null
try {
    $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer).Trim()
    if ($token -notmatch '^\d+:[A-Za-z0-9_-]{20,}$') {
        Write-Host 'FORMAT ERROR: Copy only the complete token, including the digits and colon.'
        exit 1
    }
    $parts = $token.Split(':')
    Write-Host ('Input size: {0} ID digits + colon + {1} secret characters.' -f $parts[0].Length, $parts[1].Length)
    # A separate .NET request isolates the Node helper and never follows redirects.
    $request = [System.Net.HttpWebRequest]::Create('https://api.telegram.org/bot' + $token + '/getMe')
    $request.AllowAutoRedirect = $false
    $request.Timeout = 15000
    $request.Method = 'GET'
    try { $response = $request.GetResponse() }
    catch [System.Net.WebException] {
        $response = $_.Exception.Response
        if ($null -eq $response) {
            Write-Host 'NETWORK ERROR: No HTTP response. No token or URL is shown.'
            exit 1
        }
    }
    $status = [int]$response.StatusCode
    $reader = New-Object System.IO.StreamReader($response.GetResponseStream())
    $body = $reader.ReadToEnd()
    try { $result = $body | ConvertFrom-Json } catch { $result = $null }
    if ($status -eq 200 -and $result.ok -eq $true -and $result.result.is_bot -eq $true) {
        Write-Host 'AUTH OK: Telegram accepted this token. No settings were saved.'
        exit 0
    }
    if ($status -eq 401 -and $result.ok -eq $false -and $result.error_code -eq 401) {
        Write-Host 'AUTH REJECTED: Telegram Bot API returned HTTP 401 and error_code 401.'
    } else {
        Write-Host ('UNEXPECTED RESPONSE: HTTP {0}. No response body is shown.' -f $status)
    }
    exit 1
} catch {
    # Exception strings can contain credential-bearing request URLs.
    Write-Host 'CHECK FAILED: Unable to complete the direct authentication check. No token or URL is shown.'
    exit 1
} finally {
    if ($null -ne $reader) { $reader.Dispose() }
    if ($null -ne $response) { $response.Close() }
    $token = $null
    $parts = $null
    $body = $null
    $request = $null
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    $secureValue.Dispose()
}
