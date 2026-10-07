$ErrorActionPreference = 'Stop'
$taskName = 'AIOS Zotero Sync'
$syncScript = Join-Path $PSScriptRoot 'sync-zotero.ps1'
$logRoot = 'Z:\AIOS\07_MEMOIRE\ZOTERO_SYNC'
New-Item -ItemType Directory -Path $logRoot -Force | Out-Null
$powerShell = (Get-Command powershell.exe).Source
$arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}"' -f $syncScript
$action = New-ScheduledTaskAction -Execute $powerShell -Argument $arguments
$triggerStart = New-ScheduledTaskTrigger -AtLogOn
$triggerRepeat = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 30)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
try {
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($triggerStart,$triggerRepeat) -Settings $settings -Description 'Synchronise Doctorat Fr/AI OS avec la bibliotheque AIOS toutes les 30 minutes.' -Force -ErrorAction Stop | Out-Null
  Write-Host 'Synchronisation automatique Zotero active : ouverture de session et toutes les 30 minutes.'
} catch {
  $startup = [Environment]::GetFolderPath('Startup')
  $launcher = Join-Path $startup 'AIOS-Zotero-Sync.cmd'
  $loopScript = Join-Path $PSScriptRoot 'zotero-autosync-loop.ps1'
  $loopArguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}"' -f $loopScript
  $line = '@echo off' + [Environment]::NewLine + ('start "" /min powershell.exe {0}' -f $loopArguments) + [Environment]::NewLine
  [IO.File]::WriteAllText($launcher,$line,(New-Object Text.UTF8Encoding($false)))
  Write-Host 'Planificateur indisponible : boucle Zotero active au demarrage de session, toutes les 30 minutes.'
}
& $syncScript
