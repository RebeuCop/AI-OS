$ErrorActionPreference = 'Stop'
$secretRoot = Join-Path $env:LOCALAPPDATA 'AIOS'
$secretPath = Join-Path $secretRoot 'zotero-web-key.dpapi'
$secureKey = Read-Host 'Collez la cle API Zotero dediee a AIOS' -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
try {
  $plainKey = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  $status = & curl.exe -sS -o NUL -w '%{http_code}' -H "Zotero-API-Key: $plainKey" -H 'Zotero-API-Version: 3' 'https://api.zotero.org/users/20637238/collections/UEYWS73Y'
  if ($status -ne '200') { throw "Cle Zotero invalide ou sans acces a la collection AI OS (HTTP $status)." }
  New-Item -ItemType Directory -Path $secretRoot -Force | Out-Null
  $encrypted = $secureKey | ConvertFrom-SecureString
  [IO.File]::WriteAllText($secretPath, $encrypted, (New-Object Text.UTF8Encoding($false)))
} finally {
  if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
  $plainKey = $null
}
Write-Host 'Cle Zotero validee et chiffree pour votre compte Windows. Synchronisation en cours...'
& (Join-Path $PSScriptRoot 'sync-zotero.ps1')
