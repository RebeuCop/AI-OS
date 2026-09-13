$ErrorActionPreference = 'Stop'
$taskName = 'AIOS PreLogin Core'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw "Exécutez ce script en tant qu'administrateur."
}
Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
Write-Host 'Tache de demarrage avant connexion supprimee. Le demarrage classique apres connexion reste inchange.'
