$ErrorActionPreference = 'Stop'
$mutex = [System.Threading.Mutex]::new($false, 'Global\AIOS_Local_STT')
$ownsMutex = $false
try {
  $ownsMutex = $mutex.WaitOne(0)
  if (-not $ownsMutex) { exit 0 }
$root = Split-Path -Parent $PSScriptRoot
$jarvisRoot = 'Z:\jarvis-assistant-vocal'
$python = Join-Path $jarvisRoot '.venv\Scripts\python.exe'
$server = Join-Path $root 'scripts\local-stt-server.py'
$logDirectory = Join-Path $env:LOCALAPPDATA 'AIOS\bots\logs'
$log = Join-Path $logDirectory 'local-stt.log'
New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null
if (-not (Test-Path -LiteralPath $python)) { throw 'Python local de transcription introuvable.' }
if (-not (Test-Path -LiteralPath $server)) { throw 'Serveur local de transcription introuvable.' }
$env:AIOS_JARVIS_ROOT = $jarvisRoot
& $python $server *>> $log

}
finally {
  if ($ownsMutex) { $mutex.ReleaseMutex() }
  $mutex.Dispose()
}