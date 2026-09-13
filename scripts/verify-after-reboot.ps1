param([int]$MaxWaitSeconds = 180)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
$logDirectory = Join-Path $env:LOCALAPPDATA 'AIOS\bots\logs'
New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null
$log = Join-Path $logDirectory 'post-reboot-health.log'
$deadline = (Get-Date).AddSeconds([math]::Max(1, $MaxWaitSeconds))
$ready = $false
while ((Get-Date) -lt $deadline) {
  $ok = $true
  foreach ($url in 'http://127.0.0.1:3000/health','http://127.0.0.1:8770/','http://127.0.0.1:8787/') {
    try { Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 4 | Out-Null } catch { $ok = $false }
  }
  if ($ok) { $ready = $true; break }
  Start-Sleep -Seconds 5
}
if (-not $ready) {
  "$(Get-Date -Format o) ANOMALY services principaux non prêts après $MaxWaitSeconds secondes" | Add-Content -LiteralPath $log -Encoding UTF8
  exit 1
}
$acceptance = Join-Path $root 'tests\system-acceptance.ps1'
$output = 'Z:\AIOS\00_PILOTAGE\RECETTE_POST_REDEMARRAGE.json'
try {
  & $acceptance -Output $output | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "recette système en échec (code $LASTEXITCODE)" }
  "$(Get-Date -Format o) PASS recette post-redémarrage" | Add-Content -LiteralPath $log -Encoding UTF8
}
catch {
  "$(Get-Date -Format o) ANOMALY $($_.Exception.Message)" | Add-Content -LiteralPath $log -Encoding UTF8
  exit 1
}
