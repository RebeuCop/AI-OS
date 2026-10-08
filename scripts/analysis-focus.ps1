# Mode concentration : reserver la machine au cerveau Doctorat pendant une
# analyse documentaire longue.
#
# Pourquoi : Ollama tourne avec OLLAMA_MAX_LOADED_MODELS=1 (fixe par
# watch-aios.ps1). Un seul modele tient en memoire a la fois. Des qu'un autre
# cerveau sollicite gemma3:12b, Ollama evince le modele d'analyse
# mistral-small3.2:24b (~14 Go) et doit le recharger entierement au document
# suivant. Sur un lot de 137 documents, quelques messages Telegram suffisent a
# doubler la duree du traitement.
#
# Ce script met en pause les cerveaux Personnel, Ecole et Anglais. Le cerveau
# Doctorat (port 8792) et le portail restent intacts.
#
# Il ecrit un fichier de pause que watch-aios.ps1 relit a chaque tour de
# boucle : sans cela le superviseur relancerait les bots dans la minute. Lever
# la pause n'exige donc pas de redemarrer le superviseur.
#
# Usage :
#   ...\analysis-focus.ps1 -On       avant de lancer l'analyse
#   ...\analysis-focus.ps1 -Off      une fois l'analyse terminee
#   ...\analysis-focus.ps1 -Status   etat courant

param(
  [switch]$On,
  [switch]$Off,
  [switch]$Status
)

$ErrorActionPreference = 'Stop'

$pausePath = 'Z:\AIOS\09_LOGS\supervision-pause.json'
$starter = Join-Path $PSScriptRoot 'start-instance.ps1'

# Le cerveau Doctorat (bot_these, 8792) est volontairement absent de cette liste.
$targets = @(
  @{ id = 'bot_personnel';     bot = 'central';       port = 8791; label = 'Personnel' },
  @{ id = 'bot_enseignement';  bot = 'enseignement';  port = 8793; label = 'École' },
  @{ id = 'bot_anglais';       bot = 'anglais';       port = 8794; label = 'Anglais' }
)

function Get-Listener([int]$Port) {
  $listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $listener) { return $null }
  return Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
}

function Show-Status {
  $paused = @()
  if (Test-Path -LiteralPath $pausePath) {
    try { $paused = @((Get-Content -LiteralPath $pausePath -Raw | ConvertFrom-Json).services) } catch { }
  }
  Write-Host ''
  Write-Host ('Mode concentration : ' + $(if ($paused.Count) { 'ACTIF' } else { 'inactif' }))
  foreach ($t in $targets) {
    $process = Get-Listener $t.port
    $etat = if ($process) { 'en ligne (PID ' + $process.Id + ')' } else { 'arrêté' }
    $marque = if ($paused -contains $t.id) { 'en pause' } else { 'supervisé' }
    Write-Host ('  {0,-12} {1,-22} {2}' -f $t.label, $etat, $marque)
  }
  $these = Get-Listener 8792
  Write-Host ('  {0,-12} {1}' -f 'Doctorat', $(if ($these) { 'en ligne (PID ' + $these.Id + ') — préservé' } else { 'ARRÊTÉ — à relancer' }))
  Write-Host ''
}

if ($Status -or (-not $On -and -not $Off)) { Show-Status; return }

if ($On -and $Off) { throw 'Choisissez -On ou -Off, pas les deux.' }

if ($On) {
  # La pause est posee AVANT l'arret : si le superviseur passe entre les deux,
  # il voit deja que ces services ne sont plus attendus.
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $pausePath) | Out-Null
  @{
    services   = $targets.id
    reason     = "Analyse documentaire : mémoire réservée au cerveau Doctorat."
    paused_at  = (Get-Date).ToUniversalTime().ToString('o')
  } | ConvertTo-Json | Set-Content -LiteralPath $pausePath -Encoding UTF8
  Write-Host 'Pause déclarée au superviseur.'

  foreach ($t in $targets) {
    $process = Get-Listener $t.port
    if ($process -and $process.ProcessName -eq 'node') {
      Stop-Process -Id $process.Id -Force
      Write-Host ('  ' + $t.label + ' arrêté (PID ' + $process.Id + ').')
    }
    elseif ($process) {
      Write-Warning ('  ' + $t.label + ' : le port ' + $t.port + ' est occupé par ' + $process.ProcessName + ', rien n''a été arrêté.')
    }
    else {
      Write-Host ('  ' + $t.label + ' était déjà arrêté.')
    }
  }
  Show-Status
  Write-Host 'Le cerveau Doctorat et le portail sont intacts. Pensez à relancer avec -Off après l''analyse.'
  return
}

if ($Off) {
  if (Test-Path -LiteralPath $pausePath) { Remove-Item -LiteralPath $pausePath -Force }
  Write-Host 'Pause levée.'
  if (-not (Test-Path -LiteralPath $starter)) {
    Write-Warning "start-instance.ps1 introuvable : le superviseur relancera les cerveaux de lui-même au prochain contrôle."
    Show-Status; return
  }
  foreach ($t in $targets) {
    if (Get-Listener $t.port) { Write-Host ('  ' + $t.label + ' déjà en ligne.'); continue }
    Start-Process -FilePath 'powershell.exe' `
      -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -File "' + $starter + '" -Bot ' + $t.bot) `
      -WindowStyle Hidden | Out-Null
    Write-Host ('  ' + $t.label + ' relancé.')
  }
  Start-Sleep -Seconds 6
  Show-Status
  return
}
