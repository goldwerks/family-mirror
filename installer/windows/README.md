# Guarded Windows storage stages

These scripts target the reference **BOE Mirror M1.1 / mainboard EVT A08**, with a 15,758,000,128-byte eMMC user area, 512-byte sectors and the exact 12-partition stock layout. Boot0 and Boot1 are each 4,194,304 bytes. They are not generic disk imaging tools. A different size, layout, USB identity, environment, or protected-byte hash is a stop condition.

This is a portable adaptation of the owner's successful laptop procedure. The adaptation has automated **offline** coverage; it has not been run against a second stock mirror. Do the hardware checks on your unit. Successful synthetic tests do not establish another unit's electrical wiring, firmware compatibility, or boot behavior.

Use **PowerShell 7.2 or newer, as Administrator**, on Windows. These scripts do not install software, change automount policy, change disk attributes, or select a disk automatically. Disk 0, system/boot disks, non-USB disks, reparse paths, network paths and ambiguous device/volume associations are refused. Keep Windows initialization/format prompts closed.

## Inputs and privacy

- Follow the board/wiring checks in the main installation guide first.
- Build and transfer the selected RAM bundle using [`../usb/Invoke-MirrorRamBoot.ps1`](../usb/Invoke-MirrorRamBoot.ps1). Keep the resulting manifest and transfer receipt plus their SHA-256 hashes.
- Use a fixed local drive, separate from the mirror, for images and receipts. Allow roughly 16 GB for the three original backups plus space for prepared images. Parent directories must already exist.
- The **private inspection/receipt JSON contains your own serial, physical USB port, computer name, disk number and paths**. Keep it with your backups; do not commit it. Console summaries omit the raw serial/GUID and show the result, sizes and hashes, but their local file paths may contain your Windows username.
- SHA-256 pins bind the exact files you reviewed. They detect mismatches and accidental edits; they are not signatures from a trusted third party. Never use someone else's identity record, receipts or original backup.

## 1. Inspect and copy each read-only region

Transfer `readonly-UserArea`, then capture `UserArea`. Repeat the complete transfer/inspect/copy procedure with `readonly-Boot0` and `readonly-Boot1`. The two boot regions have equal sizes, so a size check alone is insufficient: their matching fresh RAM-transfer receipts are required.

The no-argument command lists USB disk **metadata only**:

```powershell
.\installer\windows\Read-MirrorBackup.ps1
```

Select the disk yourself. For example, after the `readonly-UserArea` transfer:

```powershell
$ram = @{
    RamManifest = 'D:\MirrorPrivate\ram-readonly-UserArea\ram-manifest.json'
    RamManifestSHA256 = '<reviewed manifest SHA-256>'
    RamReceipt = 'D:\MirrorPrivate\UserArea-transfer.json'
    RamReceiptSHA256 = '<transfer receipt SHA-256>'
}
$capture = @{
    DiskNumber = 3 # EXAMPLE ONLY: use the number you independently identified
    Region = 'UserArea'
    ConfirmReferenceBoard = $true
}
.\installer\windows\Read-MirrorBackup.ps1 @ram @capture `
    -Mode Inspect -Output 'D:\MirrorPrivate\UserArea-inspection.json'
```

Open the private inspection JSON and verify the expected disk size, selected disk number, write protection, serial and USB port. Save its reported hash, then:

```powershell
.\installer\windows\Read-MirrorBackup.ps1 @ram @capture `
    -Mode Copy -Inspection 'D:\MirrorPrivate\UserArea-inspection.json' `
    -InspectionSHA256 '<reviewed inspection SHA-256>' `
    -Output 'D:\MirrorPrivate\UserArea.img'
```

Both the RAM transfer and inspection must be less than 30 minutes old when copying starts. Copying may take longer. The backup obtains two full independent device reads through newly opened **read-only** handles and hashes the stored image. All three hashes must match. Windows must report `ERROR_WRITE_PROTECT` through the opened source handle. The script never opens a backup source for writing.

Repeat for Boot0 and Boot1 with their own transfer, inspection and output paths. Keep each `.img.receipt.json` and its reported hash. A failure leaves a `.partial` file for diagnosis and no verified receipt. Outputs are never overwritten. Do not rename verified images: receipts bind their absolute paths. If relocating a complete installation workspace is necessary, redo preparation from an intentionally reviewed, consistently relocated backup set rather than editing pins blindly.

## 2. Prepare the offline installation plan

Use [`../prepare/README.md`](../prepare/README.md) to build the boot/rootfs artifacts and prepare `install-plan.json` from all three verified backups. Preparation validates the reference GPT and firmware evidence and derives protected anchors from **your** backup. It does not infer permission to write a device.

Check the plan and record its SHA-256:

```powershell
(Get-FileHash 'D:\MirrorPrivate\prepared\install-plan.json' -Algorithm SHA256).Hash.ToLowerInvariant()
```

The writer's default is an offline plan validation. It fully checks the three original images and selected payload without opening any physical disk:

```powershell
$plan = @{
    Plan = 'D:\MirrorPrivate\prepared\install-plan.json'
    PlanSHA256 = '<reviewed plan SHA-256>'
}
.\installer\windows\Write-MirrorInstall.ps1 @plan -Stage EnvTest
```

## 3. Write only the environment test

Transfer the **writable-UserArea** RAM bundle. Set `$ram` to that bundle's manifest and fresh transfer receipt. Independently select its disk number again; Windows may assign a different number after each USB re-enumeration.

```powershell
$device = @{ DiskNumber = 3; ConfirmReferenceBoard = $true } # independently select
.\installer\windows\Write-MirrorInstall.ps1 @plan @ram @device `
    -Mode Inspect -Stage EnvTest -Output 'D:\MirrorPrivate\EnvTest-inspection.json'
```

Review the private inspection, then explicitly authorize that exact stage:

```powershell
.\installer\windows\Write-MirrorInstall.ps1 @plan @ram @device `
    -Mode Write -Stage EnvTest -ConfirmWrite `
    -Inspection 'D:\MirrorPrivate\EnvTest-inspection.json' `
    -InspectionSHA256 '<reviewed inspection SHA-256>' `
    -Output 'D:\MirrorPrivate\EnvTest-receipt.json'
```

This writes only the 4 KiB environment window at `0x00400000`. The approved test command is `ums 0 mmc 2`. Neither Boot0 nor Boot1 is writable through these scripts. No Linux partition is written at this stage.

If the protected primary-GPT hash differs **only** because stock firmware applied the documented size correction, the plan can contain its exact backup-derived normalized hash. After reviewing that diagnosis, add `-AcceptKnownGptNormalization` consistently to the inspection, write and stock-boot check. This permits only the known alternate-LBA/last-usable-LBA correction and resulting header CRC. It neither repairs GPT nor accepts arbitrary differences. Never add this switch to suppress another mismatch.

## 4. Prove the stock bootloader uses the test environment

After a verified EnvTest receipt, disconnect power, **open the recovery bridge**, and perform a normal power cycle without running the RAM uploader. The mirror should expose writable user-area UMS through its stock bootloader. Do not leave the bridge shorted. Re-identify the disk.

```powershell
.\installer\windows\Confirm-MirrorStockBoot.ps1 @plan @device `
    -EnvTestReceipt 'D:\MirrorPrivate\EnvTest-receipt.json' `
    -EnvTestReceiptSHA256 '<EnvTest receipt SHA-256>' `
    -ConfirmBridgeOpen -ConfirmNormalPowerCycle `
    -Output 'D:\MirrorPrivate\stock-boot-proof.json'
```

The proof distinguishes what it measures (UMS identity, protected hashes, persisted test environment) from your physical attestations (open bridge and normal power cycle). Software cannot determine the bridge state from USB alone. Later stages require this proof to be at most 30 minutes old. If it expires, repeat the normal power-cycle checkpoint and save a new proof under a new filename.

## 5. Install Rootfs, then Boot, then EnvFinal

Define the verified prerequisite chain, keeping paths and hashes in the same order:

```powershell
$chain = @{
    PriorReceipts = @('D:\MirrorPrivate\EnvTest-receipt.json')
    PriorReceiptSHA256 = @('<EnvTest receipt SHA-256>')
    StockBootProof = 'D:\MirrorPrivate\stock-boot-proof.json'
    StockBootProofSHA256 = '<stock-boot proof SHA-256>'
}
.\installer\windows\Write-MirrorInstall.ps1 @plan @device @chain `
    -Mode Inspect -Stage Rootfs -Output 'D:\MirrorPrivate\Rootfs-inspection.json'
.\installer\windows\Write-MirrorInstall.ps1 @plan @device @chain `
    -Mode Write -Stage Rootfs -ConfirmWrite `
    -Inspection 'D:\MirrorPrivate\Rootfs-inspection.json' `
    -InspectionSHA256 '<reviewed Rootfs inspection SHA-256>' `
    -Output 'D:\MirrorPrivate\Rootfs-receipt.json'
```

After Rootfs succeeds, append its receipt and reported hash, then inspect and write Boot:

```powershell
$chain.PriorReceipts += 'D:\MirrorPrivate\Rootfs-receipt.json'
$chain.PriorReceiptSHA256 += '<Rootfs receipt SHA-256>'
.\installer\windows\Write-MirrorInstall.ps1 @plan @device @chain `
    -Mode Inspect -Stage Boot -Output 'D:\MirrorPrivate\Boot-inspection.json'
.\installer\windows\Write-MirrorInstall.ps1 @plan @device @chain `
    -Mode Write -Stage Boot -ConfirmWrite `
    -Inspection 'D:\MirrorPrivate\Boot-inspection.json' `
    -InspectionSHA256 '<reviewed Boot inspection SHA-256>' `
    -Output 'D:\MirrorPrivate\Boot-receipt.json'
```

After Boot succeeds, append its receipt and reported hash. Inspect and write the final environment:

```powershell
$chain.PriorReceipts += 'D:\MirrorPrivate\Boot-receipt.json'
$chain.PriorReceiptSHA256 += '<Boot receipt SHA-256>'
.\installer\windows\Write-MirrorInstall.ps1 @plan @device @chain `
    -Mode Inspect -Stage EnvFinal -Output 'D:\MirrorPrivate\EnvFinal-inspection.json'
.\installer\windows\Write-MirrorInstall.ps1 @plan @device @chain `
    -Mode Write -Stage EnvFinal -ConfirmWrite `
    -Inspection 'D:\MirrorPrivate\EnvFinal-inspection.json' `
    -InspectionSHA256 '<reviewed EnvFinal inspection SHA-256>' `
    -Output 'D:\MirrorPrivate\EnvFinal-receipt.json'
```

Review each new inspection before its Write command. If the stock-boot proof expires, repeat section 4 with a fresh output filename, then update both `$chain.StockBootProof` and `$chain.StockBootProofSHA256`. If you previously accepted the exact GPT normalization, include that same switch throughout. No stage is inferred or automatically advanced.

| Stage | Allowed range | Required prior receipts |
|---|---:|---|
| EnvTest | offset 4,194,304; exactly 4,096 bytes | None; fresh writable-UserArea RAM transfer |
| Rootfs | offset 7,675,576,320; payload length ≤ 6,274,678,784 | EnvTest + stock boot proof |
| Boot | offset 83,886,080; exactly 67,108,864 bytes (`boot_b`) | EnvTest, Rootfs + stock boot proof |
| EnvFinal | offset 4,194,304; exactly 4,096 bytes | EnvTest, Rootfs, Boot + stock boot proof |

EnvFinal uses `mmc dev 2; fatload mmc 2:4 0x40800000 /boot.scr; source 0x40800000`. Installed Rootfs and Boot are fully rehashed before accepting their successor stages. Rootfs/Boot writes require the exact target volume extents to be locked and dismounted. Every write checks fresh device identity, protected GPT/Android anchors and adjacent sectors, flushes, closes the write handle, opens a new read-only handle, then reads back the **entire** written range.

Keep `.intent.json`, successful receipts and any `.failed.json`. A failed write is not rolled back automatically and must not be treated as a completed stage. Do not run EnvFinal after a failed Rootfs or Boot check. The untouched original backup and tested EnvTest recovery path are the recovery evidence; these scripts deliberately expose no arbitrary-range restore command.

After verified EnvFinal, safely disconnect USB and power-cycle with the bridge open. Follow the first Linux boot and dashboard setup sections in the main guide.

## Tests and origin

```powershell
.\installer\windows\Test-StorageGuards.ps1
```

Tests use regular temporary files and synthetic streams, including a real streamed hash/copy count above 2 GiB. They cover fail-before-write behavior, fixed boundaries, protected bytes, wrong region/port/receipt, stale sessions, environment CRC and payload traversal. They do not enumerate or open devices.

The shared core adapts the supplied laptop bundle's `Backup-MirrorReadOnly.ps1`, `Backup-MirrorBootRegion.ps1`, `Write-MirrorEnvTestNormalizedGpt.ps1` and `Write-MirrorLinuxNormalizedGptV2.ps1`. It preserves the documented 64-bit copy-count fix, exact-bound reads (no read-ahead past device end), known primary-GPT normalization and staged full readback. Private unit identifiers and fixed old artifact hashes were replaced with **reviewed local identity and own-backup-derived pins**, not unrestricted device matching.
