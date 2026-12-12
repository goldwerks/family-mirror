# Prepare the stock-mirror conversion inputs

This completes the reproducible **preparation** stage for the [stock-to-Linux route](STOCK_TO_LINUX.md): obtain pinned source, verify the two reference files, extract their FIT components, and identify ROM recovery without loading a payload. It does not install Linux or make the missing Windows storage writers available. The [installation-laptop helper inventory](STOCK_TO_LINUX.md#missing-helper-inventory) remains a separate requirement before RAM boot, backup or installation.

The reference hardware is the BOE `DV430FHM-NN6` / Mirror V1.1 EVT rev A08 with NXP i.MX8M Mini. Start with the hardware and PROG1 checks in the stock guide. A matching enclosure or wireless FCC ID alone is insufficient.

## Host and workspace

Use a computer on which you permit development tools and workspace files. The original installation used Windows 11 for USB/storage and WSL 2 Ubuntu for Linux builds. **These preparation steps need Git, Python 3 and PowerShell, but do not install WSL, drivers or any operating-system components.** WSL/build provisioning belongs to the later, still-unpublished laptop helpers. Do not copy macOS `mise`/`DYLD_LIBRARY_PATH` commands into a Windows shell.

Run the following in PowerShell. `py -3` means an already installed Python 3; if your installation provides only `python`, use its verified executable instead.

```powershell
git --version
py -3 --version

$ErrorActionPreference = 'Stop'
$PrepRoot = Join-Path $env:USERPROFILE 'mirror-install-prep'
if (Test-Path -LiteralPath $PrepRoot) {
    throw 'Choose a new empty preparation directory; do not overwrite earlier work.'
}
New-Item -ItemType Directory -Path $PrepRoot | Out-Null
```

Keep this workspace private. Reference firmware, future backups and personalized boot images do not belong in a public repository. The original user-area backup alone was about 15.8 GB; allow additional space for another backup copy, boot-region backups, images and build trees before beginning the later conversion.

## Pin the source checkouts

These checkouts provide reviewable source, not ready-to-send boot payloads. This helper creates only new directories, fetches the exact revision, and verifies the resulting commit. If a server cannot supply an exact revision, stop and resolve it; do not silently substitute its current branch.

```powershell
function New-PinnedCheckout {
    param([string]$Url, [string]$Revision, [string]$Directory)
    if (Test-Path -LiteralPath $Directory) { throw "Already exists: $Directory" }
    git init --quiet $Directory
    if ($LASTEXITCODE -ne 0) { throw 'git init failed' }
    git -C $Directory remote add origin $Url
    if ($LASTEXITCODE -ne 0) { throw 'git remote failed' }
    git -C $Directory fetch --depth 1 origin $Revision
    if ($LASTEXITCODE -ne 0) { throw 'Pinned fetch failed' }
    git -C $Directory -c core.autocrlf=false checkout --detach FETCH_HEAD
    if ($LASTEXITCODE -ne 0) { throw 'Pinned checkout failed' }
    $Actual = (git -C $Directory rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0 -or $Actual -ne $Revision) {
        throw "Revision mismatch in $Directory"
    }
}

$Research = Join-Path $PrepRoot 'mirror1.1'
New-PinnedCheckout 'https://github.com/jmurzy/mirror1.1.git' `
    '2f48c62a6576f27bc0da5f26ce1f54d8a69ddde5' $Research
New-PinnedCheckout 'https://github.com/nxp-imx/uboot-imx.git' `
    'd26632454196662187c2562e404655fa88eea4cb' (Join-Path $PrepRoot 'uboot-imx')
New-PinnedCheckout 'https://github.com/nxp-imx/imx-mkimage.git' `
    '1b577853ae1afe1f26cdef27548da52fb424af48' (Join-Path $PrepRoot 'imx-mkimage')
```

The U-Boot and imx-mkimage revisions come from the [successful build record](INSTALLATION_RECONSTRUCTION.md#3-sources-and-boot-components). Their checkouts above are suitable for inspection. The later Linux build uses a Linux filesystem and its own pinned compiler; this page does not claim that building on NTFS or executing the upstream macOS wrapper reproduces it.

Review the pinned research project's `THIRD_PARTY_NOTICES.md`. Its MIT grant does not cover reproduced shim code, vendor firmware or upstream patches. This preparation guide links to and extracts inputs locally; it does not redistribute those inputs or establish new redistribution rights.

## Download and verify the reference inputs

Create a reference directory:

```powershell
$References = Join-Path $PrepRoot 'reference-images'
New-Item -ItemType Directory -Path $References | Out-Null
```

Download these two files from the sources linked in the pinned project's [download guide](https://github.com/jmurzy/mirror1.1/blob/2f48c62a6576f27bc0da5f26ce1f54d8a69ddde5/docs/downloads.md):

- `spl_0-60k.img`: the SPL download in [Gouda-percha's RAM boot guide](https://failedattempts.neocities.org/part3a).
- `mmcblk2boot0.img`: the boot0 file in the [reference image folder](https://mega.nz/folder/QdsizKTQ#IPVMSXyopW1ozWQLTOQRSQ), linked by [Part 2b](https://failedattempts.neocities.org/part2b.html).

Save them in `$References` with exactly those filenames. You do not need another device's Android user-area dump, boot1 or RPMB file for this stage.

| Reference file | Exact bytes | SHA-256 |
| --- | ---: | --- |
| `spl_0-60k.img` | 393216 | `2b46eb4059d59bfd60df1d8f159a27de84fbe6ca91c140b26ffe6dad7368daad` |
| `mmcblk2boot0.img` | 4194384 | `5d02ce60d2ea095fafb87bcb0b893cc81785bff738ef147220350de0deaae83e` |

The SPL is **384 KiB**, despite its name. The reference boot0 is **4 MiB plus 80 bytes**. Do not trim either file. They are reference inputs from another mirror, not backups of yours. Matching a checksum verifies bytes, not hardware compatibility.

Use this reusable verifier in the same PowerShell session:

```powershell
function Assert-FileIdentity {
    param([string]$Path, [long]$Bytes, [string]$SHA256)
    $Item = Get-Item -LiteralPath $Path
    if ($Item.PSIsContainer -or $Item.Length -ne $Bytes) {
        throw "Unexpected file size: $Path"
    }
    $Actual = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
    if ($Actual -ne $SHA256) { throw "SHA-256 mismatch: $Path" }
    Write-Output "Verified: $($Item.Name)"
}

Assert-FileIdentity (Join-Path $References 'spl_0-60k.img') 393216 `
    '2b46eb4059d59bfd60df1d8f159a27de84fbe6ca91c140b26ffe6dad7368daad'
Assert-FileIdentity (Join-Path $References 'mmcblk2boot0.img') 4194384 `
    '5d02ce60d2ea095fafb87bcb0b893cc81785bff738ef147220350de0deaae83e'
```

## Extract and check the FIT components offline

The pinned Python script parses the FIT's named nodes and bounds. This command reads a local image and creates local files; it never opens USB or a physical disk. Use a fresh output directory:

```powershell
$Components = Join-Path $PrepRoot 'reference-components'
if (Test-Path -LiteralPath $Components) { throw 'Use a fresh component directory.' }
py -3 -B (Join-Path $Research 'scripts\extract-boot-components.py') `
    (Join-Path $References 'mmcblk2boot0.img') --output $Components
if ($LASTEXITCODE -ne 0) { throw 'FIT extraction failed; do not use partial outputs.' }

Assert-FileIdentity (Join-Path $Components 'atf.bin') 45552 `
    '4c881c3e6c8936c883ba0c60a40f1c2bf3136a483e026f414da3eee1f26fc2b4'
Assert-FileIdentity (Join-Path $Components 'tee.bin') 1420560 `
    'ae58ee74c5ab118fa2034c263bc925172232175a907c407789b546ba9eef1c1d'
Assert-FileIdentity (Join-Path $Components 'fdt.dtb') 35632 `
    'd6f8dc9aac1dcbf8fe7733f8d8b9c5fd8e7cbae56718f862c641ce2609b5e619'
Assert-FileIdentity (Join-Path $Components 'u-boot-stock.bin') 884688 `
    'fd1329c1cd65a24068072365d725edd69839b78a50dfedb980f88a2275d610d9'
```

Expected FIT base: `0x60000`. ATF, TEE and FDT were used by the successful RAM bundles. The extracted **reference** `u-boot-stock.bin` is for analysis; it is not the custom read-only UMS build, and it is not your unit's stock U-Boot. The later environment preparation must inspect your own verified boot0 backup.

This exact extractor CLI was rerun on December 11, 2026 with the pinned source and retained reference boot0, using Python 3.14 on Windows and a fresh output directory. All four output lengths and hashes matched. That is an offline extraction check, not a rebuilt U-Boot, a device boot or an installation test. It is a new reproducible invocation, not a claim to have recovered the historical outer extraction command.

## Obtain UUU and inspect recovery identity

Download **`uuu.exe`** from [NXP's UUU 1.5.243 release](https://github.com/nxp-imx/mfgtools/releases/tag/uuu_1.5.243). Save it as `$PrepRoot\uuu.exe`. Do not substitute `uuu` for another host platform or silently use a newer executable. The Windows binary retained from the successful installation has this identity:

```powershell
$Uuu = Join-Path $PrepRoot 'uuu.exe'
Assert-FileIdentity $Uuu 1265664 `
    'f6b76a6246befabeadfebdc1cbfe58f35939596caf7b78717ceab599b0c85027'
```

Only after the [hardware/PROG1 preparation](STOCK_TO_LINUX.md#2-prepare-prog1-and-the-host) is independently verified, connect the mirror in ROM recovery and list attached devices:

```powershell
& $Uuu -lsusb
if ($LASTEXITCODE -ne 0) { throw 'UUU device enumeration failed.' }
```

`-lsusb` enumerates; it does not download or flash an image. The expected recovery entry is **`MX8MM` / `SDP` / VID:PID `1fc9:0134`**. A blank list, a different identity, or several indistinguishable targets means stop and resolve the connection. The port/location is specific to your computer; never copy another owner's selector. Do not add a `boot`, `write`, `jump`, `flash` or `-b` command during this check.

A dark screen in ROM recovery is expected in the recorded workflow. An SDP entry proves only that recovery was enumerated; it does not prove that any RAM payload, UMS disk or Linux boot works. This documentation update did not put the running reference mirror back into recovery or execute UUU against it.

## What comes next

The prepared result is three pinned source checkouts, two verified reference files, four verified extracted components and the pinned Windows UUU executable. Record the detected identity privately if you performed enumeration.

**Do not proceed from these inputs directly to a generic disk writer.** The next required components are the Linux read-only UMS builders and verifier, guarded Windows RAM transport, three-region backup readers, own-layout image preparation, and guarded staged writers. They are identified in the [missing-helper inventory](STOCK_TO_LINUX.md#missing-helper-inventory). Their output checks and device guards must be preserved when the installation-laptop source is exported. A clean second-unit stock-to-dashboard run is still needed before this can be described as a fully reproduced installer.
