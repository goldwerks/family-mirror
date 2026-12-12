#requires -Version 7.2
[CmdletBinding()]
param(
    [ValidateSet('Plan','Inspect','Write')][string]$Mode='Plan',
    [ValidateSet('EnvTest','Rootfs','Boot','EnvFinal')][string]$Stage='EnvTest',
    [Parameter(Mandatory)][string]$Plan,[Parameter(Mandatory)][string]$PlanSHA256,
    [int]$DiskNumber=-1,
    [string]$Inspection,[string]$InspectionSHA256,
    [string[]]$PriorReceipts=@(),[string[]]$PriorReceiptSHA256=@(),
    [string]$StockBootProof,[string]$StockBootProofSHA256,
    [string]$RamManifest,[string]$RamManifestSHA256,[string]$RamReceipt,[string]$RamReceiptSHA256,
    [string]$Output,
    [switch]$AcceptKnownGptNormalization,
    [switch]$ConfirmReferenceBoard,[switch]$ConfirmWrite
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
Import-Module (Join-Path $PSScriptRoot 'MirrorStorage.psm1') -Force -DisableNameChecking
$planFile=Assert-LocalFile $Plan
$p=Read-PinnedJson $planFile $PlanSHA256
Assert-Plan $p
$payload=$null;$backups=@();$target=$null;$locks=@();$intentWritten=$false;$out=$null
try {
    # All files are fully hashed before opening any raw disk, even for Plan mode.
    # Open file handles deny writers while their contents authorize this stage.
    $backups=@(Open-VerifiedBackups $p)
    Assert-PlanBackupAnchors $p $backups[0].stream
    $payload=Open-PlanPayload $planFile $p $Stage
    $spec=$payload.spec
    if ($Mode -ceq 'Plan') {
        [pscustomobject]@{mode='Plan';stage=$Stage;offset=$spec.offset;bytes=$spec.bytes;payload_sha256=$spec.sha256;plan_sha256=$PlanSHA256;backups='all three full hashes verified';device_opened=$false;next='Inspect the explicitly selected reference mirror before Write.'}
        return
    }
    if (-not $ConfirmReferenceBoard) {throw 'Confirm physical BOE M1.1/EVT A08 hardware with -ConfirmReferenceBoard.'}
    if ($Mode -ceq 'Write' -and -not $ConfirmWrite) {throw 'Write requires explicit -ConfirmWrite. Plan and Inspect never write to the mirror.'}
    $identity=Get-MirrorIdentity $DiskNumber 'UserArea' $false
    Assert-SameUnit $backups[0].receipt.identity $identity
    foreach($file in @($planFile,$payload.path)+@($backups | ForEach-Object {$_.path})){Assert-FileOffTarget $file $DiskNumber}
    $out=Assert-NewLocalOutput $Output $DiskNumber
    $prior=@{}
    if ($PriorReceipts.Count -ne $PriorReceiptSHA256.Count) {throw 'Every prior receipt requires its independently selected SHA-256.'}
    for($i=0;$i -lt $PriorReceipts.Count;$i++) {
        $r=Read-PinnedJson $PriorReceipts[$i] $PriorReceiptSHA256[$i]
        $name=[string]$r.stage
        if ($name -cnotin @('EnvTest','Rootfs','Boot') -or $prior.ContainsKey($name)) {throw 'Unexpected or duplicate prerequisite receipt.'}
        Assert-WriteReceipt $r $p $PlanSHA256 $name $identity
        $prior[$name]=[pscustomobject]@{receipt=$r;sha256=$PriorReceiptSHA256[$i]}
    }
    $needed=@(switch ($Stage) {'EnvTest' {@()} 'Rootfs' {@('EnvTest')} 'Boot' {@('EnvTest','Rootfs')} 'EnvFinal' {@('EnvTest','Rootfs','Boot')}})
    foreach($name in $needed){if(-not $prior.ContainsKey($name)){throw "Missing verified $name prerequisite receipt."}}
    if ($prior.Count -ne @($needed).Count) {throw 'Only the exact prerequisite receipt chain for this stage is accepted.'}
    if ($Stage -ceq 'EnvTest') {
        $m=Read-PinnedJson $RamManifest $RamManifestSHA256;$r=Read-PinnedJson $RamReceipt $RamReceiptSHA256
        Assert-RamBinding $m $r $identity $RamManifestSHA256 'UserArea' $true
    } else {
        $proof=Read-PinnedJson $StockBootProof $StockBootProofSHA256
        if ($proof.schema -cne 'family-mirror-stock-boot-v1' -or $proof.status -cne 'verified' -or $proof.plan_sha256 -cne $PlanSHA256 -or $proof.env_test_receipt_sha256 -cne $prior['EnvTest'].sha256 -or $proof.env_test_sha256 -cne $p.environment.test_sha256 -or -not $proof.operator_confirmed_bridge_open -or -not $proof.operator_confirmed_normal_power_cycle) {throw 'The tested stock-boot environment has not been confirmed for this plan.'}
        Assert-SameUnit $proof.identity $identity
        if($proof.operator_confirmed_bridge_open -isnot [bool] -or $proof.operator_confirmed_normal_power_cycle -isnot [bool]){throw 'Physical attestations must be JSON booleans.'}
        $age=Get-AgeMinutes $proof.observed_utc
        if($age -lt 0 -or $age -gt 30){throw 'Stock-boot proof is older than 30 minutes. Repeat the normal power-cycle checkpoint.'}
    }
    function Assert-CurrentStage([IO.Stream]$Stream) {
        Assert-AnchorData $Stream $p ([bool]$AcceptKnownGptNormalization)
        $expected=if($Stage -ceq 'EnvTest'){$p.environment.original_sha256}else{$p.environment.test_sha256}
        if ((Get-StreamHash $Stream 4194304 4096) -cne $expected) {throw 'The environment is not the required previous stage. Stop; do not replay a completed stage.'}
        # Recheck installed predecessors, not just their receipts.
        foreach($n in @('Rootfs','Boot')) {
            if($prior.ContainsKey($n)){$s=Get-StageSpec $p $n;if((Get-StreamHash $Stream $s.offset $s.bytes) -cne $s.sha256){throw "Installed $n predecessor differs from its full verified payload."}}
        }
    }
    $target=Open-MirrorDisk $identity
    Assert-CurrentStage $target
    $before=Read-ExactRange $target ($spec.offset-512) 512
    $after=Read-ExactRange $target ($spec.offset+$spec.bytes) 512
    $target.Dispose();$target=$null
    Assert-SameIdentity $identity (Get-MirrorIdentity $DiskNumber 'UserArea' $false)
    if ($Mode -ceq 'Inspect') {
        $record=[ordered]@{schema='family-mirror-write-inspection-v1';observed_utc=[DateTimeOffset]::UtcNow.ToString('o');plan_sha256=$PlanSHA256;stage=$Stage;identity=$identity;accept_known_gpt_normalization=[bool]$AcceptKnownGptNormalization;guard_before_sha256=(Get-BytesHash $before);guard_after_sha256=(Get-BytesHash $after)}
        $sha=Write-NewJson $out $record
        [pscustomobject]@{stage=$Stage;offset=$spec.offset;bytes=$spec.bytes;inspection_path=$out;inspection_sha256=$sha;device_written=$false}
        return
    }
    $selected=Read-PinnedJson $Inspection $InspectionSHA256
    if ($selected.schema -cne 'family-mirror-write-inspection-v1' -or $selected.stage -cne $Stage -or $selected.plan_sha256 -cne $PlanSHA256 -or [bool]$selected.accept_known_gpt_normalization -ne [bool]$AcceptKnownGptNormalization -or $selected.guard_before_sha256 -cne (Get-BytesHash $before) -or $selected.guard_after_sha256 -cne (Get-BytesHash $after)) {throw 'Inspection does not authorize this exact stage and observed state.'}
    Assert-SameIdentity $selected.identity $identity
    $age=Get-AgeMinutes $selected.observed_utc
    if ($age -lt 0 -or $age -gt 30) {throw 'Write inspection is stale; inspect again.'}
    $intentPath=Assert-NewLocalOutput ($out+'.intent.json') $DiskNumber
    $failurePath=Assert-NewLocalOutput ($out+'.failed.json') $DiskNumber
    # Raw writes into mounted volumes are refused unless their exact extents can
    # be locked and dismounted. No automount policy or drive setting is changed.
    if ($Stage -cne 'EnvTest') {$locks=@(Lock-MirrorVolumes $identity)}
    Assert-SameIdentity $identity (Get-MirrorIdentity $DiskNumber 'UserArea' $false)
    $target=Open-MirrorDisk $identity $true
    Assert-CurrentStage $target
    if ((Get-BytesHash (Read-ExactRange $target ($spec.offset-512) 512)) -cne (Get-BytesHash $before) -or (Get-BytesHash (Read-ExactRange $target ($spec.offset+$spec.bytes) 512)) -cne (Get-BytesHash $after)) {throw 'Adjacent state changed before writing.'}
    $started=[DateTimeOffset]::UtcNow.ToString('o')
    $intent=[ordered]@{schema='family-mirror-write-intent-v1';status='write-starting';started_utc=$started;plan_sha256=$PlanSHA256;stage=$Stage;offset=$spec.offset;bytes=$spec.bytes;payload_sha256=$spec.sha256;identity=$identity;inspection_sha256=$InspectionSHA256;prerequisite_receipt_sha256=@($PriorReceiptSHA256);stock_boot_proof_sha256=$StockBootProofSHA256;accept_known_gpt_normalization=[bool]$AcceptKnownGptNormalization}
    $intentHash=Write-NewJson $intentPath $intent;$intentWritten=$true
    if ((Write-ApprovedRange $target $payload.stream $p $Stage) -cne $spec.sha256) {throw 'Write stream hash differs.'}
    $target.Dispose();$target=$null
    Assert-SameIdentity $identity (Get-MirrorIdentity $DiskNumber 'UserArea' $false)
    # A newly opened, read-only handle performs a full readback of the range.
    # The OS's write-through request and Flush(true) are both completed first.
    $target=Open-MirrorDisk $identity
    $readback=Get-StreamHash $target $spec.offset $spec.bytes
    if ($readback -cne $spec.sha256) {throw 'Full reopened readback differs; do not continue to the next stage.'}
    Assert-AnchorData $target $p ([bool]$AcceptKnownGptNormalization)
    if ((Get-BytesHash (Read-ExactRange $target ($spec.offset-512) 512)) -cne (Get-BytesHash $before) -or (Get-BytesHash (Read-ExactRange $target ($spec.offset+$spec.bytes) 512)) -cne (Get-BytesHash $after)) {throw 'Adjacent guard sector changed.'}
    $target.Dispose();$target=$null
    Assert-SameIdentity $identity (Get-MirrorIdentity $DiskNumber 'UserArea' $false)
    $receipt=[ordered]@{schema='family-mirror-write-receipt-v1';status='verified';stage=$Stage;plan_sha256=$PlanSHA256;offset=$spec.offset;bytes=$spec.bytes;payload_sha256=$spec.sha256;readback_sha256=$readback;anchors_unchanged=$true;adjacent_guards_unchanged=$true;identity=$identity;intent_sha256=$intentHash;started_utc=$started;completed_utc=[DateTimeOffset]::UtcNow.ToString('o');accept_known_gpt_normalization=[bool]$AcceptKnownGptNormalization}
    $sha=Write-NewJson $out $receipt
    [pscustomobject]@{status='verified';stage=$Stage;receipt_path=$out;receipt_sha256=$sha;next=if($Stage -ceq 'EnvTest'){'Open the recovery bridge and verify a normal stock-boot UMS power cycle before Rootfs.'}elseif($Stage -ceq 'EnvFinal'){'Safely disconnect USB and power-cycle with the recovery bridge open.'}else{'Inspect the next stage.'}}
} catch {
    if ($intentWritten) {
        try {$null=Write-NewJson $failurePath ([ordered]@{schema='family-mirror-write-failure-v1';status='unverified-stop';stage=$Stage;plan_sha256=$PlanSHA256;failed_utc=[DateTimeOffset]::UtcNow.ToString('o');error=$_.Exception.Message;automatic_rollback_attempted=$false})} catch {Write-Warning 'Could not persist failure report.'}
    }
    throw
} finally {
    if($null -ne $target){$target.Dispose()}
    foreach($f in $locks){$f.Dispose()}
    if($null -ne $payload){$payload.stream.Dispose()}
    foreach($b in $backups){$b.stream.Dispose()}
}
