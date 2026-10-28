# Redemarrage COMPLET d'AIOS.
#
# Pourquoi ce script existe : "Redemarrer le gateway" (restart-voice-console.ps1)
# arrete seulement le processus node qui ecoute sur le port 8787. Il suppose
# qu'arreter ce seul processus suffit a remettre tout AIOS a zero. Dans les
# faits, deux etats peuvent survivre a ce redemarrage cible et bloquer
# durablement la file de traitement documentaire meme apres :
#
#   1. Un processus Python orphelin (document-report-worker.py et consorts),
#      lance par le gateway via spawn() sans lien de parente fort sous
#      Windows : tuer le node parent ne le tue pas. S'il reste bloque, il
#      peut continuer d'occuper un verrou/role que le nouveau gateway attend.
#   2. Le bail de ressource (resource-governor.json, dans %LOCALAPPDATA%\AIOS)
#      qui memorise quel travail "possede" le GPU. Ce fichier se nettoie tout
#      seul des qu'un PID mort est detecte (comparaison au PID du processus
#      courant) -- ce qui suppose que le nouveau gateway process a bien lu le
#      fichier avec un PID different. En cas de doute (le fichier semble
#      incoherent depuis plus de 20 minutes), ce script force un reset de la
#      portion "active"/"queue" plutot que de laisser l'utilisateur deviner.
#
# Revu le 2026-10-28 apres un premier essai en conditions reelles : start-aios.ps1
# peut echouer en silence (fenetre cachee, aucune trace nulle part tant que
# ce fichier n'etait pas lu directement sur le poste). Deux changements :
#   - le journal de ce script est desormais aussi copie dans Z:\AIOS\09_LOGS,
#     donc lisible a distance (Tailscale/Nextcloud) sans avoir la main sur le
#     poste physique ;
#   - la sortie de start-aios.ps1 est capturee dans un fichier au lieu de
#     disparaitre dans une fenetre cachee, et ses dernieres lignes sont
#     ajoutees au journal si le gateway ne revient pas a temps ;
#   - le delai d'attente par defaut est porte a 240 s : un demarrage a froid
#     de Docker Desktop (jusqu'a 60 s) suivi du rechargement des modeles
#     GROBID (jusqu'a 90 s) peut legitimement depasser 90 s.
#
# Ce script ne doit jamais etre lance automatiquement par le superviseur
# (watch-aios.ps1) : c'est une action destructive a l'echelle du poste,
# reservee a un clic humain explicite depuis le Centre de controle.

param(
  [int]$TimeoutSeconds = 240
)

$ErrorActionPreference = 'Continue'
$logDirectory = Join-Path $env:LOCALAPPDATA 'AIOS\bots\logs'
New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null
$log = Join-Path $logDirectory 'full-restart.log'
$remoteLog = 'Z:\AIOS\09_LOGS\full-restart-last-run.log'
try { New-Item -ItemType Directory -Force -Path (Split-Path -Parent $remoteLog) | Out-Null } catch {}
try { Set-Content -LiteralPath $remoteLog -Value "=== Redemarrage complet demarre $(Get-Date -Format s) ===" -Encoding UTF8 } catch {}

function Trace($message) {
  $line = "$(Get-Date -Format s) $message"
  $line | Add-Content -LiteralPath $log -Encoding UTF8
  try { $line | Add-Content -LiteralPath $remoteLog -Encoding UTF8 } catch {}
  Write-Host $message
}

Trace 'Redemarrage complet AIOS demande depuis le Centre de controle.'

# Un redemarrage complet demande explicitement par l'utilisateur doit pouvoir
# sortir d'un marqueur Jeu devenu orphelin. Sans ce nettoyage, start-aios.ps1
# quitte avec le code 0 sans rien lancer et le portail reste en 502.
$staleGameFlag = Join-Path $env:LOCALAPPDATA 'AIOS\game-mode.flag'
if (Test-Path -LiteralPath $staleGameFlag) {
  Remove-Item -LiteralPath $staleGameFlag -Force -ErrorAction SilentlyContinue
  Trace 'Marqueur mode Jeu retire pour permettre le redemarrage complet demande.'
}

# Une garde podcast expiree ne doit pas neutraliser la reparation du portail
# et de Tailscale apres le redemarrage.
$pauseFile = 'Z:\AIOS\09_LOGS\supervision-pause.json'
if (Test-Path -LiteralPath $pauseFile) {
  try {
    $pause = Get-Content -LiteralPath $pauseFile -Raw | ConvertFrom-Json
    $expired = $false
    if ($pause.podcast_guard_expires_at) {
      try { $expired = ([datetime]::Parse([string]$pause.podcast_guard_expires_at).ToUniversalTime() -le (Get-Date).ToUniversalTime()) }
      catch { $expired = $true }
    }
    if ($expired) {
      $remaining = @($pause.services | Where-Object { $_ -notin @('portal','tailscale') })
      $pause.services = $remaining
      foreach ($name in @('podcast_guard_token','podcast_guard_episode_id','podcast_guard_expires_at')) { $pause.PSObject.Properties.Remove($name) }
      if ($remaining.Count -eq 0) { Remove-Item -LiteralPath $pauseFile -Force }
      else {
        $temporaryPause = "$pauseFile.$PID.tmp"
        $pause | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $temporaryPause -Encoding UTF8
        Move-Item -LiteralPath $temporaryPause -Destination $pauseFile -Force
      }
      Trace 'Ancienne garde podcast expiree nettoyee.'
    }
  } catch { Trace "Nettoyage de la garde podcast ignore : $($_.Exception.Message)" }
}

# 1. Arret de tous les processus Node d'AIOS (gateway + bots), identifies par
#    leur ligne de commande plutot que par le seul port 8787 : un bot
#    Telegram (these/enseignement/anglais) ou une instance mal reconnue ne
#    doit pas survivre non plus.
$nodeTargets = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like '*aios_gateway*' })
if (-not $nodeTargets.Count) { Trace 'Aucun processus node AIOS trouve (deja arrete).' }
foreach ($process in $nodeTargets) {
  try { Stop-Process -Id $process.ProcessId -Force -ErrorAction Stop; Trace "Node arrete (PID $($process.ProcessId))." }
  catch { Trace "Echec arret node PID $($process.ProcessId) : $($_.Exception.Message)" }
}

# 2. Arret des travailleurs Python orphelins (analyse documentaire, RAG,
#    rattrapage GROBID, enrichissement) : c'est la cause la plus probable
#    d'un blocage qui survit a un simple redemarrage du gateway.
$pythonTargets = @(Get-CimInstance Win32_Process -Filter "Name='python.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like '*aios_gateway*scripts*' })
if (-not $pythonTargets.Count) { Trace 'Aucun travailleur Python de aios_gateway trouve.' }
foreach ($process in $pythonTargets) {
  try { Stop-Process -Id $process.ProcessId -Force -ErrorAction Stop; Trace "Travailleur Python arrete (PID $($process.ProcessId)) : $($process.CommandLine)" }
  catch { Trace "Echec arret python PID $($process.ProcessId) : $($_.Exception.Message)" }
}

# 2bis. Arret d'Ollama. C'est un processus natif Windows (pas un conteneur
#       Docker, pas filtre par la recherche python.exe ci-dessus) : un modele
#       reste charge en VRAM ou un moteur bloque peut survivre a tout le reste
#       de ce redemarrage sans cette etape. Relance a l'etape 5bis, avec les
#       memes variables d'environnement que la reparation automatique du
#       superviseur (watch-aios.ps1) pour rester coherent.
$ollamaTargets = @(Get-CimInstance Win32_Process -Filter "Name='ollama.exe'" -ErrorAction SilentlyContinue)
if (-not $ollamaTargets.Count) { Trace 'Aucun processus Ollama trouve (deja arrete).' }
foreach ($process in $ollamaTargets) {
  try { Stop-Process -Id $process.ProcessId -Force -ErrorAction Stop; Trace "Ollama arrete (PID $($process.ProcessId))." }
  catch { Trace "Echec arret Ollama PID $($process.ProcessId) : $($_.Exception.Message)" }
}

# 3. Arret du superviseur existant : il sera relance plus bas (par start-aios.ps1
#    et, en secours, par son propre bloc finally) avec un etat propre plutot
#    que de continuer a surveiller des processus qui viennent de disparaitre.
foreach ($watcherProcess in @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like '*watch-aios.ps1*' })) {
  try { Stop-Process -Id $watcherProcess.ProcessId -Force -ErrorAction Stop; Trace "Superviseur arrete (PID $($watcherProcess.ProcessId))." }
  catch { Trace "Superviseur non arrete (droits insuffisants ?) : $($_.Exception.Message)" }
}

Start-Sleep -Seconds 2

# 4. Reinitialisation defensive du bail de ressource. Le mecanisme normal se
#    nettoie tout seul (comparaison de PID), mais un redemarrage COMPLET doit
#    garantir un etat propre meme si ce fichier semble incoherent.
$governorFile = Join-Path $env:LOCALAPPDATA 'AIOS\resource-governor.json'
if (Test-Path -LiteralPath $governorFile) {
  try {
    $state = Get-Content -LiteralPath $governorFile -Raw | ConvertFrom-Json
    if ($state.scheduler) {
      $state.scheduler.active = $null
      $state.scheduler.queue = @()
      $temporary = "$governorFile.$PID.tmp"
      $state | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath $temporary -Encoding UTF8
      Move-Item -LiteralPath $temporary -Destination $governorFile -Force
      Trace 'Bail de ressource (resource-governor.json) reinitialise.'
    }
  }
  catch { Trace "Reinitialisation du bail de ressource ignoree (fichier illisible) : $($_.Exception.Message)" }
}

# 5. GROBID : redemarrage du conteneur, cause connue d'indisponibilite
#    silencieuse apres une periode d'inactivite. La reussite reelle de la
#    commande est verifiee (LASTEXITCODE) au lieu d'etre supposee.
try {
  & docker restart aios-grobid 2>$null | Out-Null
  if ($LASTEXITCODE -eq 0) { Trace 'Conteneur GROBID redemarre.' }
  else { Trace "Redemarrage GROBID : code de sortie $LASTEXITCODE (verifier Docker Desktop)." }
}
catch { Trace "GROBID non redemarre : $($_.Exception.Message)" }

# 5bis. Relance immediate d'Ollama, d'Open WebUI et de la synthese vocale
#       locale (TTS hors-ligne). start-aios.ps1 (etape 6) les verifie aussi,
#       mais seulement par sondage de sante avec redemarrage conditionnel :
#       un redemarrage COMPLET doit les relancer tout de suite, sans attendre
#       qu'un sondage echoue. Memes commandes que Repair-Service dans
#       watch-aios.ps1, pour rester coherent avec la reparation automatique.
try {
  $ollamaExe = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'
  if (Test-Path -LiteralPath $ollamaExe) {
    $env:OLLAMA_LLM_LIBRARY = 'cuda_v13'
    $env:CUDA_VISIBLE_DEVICES = '0'
    $env:OLLAMA_MAX_LOADED_MODELS = '1'
    $env:OLLAMA_NUM_PARALLEL = '1'
    $env:OLLAMA_KEEP_ALIVE = '2m'
    Start-Process -FilePath $ollamaExe -ArgumentList 'serve' -WindowStyle Hidden | Out-Null
    Trace 'Ollama relance (serve).'
  }
  else { Trace "Ollama non relance : executable introuvable ($ollamaExe)." }
}
catch { Trace "Echec de la relance d'Ollama : $($_.Exception.Message)" }

try {
  & docker restart open-webui 2>$null | Out-Null
  if ($LASTEXITCODE -eq 0) { Trace 'Conteneur Open WebUI redemarre.' }
  else { Trace "Redemarrage Open WebUI : code de sortie $LASTEXITCODE (verifier Docker Desktop)." }
}
catch { Trace "Open WebUI non redemarre : $($_.Exception.Message)" }

try {
  & docker restart aios-edge-tts 2>$null | Out-Null
  if ($LASTEXITCODE -eq 0) { Trace 'Conteneur de synthese vocale locale (aios-edge-tts) redemarre.' }
  else { Trace "Redemarrage synthese vocale : code de sortie $LASTEXITCODE (verifier Docker Desktop)." }
}
catch { Trace "Synthese vocale non redemarree : $($_.Exception.Message)" }

# 5ter. AIOS Drive prive (app, base, cache, tache planifiee) : signale comme
#       "degrade" sans mecanisme de reparation automatique cote superviseur
#       (watch-aios.ps1 n'a pas d'entree Repair-Service pour aios-drive, voir
#       system-control-center.mjs id='aios-drive') -- un redemarrage complet
#       doit donc le relancer explicitement, pas seulement esperer que
#       start-aios.ps1 le fasse en silence.
#
#       Revu le 2026-10-28 : un premier essai a redemarre les quatre conteneurs
#       presque simultanement avec seulement 3 s d'attente, et l'app restait
#       en DEGRADED (jointe mais en erreur 5xx -- cf. system-control-center.mjs,
#       checkService) apres coup : la base et le cache n'avaient probablement
#       pas fini d'accepter des connexions quand l'app a demarre et tente sa
#       premiere connexion. Sequence desormais en deux temps : base + cache
#       d'abord, avec une attente active sur leur etat de sante Docker (pas un
#       delai fixe suppose suffisant), puis app + tache planifiee, puis une
#       attente active sur le point de sante HTTPS reel (le meme que celui
#       affiche dans le Centre de controle) avant de continuer.
function Wait-ContainerHealthy([string]$ContainerName, [int]$TimeoutSeconds = 30) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  do {
    try {
      $state = & docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' $ContainerName 2>$null
      if ($LASTEXITCODE -eq 0) {
        $state = $state.Trim()
        if ($state -eq 'healthy' -or $state -eq 'running') { return $true }
      }
    }
    catch {}
    Start-Sleep -Seconds 2
  } until ((Get-Date) -gt $deadline)
  return $false
}

foreach ($container in @('aios-drive-db', 'aios-drive-redis')) {
  try {
    & docker restart $container 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { Trace "Conteneur AIOS Drive $container redemarre." }
    else { Trace "Redemarrage $container : code de sortie $LASTEXITCODE (verifier Docker Desktop)." }
  }
  catch { Trace "$container non redemarre : $($_.Exception.Message)" }
}
foreach ($container in @('aios-drive-db', 'aios-drive-redis')) {
  if (Wait-ContainerHealthy $container 30) { Trace "$container pret." }
  else { Trace "$container : pas confirme sain apres 30 s, on continue quand meme (l'app relancee ci-dessous reessaiera sa connexion)." }
}

foreach ($container in @('aios-drive-app', 'aios-drive-cron')) {
  try {
    & docker restart $container 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { Trace "Conteneur AIOS Drive $container redemarre." }
    else { Trace "Redemarrage $container : code de sortie $LASTEXITCODE (verifier Docker Desktop)." }
  }
  catch { Trace "$container non redemarre : $($_.Exception.Message)" }
}

# Attente active sur le meme point de sante HTTPS que celui affiche dans le
# Centre de controle (system-control-center.mjs, id='aios-drive'), pour
# savoir reellement si le redemarrage a resolu le DEGRADED plutot que de le
# supposer.
$driveHealthy = $false
$driveDeadline = (Get-Date).AddSeconds(30)
do {
  Start-Sleep -Seconds 3
  try {
    # Pas de -SkipCertificateCheck : ce parametre n'existe pas dans Windows
    # PowerShell 5.1 (powershell.exe, utilise ici) et n'est de toute facon pas
    # necessaire -- Tailscale emet un certificat HTTPS public valide pour ce
    # nom (tailscale cert), identique a ce que system-control-center.mjs
    # verifie deja sans desactiver la validation.
    $driveResponse = Invoke-WebRequest -Uri 'https://rebeucop-pc.taila12652.ts.net:8443/' -TimeoutSec 4 -UseBasicParsing
    if ($driveResponse.StatusCode -lt 500) { $driveHealthy = $true }
  }
  catch {}
} until ($driveHealthy -or ((Get-Date) -gt $driveDeadline))
if ($driveHealthy) { Trace 'AIOS Drive prive confirme joignable (plus en erreur 5xx).' }
else { Trace 'ANOMALIE : AIOS Drive prive reste en erreur ou injoignable apres 30 s -- verifier les journaux du conteneur aios-drive-app (docker logs aios-drive-app).' }

# 6. Relance complete : start-aios.ps1 remet en route Docker, les quatre
#    cerveaux, le gateway, le superviseur, les routes Tailscale, etc. Sa
#    sortie est capturee (au lieu de disparaitre dans une fenetre cachee)
#    pour pouvoir diagnostiquer un echec sans avoir la main sur le poste.
$root = Split-Path -Parent $PSScriptRoot
$starter = Join-Path $root 'scripts\start-aios.ps1'
$starterOut = Join-Path $logDirectory 'start-aios-captured.log'
$starterErr = Join-Path $logDirectory 'start-aios-captured.err.log'
Remove-Item -LiteralPath $starterOut, $starterErr -Force -ErrorAction SilentlyContinue
Trace 'Lancement de start-aios.ps1 (sortie capturee).'
Start-Process -FilePath 'powershell.exe' `
  -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$starter`"" `
  -WindowStyle Hidden -RedirectStandardOutput $starterOut -RedirectStandardError $starterErr | Out-Null

# 7. Attente active du retour du gateway, pour ne jamais laisser croire a un
#    redemarrage reussi qui a en realite echoue. 240 s par defaut : un
#    demarrage a froid de Docker Desktop (jusqu'a 60 s) suivi du rechargement
#    des modeles GROBID (jusqu'a 90 s) peut legitimement prendre ce temps.
$deadline = (Get-Date).AddSeconds($TimeoutSeconds)
$online = $false
do {
  Start-Sleep -Seconds 5
  try {
    $response = Invoke-WebRequest -Uri 'http://127.0.0.1:8787/api/version' -TimeoutSec 3 -UseBasicParsing
    $online = ($response.StatusCode -eq 200)
  }
  catch { $online = $false }
} until ($online -or ((Get-Date) -gt $deadline))

if ($online) {
  Trace 'Gateway en ligne apres redemarrage complet.'
}
else {
  Trace "ANOMALIE : le gateway n'a pas repondu apres $TimeoutSeconds s."
  foreach ($captured in @($starterOut, $starterErr)) {
    if (Test-Path -LiteralPath $captured) {
      $tail = Get-Content -LiteralPath $captured -Tail 25 -ErrorAction SilentlyContinue
      if ($tail) {
        Trace "--- fin de $captured ---"
        foreach ($tailLine in $tail) { Trace "  $tailLine" }
      }
    }
  }
}
