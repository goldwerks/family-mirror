#requires -Version 7.2
<# Offline test only: imports pure validation, never the launcher or UUU. #>
[CmdletBinding()]
param([string]$Bundle, [string]$ManifestSHA256)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'RamCommon.psm1') -Force -DisableNameChecking
$script:checks = 0
function Pass([scriptblock]$Body) { & $Body; $script:checks++ }
function Reject([scriptblock]$Body) {
    $rejected = $false
    try { & $Body } catch { $rejected = $true }
    if (-not $rejected) { throw 'Expected the guard to reject this fixture.' }
    $script:checks++
}
$temp = Join-Path ([IO.Path]::GetTempPath()) ('mirror-ram-guards-' + [guid]::NewGuid())
[void][IO.Directory]::CreateDirectory($temp)
try {
    $file = Join-Path $temp 'ordinary.txt'
    [IO.File]::WriteAllText($file,'fixture')
    Pass { Assert-Condition ((Get-RegularFile $file).Length -eq 7) 'Regular file validation failed.' }
    Pass { Assert-Condition ((Get-FileSHA $file) -cmatch '^[0-9a-f]{64}$') 'SHA formatting failed.' }
    Reject { Get-RegularFile $temp }
    foreach ($name in @('readonly-UserArea','readonly-Boot0','readonly-Boot1','writable-UserArea')) {
        Pass { [void](Get-VariantSpec $name) }
    }
    Reject { Get-VariantSpec 'writable-Boot0' }
    Pass { Assert-UuuListing "Path Chip Pro Vid Pid`n1:2 MX8MM SDP: 1FC9 0134`n" '1:2' 'SDP' }
    Pass { Assert-UuuListing "1:2.3 SPL1 SDPV: 0525 B4A4`n" '1:2.3' 'SDPV' }
    Reject { Assert-UuuListing "1:2 MX8MM SDP: 1FC9 0134`n1:2 MX8MM SDP: 1FC9 0134`n" '1:2' 'SDP' }
    Reject { Assert-UuuListing "1:20 MX8MM SDP: 1FC9 0134`n" '1:2' 'SDP' }
    Reject { Assert-UuuListing "1:2 SPL1 SDPV: 0525 B4A4`n" '1:2' 'SDP' }
    Reject { Assert-UuuListing "1:2 MX8MM SDP: 1FC9 0134`n" '1:2; command' 'SDP' }
    $now = [DateTimeOffset]::UtcNow
    $record = [pscustomobject]@{schema='family-mirror-spl-session-v1';session_id=[guid]::NewGuid().ToString();computer_name='TEST-PC';usb_location_path='TEST-PORT';uuu_usb_path='1:2';manifest_sha256=('a'*64);completed_utc=$now.AddMinutes(-1).ToString('o')}
    Pass { Assert-SplRecord $record 'TEST-PC' 'TEST-PORT' '1:2' ('a'*64) $now }
    Pass { Assert-SplRecord ($record | ConvertTo-Json | ConvertFrom-Json) 'TEST-PC' 'TEST-PORT' '1:2' ('a'*64) $now }
    Reject { Assert-SplRecord $record 'OTHER-PC' 'TEST-PORT' '1:2' ('a'*64) $now }
    Reject { Assert-SplRecord $record 'TEST-PC' 'OTHER-PORT' '1:2' ('a'*64) $now }
    Reject { Assert-SplRecord $record 'TEST-PC' 'TEST-PORT' '1:3' ('a'*64) $now }
    Reject { Assert-SplRecord $record 'TEST-PC' 'TEST-PORT' '1:2' ('b'*64) $now }
    Reject { Assert-SplRecord $record 'TEST-PC' 'TEST-PORT' '1:2' ('a'*64) $now.AddMinutes(31) }
    Reject { Assert-SplRecord $record 'TEST-PC' 'TEST-PORT' '1:2' ('a'*64) $now.AddMinutes(-2) }
    $record.session_id = [guid]::Empty.ToString()
    Reject { Assert-SplRecord $record 'TEST-PC' 'TEST-PORT' '1:2' ('a'*64) $now }
    Reject { Read-RamBundle $temp 'invalid' }
    $manifest = Join-Path $temp 'ram-manifest.json'
    [IO.File]::WriteAllText($manifest,'{}')
    Reject { Read-RamBundle $temp ('a'*64) }
    Reject { Read-RamBundle $temp (Get-FileSHA $manifest) }
    if ($Bundle) {
        Pass { [void](Read-RamBundle $Bundle $ManifestSHA256) }
        Reject { Read-RamBundle $Bundle ('0'*64) }
    }
    Write-Output "$script:checks offline RAM guard checks passed; no hardware contacted."
} finally {
    # Only the freshly created test directory is removed. Never remove caller input.
    $resolved = [IO.Path]::GetFullPath($temp)
    $parent = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
    if (-not $resolved.StartsWith($parent,[StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetFileName($resolved) -notlike 'mirror-ram-guards-*') { throw 'Unsafe test cleanup path.' }
    Remove-Item -LiteralPath $resolved -Recurse -Force
}
