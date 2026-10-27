$ErrorActionPreference = 'Stop'
$logDirectory = Join-Path $env:LOCALAPPDATA 'AIOS\bots\logs'
$logPath = Join-Path $logDirectory 'model-warmup.log'
$ollamaBase = if ($env:AIOS_OLLAMA_BASE) { $env:AIOS_OLLAMA_BASE.TrimEnd('/') } else { 'http://127.0.0.1:11434' }
New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null

$ready = $false
for ($attempt = 0; $attempt -lt 30; $attempt++) {
  try {
    Invoke-RestMethod -Uri "$ollamaBase/api/tags" -TimeoutSec 3 | Out-Null
    $ready = $true
    break
  }
  catch { Start-Sleep -Seconds 2 }
}
if (-not $ready) {
  "$(Get-Date -Format s) Ollama indisponible, préchauffage reporté" | Add-Content -LiteralPath $logPath -Encoding UTF8
  exit 1
}

$payload = @{model = 'gemma3:12b-it-q4_K_M'; prompt = ''; stream = $false; keep_alive = '5m'; options = @{ num_ctx = 8192; num_gpu = -1 }} | ConvertTo-Json
$timer = [Diagnostics.Stopwatch]::StartNew()
Invoke-RestMethod -Uri "$ollamaBase/api/generate" -Method Post -ContentType 'application/json' -Body $payload -TimeoutSec 180 | Out-Null
$timer.Stop()
"$(Get-Date -Format s) gemma3:12b-it-q4_K_M prêt, durée $([math]::Round($timer.Elapsed.TotalSeconds, 2)) s, maintien 30m" | Add-Content -LiteralPath $logPath -Encoding UTF8
