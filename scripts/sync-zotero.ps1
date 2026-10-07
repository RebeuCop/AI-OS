$ErrorActionPreference = 'Stop'
$webSecretPath = Join-Path $env:LOCALAPPDATA 'AIOS\zotero-web-key.dpapi'
$localSecretPath = Join-Path $env:LOCALAPPDATA 'AIOS\zotero-local-key.dpapi'
$secretPath = if (Test-Path -LiteralPath $webSecretPath) { $webSecretPath } else { $localSecretPath }
if (-not (Test-Path -LiteralPath $secretPath)) { throw 'Autorisation absente. Lancez configure-zotero-web.ps1.' }
$encrypted = [IO.File]::ReadAllText($secretPath).Trim().TrimStart([char]0xFEFF)
$secure = ConvertTo-SecureString $encrypted
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $env:AIOS_ZOTERO_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  if ($secretPath -eq $webSecretPath) { $env:AIOS_ZOTERO_BASE_URL = 'https://api.zotero.org' }
  & node.exe (Join-Path $PSScriptRoot 'zotero-sync.mjs')
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
  Remove-Item Env:AIOS_ZOTERO_API_KEY -ErrorAction SilentlyContinue
  Remove-Item Env:AIOS_ZOTERO_BASE_URL -ErrorAction SilentlyContinue
}
