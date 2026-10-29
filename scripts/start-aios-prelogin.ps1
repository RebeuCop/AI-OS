$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$logDirectory = Join-Path $env:LOCALAPPDATA 'AIOS\bots\logs'
New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null
$log = Join-Path $logDirectory 'prelogin-startup.log'
$gameModeFlag = Join-Path $env:LOCALAPPDATA 'AIOS\game-mode.flag'

"$(Get-Date -Format o) demarrage AIOS avant connexion demande" | Add-Content -LiteralPath $log -Encoding UTF8

# Le gardien d'alimentation est volontairement independant des services lourds.
# Le lancer avant la garde du mode Jeu garantit que le PC reste joignable depuis
# Telegram/VPS apres un redemarrage, meme si le verrou Jeu est encore present.
$powerGuardian = 'Z:\AIOS\08_CLOUD\VPS_HYBRIDE\windows\run-power-guardian.ps1'
$guardianLauncher = 'Z:\AIOS\08_CLOUD\VPS_HYBRIDE\windows\launch-power-guardian-hidden.vbs'
$hybridConfig = Join-Path $env:LOCALAPPDATA 'AIOS\hybrid-worker\worker.clixml'
if ((Test-Path -LiteralPath $powerGuardian) -and (Test-Path -LiteralPath $hybridConfig)) {
  try {
    if (Test-Path -LiteralPath $guardianLauncher) {
      Start-Process -FilePath (Join-Path $env:WINDIR 'System32\wscript.exe') -ArgumentList "`"$guardianLauncher`"" -WindowStyle Hidden
    }
    else {
      Start-Process -FilePath 'powershell.exe' -ArgumentList "-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$powerGuardian`" -IntervalSeconds 5" -WindowStyle Hidden
    }
    "$(Get-Date -Format o) gardien alimentation VPS verifie avant selection du mode" | Add-Content -LiteralPath $log -Encoding UTF8
  }
  catch {
    "$(Get-Date -Format o) gardien alimentation VPS non lance : $($_.Exception.Message)" | Add-Content -LiteralPath $log -Encoding UTF8
  }
}
if (Test-Path -LiteralPath $gameModeFlag) {
  "$(Get-Date -Format o) démarrage annulé : mode Jeu total actif" | Add-Content -LiteralPath $log -Encoding UTF8
  exit 0
}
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
  $telegramVpsMarker = Join-Path (Join-Path $env:LOCALAPPDATA 'AIOS\bots') 'telegram-vps-active.json'
  if (Test-Path -LiteralPath $telegramVpsMarker) {
    try {
      if ((Get-Content -LiteralPath $telegramVpsMarker -Raw | ConvertFrom-Json).active) {
        $servicePorts = @(8787, 8791, 8792, 8793, 8794)
      }
    }
    catch {}
  }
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
  $resourceStateFile = Join-Path $env:LOCALAPPDATA 'AIOS\resource-governor.json'
  $bootProfile = 'HYBRID'
  if (Test-Path -LiteralPath $resourceStateFile) {
    try {
      $candidateProfile = [string](Get-Content -LiteralPath $resourceStateFile -Raw | ConvertFrom-Json).profile
      if ($candidateProfile -in @('PERFORMANCE','HYBRID','ECO')) { $bootProfile = $candidateProfile }
    } catch {}
  }
  $gpuPowerLimit = if ($bootProfile -eq 'PERFORMANCE') { 330 } elseif ($bootProfile -eq 'ECO') { 220 } else { 285 }
  try {
    & $nvidiaSmi -pl $gpuPowerLimit 2>&1 | Add-Content -LiteralPath $log -Encoding UTF8
    "$(Get-Date -Format o) profil $bootProfile ; plafond GPU AIOS : $gpuPowerLimit W" | Add-Content -LiteralPath $log -Encoding UTF8
  }
  catch {
    "$(Get-Date -Format o) ANOMALY plafond GPU non applique : $($_.Exception.Message)" | Add-Content -LiteralPath $log -Encoding UTF8
  }
  # Remplacer l'instance Ollama demarree trop tot au boot, qui peut rester
  # en repli CPU si le pilote CUDA n'etait pas encore pret.
  $env:OLLAMA_LLM_LIBRARY = 'cuda_v13'
  $env:CUDA_VISIBLE_DEVICES = '0'
  $env:OLLAMA_MAX_LOADED_MODELS = '1'
  $env:OLLAMA_NUM_PARALLEL = '1'
  $env:OLLAMA_KEEP_ALIVE = '2m'
  $portableOllama = 'Z:\AIOS\06_ASSISTANTS\07_TOOLS\runtime\ollama-0.40.7\app\ollama.exe'
  $ollamaExe = if (Test-Path -LiteralPath $portableOllama) { $portableOllama } else { Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe' }
  $ollamaPort = if ($ollamaExe -eq $portableOllama) { 11435 } else { 11434 }
  $env:OLLAMA_HOST = "127.0.0.1:$ollamaPort"
  $env:AIOS_OLLAMA_CHAT = "http://127.0.0.1:$ollamaPort/api/chat"
  $env:AIOS_OLLAMA_BASE = "http://127.0.0.1:$ollamaPort"
  if (Test-Path -LiteralPath $ollamaExe) {
    $ollamaListener = Get-NetTCPConnection -LocalPort $ollamaPort -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($ollamaListener) {
      Stop-Process -Id $ollamaListener.OwningProcess -Force -ErrorAction SilentlyContinue
      Start-Sleep -Seconds 3
    }
    Start-Process -FilePath $ollamaExe -ArgumentList 'serve' -WindowStyle Hidden | Out-Null
    for ($i = 0; $i -lt 30; $i++) {
      Start-Sleep -Seconds 2
      try { Invoke-RestMethod -Uri "http://127.0.0.1:$ollamaPort/api/tags" -TimeoutSec 2 | Out-Null; break } catch {}
    }
    "$(Get-Date -Format o) Ollama relance avec backend CUDA demande sur port $ollamaPort" | Add-Content -LiteralPath $log -Encoding UTF8
  }
  & (Join-Path $root 'scripts\start-aios.ps1') -Headless
  "$(Get-Date -Format o) noyau preconnexion lance ; maintien de la tache active" | Add-Content -LiteralPath $log -Encoding UTF8
  # Conserver la session de traitement ouverte. Sinon Windows peut fermer les
  # processus enfants des bots lorsque l'action planifiee se termine.
  while ($true) {
    Start-Sleep -Seconds 60
    if (Test-Path -LiteralPath $gameModeFlag) {
      "$(Get-Date -Format o) arrêt du noyau préconnexion : mode Jeu total demandé" | Add-Content -LiteralPath $log -Encoding UTF8
      exit 0
    }
    # Le superviseur est un processus enfant indépendant. S'il tombe seul,
    # le noyau préconnexion le recrée sans attendre un redémarrage du PC.
    $watcherRunning = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
      Where-Object { $_.CommandLine -like '*watch-aios.ps1*' }).Count -gt 0
    if (-not $watcherRunning) {
      $watcher = Join-Path $root 'scripts\watch-aios.ps1'
      Start-Process -FilePath 'powershell.exe' -ArgumentList "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$watcher`" -Headless" -WindowStyle Hidden | Out-Null
      "$(Get-Date -Format o) superviseur AIOS recréé automatiquement" | Add-Content -LiteralPath $log -Encoding UTF8
    }
  }
}
catch {
  "$(Get-Date -Format o) ANOMALY $($_.Exception.Message)" | Add-Content -LiteralPath $log -Encoding UTF8
  throw
}
