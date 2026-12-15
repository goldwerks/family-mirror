param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$mirrorRoot = $PSScriptRoot
$mirrorData = Join-Path $env:LOCALAPPDATA 'FamilyMirror'
$mirrorUrl = 'http://127.0.0.1:8792'
$alreadyRunning = $false
try { $health = Invoke-RestMethod -Uri "$mirrorUrl/health" -TimeoutSec 2; $alreadyRunning = $health.app -eq 'FamilyMirror' } catch {}
if (-not $alreadyRunning) {
    $mirrorNode = (Get-Command node.exe -ErrorAction Stop).Source
    if (-not (Test-Path -LiteralPath (Join-Path $mirrorRoot 'node_modules/google-auth-library'))) { throw 'Run npm install in the FamilyMirror folder first.' }
    New-Item -ItemType Directory -Force -Path $mirrorData | Out-Null
    $scriptPath = Join-Path $mirrorRoot 'server.mjs'
    # Phone controls are offered only on an active Windows Private network.
    $mirrorPrivateInterfaces = @(Get-NetConnectionProfile -ErrorAction SilentlyContinue | Where-Object { $_.NetworkCategory -eq 'Private' -and $_.IPv4Connectivity -ne 'Disconnected' })
    $mirrorPhoneAddress = $mirrorPrivateInterfaces | ForEach-Object { Get-NetIPAddress -InterfaceIndex $_.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue } | Where-Object { $_.AddressState -eq 'Preferred' -and $_.IPAddress -notlike '169.254.*' -and $_.IPAddress -notlike '127.*' } | Select-Object -First 1 -ExpandProperty IPAddress
    $mirrorPreviousPhoneHost = $env:MIRROR_PHONE_HOST
    $env:MIRROR_PHONE_HOST = if ($mirrorPhoneAddress) { $mirrorPhoneAddress } else { 'off' }
    $mirrorProcess = Start-Process -FilePath $mirrorNode -ArgumentList @(('"' + $scriptPath + '"')) -WorkingDirectory $mirrorRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $mirrorData 'server-out.log') -RedirectStandardError (Join-Path $mirrorData 'server-err.log') -PassThru
    $mirrorProcess.Id | Set-Content -LiteralPath (Join-Path $mirrorData 'server.pid')
    $env:MIRROR_PHONE_HOST = $mirrorPreviousPhoneHost
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        try { $health = Invoke-RestMethod -Uri "$mirrorUrl/health" -TimeoutSec 1; if ($health.app -eq 'FamilyMirror') { $alreadyRunning = $true; break } } catch {}
        Start-Sleep -Milliseconds 300
    }
    if (-not $alreadyRunning) { throw 'Mirror did not start. Check the logs in %LOCALAPPDATA%\FamilyMirror.' }
}
if (-not $NoBrowser) { Start-Process $mirrorUrl }
Write-Output "Family Mirror is running at $mirrorUrl"
