$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$localRoot = Join-Path $env:LOCALAPPDATA 'AIOS\bots'
$secretsPath = Join-Path $localRoot 'telegram-secrets.clixml'
New-Item -ItemType Directory -Force -Path $localRoot | Out-Null
$legacyState = Join-Path $env:LOCALAPPDATA 'AIOS\gateway-state.json'
$centralState = Join-Path $localRoot 'central-state.json'
if ((Test-Path -LiteralPath $legacyState) -and -not (Test-Path -LiteralPath $centralState)) {
  Copy-Item -LiteralPath $legacyState -Destination $centralState
}
Write-Host 'Les trois jetons sont chiffres par Windows pour votre session utilisateur et ne sont pas ecrits dans Z:\AIOS.'
$existingEnglish = $null
if (Test-Path -LiteralPath $secretsPath) {
  try { $existingEnglish = (Import-Clixml -LiteralPath $secretsPath).anglais } catch {}
}
$secrets = [PSCustomObject]@{
  central = Read-Host 'Jeton de IAElyesBot' -AsSecureString
  these = Read-Host 'Jeton de AITheseElyesBot' -AsSecureString
  enseignement = Read-Host 'Jeton de AIEnseignementElyesBot' -AsSecureString
}
if ($existingEnglish) { $secrets | Add-Member -NotePropertyName anglais -NotePropertyValue $existingEnglish }
$secrets | Export-Clixml -LiteralPath $secretsPath -Force
$launcher = Join-Path $root 'scripts\start-aios.ps1'
& (Join-Path $root 'scripts\enable-autostart.ps1')

