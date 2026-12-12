#requires -Version 7.2
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Plan,[Parameter(Mandatory)][string]$PlanSHA256,
    [Parameter(Mandatory)][int]$DiskNumber,
    [Parameter(Mandatory)][string]$EnvTestReceipt,[Parameter(Mandatory)][string]$EnvTestReceiptSHA256,
    [Parameter(Mandatory)][string]$Output,
    [switch]$AcceptKnownGptNormalization,
    [switch]$ConfirmReferenceBoard,[switch]$ConfirmBridgeOpen,[switch]$ConfirmNormalPowerCycle
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
Import-Module (Join-Path $PSScriptRoot 'MirrorStorage.psm1') -Force -DisableNameChecking
if (-not $ConfirmReferenceBoard -or -not $ConfirmBridgeOpen -or -not $ConfirmNormalPowerCycle) {throw 'This checkpoint requires your physical confirmation of the reference board, open recovery bridge and a completed normal power cycle (no RAM uploader).'}
$p=Read-PinnedJson $Plan $PlanSHA256;Assert-Plan $p
$receipt=Read-PinnedJson $EnvTestReceipt $EnvTestReceiptSHA256
$identity=Get-MirrorIdentity $DiskNumber 'UserArea' $false
Assert-WriteReceipt $receipt $p $PlanSHA256 'EnvTest' $identity
$out=Assert-NewLocalOutput $Output $DiskNumber
$f=Open-MirrorDisk $identity
try {
    Assert-AnchorData $f $p ([bool]$AcceptKnownGptNormalization)
    if ((Get-StreamHash $f 4194304 4096) -cne $p.environment.test_sha256) {throw 'EnvTest did not survive the claimed stock-boot power cycle.'}
} finally {$f.Dispose()}
Assert-SameIdentity $identity (Get-MirrorIdentity $DiskNumber 'UserArea' $false)
$proof=[ordered]@{schema='family-mirror-stock-boot-v1';status='verified';plan_sha256=$PlanSHA256;env_test_receipt_sha256=$EnvTestReceiptSHA256;env_test_sha256=$p.environment.test_sha256;identity=$identity;operator_confirmed_bridge_open=$true;operator_confirmed_normal_power_cycle=$true;observed_utc=[DateTimeOffset]::UtcNow.ToString('o');accept_known_gpt_normalization=[bool]$AcceptKnownGptNormalization}
$sha=Write-NewJson $out $proof
[pscustomobject]@{status='verified';proof_path=$out;proof_sha256=$sha;measured='UMS identity, protected anchors, persisted EnvTest';operator_attested='Recovery bridge open and normal power cycle without RAM upload'}
