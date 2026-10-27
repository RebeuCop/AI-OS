param([int]$TimeoutSeconds = 180)
$ErrorActionPreference = 'Stop'
$compose = Join-Path (Split-Path -Parent $PSScriptRoot) 'docker\grobid\compose.yaml'
if (-not (Test-Path -LiteralPath $compose)) { throw "Configuration GROBID introuvable : $compose" }
docker compose -f $compose up -d
if ($LASTEXITCODE -ne 0) { throw 'Le démarrage Docker de GROBID a échoué.' }
$deadline=(Get-Date).AddSeconds($TimeoutSeconds); $ready=$false
do {
  Start-Sleep -Seconds 3
  try { $ready=((Invoke-WebRequest -Uri 'http://127.0.0.1:8070/api/isalive' -UseBasicParsing -TimeoutSec 5).Content.Trim() -eq 'true') } catch { $ready=$false }
} until ($ready -or (Get-Date) -gt $deadline)
if (-not $ready) { throw "GROBID n'est pas prêt après $TimeoutSeconds secondes. Consultez : docker logs aios-grobid" }
$version=(Invoke-WebRequest -Uri 'http://127.0.0.1:8070/api/version' -UseBasicParsing -TimeoutSec 5).Content.Trim()
Write-Host "GROBID $version prêt sur http://127.0.0.1:8070 (accès local uniquement)."

