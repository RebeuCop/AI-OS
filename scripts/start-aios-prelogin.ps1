$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$logDirectory = Join-Path $env:LOCALAPPDATA 'AIOS\bots\logs'
New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null
$log = Join-Path $logDirectory 'prelogin-startup.log'

"$(Get-Date -Format o) demarrage AIOS avant connexion demande" | Add-Content -LiteralPath $log -Encoding UTF8
try {
  # Le superviseur peut survivre a l'arret de la tache planifiee et conserver
  # son mutex global. Comme cette tache est elevee, elle remplace explicitement
  # l'ancienne instance afin de charger les mises a jour du watcher.
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
    Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*watch-aios.ps1*' } |
    ForEach-Object {
      Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
      "$(Get-Date -Format o) ancien superviseur $($_.ProcessId) remplace" | Add-Content -LiteralPath $log -Encoding UTF8
    }

  # Des consoles Node peuvent survivre à l'arrêt de la tâche planifiée.
  # Remplacer le portail et les bots système qui portent les mises à jour
  # d’administration, sans interrompre les cerveaux École et Anglais.
  $servicePorts = @(8787, 8791, 8792)
  $pausePath = 'Z:\AIOS\09_LOGS\supervision-pause.json'
  if (Test-Path -LiteralPath $pausePath) {
    try {
      $paused = @((Get-Content -LiteralPath $pausePath -Raw | ConvertFrom-Json).services)
      if ($paused -contains 'bot_enseignement') { $servicePorts += 8793 }
      if ($paused -contains 'bot_anglais') { $servicePorts += 8794 }
    }
    catch {}
  }
  foreach ($servicePort in $servicePorts) {
    $listener = Get-NetTCPConnection -LocalPort $servicePort -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($listener) {
      $serviceProcess = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
      if ($serviceProcess -and $serviceProcess.ProcessName -eq 'node') {
        Stop-Process -Id $serviceProcess.Id -Force
        Start-Sleep -Milliseconds 700
        "$(Get-Date -Format o) ancien service $servicePort remplace" | Add-Content -LiteralPath $log -Encoding UTF8
      }
    }
  }
  # La RTX 3090 a subi deux VIDEO_TDR_FAILURE 0x116 sous génération locale.
  # Le plafond est réversible et revient à la valeur du pilote si cette commande
  # est retirée. Ne jamais modifier les délais TDR du registre pour masquer le défaut.
  $nvidiaSmi = Join-Path $env:WINDIR 'System32\nvidia-smi.exe'
  if (-not (Test-Path -LiteralPath $nvidiaSmi)) { $nvidiaSmi = 'nvidia-smi.exe' }
  try {
    & $nvidiaSmi -pl 300 2>&1 | Add-Content -LiteralPath $log -Encoding UTF8
    "$(Get-Date -Format o) plafond GPU AIOS : 300 W" | Add-Content -LiteralPath $log -Encoding UTF8
  }
  catch {
    "$(Get-Date -Format o) ANOMALY plafond GPU non applique : $($_.Exception.Message)" | Add-Content -LiteralPath $log -Encoding UTF8
  }
  & (Join-Path $root 'scripts\start-aios.ps1') -Headless
  "$(Get-Date -Format o) noyau preconnexion lance ; maintien de la tache active" | Add-Content -LiteralPath $log -Encoding UTF8
  # Conserver la session de traitement ouverte. Sinon Windows peut fermer les
  # processus enfants des bots lorsque l'action planifiee se termine.
  while ($true) { Start-Sleep -Seconds 60 }
}
catch {
  "$(Get-Date -Format o) ANOMALY $($_.Exception.Message)" | Add-Content -LiteralPath $log -Encoding UTF8
  throw
}
