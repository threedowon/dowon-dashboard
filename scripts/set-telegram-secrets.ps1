param([switch]$FindChat)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path $PSScriptRoot -Parent)
try {
    if ($FindChat) {
        $secureValue = Read-Host 'Bot token from @BotFather (hidden)' -AsSecureString
        $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureValue)
        try {
            $secretValue = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
            $secretValue | & node scripts/connect-telegram.mjs
            if ($LASTEXITCODE -ne 0) { throw 'Telegram setup did not complete. See the message above.' }
        } finally {
            $secretValue = $null
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
            $secureValue.Dispose()
        }
        return
    }
    foreach ($secretName in @('TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID')) {
        $secureValue = Read-Host "$secretName (hidden input)" -AsSecureString
        $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureValue)
        try {
            $secretValue = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
            if ([string]::IsNullOrWhiteSpace($secretValue)) { throw "$secretName is empty." }
            $secretValue | & node node_modules/wrangler/bin/wrangler.js secret put $secretName
            if ($LASTEXITCODE -ne 0) { throw "Could not save $secretName." }
        } finally {
            $secretValue = $null
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
            $secureValue.Dispose()
        }
    }
} finally { Pop-Location }
