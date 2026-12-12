#requires -Version 7.2
<# RAM transfer only. No flash/erase/disk commands are implemented. CheckOnly never invokes UUU. #>
[CmdletBinding()]
param(
    [ValidateSet('CheckOnly','Inspect','SPL','LoadAndJump')][string]$Stage='CheckOnly',
    [Parameter(Mandatory)][string]$Bundle,
    [Parameter(Mandatory)][string]$ManifestSHA256,
    [Parameter(Mandatory)][string]$Uuu,
    [string]$USBPath,
    [string]$USBLocationPath,
    [string]$StateDirectory,
    [switch]$AllowWritableUserArea
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'RamCommon.psm1') -Force -DisableNameChecking
$checked = Read-RamBundle $Bundle $ManifestSHA256
$Bundle = $checked.Root
$uuuFile = Get-RegularFile $Uuu
Assert-Condition ($uuuFile.Length -eq 1265664 -and (Get-FileSHA $uuuFile.FullName) -ceq 'f6b76a6246befabeadfebdc1cbfe58f35939596caf7b78717ceab599b0c85027') 'Expected the pinned Windows UUU 1.5.243 executable.'
if ($checked.Spec.Writable) {
    Assert-Condition $AllowWritableUserArea.IsPresent 'Writable UMS requires explicit -AllowWritableUserArea; it exposes the entire user area for writing.'
}
if ($Stage -ceq 'CheckOnly') {
    [pscustomobject]@{stage=$Stage;variant=$checked.Manifest.variant;manifest_sha256=$ManifestSHA256;checked=$true;hardware_contacted=$false} | ConvertTo-Json
    return
}
Assert-Condition $IsWindows 'Physical USB stages require native Windows PowerShell 7.2 or newer.'
Assert-Condition (-not [string]::IsNullOrWhiteSpace($env:COMPUTERNAME)) 'Cannot identify this computer.'

function Read-Enumeration {
    $result = & $uuuFile.FullName -lsusb 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) { throw 'UUU enumeration failed.' }
    return $result
}
function Assert-PhysicalUSB([string]$Protocol) {
    # Only the explicit, physically reviewed port may be used. Never select the first device.
    $id = if ($Protocol -ceq 'SDP') {'USB\VID_1FC9&PID_0134\*'} else {'USB\VID_0525&PID_B4A4\*'}
    $devices = @(Get-PnpDevice -PresentOnly | Where-Object {$_.InstanceId -like $id})
    Assert-Condition ($devices.Count -eq 1) 'Expected exactly one matching recovery device; disconnect other recovery devices to make UUU/PnP attribution unambiguous.'
    $atPort = @($devices | Where-Object {
        $paths = @((Get-PnpDeviceProperty -InstanceId $_.InstanceId -KeyName 'DEVPKEY_Device_LocationPaths' -ErrorAction Stop).Data)
        $USBLocationPath -cin $paths
    })
    Assert-Condition ($atPort.Count -eq 1 -and [string]$atPort[0].Status -ceq 'OK') "Expected one healthy $Protocol USB device at the reviewed physical port."
    Assert-UuuListing (Read-Enumeration) $USBPath $Protocol
}
if ($Stage -ceq 'Inspect') {
    Read-Enumeration | Write-Output
    Get-PnpDevice -PresentOnly | Where-Object {$_.InstanceId -like 'USB\VID_1FC9&PID_0134\*' -or $_.InstanceId -like 'USB\VID_0525&PID_B4A4\*'} | ForEach-Object {
        [pscustomobject]@{InstanceId=$_.InstanceId;Status=$_.Status;LocationPaths=(Get-PnpDeviceProperty -InstanceId $_.InstanceId -KeyName 'DEVPKEY_Device_LocationPaths').Data}
    } | Format-List
    return
}
Assert-Condition ($USBPath -cmatch '^[0-9]+:[0-9]+(?:\.[0-9]+)*$') 'Supply the exact UUU USB path from enumeration.'
Assert-Condition ($USBLocationPath -cmatch '^PCIROOT\([0-9A-Fa-f]+\)#.+USB\([0-9]+\)$') 'Supply the reviewed DEVPKEY_Device_LocationPaths path for this physical port.'
Assert-Condition (-not [string]::IsNullOrWhiteSpace($StateDirectory)) 'Supply a private state directory outside the public checkout.'
$state = [IO.Path]::GetFullPath($StateDirectory)
if (-not (Test-Path -LiteralPath $state)) { [void](New-Item -ItemType Directory -Path $state) }
$stateItem = Get-Item -LiteralPath $state -Force
Assert-Condition ($stateItem.PSIsContainer -and ($stateItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0) 'State directory must be an ordinary directory.'
$active = Join-Path $state 'active-spl.json'
$operation = [guid]::NewGuid().ToString()
$log = Join-Path $state ($operation + '.log')

function Invoke-Transfer([string[]]$Arguments) {
    # Recheck bytes immediately before each transfer; a changed bundle must stop the session.
    [void](Read-RamBundle $Bundle $ManifestSHA256)
    Assert-Condition ((Get-FileSHA $uuuFile.FullName) -ceq 'f6b76a6246befabeadfebdc1cbfe58f35939596caf7b78717ceab599b0c85027') 'UUU changed during the session.'
    ('UTC ' + [DateTimeOffset]::UtcNow.ToString('o') + ' UUU ' + ($Arguments -join ' ')) | Add-Content -LiteralPath $log
    $result = & $uuuFile.FullName @Arguments 2>&1
    $code = $LASTEXITCODE
    $result | Tee-Object -FilePath $log -Append | Out-Host
    if ($code -ne 0) { throw "UUU returned $code. Stopped before later commands." }
}
function Write-NewJson([string]$Path, $Object) {
    $text = ($Object | ConvertTo-Json -Depth 12) + "`n"
    $stream = [IO.File]::Open($Path, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try { $bytes = [Text.UTF8Encoding]::new($false).GetBytes($text); $stream.Write($bytes,0,$bytes.Length); $stream.Flush($true) } finally { $stream.Dispose() }
}
Push-Location -LiteralPath $checked.Root
try {
    if ($Stage -ceq 'SPL') {
        Assert-Condition (-not (Test-Path -LiteralPath $active)) 'An active SPL session exists. Use a fresh state directory after a deliberate recovery power cycle.'
        Assert-PhysicalUSB 'SDP'
        Invoke-Transfer @('-m',$USBPath,'-t','20','-T','20','SDP:','boot','-f','spl_0-60k.img')
        $record = [ordered]@{schema='family-mirror-spl-session-v1';session_id=$operation;computer_name=$env:COMPUTERNAME;usb_location_path=$USBLocationPath;uuu_usb_path=$USBPath;manifest_sha256=$ManifestSHA256;completed_utc=[DateTimeOffset]::UtcNow.ToString('o')}
        Write-NewJson $active $record
        Write-Output 'SPL acknowledged. Inspect SDPV enumeration before LoadAndJump.'
    } else {
        [void](Get-RegularFile $active)
        $record = Get-Content -LiteralPath $active -Raw | ConvertFrom-Json
        Assert-SplRecord $record $env:COMPUTERNAME $USBLocationPath $USBPath $ManifestSHA256 ([DateTimeOffset]::UtcNow)
        Assert-PhysicalUSB 'SDPV'
        # Consume before the first payload: failed/partial transfers cannot reuse the session.
        Move-Item -LiteralPath $active -Destination (Join-Path $state ($record.session_id + '-consumed.json')) -ErrorAction Stop
        foreach ($name in $checked.Addresses.Keys) {
            if ($name -ceq 'spl_0-60k.img') { continue }
            Assert-PhysicalUSB 'SDPV'
            Invoke-Transfer @('-m',$USBPath,'-t','20','-T','20','SDPV:','write','-f',$name,'-addr',$checked.Addresses[$name])
        }
        Assert-PhysicalUSB 'SDPV'
        Invoke-Transfer @('-m',$USBPath,'-t','20','-T','20','SDPV:','jump','-addr','0x40000000')
        $receipt = [ordered]@{schema='family-mirror-ram-transfer-v1';session_id=$record.session_id;computer_name=$env:COMPUTERNAME;usb_location_path=$USBLocationPath;uuu_usb_path=$USBPath;manifest_sha256=$ManifestSHA256;variant=$checked.Manifest.variant;region=$checked.Spec.Region;writable=$checked.Spec.Writable;completed_utc=[DateTimeOffset]::UtcNow.ToString('o');status='ram-jump-acknowledged-not-ums-verified';payloads=$checked.Manifest.payloads}
        $path = Join-Path $state ($operation + '-ram-transfer.json')
        Write-NewJson $path $receipt
        [pscustomobject]@{receipt=$path;sha256=(Get-FileSHA $path);status=$receipt.status;next='Independently inspect the UMS disk; this receipt does not prove storage identity or boot success.'} | ConvertTo-Json
    }
} finally { Pop-Location }
