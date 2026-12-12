# Guarded Windows RAM transfer

Use this only for the BOE Mirror 1.1 original-board installation documented in
the installation guide. The mirror must be in its documented ROM recovery mode,
with its own power and data-capable USB connection. The script transfers a
temporary helper into RAM. It contains no flash, erase or disk-write command;
the writable variant nevertheless exposes writable storage to Windows and is
reserved for the later installation phase.

Build and copy your [four RAM bundles](../build/README.md) to a private directory
on the Windows transfer computer. Keep your independently recorded manifest
hashes. Use native PowerShell 7.2 or newer and the official Windows executable
from [NXP UUU 1.5.243](https://github.com/nxp-imx/mfgtools/releases/tag/uuu_1.5.243):

- File: `uuu.exe`
- Bytes: `1265664`
- SHA-256: `f6b76a6246befabeadfebdc1cbfe58f35939596caf7b78717ceab599b0c85027`

The launcher checks this pin before invoking it. A different UUU version is not
silently accepted. No driver installation or WSL setup is performed by this
script. If Windows cannot enumerate the device, stop and diagnose that state
before sending a payload.

NXP documents automatic driver binding on Windows 10 in its [UUU README](https://github.com/nxp-imx/mfgtools#key-features). This guide uses Windows 11 and identifies each recovery mode before transfer. If enumeration fails, check the data cable, power/recovery state and Device Manager against the expected IDs first. The later `0525:A4A5` device in **this workflow is USB mass storage**. Do not replace its storage driver with a generic Fastboot/WinUSB driver by following an unrelated UUU flashing example; the backup/writer needs it to remain a disk. This installer performs no driver replacement.

## 1. Check the files, then identify your port

Run from the repository root. Example paths below are yours to select; the
manifest hash is the one printed by your Linux packaging step.

```powershell
$ram = @{
    Bundle = 'D:\mirror-work\ram-bundles\readonly-UserArea'
    ManifestSHA256 = 'REPLACE_WITH_RECORDED_64_CHARACTER_LOWERCASE_SHA256'
    Uuu = 'D:\mirror-work\tools\uuu.exe'
}
./installer/usb/Invoke-MirrorRamBoot.ps1 @ram -Stage CheckOnly
./installer/usb/Invoke-MirrorRamBoot.ps1 @ram -Stage Inspect
```

`CheckOnly` hashes the files and checks the manifest/build evidence without
executing UUU or inspecting hardware. `Inspect` runs `uuu -lsusb` and reads the
present Windows USB identities/location paths. It sends no payload.

Record the **UUU path** such as `1:2` and the complete corresponding
`DEVPKEY_Device_LocationPaths` string for your mirror's physical USB socket.
Unplug/replug only the mirror if needed to establish which enumeration entry
belongs to it, then put it back into recovery mode. Do not copy another person's
path, pick the first device, or continue when you cannot associate both entries
with the same mirror. Disconnect other recovery devices; exactly one matching
device must be present so the PnP and UUU entries cannot refer to different
mirrors. The initial row must be **MX8MM / SDP / 1FC9:0134**.

## 2. Send SPL, then the selected RAM helper

Add your reviewed port values and a fresh private state directory for this
recovery session. The example port is illustrative; use exactly what you saw.

```powershell
$ram.USBPath = '1:2'
$ram.USBLocationPath = 'PCIROOT(0)#PCI(1400)#USBROOT(0)#USB(2)'
$ram.StateDirectory = 'D:\mirror-work\sessions\userarea-backup-01'
./installer/usb/Invoke-MirrorRamBoot.ps1 @ram -Stage SPL
./installer/usb/Invoke-MirrorRamBoot.ps1 @ram -Stage Inspect
```

SPL success creates `active-spl.json` tied to this computer, physical location,
UUU path, bundle hash and timestamp. The mirror must now enumerate as
**SPL1 / SDPV / 0525:B4A4** at the same port. After confirming that transition:

```powershell
./installer/usb/Invoke-MirrorRamBoot.ps1 @ram -Stage LoadAndJump
```

The launcher checks the mode and location before every transfer, consumes the
SPL session before the first payload and accepts it for at most 30 minutes.
Fixed load addresses are ATF `0x00920000`, TEE `0xbe000000`, U-Boot `0x40200000`,
FDT `0x43000000`, and shim `0x40000000`, followed by a jump to `0x40000000`.
These addresses and payload names cannot be changed through command-line input.

A failed or partial transfer is not resumed with the old record. Recover the
mirror deliberately using the installation guide, select a new session
directory, and repeat from SPL. Do not simply delete a consumed record and send
the remaining commands.

## 3. Verify the resulting storage independently

The final JSON output names a `*-ram-transfer.json` receipt and its SHA-256.
Save both. Its status is deliberately
`ram-jump-acknowledged-not-ums-verified`: UUU acknowledged the jump, but that does
not prove UMS started, the disk is the mirror, or the requested region is safe
to read/write. Continue with the installation guide's storage inspection,
passing the receipt and hash. Windows must independently identify the new
**0525:A4A5** UMS device, its parent port, disk size and read-only state.
Cancel Windows format/initialize prompts. A UUU label of `FB` for this ID is not
permission to send Fastboot commands.

After backing up UserArea, start separate recovery sessions with the
`readonly-Boot0` and `readonly-Boot1` bundles and each one's own manifest hash.
Boot0 and Boot1 can have the same size; the guarded transfer receipt binds which
region was requested, while storage inspection binds the resulting disk.

Only after all required backups and installation checks, select the
`writable-UserArea` bundle. Every launcher invocation for that bundle also needs
`-AllowWritableUserArea`. It does not make Boot0 or Boot1 writable.

## Receipt fields used by storage checks

`family-mirror-ram-transfer-v1` records `session_id`, `computer_name`,
`usb_location_path`, `uuu_usb_path`, `manifest_sha256`, `variant`, `region`,
`writable`, `completed_utc`, `status` and `payloads` (each payload's byte count,
SHA-256 and RAM address). These are local evidence, not a signed hardware
attestation. Keep receipts/logs outside the public repository.

## Offline tests

```powershell
./installer/usb/Test-RamGuards.ps1
```

This tests files, four profiles, enumeration parsing and expired/mismatched
session rejection without calling UUU. Optional `-Bundle` and
`-ManifestSHA256` also exercise your local bundle's validation without sending
it. Device transfer and UMS behavior still require validation on the owner's
actual same-model mirror.
