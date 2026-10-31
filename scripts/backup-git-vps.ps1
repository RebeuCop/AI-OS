# Sauvegarde du depot Git AIOS vers le VPS (bare repo, via Tailscale + SSH).
# Premier lancement : cree le depot nu sur le VPS puis pousse tout l'historique (long : ~2 Go).
# Lancements suivants : pousse seulement les nouveaux commits.
# Journal : Z:\AIOS\09_LOGS\git-backup-vps-last-run.log
$ErrorActionPreference = 'Continue'
$VpsHost = 'aios-vps-pilot.taila12652.ts.net'
$VpsUser = 'ubuntu'
$RemotePath = '/home/ubuntu/git/aios.git'
$RemoteUrl = "ssh://$VpsUser@$VpsHost$RemotePath"
$Repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..\..')).Path
$LogDir = Join-Path $Repo '09_LOGS'
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$Log = Join-Path $LogDir 'git-backup-vps-last-run.log'
function Say($m) { $line = "[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m; Write-Host $line; Add-Content -Path $Log -Value $line -Encoding UTF8 }
function Fail($m) { Say "ECHEC : $m"; Say 'RESULTAT=ECHEC'; exit 1 }
Set-Content -Path $Log -Value '' -Encoding UTF8
Say "Depot : $Repo"
Set-Location $Repo
# Le dossier .git appartient au compte Windows du bac a sable Codex (CodexSandboxOnline) :
# Git refuse alors d'y travailler ("dubious ownership"). On autorise ce depot pour ces
# seules commandes, sans modifier la configuration Git globale.
$Safe = ($Repo -replace '\\','/')
function G { & git -c "safe.directory=$Safe" @args }

# 1. Tailscale
$ts = Get-Command tailscale -ErrorAction SilentlyContinue
if (-not $ts -and (Test-Path 'C:\Program Files\Tailscale\tailscale.exe')) { $ts = 'C:\Program Files\Tailscale\tailscale.exe' }
if ($ts) {
  $ping = & $ts ping -c 3 $VpsHost 2>&1 | Out-String
  Say ("Tailscale ping : " + $ping.Trim())
  if ($LASTEXITCODE -ne 0) { Fail "le VPS ne repond pas via Tailscale (Tailscale deconnecte sur ce PC, ou VPS eteint)." }
} else { Say 'tailscale.exe introuvable : test Tailscale saute, passage direct a SSH.' }

# 2. SSH par cle (jamais de mot de passe)
$probe = & ssh -o BatchMode=yes -o ConnectTimeout=15 -o StrictHostKeyChecking=accept-new "$VpsUser@$VpsHost" "git --version && mkdir -p ~/git && { test -d $RemotePath || git init --bare -q $RemotePath; } && echo BARE_OK && df -BG --output=avail ~ | tail -1" 2>&1 | Out-String
Say ("SSH : " + $probe.Trim())
if ($LASTEXITCODE -ne 0 -or $probe -notmatch 'BARE_OK') {
  if ($probe -match 'Permission denied') { Fail "cle SSH refusee : la cle dediee au VPS n'est pas chargee sur ce PC (empreinte attendue SHA256:U2B12jOd...)." }
  if ($probe -match 'git: command not found|git: not found') { Fail "git n'est pas installe sur le VPS (sudo apt install git)." }
  Fail "connexion SSH impossible."
}
if ($probe -match '(\d+)G\s*$') { $free = [int]$Matches[1]; Say "Espace libre sur le VPS : $free Go"; if ($free -lt 5) { Fail "moins de 5 Go libres sur le VPS." } }

# 3. Remote
$current = (G remote get-url vps 2>$null)
if (-not $current) { G remote add vps $RemoteUrl; Say "Remote vps ajoute." }
elseif ($current -ne $RemoteUrl) { G remote set-url vps $RemoteUrl; Say "Remote vps corrige." }

# 4. Push (meme client SSH que le test ci-dessus, pour utiliser les memes cles et known_hosts)
$sshExe = (Get-Command ssh).Source -replace '\\','/'
$env:GIT_SSH_COMMAND = "`"$sshExe`" -o BatchMode=yes -o ConnectTimeout=15"
Say 'Envoi en cours (le premier envoi peut durer plusieurs dizaines de minutes)...'
$push = G push vps main 2>&1 | Out-String
Add-Content -Path $Log -Value $push -Encoding UTF8
if ($LASTEXITCODE -ne 0) { Fail "git push a echoue (voir le detail ci-dessus)." }

# 5. Verification
$local = (G rev-parse main).Trim()
$remote = ((G ls-remote vps refs/heads/main) -split '\s+')[0]
Say "Local main  : $local"
Say "VPS main    : $remote"
if ($local -ne $remote) { Fail "le VPS n'a pas le meme dernier commit que le PC." }
Say 'RESULTAT=OK'
