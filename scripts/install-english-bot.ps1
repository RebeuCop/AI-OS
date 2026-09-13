$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$localRoot = Join-Path $env:LOCALAPPDATA 'AIOS\bots'
$secretsPath = Join-Path $localRoot 'telegram-secrets.clixml'
$configPath = Join-Path $localRoot 'anglais.json'
$statePath = Join-Path $localRoot 'anglais-state.json'
$templatePath = Join-Path $root 'config\aios-gateway.anglais.json'

New-Item -ItemType Directory -Force -Path $localRoot | Out-Null
if (-not (Test-Path -LiteralPath $secretsPath)) { throw 'Les secrets des bots principaux sont absents. Installez d abord les bots AIOS existants.' }
Copy-Item -LiteralPath $templatePath -Destination $configPath -Force
$config = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
$config.telegram.enabled = $true
$config.telegram.pairing_enabled = $false
$config.fixed_project = 'anglais'
$config | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $configPath -Encoding UTF8

$centralState = Join-Path $localRoot 'central-state.json'
$allowedIds = @()
if (Test-Path -LiteralPath $centralState) {
  try { $allowedIds = @((Get-Content -LiteralPath $centralState -Raw | ConvertFrom-Json).telegram_user_ids) } catch {}
}
if ($allowedIds.Count -eq 0) { throw 'Aucun téléphone déjà associé au bot personnel. Associez d abord IAElyesBot.' }
[ordered]@{telegram_user_ids=$allowedIds;projects=@{};modes=@{};english_profiles=@{}} | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $statePath -Encoding UTF8

Write-Host 'Le jeton sera chiffre par Windows et ne sera pas ecrit dans Z:\AIOS.'
$englishToken = Read-Host 'Jeton de IAENGLISHElyesBot' -AsSecureString
$secrets = Import-Clixml -LiteralPath $secretsPath
if ($secrets.PSObject.Properties.Name -contains 'anglais') { $secrets.anglais = $englishToken }
else { $secrets | Add-Member -NotePropertyName anglais -NotePropertyValue $englishToken }
$secrets | Export-Clixml -LiteralPath $secretsPath -Force

$starter = Join-Path $root 'scripts\start-instance.ps1'
Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',$starter,'-Bot','anglais') -WindowStyle Hidden
$ready = $false
for ($i=0; $i -lt 45; $i++) {
  Start-Sleep -Seconds 2
  try {
    $health = Invoke-RestMethod -Uri 'http://127.0.0.1:8794/health' -TimeoutSec 3
    if ($health.ok -and $health.instance -eq 'anglais') { $ready = $true; break }
  }
  catch {}
}
if (-not $ready) { throw 'Le bot anglais ne repond pas encore sur son controle local. Consultez le journal anglais.log.' }
Write-Host 'IAENGLISHElyesBot est installe, associe au telephone deja autorise et inclus dans le demarrage AIOS.'
