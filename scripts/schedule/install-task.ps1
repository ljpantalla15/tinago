# Installs the nightly backup as a Windows Scheduled Task (BUILD_PLAN.md 11.9).
# Run in PowerShell from the repository:  powershell -ExecutionPolicy Bypass -File scripts\schedule\install-task.ps1
# Remove it with:                          powershell -ExecutionPolicy Bypass -File scripts\schedule\install-task.ps1 -Uninstall
# Needs Git for Windows (it brings sh and bash) and age on the PATH. Put BACKUP_TARGET=neon and BACKUP_AGE_RECIPIENT=age1...
# in the .env file in the repository first. Not tested on Windows by the author. Run the task once by hand and read backups\backup.log.
param([switch]$Uninstall, [string]$At = '02:00', [string]$TaskName = 'BHC nightly encrypted backup')

if ($Uninstall) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Removed the task '$TaskName'."
  exit 0
}

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$bash = @("$env:ProgramFiles\Git\bin\bash.exe", "${env:ProgramFiles(x86)}\Git\bin\bash.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $bash) { Write-Error 'Git for Windows was not found (bash.exe). Install it first.'; exit 1 }
if (-not (Select-String -Path (Join-Path $repo '.env') -Pattern '^BACKUP_AGE_RECIPIENT=age1' -Quiet -ErrorAction SilentlyContinue)) {
  Write-Warning "BACKUP_AGE_RECIPIENT is not set in $repo\.env yet. The backup will refuse to run until it is."
}

$action = New-ScheduledTaskAction -Execute $bash -Argument "-lc `"cd '$($repo -replace '\\','/')' && sh scripts/backup.sh >> backups/backup-task.log 2>&1`"" -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -Daily -At $At
# StartWhenAvailable: a PC that was off at 02:00 runs the backup when it next starts
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Description 'Encrypted pg_dump of the BHC database with age (BUILD_PLAN.md 11.9).' -Force | Out-Null
Write-Host "Installed '$TaskName' for $At every day. Test it with: Start-ScheduledTask -TaskName '$TaskName'"
