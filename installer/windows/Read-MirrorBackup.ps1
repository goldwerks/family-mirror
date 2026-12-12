#requires -Version 7.2
[CmdletBinding()]
param(
    [ValidateSet('Inspect','Copy')][string]$Mode='Inspect',
    [int]$DiskNumber=-1,
    [ValidateSet('UserArea','Boot0','Boot1')][string]$Region='UserArea',
    [string]$RamManifest,[string]$RamManifestSHA256,
    [string]$RamReceipt,[string]$RamReceiptSHA256,
    [string]$Inspection,[string]$InspectionSHA256,
    [string]$Output,
    [switch]$ConfirmReferenceBoard
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
Import-Module (Join-Path $PSScriptRoot 'MirrorStorage.psm1') -Force -DisableNameChecking

# The no-argument command inventories metadata only. It neither opens a disk nor
# changes a disk's online/read-only state. The operator must choose one number.
if ($Mode -ceq 'Inspect' -and $DiskNumber -eq -1) {
    Get-Disk | Where-Object BusType -EQ USB | Select-Object Number,FriendlyName,Size,PartitionStyle,IsReadOnly,IsBoot,IsSystem
    return
}
if (-not $ConfirmReferenceBoard) {throw 'Confirm the physical BOE M1.1/EVT A08 board and reference guide with -ConfirmReferenceBoard.'}
$manifest=Read-PinnedJson $RamManifest $RamManifestSHA256
$ram=Read-PinnedJson $RamReceipt $RamReceiptSHA256
$identity=Get-MirrorIdentity $DiskNumber $Region $true
Assert-RamBinding $manifest $ram $identity $RamManifestSHA256 $Region $false
$source=$null;$dest=$null
try {
    if ($Mode -ceq 'Inspect') {
        $out=Assert-NewLocalOutput $Output $DiskNumber
        $source=Open-MirrorDisk $identity
        $first=Get-BytesHash (Read-ExactRange $source 0 512)
        $source.Dispose();$source=$null
        Assert-SameIdentity $identity (Get-MirrorIdentity $DiskNumber $Region $true)
        $record=[ordered]@{schema='family-mirror-backup-inspection-v1';observed_utc=[DateTimeOffset]::UtcNow.ToString('o');identity=$identity;first_sector_sha256=$first;ram_manifest_sha256=$RamManifestSHA256;ram_transfer_receipt_sha256=$RamReceiptSHA256}
        $sha=Write-NewJson $out $record
        [pscustomobject]@{region=$Region;bytes=$identity.size;write_protected=$true;inspection_path=$out;inspection_sha256=$sha;next='Review the private identity file, then explicitly select Copy with this SHA-256.'}
        return
    }
    $selected=Read-PinnedJson $Inspection $InspectionSHA256
    if ($selected.schema -cne 'family-mirror-backup-inspection-v1' -or $selected.ram_manifest_sha256 -cne $RamManifestSHA256 -or $selected.ram_transfer_receipt_sha256 -cne $RamReceiptSHA256) {throw 'Inspection does not bind these RAM artifacts.'}
    Assert-SameIdentity $selected.identity $identity
    $age=Get-AgeMinutes $selected.observed_utc
    if ($age -lt 0 -or $age -gt 30) {throw 'Inspect this device again; selection is older than 30 minutes.'}
    $out=Assert-NewLocalOutput $Output $DiskNumber ([long]$identity.size)
    $partial=Assert-NewLocalOutput ($out+'.partial') $DiskNumber ([long]$identity.size)
    $receiptPath=Assert-NewLocalOutput ($out+'.receipt.json') $DiskNumber
    $started=[DateTimeOffset]::UtcNow.ToString('o')
    $source=Open-MirrorDisk $identity
    if ((Get-BytesHash (Read-ExactRange $source 0 512)) -cne $selected.first_sector_sha256) {throw 'Source changed since inspection.'}
    $dest=[IO.FileStream]::new($partial,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None,4194304,[IO.FileOptions]::SequentialScan)
    $firstHash=Get-StreamHash $source 0 ([long]$identity.size) $dest
    $dest.Flush($true);$dest.Dispose();$dest=$null;$source.Dispose();$source=$null
    Assert-SameIdentity $identity (Get-MirrorIdentity $DiskNumber $Region $true)
    $source=Open-MirrorDisk $identity
    $secondHash=Get-StreamHash $source 0 ([long]$identity.size)
    $source.Dispose();$source=$null
    Assert-SameIdentity $identity (Get-MirrorIdentity $DiskNumber $Region $true)
    $saved=[IO.FileStream]::new($partial,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
    try {if($saved.Length -ne [long]$identity.size){throw 'Stored image has the wrong length.'};$savedHash=Get-StreamHash $saved 0 $saved.Length} finally {$saved.Dispose()}
    if ($firstHash -cne $secondHash -or $firstHash -cne $savedHash) {throw 'The two independent device reads and stored image disagree. Partial image retained; no success receipt created.'}
    [IO.File]::Move($partial,$out)
    $receipt=[ordered]@{schema='family-mirror-backup-v1';status='verified';region=$Region;bytes=[long]$identity.size;image_path=$out;first_source_sha256=$firstHash;second_source_sha256=$secondHash;stored_image_sha256=$savedHash;started_utc=$started;completed_utc=[DateTimeOffset]::UtcNow.ToString('o');identity=$identity;ram_manifest_sha256=$RamManifestSHA256;ram_transfer_receipt_sha256=$RamReceiptSHA256;windows_write_protection=$true}
    $receiptHash=Write-NewJson $receiptPath $receipt
    [pscustomobject]@{status='verified';region=$Region;image_path=$out;image_sha256=$savedHash;receipt_path=$receiptPath;receipt_sha256=$receiptHash}
} finally {if($null -ne $source){$source.Dispose()};if($null -ne $dest){$dest.Dispose()}}
