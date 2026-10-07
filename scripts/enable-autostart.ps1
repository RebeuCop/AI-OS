$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$localRoot = Join-Path $env:LOCALAPPDATA 'AIOS\bots'
$secretsPath = Join-Path $localRoot 'telegram-secrets.clixml'
if (-not (Test-Path -LiteralPath $secretsPath)) { throw 'Secrets absents. Lancez install-autostart.ps1 une fois.' }
$launcher = Join-Path $root 'scripts\start-aios.ps1'
$installed = $false
try {
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$launcher`""
  $trigger = New-ScheduledTaskTrigger -AtLogOn
  $principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName 'AIOS Telegram Gateway' -Action $action -Trigger $trigger -Principal $principal -Description 'Demarre Ollama si necessaire puis les bots AIOS Telegram.' -Force -ErrorAction Stop | Out-Null
  $installed = $true
  Write-Host 'Demarrage automatique active avec le Planificateur de taches.'
}
catch {
  $startupFolder = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
  $startupFile = Join-Path $startupFolder 'AIOS-Gateway.cmd'
  $command = "@echo off`r`npowershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$launcher`"`r`n"
  Set-Content -LiteralPath $startupFile -Value $command -Encoding ASCII
  Write-Host 'Planificateur indisponible : demarrage automatique active via le dossier Demarrage de Windows.'
}
Write-Host 'Test immediat en cours.'
& $launcher
