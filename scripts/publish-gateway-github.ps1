# Publie le code du gateway (06_ASSISTANTS\07_TOOLS\aios_gateway, sans corpus ni données)
# sur le dépôt GitHub privé https://github.com/RebeuCop/AI-OS (branche main).
# Au premier lancement, Git demande la connexion à GitHub dans le navigateur.
# Rapatrier ensuite le travail des sessions cloud : voir RAPATRIER à la fin.
$ErrorActionPreference = 'Continue'
$Url = 'https://github.com/RebeuCop/AI-OS.git'
$Prefix = '06_ASSISTANTS/07_TOOLS/aios_gateway'
$Repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $Repo
Write-Host "Depot : $Repo"
Write-Host "1/2 Extraction du code du gateway (git subtree split)..."
& git subtree split --prefix=$Prefix -b gateway-code
if ($LASTEXITCODE -ne 0) { Write-Host 'ECHEC : extraction impossible.'; exit 1 }
$remote = (& git remote get-url github-gateway 2>$null)
if (-not $remote) { & git remote add github-gateway $Url } elseif ($remote -ne $Url) { & git remote set-url github-gateway $Url }
Write-Host "2/2 Envoi vers $Url (branche main)..."
& git push github-gateway gateway-code:main
if ($LASTEXITCODE -ne 0) { Write-Host 'ECHEC : envoi refuse (connexion GitHub, ou la branche main du depot contient deja autre chose).'; exit 1 }
Write-Host 'RESULTAT=OK : le code est sur GitHub. Ouvrir claude.ai/code et choisir le depot RebeuCop/AI-OS.'
# RAPATRIER le travail fait par les sessions cloud, apres relecture sur GitHub :
#   git subtree pull --prefix=06_ASSISTANTS/07_TOOLS/aios_gateway github-gateway main
