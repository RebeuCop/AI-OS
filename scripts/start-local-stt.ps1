$ErrorActionPreference = 'Stop'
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
