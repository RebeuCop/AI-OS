param([string]$Destination = 'Z:\AIOS\99_ARCHIVES\AIOS_CONFIG_BACKUPS')

$ErrorActionPreference = 'Stop'
$root = 'Z:\AIOS'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$archiveRoot = [System.IO.Path]::GetFullPath($Destination)
$allowedRoot = [System.IO.Path]::GetFullPath('Z:\AIOS\99_ARCHIVES')
if (-not $archiveRoot.StartsWith($allowedRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
  throw 'Destination de sauvegarde hors du dossier AIOS autorisé.'
}
New-Item -ItemType Directory -Force -Path $archiveRoot | Out-Null
$zip = Join-Path $archiveRoot "AIOS_OPERATIONAL_CONFIG_$stamp.zip"
$paths = @(
  "$root\06_ASSISTANTS\00_CORE",
  "$root\06_ASSISTANTS\02_AGENTS",
  "$root\06_ASSISTANTS\03_SKILLS",
  "$root\06_ASSISTANTS\07_TOOLS\aios_gateway\src",
  "$root\06_ASSISTANTS\07_TOOLS\aios_gateway\scripts",
  "$root\06_ASSISTANTS\07_TOOLS\aios_gateway\tests",
  "$root\06_ASSISTANTS\07_TOOLS\aios_gateway\package.json",
  "$root\00_PILOTAGE",
  "Z:\jarvis-assistant-vocal\jarvis14.py",
  "Z:\jarvis-assistant-vocal\core\aios_stt.py",
  "Z:\jarvis-assistant-vocal\core\archives.py",
  "Z:\jarvis-assistant-vocal\core\llm.py",
  "Z:\jarvis-assistant-vocal\scripts\test_aios_stt.py"
)
Compress-Archive -LiteralPath $paths -DestinationPath $zip -CompressionLevel Optimal
$hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
$entries = [System.IO.Compression.ZipFile]::OpenRead($zip)
try { $entryCount = $entries.Entries.Count } finally { $entries.Dispose() }
if ($entryCount -lt 20) { throw 'Archive de sauvegarde anormalement vide.' }
$manifest = [ordered]@{
  created_at = (Get-Date).ToString('o')
  archive = $zip
  sha256 = $hash
  entries = $entryCount
  excludes = @('Jetons Telegram', 'données de terrain', 'consentements', 'modèles', 'corpus documentaire')
  scope = 'Restauration opérationnelle des configurations et du code AIOS, avec les fichiers d intégration Jarvis ; pas une sauvegarde hors site.'
}
$manifestPath = "$zip.manifest.json"
$manifest | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $manifestPath -Encoding UTF8
$manifest | ConvertTo-Json -Depth 4
