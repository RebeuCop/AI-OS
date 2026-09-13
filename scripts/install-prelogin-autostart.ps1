$ErrorActionPreference = 'Stop'
$taskName = 'AIOS PreLogin Core'
$launcher = 'Z:\AIOS\06_ASSISTANTS\07_TOOLS\aios_gateway\scripts\start-aios-prelogin.ps1'
$installLog = 'Z:\AIOS\00_PILOTAGE\INSTALLATION_PRECONNEXION.log'

function Stop-WithMessage([string]$Message) {
  "$(Get-Date -Format o) ERROR $Message" | Add-Content -LiteralPath $installLog -Encoding UTF8
  Write-Host ''
  Write-Host 'INSTALLATION NON TERMINEE' -ForegroundColor Red
  Write-Host $Message -ForegroundColor Yellow
  Write-Host 'Appuyez sur Entrée pour fermer.'
  Read-Host | Out-Null
  exit 1
}

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Stop-WithMessage "Ouvrez cet installateur avec Exécuter en tant qu'administrateur."
}
if (-not (Test-Path -LiteralPath $launcher)) { Stop-WithMessage "Lanceur absent : $launcher" }

Write-Host ''
Write-Host 'AIOS - demarrage avant connexion Windows' -ForegroundColor Cyan
Write-Host 'Saisissez le mot de passe Windows reel de votre compte, pas le code PIN.' -ForegroundColor Yellow
Write-Host 'Le mot de passe sera transmis au Planificateur Windows puis efface de la memoire du script.'
$defaultUser = "$env:USERDOMAIN\$env:USERNAME"
$credential = Get-Credential -UserName $defaultUser -Message 'Compte Windows utilisé pour AIOS avant connexion'
if ($null -eq $credential) { throw 'Installation annulée.' }

$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$launcher`""
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 2) -ExecutionTimeLimit ([TimeSpan]::Zero)

$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($credential.Password)
try {
  $plainPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  $taskPrincipal = New-ScheduledTaskPrincipal -UserId $credential.UserName -LogonType Password -RunLevel Highest
  $task = New-ScheduledTask -Action $action -Trigger $trigger -Settings $settings -Principal $taskPrincipal -Description 'Démarre le noyau AIOS, Ollama, Telegram et les interfaces web avant ouverture de session.'
  try {
    Register-ScheduledTask -TaskName $taskName -InputObject $task -User $credential.UserName -Password $plainPassword -Force | Out-Null
  }
  catch {
    Stop-WithMessage "Echec du Planificateur Windows : $($_.Exception.Message) Verifiez que vous utilisez le mot de passe Windows ou Microsoft, pas le PIN."
  }
}
finally {
  if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
  $plainPassword = $null
  $credential = $null
}

Start-ScheduledTask -TaskName $taskName
Start-Sleep -Seconds 4
$installed = Get-ScheduledTask -TaskName $taskName
$info = Get-ScheduledTaskInfo -TaskName $taskName
Write-Host ''
Write-Host 'Installation terminee.' -ForegroundColor Green
Write-Host "Tache : $taskName"
Write-Host "Etat : $($installed.State)"
Write-Host "Dernier resultat : $($info.LastTaskResult)"
Write-Host "Les services graphiques et le microphone Jarvis resteront disponibles après ouverture de session."
"$(Get-Date -Format o) PASS tache $taskName creee pour $($installed.Principal.UserId) avec LogonType $($installed.Principal.LogonType)" | Add-Content -LiteralPath $installLog -Encoding UTF8
Write-Host 'Appuyez sur Entrée pour fermer.'
Read-Host | Out-Null
