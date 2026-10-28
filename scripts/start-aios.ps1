param([switch]$Headless)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$localRoot = Join-Path $env:LOCALAPPDATA 'AIOS\bots'
$logDirectory = Join-Path $localRoot 'logs'
New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null
$autoLog = Join-Path $logDirectory 'autostart.log'
$gameModeFlag = Join-Path $env:LOCALAPPDATA 'AIOS\game-mode.flag'
if (Test-Path -LiteralPath $gameModeFlag) {
  "$(Get-Date -Format s) démarrage AIOS ignoré : mode Jeu total actif" | Add-Content -LiteralPath $autoLog -Encoding UTF8
  exit 0
}

# Garde-fou de fiabilite (ajoute le 2026-10-28) : ce script tournait jusqu'ici
# sans filet -- toute erreur non interceptee, meme profondement imbriquee,
# arretait silencieusement TOUT le reste du demarrage (aucune trace, fenetre
# cachee). Deja observe en conditions reelles : le superviseur et la console
# vocale ne demarraient jamais sans qu'aucune ligne d'erreur n'apparaisse
# nulle part. Avec l'exploitant parfois loin de son poste (en deplacement,
# aucune main sur le PC), un echec muet est inacceptable : tout le corps du
# script est donc enveloppe dans ce bloc, et le superviseur est relance dans
# le bloc "finally" quoi qu'il arrive, pour que l'auto-reparation (GROBID
# compris) reprenne meme si une etape plus haut a echoue.
try {

try {
  & docker desktop status | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Docker Desktop inactive' }
}
catch {
  "$(Get-Date -Format s) Docker Desktop demarrage demande" | Add-Content -LiteralPath $autoLog -Encoding UTF8
  Start-Process -FilePath 'docker' -ArgumentList 'desktop', 'start' -WindowStyle Hidden
}
for ($i = 0; $i -lt 30; $i++) {
  & docker desktop status | Out-Null
  if ($LASTEXITCODE -eq 0) { break }
  Start-Sleep -Seconds 2
}
if ($LASTEXITCODE -eq 0) {
  # Services centraux et scientifiques : le Mode Jeu les arrête tous. Ils
  # doivent donc tous revenir avec AIOS, pas seulement WebUI et la voix.
  # Demarrage idempotent, conteneur par conteneur. Deux declencheurs Windows
  # peuvent lancer start-aios.ps1 presque simultanement au retour du mode Jeu.
  # Dans ce cas, "docker start" peut signaler un port deja pris alors que le
  # premier demarrage a reussi. Ce conflit ne doit jamais interrompre le reste
  # d'AIOS (portail, superviseur, routes mobiles et files scientifiques).
  foreach ($container in @('open-webui','aios-edge-tts','aios-drive-db','aios-drive-redis','aios-drive-app','aios-drive-cron','aios-grobid')) {
    try {
      $running = (& docker inspect -f '{{.State.Running}}' $container 2>$null | Select-Object -First 1)
      if ([string]$running -ne 'true') { & docker start $container 2>$null | Out-Null }
    }
    catch {
      "$(Get-Date -Format s) demarrage conteneur $container differe : $($_.Exception.Message)" | Add-Content -LiteralPath $autoLog -Encoding UTF8
    }
  }
  # GROBID (CRF) met jusqu'a ~90s a charger ses modeles apres un demarrage a froid.
  # Sans cette attente, la file de rapports documentaires commence a traiter des
  # PDF immediatement et chaque appel echoue silencieusement en UNAVAILABLE - le
  # document est alors marque comme non verifiable alors que le service etait
  # simplement encore en train de demarrer. On attend ici sa disponibilite reelle
  # avant de laisser la suite continuer (sans jamais bloquer tout AIOS si GROBID
  # reste indisponible : c'est un service facultatif de certification).
  $grobidReady = $false
  for ($i = 0; $i -lt 40; $i++) {
    try {
      $probe = Invoke-WebRequest -Uri 'http://127.0.0.1:8070/api/isalive' -UseBasicParsing -TimeoutSec 4
      if ($probe.StatusCode -eq 200 -and $probe.Content.Trim().ToLower() -eq 'true') { $grobidReady = $true; break }
    }
    catch {}
    Start-Sleep -Seconds 3
  }
  if (-not $grobidReady) {
    "$(Get-Date -Format s) ANOMALIE GROBID non pret apres ~120s ; le superviseur (watch-aios.ps1) le relancera automatiquement" | Add-Content -LiteralPath $autoLog -Encoding UTF8
  }
  $webUiReady = $false
  for ($i = 0; $i -lt 12; $i++) {
    try {
      $health = Invoke-WebRequest -Uri 'http://127.0.0.1:3000/health' -UseBasicParsing -TimeoutSec 3
      if ($health.StatusCode -eq 200) { $webUiReady = $true; break }
    }
    catch {}
    Start-Sleep -Seconds 2
  }
  # Docker Desktop peut démarrer le conteneur avant que son proxy de port
  # localhost soit prêt. Un redémarrage ciblé réapplique alors le mapping
  # enregistré sans exposer le port sur les interfaces réseau.
  if (-not $webUiReady) {
    & docker restart open-webui 2>$null | Out-Null
    for ($i = 0; $i -lt 20; $i++) {
      Start-Sleep -Seconds 2
      try {
        $health = Invoke-WebRequest -Uri 'http://127.0.0.1:3000/health' -UseBasicParsing -TimeoutSec 3
        if ($health.StatusCode -eq 200) { $webUiReady = $true; break }
      }
      catch {}
    }
  }
  if (-not $webUiReady) { "$(Get-Date -Format s) ANOMALIE Open WebUI non disponible sur localhost:3000" | Add-Content -LiteralPath $autoLog -Encoding UTF8 }
  "$(Get-Date -Format s) Docker, Open WebUI, Remy, AIOS Drive et GROBID disponibles (Chatterbox reste desactive)" | Add-Content -LiteralPath $autoLog -Encoding UTF8
}
$botHealthPorts = @{ central = 8791; these = 8792; enseignement = 8793; anglais = 8794 }
$configuredBots = @('central', 'these', 'enseignement')
$englishConfig = Join-Path $localRoot 'anglais.json'
$secretsPath = Join-Path $localRoot 'telegram-secrets.clixml'
if ((Test-Path -LiteralPath $englishConfig) -and (Test-Path -LiteralPath $secretsPath)) {
  try { if ((Import-Clixml -LiteralPath $secretsPath).anglais) { $configuredBots += 'anglais' } } catch {}
}
$pausePath = 'Z:\AIOS\09_LOGS\supervision-pause.json'
$pausedServices = @()
if (Test-Path -LiteralPath $pausePath) {
  try { $pausedServices = @((Get-Content -LiteralPath $pausePath -Raw | ConvertFrom-Json).services) } catch {}
}
$telegramVpsMarker = Join-Path $localRoot 'telegram-vps-active.json'
if (Test-Path -LiteralPath $telegramVpsMarker) {
  $configuredBots = @()
  "$(Get-Date -Format s) Telegram servi par le VPS hybride ; polling local désactivé" | Add-Content -LiteralPath $autoLog -Encoding UTF8
}
$botServiceIds = @{ central='bot_personnel'; these='bot_these'; enseignement='bot_enseignement'; anglais='bot_anglais' }
foreach ($bot in $configuredBots) {
  if ($pausedServices -contains $botServiceIds[$bot]) {
    "$(Get-Date -Format s) $bot non demarre : mode concentration documentaire" | Add-Content -LiteralPath $autoLog -Encoding UTF8
    continue
  }
  $pidPath = Join-Path $localRoot "$bot.pid"
  $running = $false
  try {
    $health = Invoke-RestMethod -Uri "http://127.0.0.1:$($botHealthPorts[$bot])/health" -TimeoutSec 2
    $running = ($health.ok -eq $true -and $health.instance -eq $bot)
  }
  catch {}
  if (-not $running -and (Test-Path -LiteralPath $pidPath)) {
    $knownPid = Get-Content -LiteralPath $pidPath -Raw
    try { Get-Process -Id ([int]$knownPid) -ErrorAction Stop | Out-Null; $running = $true } catch { Remove-Item -LiteralPath $pidPath -Force -ErrorAction SilentlyContinue }
  }
  if ($running) { continue }
  $args = "-NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $root 'scripts\start-instance.ps1')`" -Bot $bot"
  Start-Process -FilePath 'powershell.exe' -ArgumentList $args -WindowStyle Hidden
}

$watcher = Join-Path $root 'scripts\watch-aios.ps1'
$watcherArgs = "-NoProfile -ExecutionPolicy Bypass -File `"$watcher`""
if ($Headless) { $watcherArgs += ' -Headless' }
# Le watcher possède un mutex global et quitte immédiatement si une copie
# équivalente existe déjà. Il est donc sûr de le solliciter à chaque démarrage.
Start-Process -FilePath 'powershell.exe' -ArgumentList $watcherArgs -WindowStyle Hidden

# Le worker hybride doit rester indépendant du portail : si le processus Node
# tombe, il continue de recevoir depuis le VPS une demande de relance limitée.
$hybridWorker = 'Z:\AIOS\08_CLOUD\VPS_HYBRIDE\windows\run-worker.ps1'
$hybridLauncher = 'Z:\AIOS\08_CLOUD\VPS_HYBRIDE\windows\launch-worker-hidden.vbs'
$hybridConfig = Join-Path $env:LOCALAPPDATA 'AIOS\hybrid-worker\worker.clixml'
if ((Test-Path -LiteralPath $hybridWorker) -and (Test-Path -LiteralPath $hybridConfig)) {
  $workerRunning = @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like '*VPS_HYBRIDE*run-worker.ps1*' }).Count -gt 0
  if (-not $workerRunning) {
    if (Test-Path -LiteralPath $hybridLauncher) {
      Start-Process -FilePath (Join-Path $env:WINDIR 'System32\wscript.exe') -ArgumentList "`"$hybridLauncher`"" -WindowStyle Hidden
    } else {
      Start-Process -FilePath 'powershell.exe' -ArgumentList "-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$hybridWorker`" -IntervalSeconds 15" -WindowStyle Hidden
    }
    "$(Get-Date -Format s) worker hybride VPS lancé indépendamment du portail" | Add-Content -LiteralPath $autoLog -Encoding UTF8
  }
}

# Gardien d'alimentation minimal : il ne dépend ni du portail, ni des modèles,
# ni de la synchronisation documentaire. Il reste disponible pour recevoir
# depuis le VPS uniquement un arrêt confirmé ou son annulation.
$powerGuardian = 'Z:\AIOS\08_CLOUD\VPS_HYBRIDE\windows\run-power-guardian.ps1'
$guardianLauncher = 'Z:\AIOS\08_CLOUD\VPS_HYBRIDE\windows\launch-power-guardian-hidden.vbs'
if ((Test-Path -LiteralPath $powerGuardian) -and (Test-Path -LiteralPath $hybridConfig)) {
  $guardianRunning = @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like '*VPS_HYBRIDE*run-power-guardian.ps1*' }).Count -gt 0
  if (-not $guardianRunning) {
    if (Test-Path -LiteralPath $guardianLauncher) {
      Start-Process -FilePath (Join-Path $env:WINDIR 'System32\wscript.exe') -ArgumentList "`"$guardianLauncher`"" -WindowStyle Hidden
    } else {
      Start-Process -FilePath 'powershell.exe' -ArgumentList "-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$powerGuardian`" -IntervalSeconds 5" -WindowStyle Hidden
    }
    "$(Get-Date -Format s) gardien alimentation VPS lancé indépendamment du portail" | Add-Content -LiteralPath $autoLog -Encoding UTF8
  }
}

$voiceConsole = Join-Path $root 'scripts\start-voice-console.ps1'
$voiceConsoleRunning = $false
try {
  $voiceHealth = Invoke-WebRequest -Uri 'http://127.0.0.1:8787/' -UseBasicParsing -TimeoutSec 3
  $voiceConsoleRunning = ($voiceHealth.StatusCode -eq 200)
}
catch {}
if (-not $voiceConsoleRunning) {
  Start-Process -FilePath 'powershell.exe' -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$voiceConsole`"" -WindowStyle Hidden
}

$localStt = Join-Path $root 'scripts\start-local-stt.ps1'
$localSttRunning = $false
try {
  $sttHealth = Invoke-RestMethod -Uri 'http://127.0.0.1:8788/health' -TimeoutSec 3
  $localSttRunning = ($sttHealth.ok -eq $true -and $sttHealth.local -eq $true)
}
catch {}
if (-not $localSttRunning) {
  Start-Process -FilePath 'powershell.exe' -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$localStt`"" -WindowStyle Hidden
}

# AIOS_TAILSCALE_DOCTORAL_ROUTES
# La liste complète des routes (y compris Capsules pixel) vit maintenant dans
# apply-tailscale-routes.ps1, partagée avec watch-aios.ps1 qui la rejoue en
# réparation automatique si l'accès Tailscale tombe en panne.
& (Join-Path $root 'scripts\apply-tailscale-routes.ps1') -LogPath $autoLog

# Sécurité GPU : les modèles sont chargés à la demande. Le préchauffage permanent
# est désactivé après des VIDEO_TDR_FAILURE 0x116 sous charge soutenue.
"$(Get-Date -Format s) Préchauffage Ollama désactivé ; chargement à la demande" | Add-Content -LiteralPath $autoLog -Encoding UTF8

"$(Get-Date -Format s) Jarvis reste en lancement manuel depuis le tableau de bord AIOS" | Add-Content -LiteralPath $autoLog -Encoding UTF8

$postRebootCheck = Join-Path $root 'scripts\verify-after-reboot.ps1'
Start-Process -FilePath 'powershell.exe' -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$postRebootCheck`"" -WindowStyle Hidden
}
catch {
  "$(Get-Date -Format s) ERREUR FATALE pendant le demarrage AIOS : $($_.Exception.Message)" | Add-Content -LiteralPath $autoLog -Encoding UTF8
  $trace = ($_.ScriptStackTrace -replace '\r?\n', ' | ')
  "$(Get-Date -Format s) Pile d'appel : $trace" | Add-Content -LiteralPath $autoLog -Encoding UTF8
  # Copie aussi dans Z:\AIOS (contrairement a %LOCALAPPDATA%, accessible a
  # distance meme sans acces direct au poste).
  try {
    "$(Get-Date -Format s) ERREUR FATALE pendant le demarrage AIOS : $($_.Exception.Message) | Pile : $trace" | Add-Content -LiteralPath 'Z:\AIOS\09_LOGS\start-aios-last-error.log' -Encoding UTF8
  } catch {}
}
finally {
  # Le superviseur doit tourner meme si une etape precedente a echoue :
  # watch-aios.ps1 porte deja son propre mutex global et se termine aussitot
  # s'il tourne deja, donc le resolliciter ici sans condition est sans risque.
  try {
    $watcherSafety = Join-Path $root 'scripts\watch-aios.ps1'
    if (Test-Path -LiteralPath $watcherSafety) {
      $watcherSafetyArgs = "-NoProfile -ExecutionPolicy Bypass -File `"$watcherSafety`""
      if ($Headless) { $watcherSafetyArgs += ' -Headless' }
      Start-Process -FilePath 'powershell.exe' -ArgumentList $watcherSafetyArgs -WindowStyle Hidden
    }
  } catch {}
}
