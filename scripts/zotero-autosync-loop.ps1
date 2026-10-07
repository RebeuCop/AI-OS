$ErrorActionPreference = 'Continue'
$syncScript = Join-Path $PSScriptRoot 'sync-zotero.ps1'
$mutex = New-Object Threading.Mutex($false, 'Local\AIOS-Zotero-Autosync')
$acquired = $false
try { $acquired = $mutex.WaitOne(0) }
catch [Threading.AbandonedMutexException] { $acquired = $true }
if (-not $acquired) { exit 0 }
try {
  $requestPath = 'Z:\AIOS\07_MEMOIRE\ZOTERO_SYNC\sync-request.json'
  $nextScheduled = Get-Date
  while ($true) {
    $requested = Test-Path -LiteralPath $requestPath
    if ($requested -or (Get-Date) -ge $nextScheduled) {
      $completed = $false
      try { & $syncScript | Out-Null; $completed = ($LASTEXITCODE -eq 0) } catch { $completed = $false }
      if ($requested -and $completed) { Remove-Item -LiteralPath $requestPath -Force -ErrorAction SilentlyContinue }
      $nextScheduled = (Get-Date).AddMinutes(30)
    }
    Start-Sleep -Seconds 10
  }
} finally {
  $mutex.ReleaseMutex()
  $mutex.Dispose()
}
