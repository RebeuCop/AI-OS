# Lance le service local de génération d'images pixel-art (SDXL + LoRA pixel-art-xl)
# utilisé par les Capsules pixel en mode IA. À exécuter dans un terminal dédié : le
# service reste ouvert et affiche ses logs, le gateway Node s'y connecte tout seul sur
# 127.0.0.1:5051. Voir CAPSULES_PIXEL_IA.md pour l'installation initiale.

$root = Split-Path -Parent $PSScriptRoot
$venv = Join-Path $root 'python\.venv-pixel-ai'
$venvPython = Join-Path $venv 'Scripts\python.exe'

if (-not (Test-Path $venvPython)) {
  Write-Host "Environnement virtuel introuvable : $venv" -ForegroundColor Yellow
  Write-Host "Lance d'abord l'installation décrite dans CAPSULES_PIXEL_IA.md." -ForegroundColor Yellow
  exit 1
}

& $venvPython (Join-Path $root 'python\generate_pixel_scene_server.py')
