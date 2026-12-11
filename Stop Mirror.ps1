$ErrorActionPreference = 'Stop'
$pidFile = Join-Path $env:LOCALAPPDATA 'FamilyMirror/server.pid'
if (-not (Test-Path -LiteralPath $pidFile)) { Write-Output 'No launcher-owned mirror process was found.'; exit }
$mirrorProcessId = [int](Get-Content -LiteralPath $pidFile)
$mirrorProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $mirrorProcessId"
$expectedScript = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'server.mjs'))
if ($mirrorProcess -and $mirrorProcess.Name -eq 'node.exe' -and $mirrorProcess.CommandLine.Contains($expectedScript)) {
    Stop-Process -Id $mirrorProcessId
    Remove-Item -LiteralPath $pidFile
    Write-Output 'Family Mirror stopped.'
} else { Write-Output 'The recorded process is not this mirror. Nothing was stopped.' }
