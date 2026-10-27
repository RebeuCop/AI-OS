$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$logDirectory = Join-Path $env:LOCALAPPDATA 'AIOS\bots\logs'
$ttsDirectory = Join-Path $env:LOCALAPPDATA 'AIOS\podcast-tts'
$ttsSecretsPath = Join-Path $ttsDirectory 'secrets.clixml'
$ttsConfigPath = Join-Path $ttsDirectory 'config.json'
$secretPointer = [IntPtr]::Zero
New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null

try {
  try {
    if ((Test-Path -LiteralPath $ttsSecretsPath) -and (Test-Path -LiteralPath $ttsConfigPath)) {
      $ttsSecrets = Import-Clixml -LiteralPath $ttsSecretsPath
      $secureKey = $ttsSecrets.elevenlabs
      if ($secureKey -is [Security.SecureString]) {
        $secretPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
        $env:ELEVENLABS_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($secretPointer)
        $ttsConfig = Get-Content -LiteralPath $ttsConfigPath -Raw | ConvertFrom-Json
        $voiceMap = [ordered]@{}
        if ($ttsConfig.voices) {
          foreach ($voice in $ttsConfig.voices.PSObject.Properties) {
            $voiceMap[$voice.Name] = [string]$voice.Value
          }
        }
        $env:AIOS_ELEVENLABS_VOICES_JSON = $voiceMap | ConvertTo-Json -Compress
        if ($ttsConfig.model) { $env:AIOS_ELEVENLABS_MODEL = [string]$ttsConfig.model }
      }
    }
  }
  catch {
    if ($secretPointer -ne [IntPtr]::Zero) {
      [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secretPointer)
      $secretPointer = [IntPtr]::Zero
    }
    Remove-Item Env:ELEVENLABS_API_KEY -ErrorAction SilentlyContinue
    Remove-Item Env:AIOS_ELEVENLABS_VOICES_JSON -ErrorAction SilentlyContinue
    Remove-Item Env:AIOS_ELEVENLABS_MODEL -ErrorAction SilentlyContinue
    "$(Get-Date -Format o) ElevenLabs désactivé : configuration locale illisible" | Add-Content -LiteralPath (Join-Path $logDirectory 'voice-console.log') -Encoding UTF8
  }

  $ffmpegPackageRoot = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages'
  if (Test-Path -LiteralPath $ffmpegPackageRoot) {
    $ffmpeg = Get-ChildItem -LiteralPath $ffmpegPackageRoot -Directory -Filter 'Gyan.FFmpeg*' -ErrorAction SilentlyContinue |
      ForEach-Object { Get-ChildItem -LiteralPath $_.FullName -Recurse -Filter 'ffmpeg.exe' -ErrorAction SilentlyContinue } |
      Select-Object -First 1
    if ($ffmpeg) {
      $env:AIOS_FFMPEG_PATH = $ffmpeg.FullName
      $ffprobe = Join-Path $ffmpeg.DirectoryName 'ffprobe.exe'
      if (Test-Path -LiteralPath $ffprobe) { $env:AIOS_FFPROBE_PATH = $ffprobe }
    }
  }
  # Ne jamais relier stderr du serveur a ErrorActionPreference=Stop :
  # une erreur métier correctement journalisée (ex. document sans traduction)
  # ne doit pas arrêter tout le portail AIOS.
  $nodeExecutable = (Get-Command node.exe -ErrorAction Stop).Source
  $serverScript = Join-Path $root 'src\voice-console.mjs'
  $stdoutLog = Join-Path $logDirectory 'voice-console.log'
  $stderrLog = Join-Path $logDirectory 'voice-console-error.log'
  $serverProcess = Start-Process -FilePath $nodeExecutable -ArgumentList @($serverScript) -PassThru -Wait -WindowStyle Hidden -RedirectStandardOutput $stdoutLog -RedirectStandardError $stderrLog
  if ($serverProcess.ExitCode -ne 0) {
    "$(Get-Date -Format o) Portail AIOS arrêté avec le code $($serverProcess.ExitCode)." | Add-Content -LiteralPath $stderrLog -Encoding UTF8
  }
}
finally {
  if ($secretPointer -ne [IntPtr]::Zero) {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secretPointer)
  }
  Remove-Item Env:ELEVENLABS_API_KEY -ErrorAction SilentlyContinue
  Remove-Item Env:AIOS_ELEVENLABS_VOICES_JSON -ErrorAction SilentlyContinue
  Remove-Item Env:AIOS_ELEVENLABS_MODEL -ErrorAction SilentlyContinue
}
