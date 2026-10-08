param(
  [int]$IntervalSeconds = 45,
  [int]$InitialDelaySeconds = 10,
  [switch]$Headless
)

$ErrorActionPreference = 'Continue'
$IntervalSeconds = [Math]::Max(15, $IntervalSeconds)
$InitialDelaySeconds = [Math]::Max(0, $InitialDelaySeconds)
$root = Split-Path -Parent $PSScriptRoot
$starter = Join-Path $root 'scripts\start-instance.ps1'
$voiceConsole = Join-Path $root 'scripts\start-voice-console.ps1'
$localStt = Join-Path $root 'scripts\start-local-stt.ps1'
$supervisorRoot = Join-Path $env:LOCALAPPDATA 'AIOS\supervisor'
$statePath = Join-Path $supervisorRoot 'state.json'
$historyPath = Join-Path $supervisorRoot 'history.json'
$alertsPath = Join-Path $supervisorRoot 'alerts.json'
$failureThreshold = 2
$cooldownSeconds = 180
$attemptWindowMinutes = 30
$maxAttempts = 3
$mutexName = 'Global\AIOS-Supervisor'
$createdNew = $false
$supervisorMutex = [System.Threading.Mutex]::new($true, $mutexName, [ref]$createdNew)
if (-not $createdNew) {
  $supervisorMutex.Dispose()
  exit 0
}

New-Item -ItemType Directory -Force -Path $supervisorRoot | Out-Null

function Read-JsonArray([string]$Path) {
  try {
    $value = Get-Content -LiteralPath $Path -Raw | ConvertFrom-Json
    if ($null -eq $value) { return @() }
    return @($value)
  }
  catch { return @() }
}

function Write-JsonAtomic([string]$Path, $Value) {
  $temporary = $Path + '.tmp-' + $PID
  $Value | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $temporary -Encoding UTF8
  Move-Item -LiteralPath $temporary -Destination $Path -Force
}

$history = @(Read-JsonArray $historyPath)
$alerts = @(Read-JsonArray $alertsPath)
$failures = @{}
$previous = @{}
try {
  $oldState = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
  foreach ($service in @($oldState.services)) { $previous[[string]$service.id] = [string]$service.status }
}
catch {}

function Add-History([string]$Event, [string]$ServiceId, [string]$ServiceLabel, [string]$Message, [int]$Attempt = 0) {
  $script:history += [pscustomobject]@{
    id = [guid]::NewGuid().ToString('N')
    at = (Get-Date).ToUniversalTime().ToString('o')
    event = $Event
    service_id = $ServiceId
    service_label = $ServiceLabel
    message = $Message
    attempt = $Attempt
  }
  if ($script:history.Count -gt 500) { $script:history = @($script:history | Select-Object -Last 500) }
  Write-JsonAtomic $historyPath $script:history
}

function Test-HttpReachable([string]$Url) {
  try {
    $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 5
    return ($response.StatusCode -ge 100 -and $response.StatusCode -lt 500)
  }
  catch {
    try {
      $status = [int]$_.Exception.Response.StatusCode
      return ($status -ge 100 -and $status -lt 500)
    }
    catch { return $false }
  }
}

function Stop-AiosNodeListener([int]$Port) {
  $listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $listener) { return }
  $process = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
  if ($process -and $process.ProcessName -eq 'node') {
    Stop-Process -Id $process.Id -Force
    Start-Sleep -Milliseconds 700
  }
}

# Mode concentration : pendant une analyse documentaire longue, les cerveaux
# autres que la these sont mis en pause. Ollama tourne avec
# OLLAMA_MAX_LOADED_MODELS=1 : toute sollicitation d'un autre cerveau evince le
# modele d'analyse (14 Go) et impose son rechargement complet au document
# suivant. Le superviseur doit donc cesser de relancer ces services tant que la
# pause dure, sinon il defait la mise en pause dans la minute.
# Relu a chaque tour de boucle : activer ou lever la pause ne demande pas de
# redemarrer le superviseur.
$pausePath = 'Z:\AIOS\09_LOGS\supervision-pause.json'

function Get-PausedServices {
  if (-not (Test-Path -LiteralPath $pausePath)) { return @() }
  try {
    $value = Get-Content -LiteralPath $pausePath -Raw | ConvertFrom-Json
    if ($value.services) { return @($value.services) }
    return @()
  }
  catch { return @() }
}

function Repair-Service([string]$ServiceId) {
  switch ($ServiceId) {
    'portal' {
      Stop-AiosNodeListener 8787
      Start-Process -FilePath 'powershell.exe' -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$voiceConsole`"" -WindowStyle Hidden | Out-Null
      return $true
    }
    'ollama' {
      $ollamaExe = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'
      if (-not (Test-Path -LiteralPath $ollamaExe)) { throw 'Exécutable Ollama local absent.' }
      $env:OLLAMA_MAX_LOADED_MODELS = '1'
  $env:OLLAMA_NUM_PARALLEL = '1'
  $env:OLLAMA_KEEP_ALIVE = '2m'
  Start-Process -FilePath $ollamaExe -ArgumentList 'serve' -WindowStyle Hidden | Out-Null
      return $true
    }
    'open_webui' {
      & docker restart open-webui 2>$null | Out-Null
      if ($LASTEXITCODE -ne 0) { throw 'Redémarrage du conteneur Open WebUI refusé.' }
      return $true
    }
    'tts' {
      & docker restart aios-edge-tts 2>$null | Out-Null
      if ($LASTEXITCODE -ne 0) { throw 'Redémarrage du conteneur vocal refusé.' }
      return $true
    }
    'stt' {
      Start-Process -FilePath 'powershell.exe' -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$localStt`"" -WindowStyle Hidden | Out-Null
      return $true
    }
    'bot_personnel' { $bot = 'central'; $port = 8791 }
    'bot_these' { $bot = 'these'; $port = 8792 }
    'bot_enseignement' { $bot = 'enseignement'; $port = 8793 }
    'bot_anglais' { $bot = 'anglais'; $port = 8794 }
    default { return $false }
  }
  Stop-AiosNodeListener $port
  Start-Process -FilePath 'powershell.exe' -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$starter`" -Bot $bot" -WindowStyle Hidden | Out-Null
  return $true
}

function Recent-RepairAttempts([string]$ServiceId) {
  $since = (Get-Date).ToUniversalTime().AddMinutes(-$attemptWindowMinutes)
  return @($script:history | Where-Object {
    $_.service_id -eq $ServiceId -and $_.event -eq 'REPAIR_ATTEMPT' -and ([datetime]$_.at) -ge $since
  })
}

function Queue-Alert($Spec, [string]$Event) {
  $since = (Get-Date).ToUniversalTime().AddHours(-6)
  $duplicate = @($script:alerts | Where-Object {
    $_.service_id -eq $Spec.id -and $_.event -eq $Event -and ([datetime]$_.created_at) -ge $since
  }).Count -gt 0
  if ($duplicate) { return }
  $script:alerts += [pscustomobject]@{
    id = [guid]::NewGuid().ToString('N')
    source = 'aios-supervisor'
    service_id = $Spec.id
    service_label = $Spec.label
    event = $Event
    created_at = (Get-Date).ToUniversalTime().ToString('o')
    status = 'PENDING'
    attempts = 0
    sent_at = $null
    last_error = $null
  }
  if ($script:alerts.Count -gt 100) { $script:alerts = @($script:alerts | Select-Object -Last 100) }
  Write-JsonAtomic $alertsPath $script:alerts
}

function Dispatch-Alerts {
  $changed = $false
  foreach ($alert in @($script:alerts | Where-Object status -eq 'PENDING' | Select-Object -First 3)) {
    try {
      $payload = @{
        source = 'aios-supervisor'
        event_id = $alert.id
        service_id = $alert.service_id
        event = $alert.event
        detected_at = $alert.created_at
      } | ConvertTo-Json
      Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8791/supervisor-alert' -ContentType 'application/json' -Body $payload -TimeoutSec 8 | Out-Null
      $alert.status = 'SENT'
      $alert.sent_at = (Get-Date).ToUniversalTime().ToString('o')
      $alert.last_error = $null
      $changed = $true
    }
    catch {
      $alert.attempts = [int]$alert.attempts + 1
      $alert.last_error = 'Bot personnel momentanément indisponible.'
      $changed = $true
    }
  }
  if ($changed) { Write-JsonAtomic $alertsPath $script:alerts }
}

$specs = @(
  [pscustomobject]@{id='portal';label='Portail AIOS';url='http://127.0.0.1:8787/';required=$true;expected=$true;auto_repair=$true},
  [pscustomobject]@{id='ollama';label='Ollama';url='http://127.0.0.1:11434/api/tags';required=$true;expected=$true;auto_repair=$true},
  [pscustomobject]@{id='open_webui';label='Open WebUI';url='http://127.0.0.1:3000/health';required=$true;expected=$true;auto_repair=$true},
  [pscustomobject]@{id='tailscale';label='Accès Tailscale';url='https://rebeucop-pc.taila12652.ts.net/univers';required=$true;expected=$true;auto_repair=$false},
  [pscustomobject]@{id='tts';label='Synthèse vocale';url='http://127.0.0.1:5050/health';required=$false;expected=$true;auto_repair=$true},
  [pscustomobject]@{id='stt';label='Transcription locale';url='http://127.0.0.1:8788/health';required=$true;expected=$true;auto_repair=$true},
  [pscustomobject]@{id='bot_personnel';label='Bot Personnel';url='http://127.0.0.1:8791/health';required=$false;expected=$true;auto_repair=$true},
  [pscustomobject]@{id='bot_these';label='Bot Doctorat';url='http://127.0.0.1:8792/health';required=$true;expected=$true;auto_repair=$true},
  [pscustomobject]@{id='bot_enseignement';label='Bot École';url='http://127.0.0.1:8793/health';required=$false;expected=$true;auto_repair=$true},
  [pscustomobject]@{id='bot_anglais';label='Bot Anglais';url='http://127.0.0.1:8794/health';required=$false;expected=$true;auto_repair=$true}
)

Add-History 'SUPERVISOR_STARTED' 'supervisor' 'Superviseur AIOS' 'Surveillance locale démarrée.'
Write-JsonAtomic $statePath ([ordered]@{
  version = 1
  status = 'STARTING'
  started_at = (Get-Date).ToUniversalTime().ToString('o')
  last_check_at = $null
  interval_seconds = $IntervalSeconds
  services = @()
  policy = [ordered]@{failure_threshold=$failureThreshold;cooldown_seconds=$cooldownSeconds;attempt_window_minutes=$attemptWindowMinutes;max_attempts=$maxAttempts;whitelisted_actions_only=$true;remote_actions=$false;research_data_access=$false}
})

try {
  if ($InitialDelaySeconds -gt 0) { Start-Sleep -Seconds $InitialDelaySeconds }
  while ($true) {
    $pausedIds = Get-PausedServices
    $serviceStates = @()
    foreach ($spec in $specs) {
      $online = Test-HttpReachable $spec.url
      $status = if ($online) { 'ONLINE' } else { 'OFFLINE' }
      if ($online) {
        if ($previous[$spec.id] -and $previous[$spec.id] -ne 'ONLINE') {
          Add-History 'RECOVERED' $spec.id $spec.label 'Le service répond à nouveau.'
        }
        $failures[$spec.id] = 0
      }
      else {
        $failures[$spec.id] = [int]$failures[$spec.id] + 1
        if ($failures[$spec.id] -eq 1) {
          Add-History 'INCIDENT_DETECTED' $spec.id $spec.label 'Premier contrôle en échec ; confirmation attendue avant action.'
        }
        if ($failures[$spec.id] -ge $failureThreshold) {
          $attempts = @(Recent-RepairAttempts $spec.id)
          $lastAttempt = $attempts | Sort-Object at -Descending | Select-Object -First 1
          $cooldownElapsed = (-not $lastAttempt) -or (((Get-Date).ToUniversalTime() - [datetime]$lastAttempt.at).TotalSeconds -ge $cooldownSeconds)
          if ($spec.auto_repair -and ($pausedIds -notcontains $spec.id) -and $attempts.Count -lt $maxAttempts -and $cooldownElapsed) {
            $attemptNumber = $attempts.Count + 1
            try {
              if (Repair-Service $spec.id) {
                Add-History 'REPAIR_ATTEMPT' $spec.id $spec.label 'Relance locale ciblée demandée.' $attemptNumber
                $status = 'REPAIRING'
              }
            }
            catch {
              Add-History 'REPAIR_FAILED' $spec.id $spec.label 'La relance locale ciblée a échoué.' $attemptNumber
            }
          }
          elseif ((-not $spec.auto_repair) -or $attempts.Count -ge $maxAttempts) {
            $event = if ($spec.auto_repair) { 'REPAIR_EXHAUSTED' } else { 'MANUAL_ATTENTION_REQUIRED' }
            $recentBlock = @($history | Where-Object { $_.service_id -eq $spec.id -and $_.event -eq $event -and ([datetime]$_.at) -ge (Get-Date).ToUniversalTime().AddHours(-6) }).Count -gt 0
            if (-not $recentBlock) { Add-History $event $spec.id $spec.label 'Intervention humaine requise ; aucune autre relance automatique immédiate.' $attempts.Count }
            Queue-Alert $spec $event
          }
        }
      }
      $previous[$spec.id] = $status
      $serviceStates += [pscustomobject]@{
        id = $spec.id
        label = $spec.label
        status = $status
        required = $spec.required
        expected = ($spec.expected -and ($pausedIds -notcontains $spec.id))
        auto_repair = $spec.auto_repair
        consecutive_failures = [int]$failures[$spec.id]
        repair_attempts_30m = @(Recent-RepairAttempts $spec.id).Count
        checked_at = (Get-Date).ToUniversalTime().ToString('o')
      }
    }
    $overall = if (@($serviceStates | Where-Object { $_.required -and $_.status -eq 'OFFLINE' }).Count) { 'INCIDENT' } elseif (@($serviceStates | Where-Object { $_.expected -and $_.status -ne 'ONLINE' }).Count) { 'DEGRADED' } else { 'OPERATIONAL' }
    Write-JsonAtomic $statePath ([ordered]@{
      version = 1
      status = 'ACTIVE'
      overall = $overall
      started_at = ($history | Where-Object event -eq 'SUPERVISOR_STARTED' | Select-Object -Last 1).at
      last_check_at = (Get-Date).ToUniversalTime().ToString('o')
      interval_seconds = $IntervalSeconds
      services = $serviceStates
      policy = [ordered]@{failure_threshold=$failureThreshold;cooldown_seconds=$cooldownSeconds;attempt_window_minutes=$attemptWindowMinutes;max_attempts=$maxAttempts;whitelisted_actions_only=$true;remote_actions=$false;research_data_access=$false}
    })
    Dispatch-Alerts
    Start-Sleep -Seconds $IntervalSeconds
  }
}
finally {
  if ($createdNew) { $supervisorMutex.ReleaseMutex() }
  $supervisorMutex.Dispose()
}
