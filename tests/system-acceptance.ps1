param([string]$Output = 'Z:\AIOS\00_PILOTAGE\RECETTE_AIOS_100.json')

$ErrorActionPreference = 'Stop'
$checks = [System.Collections.Generic.List[object]]::new()
function Add-Check([string]$Name, [bool]$Pass, [string]$Evidence, [bool]$Critical = $true) {
  $checks.Add([pscustomobject]@{ name = $Name; pass = $Pass; critical = $Critical; evidence = $Evidence })
}
function Test-Http([string]$Name, [string]$Url) {
  try {
    $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 15
    Add-Check $Name ($response.StatusCode -eq 200) "$Url -> HTTP $($response.StatusCode)"
  }
  catch { Add-Check $Name $false "$Url -> $($_.Exception.Message)" }
}
function Test-Listen([string]$Name, [int]$Port) {
  $listening = [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
  Add-Check $Name $listening "127.0.0.1:$Port"
}

$root = 'Z:\AIOS'
$localBots = Join-Path $env:LOCALAPPDATA 'AIOS\bots'
Add-Check 'Configuration centrale' (Test-Path -LiteralPath "$root\06_ASSISTANTS\00_CORE\AIOS_CONFIG.yaml") 'AIOS_CONFIG.yaml'
Add-Check 'Registre des agents' (Test-Path -LiteralPath "$root\06_ASSISTANTS\00_CORE\AGENT_REGISTRY.yaml") 'AGENT_REGISTRY.yaml'

$botHealthPorts = @{ central = 8791; these = 8792; enseignement = 8793 }
foreach ($bot in 'central', 'these', 'enseignement') {
  $config = Join-Path $localBots "$bot.json"
  Add-Check "Bot $bot configuré" (Test-Path -LiteralPath $config) $config
  Test-Http "Bot $bot actif" "http://127.0.0.1:$($botHealthPorts[$bot])/health"
}
$englishConfig = Join-Path $localBots 'anglais.json'
$englishInstalled = $false
try { $englishInstalled = (Test-Path -LiteralPath $englishConfig) -and [bool]((Import-Clixml -LiteralPath (Join-Path $localBots 'telegram-secrets.clixml')).anglais) } catch {}
Add-Check 'Bot anglais prêt à installer' (Test-Path -LiteralPath "$root\06_ASSISTANTS\07_TOOLS\aios_gateway\scripts\install-english-bot.ps1") 'INSTALLER_BOT_ANGLAIS.cmd'
if ($englishInstalled) {
  Add-Check 'Bot anglais configuré' $true $englishConfig
  Test-Http 'Bot anglais actif' 'http://127.0.0.1:8794/health'
}

Test-Http 'Open WebUI local' 'http://127.0.0.1:3000/health'
Test-Http 'Jarvis local' 'http://127.0.0.1:8770/'
Test-Http 'Console AIOS locale' 'http://127.0.0.1:8787/'
Test-Http 'Ollama local' 'http://127.0.0.1:11434/api/tags'
Test-Http 'Voix Remy locale' 'http://127.0.0.1:5050/v1/models'
Test-Http 'Relais veille Telegram' 'http://127.0.0.1:8792/health'

Test-Http 'Open WebUI Tailscale' 'https://rebeucop-pc.taila12652.ts.net/'
Test-Http 'Jarvis Tailscale' 'https://rebeucop-pc.taila12652.ts.net/jarvis'
Test-Http 'Portail AIOS Tailscale' 'https://rebeucop-pc.taila12652.ts.net/acces'

$container = $null
try { $container = docker inspect open-webui 2>$null | ConvertFrom-Json } catch {}
if ($container -and $container.Count -gt 0) {
  $binding = $container[0].NetworkSettings.Ports.'8080/tcp'[0]
  Add-Check 'WebUI limité à localhost' ($binding.HostIp -eq '127.0.0.1' -and $binding.HostPort -eq '3000') "$($binding.HostIp):$($binding.HostPort)"
  Add-Check 'WebUI redémarrage automatique' ($container[0].HostConfig.RestartPolicy.Name -eq 'unless-stopped') $container[0].HostConfig.RestartPolicy.Name
  $corsValue = ($container[0].Config.Env | Where-Object { $_ -like 'CORS_ALLOW_ORIGIN=*' } | Select-Object -First 1) -replace '^CORS_ALLOW_ORIGIN=', ''
  $corsOk = $corsValue -and $corsValue -ne '*' -and $corsValue.Contains('https://rebeucop-pc.taila12652.ts.net') -and $corsValue.Contains('http://127.0.0.1:3000')
  Add-Check 'CORS WebUI restreint' $corsOk $corsValue
}
else {
  Add-Check 'WebUI limité à localhost' $false 'inspection Docker indisponible'
  Add-Check 'WebUI redémarrage automatique' $false 'inspection Docker indisponible'
  Add-Check 'CORS WebUI restreint' $false 'inspection Docker indisponible'
}

$startup = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\AIOS-Gateway.cmd'
Add-Check 'Démarrage automatique Windows' (Test-Path -LiteralPath $startup) $startup
$postRebootScript = "$root\06_ASSISTANTS\07_TOOLS\aios_gateway\scripts\verify-after-reboot.ps1"
$autostartScript = Get-Content -LiteralPath "$root\06_ASSISTANTS\07_TOOLS\aios_gateway\scripts\start-aios.ps1" -Raw
Add-Check 'Recette automatique après redémarrage' ((Test-Path -LiteralPath $postRebootScript) -and $autostartScript.Contains('verify-after-reboot.ps1')) $postRebootScript
$preloginInstallLog = "$root\00_PILOTAGE\INSTALLATION_PRECONNEXION.log"
$preloginRuntimeLog = Join-Path $env:LOCALAPPDATA 'AIOS\bots\logs\prelogin-startup.log'
$preloginInstalled = (Test-Path -LiteralPath $preloginInstallLog) -and ((Get-Content -LiteralPath $preloginInstallLog -Raw) -match 'PASS.*AIOS PreLogin Core')
$preloginRan = (Test-Path -LiteralPath $preloginRuntimeLog) -and ((Get-Content -LiteralPath $preloginRuntimeLog -Raw) -match '(lanceur|noyau preconnexion)')
Add-Check 'Tâche avant connexion installée' $preloginInstalled $preloginInstallLog
Add-Check 'Lanceur avant connexion exécuté' $preloginRan $preloginRuntimeLog
$secretPath = Join-Path $localBots 'telegram-secrets.clixml'
Add-Check 'Secrets Telegram hors de Z' ((Test-Path -LiteralPath $secretPath) -and -not $secretPath.StartsWith('Z:', [System.StringComparison]::OrdinalIgnoreCase)) $secretPath
Add-Check 'Archives Jarvis' (Test-Path -LiteralPath "$root\07_MEMOIRE\JARVIS_ARCHIVES") "$root\07_MEMOIRE\JARVIS_ARCHIVES"
Add-Check 'Enveloppes du Directeur' (Test-Path -LiteralPath "$root\07_MEMOIRE\TASKS\ENVELOPES") "$root\07_MEMOIRE\TASKS\ENVELOPES"
$backupManifest = Get-ChildItem -LiteralPath "$root\99_ARCHIVES\AIOS_CONFIG_BACKUPS" -Filter '*.zip.manifest.json' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
$backupOk = $false
$backupEvidence = 'aucune sauvegarde opérationnelle'
if ($backupManifest) {
  $backupData = Get-Content -LiteralPath $backupManifest.FullName -Raw | ConvertFrom-Json
  $backupOk = (Test-Path -LiteralPath $backupData.archive) -and ((Get-FileHash -LiteralPath $backupData.archive -Algorithm SHA256).Hash.ToLowerInvariant() -eq $backupData.sha256)
  $backupEvidence = "$($backupData.archive) ; $($backupData.entries) entrées"
}
Add-Check 'Sauvegarde opérationnelle vérifiée' $backupOk $backupEvidence

$pilot = Get-Content -LiteralPath "$root\07_MEMOIRE\RAG\pilot-provenance-index.manifest.json" -Raw | ConvertFrom-Json
$scientific = Get-Content -LiteralPath "$root\07_MEMOIRE\RAG\verified-scientific-index.manifest.json" -Raw | ConvertFrom-Json
Add-Check 'RAG documents de travail' ($pilot.document_count -eq 12 -and $pilot.chunk_count -eq 2353) "$($pilot.document_count) documents / $($pilot.chunk_count) passages"
Add-Check 'RAG sources scientifiques' ($scientific.document_count -eq 28 -and $scientific.chunk_count -eq 2162) "$($scientific.document_count) documents / $($scientific.chunk_count) passages"
$crossref = Get-Content -LiteralPath "$root\01_RECHERCHE\THESE\CORPUS_QUALIFICATION\crossref_verification.json" -Raw | ConvertFrom-Json
Add-Check 'Qualification Crossref' ($crossref.counts.VERIFIED -eq 28) "28 VERIFIED ; revue humaine conservée"

$requiredSkills = 'document_evidence','source_verification','citation_builder','cross_family_check','evidence_arbiter','provenance_rag','doctoral_writing','en_route_francais_cm','en_route_maths_cm','cm1_cm2_ebep_adapter','classroom_resource_builder','official_program_check','english_adaptive_tutor','english_conversation','english_pronunciation_feedback','academic_english','teetsh_copilot','thesis_mail_manager','thesis_calendar_manager'
foreach ($skill in $requiredSkills) {
  Add-Check "Skill $skill" (Test-Path -LiteralPath "$root\06_ASSISTANTS\03_SKILLS\$skill\skill.yaml") $skill
}
$requiredAgents = 'AGENT_00_ORCHESTRATOR.yaml','AGENT_03_SOURCE_VERIFIER.yaml','AGENT_04_BIBLIOGRAPHER.yaml','AGENT_05_RESEARCHER.yaml','AGENT_06_METHODOLOGIST.yaml','AGENT_07_ACADEMIC_WRITING.yaml','AGENT_08_COUNTERARGUMENT.yaml','AGENT_09_THESIS_REVIEWER.yaml','AGENT_10_RESEARCH_WATCH.yaml','AGENT_11_TEACHING.yaml','AGENT_14_ENGLISH.yaml','AGENT_15_ACADEMIC_ENGLISH.yaml','AGENT_47_ENGLISH_CONVERSATION.yaml','AGENT_72_TEETSH_COPILOT.yaml','AGENT_73_THESIS_MAIL.yaml','AGENT_74_THESIS_CALENDAR.yaml','AGENT_16_TECH.yaml'
foreach ($agent in $requiredAgents) {
  Add-Check "Agent $agent" (Test-Path -LiteralPath "$root\06_ASSISTANTS\02_AGENTS\$agent") $agent
}

$failed = @($checks | Where-Object { -not $_.pass })
$criticalFailed = @($failed | Where-Object critical)
$result = [ordered]@{
  generated_at = (Get-Date).ToString('o')
  total = $checks.Count
  passed = $checks.Count - $failed.Count
  failed = $failed.Count
  completion_percent = [math]::Round((($checks.Count - $failed.Count) / $checks.Count) * 100, 2)
  status = if ($criticalFailed.Count -eq 0) { 'PASS' } else { 'ANOMALY' }
  checks = $checks
}
$result | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $Output -Encoding UTF8
$result | ConvertTo-Json -Depth 4
if ($criticalFailed.Count) { exit 1 }
