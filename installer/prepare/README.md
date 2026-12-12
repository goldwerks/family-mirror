# Prepare your install images offline

This targets the **BOE Mirror 1.1 / A08, 15,758,000,128-byte eMMC and April 2021 stock U-Boot** profile described in the installation guide. It accepts only the working unit's twelve named partition extents. It derives your partition GUIDs and backup hashes; it does not copy another owner's identity or credentials. A different layout or stock U-Boot is refused for review.

The preparer uses Python 3.11+ and its standard library on Windows or Linux. It never opens a disk device, mounts an image, flashes firmware or changes host networking. On Windows it restricts the newly created output folder's ACL to the current user; on Linux it uses owner-only modes. This folder contains first-boot credentials and must stay private, outside your Git checkout and shared/cloud folders.

## Inputs

1. Use `../windows/Read-MirrorBackup.ps1` to obtain your **UserArea, Boot0 and Boot1** images and verified receipts. Supply exactly the original paths named in those receipts. Moving an image requires reviewing/updating acquisition evidence; do not edit receipt hashes to bypass a refusal.
2. Download these two files from [LemonadeMirror's pinned release](https://github.com/ikiiftekhar2/lemonademirror/releases/tag/v1.0-kernel-6.18.60). Their upstream licenses and firmware terms still apply. They are external inputs, not redistributed by this repository.

| File | SHA-256 |
| --- | --- |
| `mirror-boot.img` | `cfcb3476851c87da4ac895c9e3a72f1e6f3f95fa7bb28900be80c56fe3a7a1d2` |
| `mirror-rootfs.img.xz` | `c81fe11fbf5753c017fc1502b6a950e37212f8b16d49bf551f8fc83031c020c4` |

3. Create a **private** `settings.json` with exactly these six keys. Replace the example values locally; the public key must be a valid dedicated Ed25519 public key, not the private key. On Linux, `chmod 600 settings.json` before running. The username created by the pinned first-boot service is `mirror`.

```json
{
  "WIFI_SSID": "Your Wi-Fi name",
  "WIFI_PASSWORD": "Your Wi-Fi password",
  "PASSWORD": "A new Linux login password",
  "HOSTNAME": "mirror",
  "TIMEZONE": "America/Los_Angeles",
  "SSH_KEY": "ssh-ed25519 REPLACE_WITH_YOUR_PUBLIC_KEY"
}
```

The pinned first-boot keyfile encoding cannot safely represent every Wi-Fi name/password. Leading/trailing whitespace, backslashes, semicolons and line characters are rejected. Use a compatible network for installation rather than weakening validation. An empty Wi-Fi password means an open network. The timezone must name a real IANA zone supported by the image.

## Run

From the repository root, adapt these **example local paths** to your files. The output directory must not exist yet; its parent must exist. Provide sufficient free space for the decompressed rootfs and 64 MiB boot image in addition to your backups.

```powershell
python installer/prepare/prepare_install.py `
  --userarea C:\MirrorPrivate\backups\UserArea.img `
  --userarea-receipt C:\MirrorPrivate\backups\UserArea.img.receipt.json `
  --boot0 C:\MirrorPrivate\backups\Boot0.img `
  --boot0-receipt C:\MirrorPrivate\backups\Boot0.img.receipt.json `
  --boot1 C:\MirrorPrivate\backups\Boot1.img `
  --boot1-receipt C:\MirrorPrivate\backups\Boot1.img.receipt.json `
  --release C:\MirrorPrivate\release `
  --settings C:\MirrorPrivate\settings.json `
  --output C:\MirrorPrivate\prepared `
  --usb-bootstrap
```

The optional `--usb-bootstrap` includes the [temporary USB network](../network/README.md) in the prepared boot image. It is useful before Wi-Fi works and needs no image from an already-installed mirror. Omit it for ordinary Wi-Fi-only boot.

To prepare on Linux from those Windows backups, keep each backup/receipt pair in the same relative location and provide both `--windows-backup-root 'C:\MirrorPrivate\backups'` and `--local-backup-root /mnt/c/MirrorPrivate/backups`, with Linux-readable paths for the six input arguments. This explicit mapping preserves the original absolute Windows paths in the final plan for the Windows writer; it does not edit receipts. Copy the whole prepared output directory back to a private Windows folder before writing. Backups must still exist at their original Windows paths.

Review `prepared/install-plan.json`, then follow the Windows guarded writer guide. **A generated plan is not a completed install or evidence that your hardware has booted successfully.** It authorizes no writes itself. The separate writer requires inspection, confirmation and stage receipts; between EnvTest and Rootfs you must prove that the stock bootloader cold-boots into USB mass storage.

## Outputs and checks

- `env-original.bin`: the verified original zero-filled 4 KiB environment, for recovery.
- `env-test.bin`: CRC-protected stock defaults plus `bootcmd=ums 0 mmc 2`.
- `rootfs.img`: decompressed pinned archive, within the existing userdata capacity, ext4 size and stored SHA-256 checked.
- `boot-customized.img`: pinned FAT16 boot image with your GUIDs and first-boot settings. Kernel/DTB and all unrelated files are unchanged. With USB enabled, `USBBOOT.SH` is additionally inserted using verified free FAT clusters.
- `env-final.bin`: CRC-protected stock defaults booting `/boot.scr` from eMMC partition 4.
- `boot-ordinary.scr`: ordinary boot script without USB bootstrap, for the documented later cleanup.
- `install-plan.json`: private backup provenance, exact ranges, payload hashes, five retained GPT/Android anchors, adjacent guard hashes and stage prerequisites. No plaintext settings appear in it.

The old primary GPT's exact known alternate/end LBA discrepancy is recognized. The preparer computes a candidate normalized-header hash **in memory only**. It neither repairs GPT nor accepts arbitrary geometry differences. The writer requires an explicit acceptance switch before matching that alternate hash.

All three complete backup hashes are checked before and after preparation. Partial outputs have no ready manifest and must not be flashed. Re-run into a new output folder after resolving an error; retain failed outputs for local diagnosis if useful, remembering they may contain credentials.

## Validation

```text
python -m unittest discover -s installer/prepare -v
python installer/prepare/check_pinned_boot.py /path/to/mirror-boot.img
```

Tests cover GPT corruption/geometry/GUID rejection, exact known normalization, FAT corruption/cross-links/cycles, preserved file contents, environment and boot-script CRCs, config rejection, receipt integrity and rootfs structure. The second command tests both boot modes against the hash-pinned public image in memory with synthetic settings. Neither test contacts a mirror. The clean USB bootstrap remains a new adaptation requiring first-boot validation on the owner's hardware; it is not claimed to have been flashed to the original unit.
