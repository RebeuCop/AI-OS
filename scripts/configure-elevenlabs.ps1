$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$ttsDirectory = Join-Path $env:LOCALAPPDATA 'AIOS\podcast-tts'
$secretsPath = Join-Path $ttsDirectory 'secrets.clixml'
$configPath = Join-Path $ttsDirectory 'config.json'

Write-Host ''
Write-Host 'AIOS - configuration ElevenLabs pour Podcast Lab' -ForegroundColor Cyan
Write-Host 'La cle sera chiffree par Windows pour ce compte utilisateur.' -ForegroundColor Green
Write-Host 'Elle ne sera ni ecrite dans Z:\AIOS, ni envoyee au navigateur.' -ForegroundColor Green
Write-Host ''

$secureKey = Read-Host 'Collez votre cle API ElevenLabs' -AsSecureString
if ($secureKey.Length -eq 0) { throw 'La cle ElevenLabs est vide.' }

$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
try {
  $plainKey = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer).Trim()
  if (-not $plainKey) { throw 'La cle ElevenLabs est vide apres nettoyage.' }
  $env:ELEVENLABS_API_KEY = $plainKey
  $voiceFetcher = Join-Path $root 'scripts\fetch-elevenlabs-voices.mjs'
  $voiceOutput = @(& node.exe $voiceFetcher 2>&1)
  $voiceExitCode = $LASTEXITCODE
  if ($voiceExitCode -ne 0) {
    throw "La cle n'a pas pu etre validee par ElevenLabs : $($voiceOutput -join ' ')"
  }
  $response = ($voiceOutput -join [Environment]::NewLine) | ConvertFrom-Json
}
finally {
  Remove-Item Env:ELEVENLABS_API_KEY -ErrorAction SilentlyContinue
  if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
  $plainKey = $null
}

$voices = @($response.voices | Sort-Object name)
if (-not $voices.Count) { throw 'Aucune voix ElevenLabs accessible avec cette cle.' }

Write-Host ''
Write-Host 'Voix disponibles :' -ForegroundColor Cyan
for ($index = 0; $index -lt $voices.Count; $index++) {
  $voice = $voices[$index]
  $language = ''
  if ($voice.labels -and $voice.labels.language) { $language = " - $($voice.labels.language)" }
  $accent = ''
  if ($voice.labels -and $voice.labels.accent) { $accent = " - $($voice.labels.accent)" }
  Write-Host ("[{0}] {1}{2}{3}" -f ($index + 1), $voice.name, $language, $accent)
}

Write-Host ''
$selectionText = Read-Host 'Numeros des voix a proposer dans AIOS, separes par des virgules (1 a 4 voix)'
$selectedIndexes = @(
  $selectionText -split '[,; ]+' |
    Where-Object { $_ -match '^\d+$' } |
    ForEach-Object { [int]$_ - 1 } |
    Where-Object { $_ -ge 0 -and $_ -lt $voices.Count } |
    Select-Object -Unique -First 4
)
if (-not $selectedIndexes.Count) { throw 'Aucune voix valide selectionnee.' }

$voiceMap = [ordered]@{}
foreach ($selectedIndex in $selectedIndexes) {
  $voice = $voices[$selectedIndex]
  $label = [string]$voice.name
  if ($voice.labels -and $voice.labels.language) { $label += " - $($voice.labels.language)" }
  $voiceMap[[string]$voice.voice_id] = $label
}

Write-Host ''
$modelChoice = $null
Write-Host '[1] eleven_multilingual_v2 - stable, recommande pour les episodes longs'
Write-Host '[2] eleven_v3 - plus expressif pour debats et dialogues'
Write-Host '[3] eleven_flash_v2_5 - plus rapide et economique'
$modelChoice = Read-Host 'Modele ElevenLabs [1]'
$model = switch ($modelChoice) {
  '2' { 'eleven_v3' }
  '3' { 'eleven_flash_v2_5' }
  default { 'eleven_multilingual_v2' }
}

New-Item -ItemType Directory -Force -Path $ttsDirectory | Out-Null
[pscustomobject]@{elevenlabs=$secureKey} | Export-Clixml -LiteralPath $secretsPath -Force
$configuration = [ordered]@{
  provider = 'elevenlabs'
  model = $model
  voices = $voiceMap
  configured_at = (Get-Date).ToUniversalTime().ToString('o')
}
$json = $configuration | ConvertTo-Json -Depth 5
[IO.File]::WriteAllText($configPath, $json, [Text.UTF8Encoding]::new($false))

Write-Host ''
Write-Host 'Configuration enregistree. Redemarrage securise de Podcast Lab...' -ForegroundColor Cyan
$listener = Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($listener) {
  $process = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
  if ($process.CommandLine -notlike '*voice-console.mjs*') {
    throw "Le port 8787 est occupe par un processus inattendu. Aucun processus n'a ete arrete."
  }
  Stop-Process -Id $listener.OwningProcess -Force
  Start-Sleep -Milliseconds 900
}
$starter = Join-Path $root 'scripts\start-voice-console.ps1'
Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',$starter) -WindowStyle Hidden | Out-Null

$ready = $false
for ($attempt = 0; $attempt -lt 30; $attempt++) {
  Start-Sleep -Seconds 1
  try {
    $status = Invoke-RestMethod -Uri 'http://127.0.0.1:8787/api/podcasts/config' -TimeoutSec 3
    $eleven = $status.providers | Where-Object { $_.id -eq 'elevenlabs' }
    if ($eleven.configured) { $ready = $true; break }
  }
  catch {}
}
if (-not $ready) { throw 'Podcast Lab a redemarre, mais ElevenLabs ne remonte pas encore comme configure. Consultez le journal voice-console.log.' }

Write-Host ''
Write-Host 'ElevenLabs est maintenant disponible dans Podcast Lab.' -ForegroundColor Green
Write-Host "Modele : $model"
Write-Host "Voix configurees : $($voiceMap.Count)"
Write-Host 'Acces : http://127.0.0.1:8787/podcasts'
