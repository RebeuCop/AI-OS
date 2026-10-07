param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('central', 'these', 'enseignement', 'anglais')]
  [string]$Bot
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$targetDirectory = Join-Path $env:LOCALAPPDATA 'AIOS\bots'
$configPath = Join-Path $targetDirectory "$Bot.json"
$statePath = Join-Path $targetDirectory "$Bot-state.json"
$templatePath = Join-Path $root "config\aios-gateway.$Bot.json"
New-Item -ItemType Directory -Path $targetDirectory -Force | Out-Null
if (-not (Test-Path -LiteralPath $configPath)) { Copy-Item -LiteralPath $templatePath -Destination $configPath }

$config = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
$config.telegram.enabled = $true
$config.telegram.pairing_enabled = $true
$config.telegram.allowed_user_ids = @()
$config | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $configPath -Encoding UTF8

Write-Host "Demarrage du bot AIOS : $Bot"
Write-Host 'Le jeton Telegram ne sera pas enregistre sur le disque.'
$secureToken = Read-Host 'Collez le jeton BotFather correspondant a ce bot' -AsSecureString
$pairCode = Read-Host 'Choisissez un nouveau code temporaire pour associer votre telephone'
if ([string]::IsNullOrWhiteSpace($pairCode)) { throw 'Le code d appairage ne peut pas etre vide.' }
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
try {
  $env:TELEGRAM_BOT_TOKEN = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  $env:AIOS_TELEGRAM_PAIRING_CODE = $pairCode
  $env:AIOS_GATEWAY_CONFIG = $configPath
  $env:AIOS_GATEWAY_STATE = $statePath
  Write-Host "AIOS $Bot demarre. Dans Telegram, envoyez : /pair suivi de votre code temporaire."
  node (Join-Path $root 'src\gateway.mjs')
}
finally {
  if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
  Remove-Item Env:TELEGRAM_BOT_TOKEN -ErrorAction SilentlyContinue
  Remove-Item Env:AIOS_TELEGRAM_PAIRING_CODE -ErrorAction SilentlyContinue
  Remove-Item Env:AIOS_GATEWAY_STATE -ErrorAction SilentlyContinue
}
