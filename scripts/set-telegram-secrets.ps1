$ErrorActionPreference = 'Stop'
Push-Location (Split-Path $PSScriptRoot -Parent)
try {
    foreach ($secretName in @('TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID')) {
        $secureValue = Read-Host "$secretName (입력 내용은 표시되지 않습니다)" -AsSecureString
        $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureValue)
        try {
            $secretValue = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
            if ([string]::IsNullOrWhiteSpace($secretValue)) { throw "$secretName 값이 비어 있습니다." }
            $secretValue | & node node_modules/wrangler/bin/wrangler.js secret put $secretName
            if ($LASTEXITCODE -ne 0) { throw "$secretName 저장 실패" }
        } finally {
            $secretValue = $null
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
            $secureValue.Dispose()
        }
    }
} finally { Pop-Location }
