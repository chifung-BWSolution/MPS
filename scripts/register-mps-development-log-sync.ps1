param(
  [Parameter(Mandatory = $true)]
  [string]$EnvFile,
  [string]$Sources = 'codex,cursor,opencode'
)
$ErrorActionPreference = 'Stop'
$resolvedEnv = (Resolve-Path -LiteralPath $EnvFile).Path
$nodePath = (Get-Command node.exe -CommandType Application).Source
$scriptPath = Join-Path $PSScriptRoot 'sync-development-command-logs.mjs'

if ($Sources -notmatch '^(codex|cursor|opencode)(,(codex|cursor|opencode))*$') {
  throw '請提供逗號分隔的資料來源 codex、cursor 或 opencode。'
}
$action = New-ScheduledTaskAction -Execute $nodePath -Argument ('--env-file="{0}" "{1}" --sources {2}' -f $resolvedEnv, $scriptPath, $Sources) -WorkingDirectory (Split-Path $PSScriptRoot)
# Hong Kong 09:00 expressed as the Windows machine's local time.
$hongKongNow = [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTimeOffset]::UtcNow, 'China Standard Time')
$hongKongNine = [DateTimeOffset]::new($hongKongNow.Year, $hongKongNow.Month, $hongKongNow.Day, 9, 0, 0, $hongKongNow.Offset)
$trigger = New-ScheduledTaskTrigger -Daily -At $hongKongNine.LocalDateTime
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'MPS Daily Command Log Sync' -Action $action -Trigger $trigger -Settings $settings -Description '同步 MPS 開發指令記錄'
