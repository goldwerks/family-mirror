# Build the BOE Mirror 1.1 RAM helpers

These scripts build four temporary U-Boot USB mass-storage (UMS) helpers for the
original NXP i.MX8M Mini board. Building and packaging do not contact a mirror.
They do not install Linux or developer tools on the build computer. Build your
own payloads on an existing Linux x86_64 machine (or a WSL environment you have
separately chosen to prepare). Repository CI validates compilation but does not
upload payloads or provide installation bundles. The original desktop does not
need WSL or drive changes; another Linux build machine is sufficient.

The two Linux builders, shim verifier and read-only patch are byte-for-byte copies
from the installation source bundle. [source-provenance.json](source-provenance.json)
records their hashes. The wrapper adds pinned checkout preparation, manifest
validation and portable packaging. Vendor code is fetched at exact commits; it
is not copied into this repository.

## 1. Prepare the Linux build tools

The recorded build host was Ubuntu 24.04 x86_64. On a build machine where you have
chosen to install developer tools, these are the dependencies:

```bash
sudo apt-get update
sudo apt-get install build-essential git bc bison flex patch libssl-dev zlib1g-dev device-tree-compiler python3 ca-certificates file binutils curl
```

Download the pinned Linux x64 cross-compiler from the
[xPack 15.2.1-1.1 release](https://github.com/xpack-dev-tools/aarch64-none-elf-gcc-xpack/releases/tag/v15.2.1-1.1).
Use a new, private working directory. Commands below are run from a clone of
`family-mirror`, with `work` beside it; change these paths for your build machine.

```bash
mkdir ../work
cd ../work
curl --fail --location --output xpack.tar.gz https://github.com/xpack-dev-tools/aarch64-none-elf-gcc-xpack/releases/download/v15.2.1-1.1/xpack-aarch64-none-elf-gcc-15.2.1-1.1-linux-x64.tar.gz
printf '%s\n' '052e1aadd7b3adde960299f50da956eb34c1503a7299b5bea3a330d9407bf250  xpack.tar.gz' | sha256sum --check
mkdir toolchains
tar -xzf xpack.tar.gz -C toolchains
cd ../family-mirror
```

Stop if download or hash verification fails. The archive is 164,480,438 bytes;
its compiler prefix is `aarch64-none-elf-`. The builder independently checks the
compiler banner and records compiler executable hashes.

## 2. Fetch pinned source and build all four variants

```bash
python3 installer/build/prepare-workspace.py --output ../work/mirror-build
python3 installer/build/run-builds.py --workspace ../work/mirror-build --toolchain-bin ../work/toolchains/xpack-aarch64-none-elf-gcc-15.2.1-1.1/bin --jobs 4
```

`prepare-workspace.py` requires a nonexistent destination and fetches:

| Source | Commit |
| --- | --- |
| [jmurzy/mirror1.1](https://github.com/jmurzy/mirror1.1) | `2f48c62a6576f27bc0da5f26ce1f54d8a69ddde5` |
| [NXP U-Boot](https://github.com/nxp-imx/uboot-imx) | `d26632454196662187c2562e404655fa88eea4cb` |
| [NXP imx-mkimage](https://github.com/nxp-imx/imx-mkimage) | `1b577853ae1afe1f26cdef27548da52fb424af48` |

The `--research`, `--uboot` and `--mkimage` options can point to existing local
Git repositories containing those exact commits. Every build receives a new
output directory. Source revisions, configuration, linked UMS implementation,
shim layout and output hashes are checked. No persistent U-Boot environment or
`saveenv` is enabled in these temporary helpers.

| Variant | Region exposed after a successful RAM boot | Storage access |
| --- | --- | --- |
| `readonly-UserArea` | eMMC user area | Read-only UMS callback and LUN |
| `readonly-Boot0` | eMMC hardware boot0 | Read-only UMS callback and LUN |
| `readonly-Boot1` | eMMC hardware boot1 | Read-only UMS callback and LUN |
| `writable-UserArea` | eMMC user area | Writable; installation phase only |

The command prints the path to `family-mirror-builds-<id>.json`. Keep that file
and the build logs. Its four entries name the exact output directories and
manifest hashes; no script guesses which build is newest. `--variant` permits a
single rebuild, but the all-bundles command below expects the complete four-build
receipt. A successful compile proves static checks passed, not that another
mirror has booted it. The retained UserArea builder is the later region-capable
version, not a recovered copy of the missing first historical UserArea script.

## 3. Obtain the external boot references and package

Download `spl_0-60k.img` from the SPL link in
[the original RAM-boot research](https://failedattempts.neocities.org/part3a)
and `mmcblk2boot0.img` from the
[linked reference image folder](https://mega.nz/folder/QdsizKTQ#IPVMSXyopW1ozWQLTOQRSQ).
The pinned upstream [download notes](https://github.com/jmurzy/mirror1.1/blob/2f48c62a6576f27bc0da5f26ce1f54d8a69ddde5/docs/downloads.md)
describe both. Place only those two files in `../work/reference-images/`.
These references are not backups of your own mirror and are not redistributed
in this release. Do not truncate the reference boot0 file to 4 MiB.

| File | Bytes | Required SHA-256 |
| --- | ---: | --- |
| `spl_0-60k.img` | 393216 | `2b46eb4059d59bfd60df1d8f159a27de84fbe6ca91c140b26ffe6dad7368daad` |
| `mmcblk2boot0.img` | 4194384 | `5d02ce60d2ea095fafb87bcb0b893cc81785bff738ef147220350de0deaae83e` |

Use the exact build receipt printed in step 2:

```bash
python3 installer/build/make-ram-bundles.py --workspace ../work/mirror-build --build-set ../work/mirror-build/build/family-mirror-builds-REPLACE_WITH_PRINTED_ID.json --spl ../work/reference-images/spl_0-60k.img --reference-boot0 ../work/reference-images/mmcblk2boot0.img --output ../work/ram-bundles
```

This checks both reference hashes, extracts ATF/TEE/FDT using the pinned parser,
checks each extracted component, and revalidates each local build. The resulting
four subdirectories contain `ram-manifest.json`, `build-evidence.json` and the
six required payloads. Keep the printed manifest SHA-256 values separately so
you can verify copied bundles on Windows. `make-ram-bundle.py` exposes the same
packaging operation for one explicit build directory and variant.

Bundles and build evidence are private local artifacts: evidence includes the
builder's local paths, and payloads include external firmware. Do not commit or
upload them with the source release.

Continue with [guarded Windows RAM transfer](../usb/README.md), starting with
`readonly-UserArea`. Backups of all three regions precede writable installation.

## Offline checks

```bash
python3 -B -m unittest discover -s installer/build -p 'test_*.py' -v
pwsh -NoProfile -File installer/usb/Test-RamGuards.ps1
```

Tests use synthetic files and check failures as well as accepted inputs. They
never send firmware. The Linux compilation workflow is a separate check; the
Windows adaptation run did not compile Linux binaries or reflash a mirror.
