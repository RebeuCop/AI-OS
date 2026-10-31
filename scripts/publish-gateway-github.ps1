# Publie le code du gateway (06_ASSISTANTS\07_TOOLS\aios_gateway, sans corpus ni données)
# sur le dépôt GitHub privé https://github.com/RebeuCop/AI-OS (branche main).
# Au premier lancement, Git demande la connexion à GitHub dans le navigateur.
# Rapatrier ensuite le travail des sessions cloud : voir RAPATRIER à la fin.
$ErrorActionPreference = 'Continue'
$Url = 'https://github.com/RebeuCop/AI-OS.git'
$Prefix = '06_ASSISTANTS/07_TOOLS/aios_gateway'
$Repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $Repo
# Le dossier .git appartient au compte Windows du bac a sable Codex (CodexSandboxOnline) :
# Git refuse alors d'y travailler ("dubious ownership"). On autorise ce depot pour ces
# seules commandes, sans modifier la configuration Git globale.
$Safe = ($Repo -replace '\\','/')
function G { & git -c "safe.directory=$Safe" @args }
Write-Host "Depot : $Repo"
Write-Host "1/2 Extraction du code du gateway (git subtree split)..."
G subtree split --prefix=$Prefix -b gateway-code
if ($LASTEXITCODE -ne 0) { Write-Host 'ECHEC : extraction impossible.'; exit 1 }
$remote = (G remote get-url github-gateway 2>$null)
if (-not $remote) { G remote add github-gateway $Url } elseif ($remote -ne $Url) { G remote set-url github-gateway $Url }
Write-Host "2/2 Envoi vers $Url (branche main)..."
G push github-gateway gateway-code:main
if ($LASTEXITCODE -ne 0) { Write-Host 'ECHEC : envoi refuse (connexion GitHub, ou la branche main du depot contient deja autre chose).'; exit 1 }
Write-Host 'RESULTAT=OK : le code est sur GitHub. Ouvrir claude.ai/code et choisir le depot RebeuCop/AI-OS.'
# RAPATRIER le travail fait par les sessions cloud, apres relecture sur GitHub :
#   git subtree pull --prefix=06_ASSISTANTS/07_TOOLS/aios_gateway github-gateway main
