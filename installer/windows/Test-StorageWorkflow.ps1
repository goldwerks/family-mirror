#requires -Version 7.2
# Invoked by Test-StorageGuards.ps1; exercises the actual writer script after
# replacing only its Windows/device boundary and expensive backup-file reader.
# No test-mode backdoor is present in the shipped writer.
param([Parameter(Mandatory)]$FixturePlan,[Parameter(Mandatory)][byte[]]$EnvironmentBytes,[Parameter(Mandatory)]$FixtureIdentity)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$temp=Join-Path ([IO.Path]::GetTempPath()) ('mirror-workflow-test-'+[guid]::NewGuid().ToString('N'))
$null=[IO.Directory]::CreateDirectory($temp)
$script:raw=[FamilyMirror.TestSparseStream]::new(15758000128L)
$script:original=[FamilyMirror.TestSparseStream]::new(15758000128L)
$script:opens=0;$script:writeOpens=0;$script:unit=$FixtureIdentity
function Get-MirrorIdentity {param($DiskNumber,$Region,$ReadOnly) if($DiskNumber -ne 7 -or $Region -cne 'UserArea' -or $ReadOnly){throw 'bad fixture identity request'};return $script:unit}
function Open-MirrorDisk {param($Identity,[bool]$Write=$false) Assert-SameIdentity $script:unit $Identity;$script:opens++;if($Write){$script:writeOpens++};return $script:raw}
function Open-VerifiedBackups {param($Plan) return [pscustomobject]@{path=(Join-Path $temp 'backup-marker');stream=$script:original;receipt=[pscustomobject]@{identity=$script:unit}}}
function Assert-FileOffTarget {param($Path,$DiskNumber) if($DiskNumber -ne 7){throw 'bad fixture disk'}}
function Assert-NewLocalOutput {param($Path,$DiskNumber,$RequiredBytes=0) if(-not $Path.StartsWith($temp,[StringComparison]::Ordinal) -or [IO.File]::Exists($Path)){throw 'bad fixture output'};return $Path}
function Get-Disk {throw 'REAL DISK ENUMERATION FORBIDDEN IN TEST'}
function Lock-MirrorVolumes {throw 'EnvTest must not lock partition volumes'}
try {
    [IO.File]::WriteAllBytes((Join-Path $temp 'env-test.bin'),$EnvironmentBytes)
    $planPath=Join-Path $temp 'plan.json';$planHash=Write-NewJson $planPath $FixturePlan
    $manifest=[pscustomobject]@{schema='family-mirror-ram-bundle-v1';variant='writable-UserArea';region='UserArea';writable=$true}
    $manifestPath=Join-Path $temp 'ram.json';$manifestHash=Write-NewJson $manifestPath $manifest
    $receipt=[pscustomobject]@{schema='family-mirror-ram-transfer-v1';status='ram-jump-acknowledged-not-ums-verified';variant='writable-UserArea';region='UserArea';writable=$true;manifest_sha256=$manifestHash;computer_name=$FixtureIdentity.computer_name;usb_location_path=$FixtureIdentity.usb_location_paths[0];completed_utc=[DateTimeOffset]::UtcNow.ToString('o')}
    $ramPath=Join-Path $temp 'ram-receipt.json';$ramHash=Write-NewJson $ramPath $receipt
    $text=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'Write-MirrorInstall.ps1'))
    $text=[regex]::Replace($text,'(?m)^Import-Module .*$', '# Module is already loaded; boundary functions are mocked in this test scope.')
    $writer=[scriptblock]::Create($text)
    $common=@{Plan=$planPath;PlanSHA256=$planHash;Stage='EnvTest';DiskNumber=7;ConfirmReferenceBoard=$true;RamManifest=$manifestPath;RamManifestSHA256=$manifestHash;RamReceipt=$ramPath;RamReceiptSHA256=$ramHash}
    $planned=& $writer @common
    if($planned.mode -cne 'Plan' -or $script:opens -ne 0){throw 'Default Plan opened a device.'}
    Write-Host 'PASS actual writer defaults to Plan without device opens'
    $inspectPath=Join-Path $temp 'inspection.json'
    $inspected=& $writer @common -Mode Inspect -Output $inspectPath
    if($script:writeOpens -ne 0 -or $script:raw.WriteCalls -ne 0){throw 'Inspect performed a write.'}
    Write-Host 'PASS actual Inspect opens only read handles and writes no device bytes'
    $out=Join-Path $temp 'write.json'
    $rejected=$false;try{& $writer @common -Mode Write -Inspection $inspectPath -InspectionSHA256 $inspected.inspection_sha256 -Output $out | Out-Null}catch{$rejected=$true}
    if(-not $rejected -or $script:writeOpens -ne 0){throw 'Missing confirmation did not fail before write open.'}
    Write-Host 'PASS actual Write rejects missing explicit confirmation before write handle'
    $written=& $writer @common -Mode Write -ConfirmWrite -Inspection $inspectPath -InspectionSHA256 $inspected.inspection_sha256 -Output $out
    if($written.status -cne 'verified' -or $script:raw.Written -ne 4096 -or $script:writeOpens -ne 1){throw 'EnvTest stage failed bounded write/receipt checks.'}
    $check=Read-PinnedJson $out $written.receipt_sha256
    Assert-WriteReceipt $check $FixturePlan $planHash 'EnvTest' $FixtureIdentity
    Write-Host 'PASS actual EnvTest writes exact 4KiB and produces verified receipt after reopened readback'
    $writes=$script:raw.Written;$rejected=$false
    try{& $writer @common -Mode Write -ConfirmWrite -Inspection $inspectPath -InspectionSHA256 $inspected.inspection_sha256 -Output (Join-Path $temp 'replay.json') | Out-Null}catch{$rejected=$true}
    if(-not $rejected -or $script:raw.Written -ne $writes){throw 'Completed EnvTest stage was replayed.'}
    Write-Host 'PASS completed EnvTest cannot silently replay over the test environment'
} finally {
    $script:raw.Dispose();$script:original.Dispose()
    # Exact private fixture directory created by this test; file-only cleanup.
    foreach($file in [IO.Directory]::EnumerateFiles($temp)){[IO.File]::Delete($file)}
    [IO.Directory]::Delete($temp)
}
