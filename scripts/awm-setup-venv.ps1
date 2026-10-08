# Installe l'environnement Python dedie au "Test de contournement" (claude-awm).
# A executer une seule fois, dans PowerShell, SUR LA MACHINE WINDOWS directement
# (pas depuis la session cloud, qui n'a pas acces au GPU ni a cet environnement).
#
# Ce script vit sous aios_gateway/scripts (code maintenu par AIOS) mais
# installe l'environnement DANS le depot tiers clone, parce que c'est la ou
# requirements.txt se trouve et ou le gateway s'attend a trouver .venv.
#
# Usage :
#   powershell -ExecutionPolicy Bypass -File Z:\AIOS\06_ASSISTANTS\07_TOOLS\aios_gateway\scripts\awm-setup-venv.ps1

$ErrorActionPreference = 'Stop'
$connectorDir = 'Z:\AIOS\06_ASSISTANTS\99_SANDBOX\claude-awm-src\connector'

if (-not (Test-Path $connectorDir)) {
    throw "Depot claude-awm introuvable a $connectorDir. Clonez-le d'abord : git clone https://github.com/aloshdenny/claude-awm.git `"Z:\AIOS\06_ASSISTANTS\99_SANDBOX\claude-awm-src`""
}

Set-Location $connectorDir

Write-Host "Creation de l'environnement virtuel (.venv)..."
python -m venv .venv

Write-Host "Installation des dependances (torch, transformers)..."
& .\.venv\Scripts\python.exe -m pip install --upgrade pip
& .\.venv\Scripts\python.exe -m pip install -r requirements.txt

Write-Host ""
Write-Host "Environnement pret."
Write-Host "Le premier appel telechargera le tokenizer Qwen3.5-0.8B (fichiers de vocabulaire uniquement, pas de poids de modele)."
Write-Host "La page AIOS 'Test de contournement' peut maintenant appeler .venv\Scripts\python.exe depuis aios_gateway\scripts\awm-detect-cli.py"
