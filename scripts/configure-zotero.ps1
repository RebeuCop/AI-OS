$ErrorActionPreference = 'Stop'
$base = 'http://127.0.0.1:23119/api'
$secretRoot = Join-Path $env:LOCALAPPDATA 'AIOS'
$secretPath = Join-Path $secretRoot 'zotero-local-key.dpapi'
$rootResponse = (& curl.exe -sS -i -H 'Zotero-API-Version: 3' "$base/") -join "`n"
$serverId = [regex]::Match($rootResponse, '(?im)^Zotero-Server-ID:\s*([^\r\n]+)').Groups[1].Value.Trim()
if (-not $serverId) { throw 'Zotero ne fournit pas son identifiant local.' }
Write-Host 'Une demande va apparaitre dans Zotero. Choisissez Toujours autoriser pour activer la synchronisation automatique.'
$responseText = & curl.exe -sS -X POST -H 'Zotero-API-Version: 3' -H "Zotero-Server-ID: $serverId" -H 'Content-Type: application/json' --data '{"appName":"AIOS - Bibliotheque doctorale"}' "$base/local/authorize"
$response = $responseText | ConvertFrom-Json
if (-not $response.key) { throw 'Autorisation refusee ou cle locale absente.' }
New-Item -ItemType Directory -Path $secretRoot -Force | Out-Null
$encrypted = ConvertTo-SecureString $response.key -AsPlainText -Force | ConvertFrom-SecureString
[IO.File]::WriteAllText($secretPath, $encrypted, (New-Object Text.UTF8Encoding($false)))
Write-Host 'Autorisation Zotero chiffree pour votre compte Windows. Lancement de la premiere synchronisation...'
& (Join-Path $PSScriptRoot 'sync-zotero.ps1')
