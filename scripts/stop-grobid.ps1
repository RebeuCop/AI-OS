$ErrorActionPreference = 'Stop'
$compose = Join-Path (Split-Path -Parent $PSScriptRoot) 'docker\grobid\compose.yaml'
docker compose -f $compose down
if ($LASTEXITCODE -ne 0) { throw "L'arrêt de GROBID a échoué." }
Write-Host 'GROBID arrêté et son conteneur retiré. L’image reste disponible pour un prochain démarrage rapide.'
