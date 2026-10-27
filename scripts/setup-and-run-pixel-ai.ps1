# Installe (si besoin) puis lance le service local de génération d'images pixel-art
# pour les Capsules pixel. Une seule commande à lancer, tout le reste est automatique.
#
# Utilisation (PowerShell, pas besoin d'admin) :
#   Z:\AIOS\06_ASSISTANTS\07_TOOLS\aios_gateway\scripts\setup-and-run-pixel-ai.ps1
#
# Ce script :
#   1. Se place dans le bon dossier (peu importe d'où tu le lances)
#   2. Crée l'environnement virtuel Python s'il n'existe pas encore
#   3. Installe torch (CUDA), diffusers (version épinglée 0.30.3, compatible sans
#      exiger torch >= 2.6) et les autres dépendances — seulement si pas déjà fait
#   4. Lance le service (reste ouvert, affiche les logs)

$ErrorActionPreference = 'Stop'
$pyDir = Join-Path (Split-Path -Parent $PSScriptRoot) 'python'
$venv = Join-Path $pyDir '.venv-pixel-ai'
$venvPython = Join-Path $venv 'Scripts\python.exe'

Write-Host "=== Capsules pixel — service IA ===" -ForegroundColor Cyan
Write-Host "Dossier : $pyDir"

if (-not (Test-Path $venvPython)) {
  Write-Host "`n[1/3] Environnement virtuel absent — création..." -ForegroundColor Yellow
  Set-Location $pyDir
  python -m venv .venv-pixel-ai
  if (-not (Test-Path $venvPython)) {
    Write-Host "Échec : impossible de créer l'environnement virtuel. Vérifie que 'python' est bien installé et accessible (python --version)." -ForegroundColor Red
    exit 1
  }
  Write-Host "`n[2/3] Installation des dépendances (torch CUDA + diffusers + co.)..." -ForegroundColor Yellow
  Write-Host "Ça peut prendre plusieurs minutes la première fois (plusieurs Go à télécharger)." -ForegroundColor Yellow
  & $venvPython -m pip install --upgrade pip
  & $venvPython -m pip install torch --index-url https://download.pytorch.org/whl/cu121
  & $venvPython -m pip install -r (Join-Path $pyDir 'requirements-pixel-ai.txt')
} else {
  Write-Host "`n[1-2/3] Environnement déjà installé — on passe directement au lancement." -ForegroundColor Green
  Write-Host "(Pour forcer une réinstallation propre, supprime le dossier $venv et relance ce script.)"
}

Write-Host "`n[3/3] Démarrage du service — laisse cette fenêtre ouverte." -ForegroundColor Cyan
& $venvPython (Join-Path $pyDir 'generate_pixel_scene_server.py')
