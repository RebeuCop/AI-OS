$root = Split-Path -Parent $PSScriptRoot
$config = Join-Path $env:LOCALAPPDATA 'AIOS\gateway.json'
if (-not (Test-Path -LiteralPath $config)) {
  Write-Host "Configuration absente : $config"
  Write-Host "Copiez config\aios-gateway.example.json vers ce chemin, renseignez vos identifiants autorisés et définissez les tokens dans cette session."
  exit 1
}
$env:AIOS_GATEWAY_CONFIG = $config
node (Join-Path $root 'src\gateway.mjs')
