param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('central', 'these', 'enseignement', 'anglais')]
  [string]$Bot
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$localRoot = Join-Path $env:LOCALAPPDATA 'AIOS\bots'
$configPath = Join-Path $localRoot "$Bot.json"
$statePath = Join-Path $localRoot "$Bot-state.json"
$secretsPath = Join-Path $localRoot 'telegram-secrets.clixml'
$pidPath = Join-Path $localRoot "$Bot.pid"
$logDirectory = Join-Path $localRoot 'logs'
$logPath = Join-Path $logDirectory "$Bot.log"
$stdoutPath = Join-Path $logDirectory "$Bot.stdout.log"
$stderrPath = Join-Path $logDirectory "$Bot.stderr.log"

if (-not (Test-Path -LiteralPath $configPath)) { throw "Configuration absente : $configPath" }
if (-not (Test-Path -LiteralPath $secretsPath)) { throw 'Secrets absents. Lancez install-autostart.ps1 une fois.' }
$secrets = Import-Clixml -LiteralPath $secretsPath
$secureToken = $secrets.$Bot
if ($null -eq $secureToken) { throw "Jeton absent pour : $Bot" }

$ollamaUrl = 'http://127.0.0.1:11434/api/tags'
try { Invoke-RestMethod -Uri $ollamaUrl -TimeoutSec 3 | Out-Null }
catch {
  $ollamaExe = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'
  if (-not (Test-Path -LiteralPath $ollamaExe)) { throw 'Ollama est indisponible et son executable local est introuvable.' }
  $env:OLLAMA_LLM_LIBRARY = 'cuda_v13'
  $env:CUDA_VISIBLE_DEVICES = '0'
  $env:OLLAMA_MAX_LOADED_MODELS = '1'
  $env:OLLAMA_NUM_PARALLEL = '1'
  $env:OLLAMA_KEEP_ALIVE = '2m'
  Start-Process -FilePath $ollamaExe -ArgumentList 'serve' -WindowStyle Hidden
  $ready = $false
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 2
    try { Invoke-RestMethod -Uri $ollamaUrl -TimeoutSec 2 | Out-Null; $ready = $true; break } catch {}
  }
  if (-not $ready) { throw 'Ollama ne repond pas apres 60 secondes.' }
}

New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
try {
  $env:TELEGRAM_BOT_TOKEN = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  $env:AIOS_GATEWAY_CONFIG = $configPath
  $env:AIOS_GATEWAY_STATE = $statePath
  "$(Get-Date -Format s) demarrage $Bot" | Add-Content -LiteralPath $logPath -Encoding UTF8
  $gatewayPath = Join-Path $root 'src\gateway.mjs'
  $nodeProcess = Start-Process -FilePath 'node.exe' -ArgumentList @($gatewayPath, '--instance', $Bot) -PassThru -RedirectStandardOutput $stdoutPath -RedirectStandardError $stderrPath -WindowStyle Hidden
  Set-Content -LiteralPath $pidPath -Value $nodeProcess.Id -Encoding UTF8
  $nodeProcess.WaitForExit()
  "$(Get-Date -Format s) arret $Bot code=$($nodeProcess.ExitCode)" | Add-Content -LiteralPath $logPath -Encoding UTF8
  if ($nodeProcess.ExitCode -ne 0) { throw "Le processus Node du bot $Bot s'est arrêté avec le code $($nodeProcess.ExitCode). Consultez $stderrPath." }
}
finally {
  if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
  Remove-Item Env:TELEGRAM_BOT_TOKEN -ErrorAction SilentlyContinue
  Remove-Item Env:AIOS_GATEWAY_STATE -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $pidPath -Force -ErrorAction SilentlyContinue
}


