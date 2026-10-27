# Redemarre la console vocale (gateway AIOS).
#
# Pourquoi ce script existe :
# start-voice-console.ps1 DEMARRE une instance, il n'en arrete aucune. Lance
# alors que le gateway tourne deja, il echoue sur
#   out-file : Le processus ne peut pas acceder au fichier
# parce que l'instance en cours tient voice-console.log ouvert : la ligne de
# lancement redirige par ajout (`node ... *>> voice-console.log`), et deux
# processus ne peuvent pas ajouter au meme fichier.
#
# A quoi ca sert : le processus node ne recharge pas ses modules. Toute route
# ajoutee dans src/ (voice-console.mjs ou un module importe) n'existe pas tant
# que ce redemarrage n'a pas eu lieu -- la page concernee repond alors
# {"error":"introuvable"}, ou un 502 si l'acces passe par un proxy.
#
# Usage :
#   powershell -ExecutionPolicy Bypass -File Z:\AIOS\06_ASSISTANTS\07_TOOLS\aios_gateway\scripts\restart-voice-console.ps1
#
# Note : si watch-aios.ps1 tourne, il sait deja reparer le portail tout seul
# (Stop-AiosNodeListener puis relance). Dans ce cas, arreter le processus
# suffit : le chien de garde le relancera au controle suivant.

param(
  [int]$Port = 8787,
  [int]$TimeoutSeconds = 45
)

$ErrorActionPreference = 'Stop'

$starter = Join-Path $PSScriptRoot 'start-voice-console.ps1'
if (-not (Test-Path -LiteralPath $starter)) {
  throw "Script de demarrage introuvable : $starter"
}

# Meme precaution que Stop-AiosNodeListener dans watch-aios.ps1 : on n'arrete
# le processus que s'il s'agit bien de node, jamais un autre occupant du port.
$listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($listener) {
  $process = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
  if ($process -and $process.ProcessName -eq 'node') {
    Write-Host "Arret de l'instance en cours (node, PID $($process.Id))."
    Stop-Process -Id $process.Id -Force
    Start-Sleep -Milliseconds 900
  }
  elseif ($process) {
    throw "Le port $Port est occupe par $($process.ProcessName) (PID $($process.Id)), qui n'est pas node. Rien n'a ete arrete."
  }
}
else {
  Write-Host "Aucune instance en ecoute sur le port $Port."
}

Write-Host 'Demarrage de la console vocale.'
Start-Process -FilePath 'powershell.exe' -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$starter`"" -WindowStyle Hidden | Out-Null

# Attente active : on ne rend la main qu'une fois le gateway reellement en
# ligne, pour ne pas laisser croire a un redemarrage reussi qui a echoue.
$deadline = (Get-Date).AddSeconds($TimeoutSeconds)
$online = $false
do {
  Start-Sleep -Seconds 2
  try {
    $response = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/api/version" -TimeoutSec 3 -UseBasicParsing
    $online = ($response.StatusCode -eq 200)
  }
  catch {
    $online = $false
  }
} until ($online -or ((Get-Date) -gt $deadline))

if ($online) {
  Write-Host ''
  Write-Host "Gateway en ligne : http://127.0.0.1:$Port"
  Write-Host 'Routes rechargees. Verification rapide des deux dernieres ajoutees :'
  foreach ($path in @('/test-contournement', '/atelier-preuves')) {
    try {
      $check = Invoke-WebRequest -Uri "http://127.0.0.1:$Port$path" -TimeoutSec 5 -UseBasicParsing
      Write-Host ("  {0} -> {1}" -f $path, $check.StatusCode)
    }
    catch {
      Write-Host ("  {0} -> echec ({1})" -f $path, $_.Exception.Message)
    }
  }

  # Recharge aussi le superviseur lorsqu'une mise à jour de résilience a été
  # installée. En session non élevée, l'ancien superviseur reste intact et son
  # mutex empêche simplement le doublon. En administrateur, la nouvelle
  # version prend effet immédiatement sans attendre un redémarrage du PC.
  $watcher = Join-Path $PSScriptRoot 'watch-aios.ps1'
  if (Test-Path -LiteralPath $watcher) {
    foreach ($watcherProcess in @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like '*watch-aios.ps1*' })) {
      try { Stop-Process -Id $watcherProcess.ProcessId -Force -ErrorAction Stop; Start-Sleep -Milliseconds 500 }
      catch { Write-Host 'Superviseur existant conservé (droits administrateur requis pour le remplacer).' }
    }
    Start-Process -FilePath 'powershell.exe' -ArgumentList "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$watcher`" -Headless" -WindowStyle Hidden | Out-Null
    Write-Host 'Superviseur AIOS sollicité avec la nouvelle politique de récupération.'
  }
}
else {
  Write-Warning "Le gateway n'a pas repondu sur le port $Port apres $TimeoutSeconds secondes."
  Write-Warning "Consultez le journal : $env:LOCALAPPDATA\AIOS\bots\logs\voice-console.log"
}
