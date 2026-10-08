param([switch]$Headless)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$localRoot = Join-Path $env:LOCALAPPDATA 'AIOS\bots'
$logDirectory = Join-Path $localRoot 'logs'
New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null
$autoLog = Join-Path $logDirectory 'autostart.log'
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
  & docker start open-webui aios-edge-tts 2>$null | Out-Null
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
  "$(Get-Date -Format s) Docker, Open WebUI et moteur vocal Remy disponibles (Chatterbox reste desactive)" | Add-Content -LiteralPath $autoLog -Encoding UTF8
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
$tailscaleExe = 'C:\Program Files\Tailscale\tailscale.exe'
if (Test-Path -LiteralPath $tailscaleExe) {
  try {
    & $tailscaleExe serve --bg --yes --set-path /manuscrit http://127.0.0.1:8787/manuscrit | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /plan-these http://127.0.0.1:8787/plan-these | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /laboratoire-modeles http://127.0.0.1:8787/laboratoire-modeles | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /laboratoire-modeles.js http://127.0.0.1:8787/laboratoire-modeles.js | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /plan-these.css http://127.0.0.1:8787/plan-these.css | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /plan-these.js http://127.0.0.1:8787/plan-these.js | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /atelier-reel http://127.0.0.1:8787/atelier-reel | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /analyse-doctorale http://127.0.0.1:8787/analyse-doctorale | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /analyse-doctorale.css http://127.0.0.1:8787/analyse-doctorale.css | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /analyse-doctorale.js http://127.0.0.1:8787/analyse-doctorale.js | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /test-contournement http://127.0.0.1:8787/test-contournement | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /test-contournement.css http://127.0.0.1:8787/test-contournement.css | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /test-contournement.js http://127.0.0.1:8787/test-contournement.js | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /voice-api/thesis-outline http://127.0.0.1:8787/voice-api/thesis-outline | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /voice-api/thesis-outline/content http://127.0.0.1:8787/voice-api/thesis-outline/content | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /controle http://127.0.0.1:8787/controle | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /aios-design-system.css http://127.0.0.1:8787/aios-design-system.css | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /aios-shell.js http://127.0.0.1:8787/aios-shell.js | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /podcasts http://127.0.0.1:8787/podcasts | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /podcasts.css http://127.0.0.1:8787/podcasts.css | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /podcasts.js http://127.0.0.1:8787/podcasts.js | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /pilotage http://127.0.0.1:8787/pilotage | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /apprentissage http://127.0.0.1:8787/apprentissage | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /liaisons http://127.0.0.1:8787/liaisons | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /affirmations http://127.0.0.1:8787/affirmations | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /validation-scientifique http://127.0.0.1:8787/validation-scientifique | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /validation-scientifique.js http://127.0.0.1:8787/validation-scientifique.js | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /synchronisation http://127.0.0.1:8787/synchronisation | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /synchronisation.js http://127.0.0.1:8787/synchronisation.js | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /voice-api/mobile-sync http://127.0.0.1:8787/voice-api/mobile-sync | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /voice-api/mobile-sync/catalog http://127.0.0.1:8787/voice-api/mobile-sync/catalog | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /coherence-doctorale http://127.0.0.1:8787/coherence-doctorale | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /coherence-doctorale.js http://127.0.0.1:8787/coherence-doctorale.js | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /voice-api/doctoral-coherence http://127.0.0.1:8787/voice-api/doctoral-coherence | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /voice-api/doctoral-long-project http://127.0.0.1:8787/voice-api/doctoral-long-project | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /voice-api/doctoral-long-project/run http://127.0.0.1:8787/voice-api/doctoral-long-project/run | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /voice-api/doctoral-long-project/document http://127.0.0.1:8787/voice-api/doctoral-long-project/document | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /voice-api/doctoral-manuscript-coherence http://127.0.0.1:8787/voice-api/doctoral-manuscript-coherence | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /voice-api/doctoral-manuscript-coherence/run http://127.0.0.1:8787/voice-api/doctoral-manuscript-coherence/run | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /voice-api/doctoral-manuscript-coherence/document http://127.0.0.1:8787/voice-api/doctoral-manuscript-coherence/document | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /voice-api/scientific-review-queue http://127.0.0.1:8787/voice-api/scientific-review-queue | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /voice-api/thesis-links http://127.0.0.1:8787/voice-api/thesis-links | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /voice-api/learning http://127.0.0.1:8787/voice-api/learning | Out-Null
    & $tailscaleExe serve --bg --yes --set-path /voice-api/manuscript http://127.0.0.1:8787/voice-api/manuscript | Out-Null
    "$(Get-Date -Format s) Routes Tailscale Manuscrit, Pilotage, Apprentissage et Liaisons actives (tailnet prive)" | Add-Content -LiteralPath $autoLog -Encoding UTF8
  }
  catch {
    "$(Get-Date -Format s) ANOMALIE routes Tailscale doctorales : $($_.Exception.Message)" | Add-Content -LiteralPath $autoLog -Encoding UTF8
  }
}

# Sécurité GPU : les modèles sont chargés à la demande. Le préchauffage permanent
# est désactivé après des VIDEO_TDR_FAILURE 0x116 sous charge soutenue.
"$(Get-Date -Format s) Préchauffage Ollama désactivé ; chargement à la demande" | Add-Content -LiteralPath $autoLog -Encoding UTF8

"$(Get-Date -Format s) Jarvis reste en lancement manuel depuis le tableau de bord AIOS" | Add-Content -LiteralPath $autoLog -Encoding UTF8

$postRebootCheck = Join-Path $root 'scripts\verify-after-reboot.ps1'
Start-Process -FilePath 'powershell.exe' -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$postRebootCheck`"" -WindowStyle Hidden

