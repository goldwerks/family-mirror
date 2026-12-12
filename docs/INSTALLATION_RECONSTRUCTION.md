# Stock lululemon Mirror → Debian Linux with SSH

Historical reconstruction for [goldwerks/family-mirror](https://github.com/goldwerks/family-mirror), supplied by the owner on December 11, 2026 from the installation record, retained build logs, scripts, manifests and verification receipts.

**Public evidence appendix.** Start with the [stock-to-Linux guide](STOCK_TO_LINUX.md) for the ordered route and its availability gates. This report preserves the source reconstruction's evidence claims; preparing this public copy did not rerun the installation or independently acquire its underlying private logs and helpers. Paths under `work/` and `outputs/` identify retained private evidence, **not files included in this repository**. The [missing-helper inventory](STOCK_TO_LINUX.md#missing-helper-inventory) names the source needed to turn this history into a reproducible installer.

Publication removes the private chat title, laptop model/CPU/RAM inventory and historical Windows disk number. The supplied text already replaces credentials, keys, addresses, serials and partition IDs. Hashes are retained as historical evidence fingerprints, including personalized artifacts; they are not expected outputs for another owner. No raw evidence, binaries or private helpers accompany this appendix. All command blocks below are historical records or explicitly labeled templates, not an instruction to run missing scripts.

## Scope, evidence and notation

**The supplied record contains the successful installation.** It records the transition from stock firmware to Debian 13, a live SSH session over temporary USB networking, repair of the Wi-Fi configuration, and successful SSH over the home network. The installation logs span December 9–10, 2026 in UTC. Timestamps printed inside the Mirror before time synchronization can incorrectly say 1970.

The successful method used reference SPL/ATF/TEE/FDT files plus a locally built U-Boot and shim **in RAM** to acquire backups. It then changed the stock U-Boot environment and wrote Linux into existing eMMC user-area partitions. **It did not install the custom U-Boot into boot0, replace the laptop's Windows installation, or perform an evidenced fuse/OEM-unlock operation.** “Unlock” here means obtaining recovery access and arranging a Linux boot through the existing bootloader.

This is an evidence report for an installer author, **not a portable copy-and-paste installer**. Several retained helpers contain this unit's identifiers, original-byte expectations and private paths. Reproducing the procedure requires generalizing those helpers while preserving their identity and readback checks. No boot, build, flashing, partitioning, installation or remote-device command was rerun for this report. Existing files and history were inspected read-only; only new audit notes and this report were created.

Labels used below:

- **Observed:** supported by executed commands, their results, receipts, or explicit user confirmation.
- **Prepared:** a script or proposed step exists, without sufficient execution evidence for that particular invocation.
- **Failed:** an attempted step did not produce its intended result.
- **Recommendation:** a proposed improvement for public instructions, not a claim about what happened.

Paths beginning `work/` and `outputs/` are relative to the original Windows chat workspace. WSL build paths are rooted at `/opt/mirror-build/mirror-linux`. These are **evidence pointers**, not claims that the files have already been committed to family-mirror. Raw evidence can contain private data; do not publish entire evidence directories.

Command excerpts preserve recorded command arguments but replace private paths and identifiers with placeholders, omit unrelated progress/UI bookkeeping, and sometimes use shell variables to abbreviate repeated paths. They are labeled accordingly. Commands inside fenced blocks are historical documentation, not instructions being executed by this report.

| Placeholder | How a new owner obtains the value |
| --- | --- |
| `<WORKSPACE>`, `<WSL_WINDOWS_WORKSPACE>` | Their chosen Windows project directory and its WSL `/mnt/<drive>/...` equivalent. |
| `<VERIFIED_USB_LOCATION>`, `<MIRROR_SERIAL>` | Inspect the physically connected Mirror's UUU/PnP identity; correlate a disconnect/reconnect, model, capacity and parent USB path. Never copy this owner's values. |
| `<MIRROR_DISK_NUMBER>` | Fresh Windows disk inspection of that USB device, including parent identity and capacity. A historical disk number is not portable. |
| `<ROOT_PARTUUID>`, `<BOOT_PARTUUID>` | Read the owner's verified GPT and match `userdata` and `boot_b`. Preserve partition identity rather than copying another unit's GUIDs. |
| `<...IDENTITY_SHA256>` | Hash the owner's newly generated, reviewed inspection record for that exact stage. These are guard-record hashes, not firmware hashes. |
| `<WIFI_SSID>`, `<WIFI_PASSWORD>` | Existing home Wi-Fi credentials supplied privately by the owner. This process does not create a new access point. |
| `<LINUX_PASSWORD>`, `<SSH_PUBLIC_KEY>`, `<SSH_PRIVATE_KEY>` | Owner-chosen Linux account password and a newly generated SSH keypair. Only the public key goes into first-boot settings. |
| `<MIRROR_LAN_IP>`, `<MIRROR_USB_IP>`, `<LAPTOP_USB_IP>` | Actual DHCP lease or deliberately selected unused diagnostic subnet endpoints. Avoid overlap with existing networks. |
| `<KNOWN_HOSTS>` | An owner-controlled file containing the Mirror's independently verified SSH host key; historical workflow extracted it from the owner's verified rootfs capture. |

Artifact SHA256 values below identify retained bytes. Personalized boot/environment image hashes describe this historical unit and are **not expected outputs for a different owner's settings or GPT identifiers**. Passwords, SSIDs, personal paths, addresses, keys, fingerprints, serials, MACs and partition/filesystem UUIDs have been omitted.

## 1. Hardware preparation

### Observed hardware and starting state

| Item | Observed value |
| --- | --- |
| Mirror model | M1.1-10024980 |
| Original board | Mirror V1.1 EVT rev A08 |
| SoC | NXP i.MX8M Mini / MX8MM |
| Panel | BOE DV430FHM-NN6 |
| Recovery connection | Separate soldered wires on the two PROG1 pads, with their free ends connected together |
| ROM recovery USB | VID `1FC9`, PID `0134`, UUU `MX8MM`, protocol `SDP` |
| Recovery display | Dark; this was observed and did not establish a display fault |

The desktop handoff stated that the following existed under `Documents\MagicMirror`: `.verification\nxp-uuu-1.5.243`, `.verification\linux-prep\mirror1.1-source`, `.verification\linux-prep\reference-images`, and `.verification\linux-prep\extracted-boot-components`. At that point the custom U-Boot/shim were **not built**, no payload had been sent, no own-unit backup existed and nothing had been flashed. After the laptop handoff the owner explicitly reported that there was **no MagicMirror folder on the laptop**. The successful laptop workspace was provisioned separately; public instructions must not assume those copied directories were present.

### Actual power/bridge sequence

For a recovery startup, PROG1's two wire ends were connected (“closed”). For a normal stock-bootloader/Linux startup, they were separated (“open”). The repeated user-confirmed sequence when changing this connection was:

1. Disconnect Mirror mains power **and USB**.
2. Connect the two PROG1 wire ends for recovery, or separate them for normal boot.
3. Reconnect USB to the same laptop port.
4. Reconnect Mirror power.
5. Inspect the resulting USB mode before sending anything.

The bridge stayed closed during initial ROM/RAM recovery and backup stages. It was opened after the test environment was written, before proving that the **stock bootloader** could start UMS on its own. Linux installation then ran through that stock UMS session with PROG1 open. Later offline diagnostic/recovery cycles closed it again; it was reopened for Linux with the USB diagnostic bootstrap. The final working Linux/SSH state had **PROG1 open**.

Opening the bridge meant separating the wire ends. There is no evidence that the soldered wires themselves were removed from the PCB. No UART, JTAG, USB-to-UART adapter or JTAG adapter was used in the evidenced successful sequence. A `ttymxc1` kernel console setting is not evidence of a connected UART. The record does not establish cable connector type, soldering geometry, pad orientation, continuity measurements or a photographic wiring guide.

**Evidence:** original user hardware/handoff messages and power-cycle confirmations; `outputs/mirror-install-2026-12-09/stock-boot-proof.json`; RAM transfer logs under `work/ram-boot-*`; final `outputs/mirror-install-2026-12-09/usb-stop-and-final-live-check.json`.

## 2. Laptop build environment

### Observed host and tool versions

The original workflow confirmed that it was operating on the owner-approved Windows laptop rather than the protected desktop before provisioning the build environment. The personal hardware inventory is omitted; the relevant toolchain versions follow.

| Component | Recorded version/use |
| --- | --- |
| Host OS | Windows 11 Home x64, CIM `10.0.26200`, WSL report `10.0.26200.9974` |
| PowerShell | 7.6.9 |
| WSL | 3.0.5.0; distribution ran as WSL 2 |
| WSL kernel | Version report `6.18.58.1-1`; build host `6.18.58.1-microsoft-standard-WSL2` |
| Linux build distribution | Ubuntu 24.04.5 LTS, x86_64, glibc 2.39 |
| Build Python | Python 3.12.3; package `3.12.3-0ubuntu2.1` |
| Target cross-compiler | xPack GNU AArch64 Embedded GCC `15.2.1 20251203`, release `15.2.1-1.1`, prefix `aarch64-none-elf-` |
| Target linker | GNU ld, xPack `2.45.1.20251203` |
| Host GCC package | `13.3.0-6ubuntu2~24.04.1` |
| make | `4.3-4.1build2` |
| git | `1:2.43.0-1ubuntu7.5` |
| bison / flex | `2:3.8.2+dfsg-1ubuntu0.24.04.1` / `2.6.4-8.2build1` |
| bc / device-tree-compiler | `1.07.1-3ubuntu4` / `1.7.0-2build1` |
| libssl-dev / zlib1g-dev | `3.0.13-0ubuntu3.18` / `1:1.3.dfsg-3.1ubuntu2.3` |
| Windows UUU | NXP 1.5.243, log banner `libuuu_1.5.243-0-g230f1b1` |

Windows remained installed. WSL supplied the Linux build filesystem and compiler environment; native Windows UUU and PowerShell handled USB and raw-disk access. There was no evidenced Docker/container build or separate full VM, no USB passthrough into WSL, and no laptop repartitioning/replacement. WSL's virtual disk is distinct from repartitioning the host drive.

### Recorded setup commands

**Windows PowerShell, executed:** the initial unelevated WSL installation failed; the elevated, guarded `work/install-wsl.ps1` successfully ran the following command. Its saved status is exit 0.

```powershell
wsl.exe --install --distribution Ubuntu-24.04 --no-launch
```

**Windows PowerShell, executed; private workspace path replaced:**

```powershell
wsl.exe --distribution Ubuntu-24.04 --user root --exec /usr/bin/env DEBIAN_FRONTEND=noninteractive apt-get update
wsl.exe --distribution Ubuntu-24.04 --user root --exec /bin/bash <WSL_WINDOWS_WORKSPACE>/work/provision-mirror-build.sh
```

**Linux inside that provisioning script, executed:**

```bash
apt-get install -y --no-install-recommends build-essential git bc bison flex libssl-dev zlib1g-dev device-tree-compiler python3 ca-certificates file
```

The script created the dedicated system build account `mirrorbuild`, with home `/opt/mirror-build`, and cloned the local source into `/opt/mirror-build/mirror-linux` using `git -c core.autocrlf=false clone --no-hardlinks`. It checked out the reference commit, cloned the two vendor repositories, copied the Linux adaptation scripts and reference inputs, verified their hashes, unpacked xPack under `/opt/mirror-build/toolchains`, and assigned ownership. Builds ran under the build account on the **WSL Linux filesystem**, not directly in `/mnt/c`. Root was used for provisioning. WSL systemd was configured.

**Windows PowerShell, recorded compiler download:**

```powershell
Invoke-WebRequest -Uri https://github.com/xpack-dev-tools/aarch64-none-elf-gcc-xpack/releases/download/v15.2.1-1.1/xpack-aarch64-none-elf-gcc-15.2.1-1.1-linux-x64.tar.gz -OutFile <WORKSPACE>/work/tools/xpack-aarch64-none-elf-gcc-15.2.1-1.1-linux-x64.tar.gz
```

The wrapper downloaded only if absent and checked the pinned hash. Compiler archive: **164,480,438 bytes**, SHA256 `052e1aadd7b3adde960299f50da956eb34c1503a7299b5bea3a330d9407bf250`. Windows `uuu.exe`: **1,265,664 bytes**, SHA256 `f6b76a6246befabeadfebdc1cbfe58f35939596caf7b78717ceab599b0c85027`.

**Evidence:** initial chat command outputs; `work/install-wsl.ps1`, `work/wsl-install.log`, `work/wsl-install-status.json`, `work/provision-mirror-build.sh`; WSL build manifests; sanitized audit indexes `work/reconstruction-20261211/environment-history-evidence.json` and `environment-build-evidence.json`. The provisioning output preview was truncated; there is no complete historical package-version capture for every host utility such as `tar`, `patch` and `sed`.

## 3. Sources and boot components

### Pinned source provenance

| Source | Revision used | Role |
| --- | --- | --- |
| [jmurzy/mirror1.1](https://github.com/jmurzy/mirror1.1/tree/2f48c62a6576f27bc0da5f26ce1f54d8a69ddde5) | `2f48c62a6576f27bc0da5f26ce1f54d8a69ddde5` | Reference scripts, research, patches and shim source |
| [NXP uboot-imx](https://github.com/nxp-imx/uboot-imx/tree/d26632454196662187c2562e404655fa88eea4cb) | `d26632454196662187c2562e404655fa88eea4cb` | U-Boot 2020.04; branch label `android-10.0.0_2.5.0` |
| [NXP imx-mkimage](https://github.com/nxp-imx/imx-mkimage/tree/1b577853ae1afe1f26cdef27548da52fb424af48) | `1b577853ae1afe1f26cdef27548da52fb424af48` | Native Linux `mkimage_imx8` shim packer |
| [LemonadeMirror release](https://github.com/ikiiftekhar2/lemonademirror/releases/tag/v1.0-kernel-6.18.60) | tag `v1.0-kernel-6.18.60`; inspected source revision `263cd65d1fccf1653047a4408a017b5f802b6bb3` | Prebuilt Linux boot/rootfs and installer logic |
| [xPack AArch64 GCC](https://github.com/xpack-dev-tools/aarch64-none-elf-gcc-xpack/releases/tag/v15.2.1-1.1) | `15.2.1-1.1` | Linux x64 cross-toolchain |
| [NXP UUU](https://github.com/nxp-imx/mfgtools/releases/tag/uuu_1.5.243) | `1.5.243` | Native Windows recovery transport |

The Linux kernel/root filesystem came from the release assets. They were **not compiled locally** in this conversion. Repository revision pins describe inspected source; they do not independently prove that a release binary was reproducibly built from that source.

### Reference firmware, from another Mirror

The reference boot0 came from [Gouda-percha's image folder](https://mega.nz/folder/QdsizKTQ#IPVMSXyopW1ozWQLTOQRSQ), linked by [Part 2b](https://failedattempts.neocities.org/part2b.html). The SPL download is linked by [Part 3a, the RAM boot guide](https://failedattempts.neocities.org/part3a). The retained source's `docs/downloads.md` records these origins. These files were **not this owner's backup**.

| File | Bytes | SHA256 |
| --- | ---: | --- |
| `reference-images/mmcblk2boot0.img` | 4,194,384 | `5d02ce60d2ea095fafb87bcb0b893cc81785bff738ef147220350de0deaae83e` |
| `reference-images/spl_0-60k.img` | 393,216 | `2b46eb4059d59bfd60df1d8f159a27de84fbe6ca91c140b26ffe6dad7368daad` |
| Extracted `atf.bin` | 45,552 | `4c881c3e6c8936c883ba0c60a40f1c2bf3136a483e026f414da3eee1f26fc2b4` |
| Extracted `tee.bin` | 1,420,560 | `ae58ee74c5ab118fa2034c263bc925172232175a907c407789b546ba9eef1c1d` |
| Extracted `fdt.dtb` | 35,632 | `d6f8dc9aac1dcbf8fe7733f8d8b9c5fd8e7cbae56718f862c641ce2609b5e619` |
| Extracted reference `u-boot-stock.bin` | 884,688 | `fd1329c1cd65a24068072365d725edd69839b78a50dfedb980f88a2275d610d9` |

Despite its filename, `spl_0-60k.img` is **384 KiB**, not 60 KiB. The reference boot0 is 80 bytes longer than this unit's 4 MiB hardware boot0 backup; do not truncate or conflate them.

`scripts/extract-boot-components.py` parses named FIT nodes and their `data-position`/`data-size` values. The reference FIT base was `0x60000`; the component file positions were interpreted relative to that base and checked against pinned component hashes. This is image-specific extraction, not a universal hard-coded offset recipe. The extraction results are retained in WSL `build/reference-components-manifest.json`; its values were rechecked in this audit. The exact outer command used to launch that extraction was not recovered, so no guessed invocation is presented as history.

The reference SPL, ATF, TEE and FDT remained the inputs to **all** successful RAM bundles, including the writable intermediate bundle. The locally built U-Boot replaced the extracted reference stock U-Boot for those RAM boots. ATF, TEE, SPL and FDT were not rebuilt from source here.

### Own-unit files are separate

Only after the read-only backups did the workflow extract the actual unit's stock U-Boot from its own boot0 into `work/actual-boot0-components/u-boot-stock.bin`. It is 885,144 bytes; its SHA256 is `8785ac9f07f603e31468bd2345f8c68170ca3b55beb3e507752e3c7fe813d04d`; its banner is `2020.04-00004-gfbe316d-dirty`, dated April 15, 2021. Its default environment, rather than the other unit's defaults, was used to construct persistent environment images. Later first boot extracted Wi-Fi/Bluetooth/amplifier firmware from **this unit's retained Android partitions**, described in section 7.

**Evidence:** `work/reference-inputs/`; reference FIT manifest; `work/actual-boot0-components/`; `work/install-prep/payloads/install-manifest.json`; each RAM bundle's `manifest.json` and `bundle-info.json`; source `docs/downloads.md` and `THIRD_PARTY_NOTICES.md`.

## 4. U-Boot and shim builds

### Linux adaptations actually used

The upstream workflow assumed Apple Silicon/macOS: a Darwin ARM64 compiler asset, Pixi-local tools, `sw_vers`, Darwin make settings and a Mach-O host-tool patch. Local Linux builders were added separately rather than pretending those wrappers worked unchanged:

- `work/mirror-linux/scripts/build-linux-backup.py`
- `work/mirror-linux/scripts/build-linux-install-userarea.py`
- `work/mirror-linux/scripts/verify-linux-shim.py`

They used native Linux `make`, `sed` and `cc`, the Linux x64 xPack compiler, explicit `/usr/bin/python3`, `LC_ALL=C` and `SOURCE_DATE_EPOCH=1606473267`. Each build archived clean pinned vendor commits into a fresh directory. Patches were copied with CRLF normalized to LF, checked with `--dry-run --batch --fuzz=0`, then applied. No macOS/Mach-O patch was applied. The generated U-Boot date of November 27, 2020 reflects the fixed build epoch, **not the actual build date**.

| Applied patch | Purpose | SHA256 of applied LF bytes |
| --- | --- | --- |
| `uboot-evk-bootcommand-guard.patch` | Wrap the EVK header's default `CONFIG_BOOTCOMMAND` in `#ifndef`, allowing the explicit configured command | `524bd469566a3cd01553f6e94a5c938ce24eda4d40bea40aa3797380d40a47d8` |
| `uboot-direct-ums-usb-boot.patch` | Disable two USB-manufacturing branches in `common/autoboot.c` that otherwise override the selected boot command | `602317b58720691bfd7d59d0225a7d96b2c595e014a332446e99a05934234b88` |
| `uboot-backup-ums-readonly.patch` | Backup builds only: set LUN `initially_ro=1` before `fsg_lun_open`; replace `ums_write_sector` with `return 0` | `f46f1bb4413273b5ff1751bc9e1ebf8e34b85fdc14fab2f741bd6d9b26044d47` |

All builds used `imx8mm_evk_defconfig` and the reference configuration helper's `backup-ums-direct` profile, followed by the relevant explicit region command. Relevant final settings:

```text
CONFIG_SYS_TEXT_BASE=0x40200000
CONFIG_BOOTDELAY=0
CONFIG_USE_BOOTCOMMAND=y
CONFIG_ENV_IS_NOWHERE=y
# CONFIG_ENV_IS_IN_MMC is not set
# CONFIG_CMD_SAVEENV is not set
CONFIG_FASTBOOT_UUU_SUPPORT=y
CONFIG_FASTBOOT_BUF_ADDR=0x42800000
CONFIG_FASTBOOT_BUF_SIZE=0x800000
```

**Important observed detail:** final `.config` files say `# CONFIG_CMD_USB_MASS_STORAGE is not set`. The pinned legacy EVK header still defines the mass-storage macros. Successful builds verified the linked `do_usb_mass_storage` symbol and actual embedded `bootcmd`; claiming that the successful build enabled this Kconfig option would be inaccurate.

For backup builds, checks found no `blk_dwrite` reference in the UMS object, and the linked write callback disassembled to `mov w0,0; ret` (opcodes `52800000`, `d65f03c0`). This makes the exposed UMS path read-only; it is not a claim that every U-Boot command is inherently read-only. The writable build omitted the read-only patch, checked the original storage sources, and verified the callback calls `blk_dwrite`.

### Successful compiler and packaging command sequence

The following is a **path-abbreviated transcription of the actual internal argv recorded in successful manifests and build logs**, not a guessed top-level invocation. `R=/opt/mirror-build/mirror-linux`, `T=/opt/mirror-build/toolchains/xpack-aarch64-none-elf-gcc-15.2.1-1.1/bin`, and `O` denotes a fresh historical output directory listed below. The builder created the directories and normalized patch files before these calls.

**Linux / WSL:**

```bash
git -C "$R/vendor/uboot-imx-android-10" archive --format=tar --output="$O/uboot-source.tar" d26632454196662187c2562e404655fa88eea4cb
tar -xf "$O/uboot-source.tar" -C "$O/uboot-source"
git -C "$R/vendor/nxp-imx-mkimage" archive --format=tar --output="$O/mkimage-source.tar" 1b577853ae1afe1f26cdef27548da52fb424af48
tar -xf "$O/mkimage-source.tar" -C "$O/mkimage-source"
```

For each listed patch, in the archived U-Boot source directory, the recorded calls were:

```bash
patch --dry-run --batch --fuzz=0 -p1 -i "$O/applied-patches/<PATCH_FILENAME>"
patch --batch --fuzz=0 -p1 -i "$O/applied-patches/<PATCH_FILENAME>"
```

Then, from the repository working directory:

```bash
make -C "$O/uboot-source" O="$O/uboot" CROSS_COMPILE="$T/aarch64-none-elf-" PYTHON=/usr/bin/python3 PYTHON3=/usr/bin/python3 imx8mm_evk_defconfig
/usr/bin/python3 "$R/scripts/configure-uboot-research.py" "$O/uboot/.config" backup-ums-direct
# Builder adjusts CONFIG_BOOTCOMMAND here for Boot0, Boot1 or writable UserArea.
make -C "$O/uboot-source" O="$O/uboot" CROSS_COMPILE="$T/aarch64-none-elf-" PYTHON=/usr/bin/python3 PYTHON3=/usr/bin/python3 olddefconfig
make -C "$O/uboot-source" O="$O/uboot" CROSS_COMPILE="$T/aarch64-none-elf-" PYTHON=/usr/bin/python3 PYTHON3=/usr/bin/python3 -j4 u-boot.bin
"$T/aarch64-none-elf-gcc" -c -static -nostdinc -nostartfiles -ffreestanding "$R/shim/shim.c" -o "$O/shim/shim.o"
"$T/aarch64-none-elf-ld" "$O/shim/shim.o" -o "$O/shim/shim.elf" -Ttext=0x40000040 --entry=_start --build-id=none
"$T/aarch64-none-elf-objcopy" -O binary "$O/shim/shim.elf" "$O/shim/shim.bin"
cc -O2 "$O/mkimage-source/iMX8M/mkimage_imx8.c" -o "$O/shim/mkimage_imx8" -lz
"$O/shim/mkimage_imx8" -loader "$O/shim/shim.bin" 0x40000040 -out "$O/shim/shim.imx"
```

The builder and packaging verifier checked AArch64 ELF entry `0x40000040`, packaged IVT self address `0x40000000`, boot-data start `0x3ffffc00`, boot size `0x2a60`, CSF pointer `0x40000600`, payload identity and zero padding/CSF. Packaging expectations were derived from the pinned packer instead of requiring a prior macOS binary's hash. This was unsigned structural validation; no signature/fuse bypass claim is implied.

### Successful output variants

| Variant / boot command | WSL output directory under repository | `u-boot.bin` bytes | SHA256 |
| --- | --- | ---: | --- |
| RO user area: `ums 0 mmc 2` | `build/linux-backup-k6pcb548` | 811,478 | `b5473830dbd495a2c5471189fcdba07eb4d6241e2496ba5723788e2b832b08ff` |
| RO boot0: `ums 0 mmc 2.1:0` | `build/linux-backup-boot0-hug_3uj8` | 811,478 | `901057847c82d3f0046cfdfd7a54bb8cc5d9838f090c350a29d7696a7de27624` |
| RO boot1: `ums 0 mmc 2.2:0` | `build/linux-backup-boot1-cauz5jea` | 811,478 | `bc08a1747e51b06f696c08365335b596c286593461f98d8cf74f0cd0097593a1` |
| Writable user area: `ums 0 mmc 2.0:0` | `build/linux-install-userarea-2m0ake12` | 811,494 | `3a35509161e57b9e159788ff22e4d03e76fd3b446d90ea1a92f809038d795112` |

Only one hardware region was exposed at a time. No simultaneous multi-LUN boot-region command was used.

| Shared output/input | Bytes, when applicable | SHA256 |
| --- | ---: | --- |
| `shim/shim.c` (LF source) | — | `10cac5fc32e4eff73d1a8bf72642eae1effd22d3dce5a1a581b4573b1be91977` |
| `shim/atf_common.h` (LF source) | — | `4e07347233b6fedf3d59afe8a81974beda88e76e62fad9d0053f42247bffd098` |
| `shim.bin` | 1,336 | `33b583d78c8b0b008d3645e9b65feb511253c6dff81b401d62d28bb6e57dd1e2` |
| `shim.imx` | 9,728 | `4e29cfa5230758619fbc82a730e940dc11d85d21ebc0dcdd0f4249a1d29e2281` |
| `shim.elf` | 68,424 | `ce8cf74359e9b040ce4e34bdaa5f7c3941cc3a65ef0a24ecbfa22c17c53744a5` |
| Native `mkimage_imx8` | 39,624 | `e6dac327e08182050dfb2fbac370af9e1474336529c0f8485fe023bb9e23b5d1` |

The initial user-area builder's manifest pins source SHA256 `d1eb5ad48d7ef7f3358024fb628706aaac9899d582f8f05dab69ed10f0658c4e`. That exact original script revision was not located; the current region-capable script differs and has LF SHA256 `a8311976066e0d38df6b1ca129f3b07567db0c0d88f5b44416013d35bd0e70be`, matching the boot0/boot1 builds. The writable builder has LF SHA256 `344b0bfb1f8105d6a364a4b04284a93df609d42b7494b4fe0f9638d6ff8a116d`.

**Missing command evidence:** the original child worker's top-level builder-launch commands were not recovered in the root chat. The internal compiler/patch/packaging argv above **were** recovered from successful build logs and manifests. A current helper invocation such as `python3 scripts/build-linux-backup.py --region Boot0 ...` would be a reproduction template, not recovered history; this report does not substitute it for the missing original command.

**Evidence:** WSL output directories above, each containing `manifest.json`, `build.log`, `.config`, linked artifacts and callback disassembly; Windows copies `work/ram-boot-bundle/manifest.json`, `work/ram-boot-boot0/manifest.json`, `work/ram-boot-boot1/manifest.json`, `work/ram-install-userarea/manifest.json`. The audit rehashed 32 outputs, six reference inputs and six compiler binaries against saved manifests. This confirms retained bytes, not a new build or cross-host reproducibility test. Build manifests still say `built-and-statically-checked-not-device-tested`; later transfer/backup evidence establishes actual device use.

## 5. Temporary USB boot

### Successful transport sequence

**Observed Windows UUU arguments**, with bundle location and USB path replaced. Each command was a separate native UUU invocation with `-m <VERIFIED_USB_LOCATION> -t 20 -T 20`. The helper checked all input hashes and the expected mode before proceeding.

```powershell
& $Uuu -m <VERIFIED_USB_LOCATION> -t 20 -T 20 'SDP:' boot -f spl_0-60k.img
# After re-enumeration as SDPV:
& $Uuu -m <VERIFIED_USB_LOCATION> -t 20 -T 20 'SDPV:' write -f atf.bin -addr 0x00920000
& $Uuu -m <VERIFIED_USB_LOCATION> -t 20 -T 20 'SDPV:' write -f tee.bin -addr 0xbe000000
& $Uuu -m <VERIFIED_USB_LOCATION> -t 20 -T 20 'SDPV:' write -f u-boot.bin -addr 0x40200000
& $Uuu -m <VERIFIED_USB_LOCATION> -t 20 -T 20 'SDPV:' write -f fdt.dtb -addr 0x43000000
& $Uuu -m <VERIFIED_USB_LOCATION> -t 20 -T 20 'SDPV:' write -f shim.imx -addr 0x40000000
& $Uuu -m <VERIFIED_USB_LOCATION> -t 20 -T 20 'SDPV:' jump -addr 0x40000000
```

Here `$Uuu` denotes the verified `work/tools/nxp-uuu-1.5.243/uuu.exe`, and the working directory is the selected RAM bundle. The `SDPV: write` operations above write **RAM addresses**, not eMMC. There was no `FB: flash`, `mmc write` or persistent bootloader write in this transport sequence.

| Phase | Observed USB identity | Success evidence |
| --- | --- | --- |
| Closed-PROG1 ROM startup | `1FC9:0134`, MX8MM, SDP | UUU inventory |
| After reference SPL | `0525:B4A4`, SPL1, SDPV, BCD `0500` | SPL stage log and mode check |
| After shim jump / U-Boot | `0525:A4A5`, USB mass storage | Windows USBSTOR disk, capacity and partition inspection |

UUU sometimes labels `0525:A4A5` as `FB`; the actual interface used here was **UMS**, not a demonstrated Fastboot command channel. Do not send Fastboot flashing commands based on that label.

The guarded `invoke-ram-boot.ps1` helpers supported `CheckOnly` (default), `SPL`, and `LoadAndJump`; the latter required a fresh successful SPL record and SDPV enumeration. Separate bundles selected RO user-area, RO boot0, RO boot1 or writable user-area U-Boot. The shim and reference payloads were otherwise identical.

The original user-area transfer is directly recorded by:

- `work/ram-boot-bundle/transfer-20261209-142716-SPL.log`
- `work/ram-boot-bundle/transfer-20261209-142730-LoadAndJump.log`

All seven commands received success acknowledgements. Subsequent disk inspection and complete backups provide stronger evidence of a functioning boot chain than transfer acknowledgements alone. Initial RO UMS showed 15,758,000,128 bytes and Windows `IOCTL_DISK_IS_WRITABLE` returned `ERROR_WRITE_PROTECT` (19); boot0/boot1 each showed 4,194,304 bytes with the same protection.

**RAM-only versus persistent:** loading the bundles and operating their read-only UMS paths did not intentionally write storage. Loading the writable UMS bundle established access; intentional payload writes began with the separate guarded environment writer in section 6. A primary-GPT-header change was observed before that write and its cause remains unknown, as detailed there. Rebooting loses the RAM-loaded custom bootloader.

**Evidence:** bundle helpers and transfer logs; `work/mirror-userarea-identity.json`, `work/boot0-identity.json`, `work/boot1-identity.json`; backup receipts. Exact mode/USB identity checks are local helper behavior; public instructions must regenerate the physical device identity rather than copy this unit's private values.

## 6. Storage backup and Linux installation

### Original backups actually acquired and verified

| Own-unit backup | Bytes | SHA256 |
| --- | ---: | --- |
| `outputs/mirror-backup-2026-12-09/user-area.img` | 15,758,000,128 | `b2c711cb55d1e238511e3560ceba8f723a46ab053720a506361c37dfcc19dc39` |
| `outputs/mirror-backup-2026-12-09/boot0.img` | 4,194,304 | `cd2aaf1b5c0bdd8e33c082e7e6b2c8b80458d713486cf652de8b0a95d187d24d` |
| `outputs/mirror-backup-2026-12-09/boot1.img` | 4,194,304 | `572310261081df17febd5f7df5abe44f56b5248d7ca293a96be72508c3307833` |

Each corresponding `.img.receipt.json` records **two full source passes and a separate saved-image hash**, all equal. The readers opened the source with `FileAccess.Read`, checked capacity/USB identity and Windows read-only state, and checked `IOCTL_DISK_IS_WRITABLE` returned write protection. Temporary output images were finalized only after verification. The present reconstruction used those historical receipts and metadata; it did not reread the large private dumps.

**Windows PowerShell child arguments, transcribed from recorded elevated launches; placeholders substituted:**

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File "<WORKSPACE>\work\copy-mirror-userarea.ps1"
pwsh -NoProfile -File "<WORKSPACE>\work\run-boot-region-backup.ps1" -Mode Copy -Region Boot0 -ReaderSHA256 4a30019e0b33433ea64b86c3295acce4ea9ab1f54aab26f534107f577132666e -IdentitySHA256 <BOOT0_IDENTITY_SHA256> -AllowBlankSectorMbr
pwsh -NoProfile -File "<WORKSPACE>\work\run-boot-region-backup.ps1" -Mode Copy -Region Boot1 -ReaderSHA256 4a30019e0b33433ea64b86c3295acce4ea9ab1f54aab26f534107f577132666e -IdentitySHA256 <BOOT1_IDENTITY_SHA256> -AllowBlankSectorMbr
```

The actual outer launches used `Start-Process` with the current PowerShell executable, `-Verb RunAs -WindowStyle Hidden -PassThru`. An outer launch exit 0 is not the backup result; the completed child status and receipts establish success. The main reader was `work/windows-backup/Backup-MirrorReadOnly.ps1` (SHA256 `f33967caa5a5e5fc4583bd5f74c7061aa885b92ea2fe755256d0128d0e788aa8`). Boot-region reader SHA256 is in the commands above.

Boot0/boot1 attribution rests on the separately verified single-region RAM U-Boot commands, not guessing from a Windows drive label. Windows classified their all-zero LBA0 as an MBR whole-disk partition. The explicit exception accepted that only after checking zero LBA0, no GPT signature at LBA1/final sector, and exact whole-disk bounds. Boot0 differed from the other unit's reference: its U-Boot, ATF and FDT differed, while TEE matched. Boot1 was nonempty and did not contain the expected boot0 FIT nodes.

**Not performed / not proved:** RPMB backup; backup of other unexposed hardware regions, eMMC configuration registers or SoC OTP/fuses; a hardware restore test; direct SCSI MODE SENSE verification; proof that the two reads bypassed every operating-system/hardware cache. These backups are not a claim that every secure/device state can be recreated. Do not distribute the dumps.

**Evidence:** backup `.receipt.json`, `boot0.provenance.json`, `boot1.provenance.json`, `boot0.audit.json`, `boot1.audit.json`; wrappers above; exact original launch records, with private values removed, in `work/reconstruction-20261211/backup-install-recorded-commands.redacted.json`.

### Target identification and partition map

The target was the Mirror's independently identified USB UMS disk, **15,758,000,128 bytes**, 512-byte sectors, not a boot/system disk. The laptop's internal system disk was a separate device and was excluded. Guarded writers checked the USB parent/identity, serial, capacity, GPT, expected original bytes, stage-specific inspection record and payload hashes. Neither a disk number nor a capacity alone was accepted as sufficient identity.

The own-unit GPT had the following entries. Names and geometry are preserved; unique identifiers are redacted. **These are historical observations for one unit, not default offsets or a flash plan for another mirror.** Regenerate and verify the target's own identity/layout before any write; do not turn this table into an unguarded raw-disk command.

| GPT index | Name | Byte offset | Capacity bytes | Treatment |
| ---: | --- | ---: | ---: | --- |
| 1 | `dtbo_a` | 8,388,608 | 4,194,304 | No intended payload write |
| 2 | `dtbo_b` | 12,582,912 | 4,194,304 | No intended payload write |
| 3 | `boot_a` | 16,777,216 | 67,108,864 | Retained Android boot / amplifier firmware source |
| 4 | `boot_b` | 83,886,080 | 67,108,864 | Linux FAT boot image |
| 5 | `misc` | 150,994,944 | 4,194,304 | No intended payload write |
| 6 | `metadata` | 155,189,248 | 2,097,152 | No intended payload write |
| 7 | `presistdata` | 157,286,400 | 1,048,576 | No intended payload write; spelling is from GPT |
| 8 | `super` | 159,383,552 | 7,516,192,768 | Retained Android vendor firmware source |
| 9 | `userdata` | 7,675,576,320 | 6,274,678,784 | Linux rootfs; expanded on first boot |
| 10 | `fbmisc` | 13,950,255,104 | 1,048,576 | No intended payload write |
| 11 | `vbmeta_a` | 13,952,352,256 | 1,048,576 | No intended payload write |
| 12 | `vbmeta_b` | 13,954,449,408 | 1,048,576 | No intended payload write |

Linux later confirmed eMMC `/dev/mmcblk2`, boot `/dev/mmcblk2p4`, and root `/dev/mmcblk2p9`. The 4,096-byte U-Boot environment window starts at byte **4,194,304 (`0x400000`)**, before the first partition. Its original bytes were all zero and did not contain a valid environment CRC. Its location was supported by analysis of this unit's actual stock U-Boot and the later independent stock-boot test, not inferred solely from finding an empty gap.

### GPT discrepancy: observed, cause unknown

The original primary and physical-end secondary GPT headers/entry arrays passed their individual CRC checks, and entry arrays matched. However, the primary header's alternate/last-usable LBAs referred to a smaller boundary; the sector at its claimed alternate location was zero. Thus the original disk was **not an entirely consistent GPT pair**.

Before the first persistent environment write, the original writer's inspection stopped because the primary header had changed. The comparison found exactly eight changed bytes in that header: its CRC and values for alternate LBA (27,262,975 → 30,777,343) and last usable LBA (27,262,942 → 30,777,310). PMBR, partition entries, physical-end secondary GPT and environment window matched the saved originals. No partition entry had moved or changed size.

The cause of that normalization was **not established**. The revised helpers computed the expected normalized header in memory, checked the observed device bytes against it, and accepted only that exact reviewed difference. They did **not** perform a GPT repair write. Do not invent a `sgdisk`/partition-repair step for the public instructions or claim all storage outside these sampled regions was independently unchanged.

| Checked range | SHA256 |
| --- | --- |
| Original first 34 sectors | `0e61f1426648d56f75fcaafc0b5291426db79e31acc8cfd5724a8924f58560a3` |
| Observed normalized first 34 sectors | `fbe50eb88b12a9b9fe585e77fe3aee72caa0f2cc2262d32fc1718f6be2061faf` |
| Unchanged final 33 sectors | `69b78df1423350277e0a17285af6148ab86a00703a9c3aaadeb5fd8fecf7abe7` |

**Evidence:** `work/offline-audit/user-area-structural-audit.provisional.json`, `declared-alternate-gpt.provisional.json`; `outputs/mirror-install-2026-12-09/gpt-header-change.json`; `work/env-test-inspect-status.json`; `work/windows-install/Write-MirrorEnvTestNormalizedGpt.ps1`.

### Linux release and prepared payloads

| Input/output | Bytes | SHA256 |
| --- | ---: | --- |
| Release `flash-mirror.py` | 12,120 | `4723625e66e830296633e33409bac86b3b4ac9604404eecede728a1eb5a60502` |
| Release `mirror-boot.img` | 67,108,864 | `cfcb3476851c87da4ac895c9e3a72f1e6f3f95fa7bb28900be80c56fe3a7a1d2` |
| Release `mirror-rootfs.img.xz` | 327,348,536 | `c81fe11fbf5753c017fc1502b6a950e37212f8b16d49bf551f8fc83031c020c4` |
| Decompressed rootfs | 3,670,016,000 | `229153ab48274777c36a824ccbb56cd6632234b414c38b7dbae3e006a53f940b` |
| Personalized `boot-customized.img` | 67,108,864 | `6b930c287f5493ff5a4dc34519799eced2da350bdf57700db7446fe65a6b14c8` |
| `env-original.bin` (zero window) | 4,096 | `ad7facb2586fc6e966c004d7d1d16b024f5805ff7cb47c7a85dabd8b48892ca7` |
| `env-test.bin` | 4,096 | `c2bb365e10af1de69291b93c306e0588f520a6c2668f1c93fc4d157ffec1fa30` |
| `env-final.bin` | 4,096 | `9b5ec774a15dc62effd7f5623c7f093bc7ac47f94cf8f64b2ee135f27c1c5368` |

Release source: [LemonadeMirror v1.0-kernel-6.18.60](https://github.com/ikiiftekhar2/lemonademirror/releases/tag/v1.0-kernel-6.18.60). Installed system: Debian 13 arm64, kernel `6.18.60-dirty`. These hash checks identify the bytes used; no upstream signature authentication was recorded.

`work/install-prep/prepare_install.py` performed **offline** preparation. It pinned release hashes, extracted only selected pure functions/constants from `flash-mirror.py` through Python AST handling, checked the own-unit backup/GPT and actual stock defaults, decompressed rootfs, generated CRC-bearing environment images, and customized the FAT boot-script/configuration slots. It verified both legacy-image CRCs, slot sizes and FAT cluster-chain contents, and required unrelated FAT files to remain unchanged. The installer used a fixed image timestamp, not the owner's wall clock. The environment format was four little-endian CRC32 bytes followed by 4,092 environment bytes.

The private settings JSON required exactly `WIFI_SSID`, `WIFI_PASSWORD`, `PASSWORD`, `HOSTNAME`, `TIMEZONE`, `SSH_KEY`, all strings, with owner-only file permissions. The resulting boot image held these secrets until first boot and must not be published. New owners choose their own values. The preparation rejected leading spaces/tabs and semicolons in Wi-Fi SSID/password because the upstream NetworkManager keyfile serialization did not preserve those safely; do not generalize the tested encoder to every possible credential string.

**Exact preparation-launch gap:** successful outputs and the completed base/customize state are retained, but the actual executing outer `prepare_install.py` command was not recovered from history. Its documented commands are `python3 -B prepare_install.py base` and `python3 -B prepare_install.py customize --settings <PRIVATE_SETTINGS>`; these are documented reconstruction templates, **not captured execution records**. The upstream `flash-mirror.py` was not observed flashing the connected device directly. Persistent writes used the Windows helpers below.

### Successful persistent write order and commands

1. Boot the deliberately **writable RAM UMS** variant with PROG1 closed.
2. Write/verify **EnvTest**, setting `bootcmd=ums 0 mmc 2`.
3. User disconnects mains/USB, **opens PROG1**, reconnects USB then mains.
4. Observe UMS from the **stock bootloader**, with no RAM boot sent after this cycle. Save the stock-boot proof.
5. Write/verify **Rootfs**, then **Boot**.
6. Recheck both full on-device payloads, then write/verify **EnvFinal**.
7. Power-cycle with PROG1 open for Linux.

**Windows PowerShell child arguments from successful recorded elevated launches, with device-specific guards replaced:**

```powershell
pwsh -NoProfile -File "<WORKSPACE>\work\run-env-test-normalized.ps1" -Mode Write -DiskNumber <MIRROR_DISK_NUMBER> -ExpectedIdentitySHA256 <ENVTEST_IDENTITY_SHA256>
pwsh -NoProfile -File "<WORKSPACE>\work\run-linux-install-v2.ps1" -Mode Write -Stage Rootfs -DiskNumber <MIRROR_DISK_NUMBER> -ExpectedIdentitySHA256 <ROOTFS_IDENTITY_SHA256>
pwsh -NoProfile -File "<WORKSPACE>\work\run-linux-install-v2.ps1" -Mode Write -Stage Boot -DiskNumber <MIRROR_DISK_NUMBER> -ExpectedIdentitySHA256 <BOOT_IDENTITY_SHA256>
pwsh -NoProfile -File "<WORKSPACE>\work\run-linux-install-v2.ps1" -Mode Write -Stage EnvFinal -DiskNumber <MIRROR_DISK_NUMBER> -ExpectedIdentitySHA256 <ENVFINAL_IDENTITY_SHA256>
```

These launches again used `Start-Process -Verb RunAs -WindowStyle Hidden`. Each stage had a separately inspected identity record. The large-write wrapper pinned the reviewed writer and supplied payload/prerequisite manifests from `work/install-references.json`. Successful writer: `work/windows-install/Write-MirrorLinuxNormalizedGptV2.ps1`, SHA256 `7e563c8b84e230d1f14f76e52a6cd21477b710a261a19c9f85d8319499e80fc8`. EnvTest separately pinned `work/install-prep/env-test-manifest.json` directly and writer SHA256 `d860639dcf15b90064bb044ed7def145856d2cb83a30c5d11dd5d7a68564eeeb`.

| Successful stage | Target byte offset | Bytes written/read back | Payload/readback SHA256 |
| --- | ---: | ---: | --- |
| EnvTest | 4,194,304 | 4,096 | `c2bb365e10af1de69291b93c306e0588f520a6c2668f1c93fc4d157ffec1fa30` |
| Rootfs | 7,675,576,320 | 3,670,016,000 | `229153ab48274777c36a824ccbb56cd6632234b414c38b7dbae3e006a53f940b` |
| Boot | 83,886,080 | 67,108,864 | `6b930c287f5493ff5a4dc34519799eced2da350bdf57700db7446fe65a6b14c8` |
| EnvFinal | 4,194,304 | 4,096 | `9b5ec774a15dc62effd7f5623c7f093bc7ac47f94cf8f64b2ee135f27c1c5368` |

The writer used a fixed range allowlist, source and write-stream hashing, `Flush(true)`, and closed/reopened target readback. It checked GPT anchors, 512-byte adjacent guard sectors and environment state. Android anchor checks covered `boot_a`'s first/final 4 KiB and `super`'s first 12 KiB, **not complete hashes of every retained Android partition**. Before EnvFinal, the writer rehashed the complete on-device rootfs and boot payloads and required the verified prior receipts. No target volume locks were needed/recorded in these successful stages. No partitioning or boot0/boot1 write stage was present.

The initial rootfs launch used `run-linux-install.ps1` and failed before the first copy-loop read or target write: `Math.Min($buffer.Length,$left)` selected an Int32 overload for the 3,670,016,000-byte remaining length. The payload had already been read for preflight hashing. V2 explicitly cast both operands to long. The caller's already-set `WriteAttempted=true` flag is bookkeeping, **not evidence of a partial rootfs write**. Operation-specific failure evidence and synthetic counter-stream checks established this; the corrected retry produced the matching full readback above.

**Evidence:** `outputs/mirror-install-2026-12-09/payload-manifest.json`, `install-plans.json`, `verified-install-writes.json`, `stock-boot-proof.json`, and per-operation `receipt.json`/`failure.json`; `work/windows-install/Test-RootfsLargePathOffline.ps1`. The earlier `install-write-record.txt` says first boot was not yet verified; it is a stage snapshot superseded by the later evidence in section 7.

## 7. Persistent boot, first startup, networking and SSH

### Persistent stock-bootloader environment and Linux boot script

The final stock U-Boot environment selected:

```text
mmc dev 2; fatload mmc 2:4 0x40800000 /boot.scr; source 0x40800000
```

The ordinary Linux script, recovered from the actual post-firstboot FAT image and later restored, was the following, with the owner's root PARTUUID replaced:

```text
setenv kernel_addr 0x40480000
setenv fdt_addr 0x44480000
setenv bootargs "console=ttymxc1,115200 root=PARTUUID=<ROOT_PARTUUID> rw rootwait fbcon=rotate:3"
mmc dev 2
fatload mmc 2:4 ${kernel_addr} /Image
fatload mmc 2:4 ${fdt_addr} /imx8mm-mirror.dtb
booti ${kernel_addr} - ${fdt_addr}
```

This block is **U-Boot command language**, not a Bash command to paste into the running Linux terminal. The `-` in `booti` means no initrd argument here. The FAT file `boot.scr` was a legacy U-Boot script image with verified CRCs, padded to its 2,048-byte slot.

| Installed ordinary boot file | Bytes | SHA256 |
| --- | ---: | --- |
| `boot.scr` | 2,048 | `7f6acdb815c5d65ec10616f42d97b97a26f1feb92ae001a85e691e6cd8207938` |
| `Image` | 49,744,384 | `97c5b8a87d5b7f56a3e64510bd12bca6de7e0aa86edc23f1292f7fd9280e225a` |
| `imx8mm-mirror.dtb` | 39,642 | `1f0702287ff95611776b89f42c665684706ed8c025a9bb42292e4deffe15dc41` |

The initial persistent boot was reached with PROG1 open. A dark screen and lack of hostname resolution initially obscured progress; neither disproved Linux startup. The image included a service deliberately setting backlight brightness to zero, and no working mDNS/Avahi hostname resolution was established.

### First-boot implementation and evidence

Retained pinned implementation: `work/install-prep/mirror-firstboot.pinned.py`, SHA256 `f338e17f9bb80e5498afe1100068d28886249ce4af51d97df6366183d05f2969`. Its relevant actions were:

1. Locate the `MIRRORBOOT` FAT/config by label. The pinned script assumes eMMC `/dev/mmcblk2`, `super` `/dev/mmcblk2p8` and Android `boot_a` `/dev/mmcblk2p3`; those paths are hard-coded, not dynamically discovered. Root filesystem discovery for resizing uses `findmnt`.
2. Parse Android logical-partition metadata in `super`; require `vendor_a` to be one contiguous extent. Map it with `losetup -r -f --show -o <OFFSET> --sizelimit <SIZE> <SUPER_DEVICE>` and mount ext4 `ro,noload`.
3. Copy Wi-Fi/Bluetooth firmware from that **own-unit Android vendor filesystem**, plus two 3,264-byte amplifier DSP tables located by their magic in own-unit `boot_a`. Create the board-specific NVRAM filename alias.
4. Read the key/value first-boot config without shell evaluation. Write a root-owned mode-0600 NetworkManager keyfile for `wlan0`, autoconnect, WPA-PSK and automatic IPv4/IPv6.
5. Set the `mirror` user's password through `chpasswd` stdin; install the supplied SSH public key with directory/file permissions 0700/0600 and proper ownership. When a key is supplied, append `PasswordAuthentication no` to `/etc/ssh/sshd_config.d/10-mirror.conf`.
6. Set hostname/timezone, run `ssh-keygen -A`, and use `resize2fs` on the discovered root filesystem.
7. Synchronize, zero the 4,096-byte first-boot configuration slot, fsync and unlink the config, create `/var/lib/mirror-firstboot.done`, then request `systemctl --no-block reboot`. The completion marker prevents re-running first boot.

The own-unit vendor extent was 464,449,536 bytes. The importer used hash-prefix checks for firmware warnings; it was not an independent authenticated firmware distribution system. The later offline rootfs capture contained these complete hashes:

| File below `/lib/firmware/` | Bytes | SHA256 |
| --- | ---: | --- |
| `brcm/brcmfmac43455-sdio.bin` | 636,847 | `c0d970e5a1d27b7c7461440c57799ddc096d5f7bcff07b95ef90f9d82479771b` |
| `brcm/brcmfmac43455-sdio.clm_blob` | 4,733 | `098a4eb82b0e18087a8f97543148732a21a3ddbba6b871fc81d9ffd42f4edb20` |
| `brcm/brcmfmac43455-sdio.txt` | 3,368 | `79d966657af93bbf330e5744d95dc7496a88f81a9590dbd92f98396364138d97` |
| `brcm/brcmfmac43455-sdio.lululemon,mirror-v1.1.txt` | 3,368 | Same NVRAM bytes/hash as preceding row |
| `brcm/BCM4345C0.hcd` | 58,514 | `b964b37338552780458f2034a9ebb479c0d35704dc08c788a7048ec457fdcafa` |
| `tas5805m_dsp_tweeters.bin` | 3,264 | `6a01cc299b2840067e9132e2fb3d49cbaffca33da4da85244251465d045f9659` |
| `tas5805m_dsp_woofers.bin` | 3,264 | `510a1456d13e13d9210139294ec395e485933eacfb0129240d5111a5ab2673c1` |

When Wi-Fi did not appear, the owner returned to closed-PROG1 recovery and a read-only RAM UMS capture was acquired. Its evidence showed:

- Clean ext4 expanded to the full **6,274,678,784-byte** userdata partition.
- The first-boot completion marker existed; its 1970 timestamp reflected an unset clock.
- Expected firmware and network configuration were present; the stored settings matched the originally supplied values. This did not prove those values were correct for the router.
- The FAT first-boot config was absent and its slot zeroed; no FAT first-boot failure log was present.
- SSH host keys and the dedicated authorized public key existed; normal SSH password authentication was disabled.
- GPT and final environment were unchanged in the checked capture.

The full post-firstboot userdata capture's SHA256 was `89fa1a71b46dd6794177c7756f52dc690c35ea056e1a10031bde7809843145ee`; its private file must not be distributed. Offline completion alone did not prove live network reachability. There was no persistent journal/DHCP history in that capture sufficient to explain the failed Wi-Fi association.

Recorded installed packages included NetworkManager `1.52.1-1`, OpenSSH `1:10.0p1-7+deb13u4`, systemd `257.13-1~deb13u1`, and wpasupplicant `2:2.10-24`.

**Evidence:** `outputs/mirror-install-2026-12-09/firstboot-rootfs-diagnostic.json`, `firstboot-service-diagnostic.json`, `firstboot-verification.txt`; pinned first-boot source; private capture receipts. Do not publish those files unreviewed: some contain key fingerprints or identifiers despite containing no plaintext password.

### Temporary USB network access used to diagnose Wi-Fi

Because the router had no new Mirror lease, the workflow prepared boot-only USB-network diagnostics. This was an actual part of achieving SSH on this unit, rather than a prerequisite required by every installation.

Two **persistent 64 MiB `boot_b` image writes** occurred through guarded UMS writers. Both had complete matching readbacks and unchanged final environment/GPT/adjacent guards:

| Diagnostic image | SHA256 | Runtime outcome |
| --- | --- | --- |
| V1 | `c0da27b97e4355f88a79b16314c8ce01aee7dc8cca4890e9bb31e92fa7690910` | Boot-image write succeeded; USB-network setup failed |
| V2 | `90c53cc9d11c89bb60f37df710741bbd11c12ee648be10e8ac098d053a0a3f4b` | Boot-image write succeeded; Linux USB NCM and SSH subsequently worked |

**Recorded Windows child launch arguments, identifiers replaced:**

```powershell
pwsh -NoProfile -File "<WORKSPACE>\work\run-bootdiag-write.ps1" -Mode Write -DiskNumber <MIRROR_DISK_NUMBER> -ExpectedIdentitySHA256 <DIAG_V1_IDENTITY_SHA256>
pwsh -NoProfile -File "<WORKSPACE>\work\run-bootdiag-retry-write.ps1" -Mode Write -DiskNumber <MIRROR_DISK_NUMBER> -ExpectedIdentitySHA256 <DIAG_V2_IDENTITY_SHA256>
```

V1 used a fixed configfs network interface name `mirrorusb0` before binding. The installed driver/source required the literal format **`mirrorusb%d`**, resolving to `mirrorusb0` after binding. That was a definite blocking defect; V1 did not log every command, so the evidence does not exclude an earlier failure too. V2 corrected it. Two superseded V2 candidates were prepared but not flashed; only the hash above was the successful deployed image.

The V2 `boot.scr` added `systemd.run` commands to mount the boot FAT, run the diagnostic script under `timeout --kill-after=5s 120s`, unmount it, and explicitly start `multi-user.target`. That final command mattered because the generator redirected the normal default target. The nonfinal commands used systemd's `-` ignore-failure prefix. V1's outer timeout had been 90 seconds. The retained Linux image builder used `mcopy`/`mdel` and `fsck.fat -n` on ordinary files, then verified all unrelated FAT files, kernel and DTB unchanged; those diagnostic tool versions were not fully captured.

Successful runtime script: `work/usb-diagnostics/mirror-usb-diagnostic-v2.sh`, SHA256 `54ae1fbe74c5444a931599b02fc9da7a955509e3c416fce482d5c499037f5432`. The script created a runtime configfs NCM gadget. With PROG1 open, Windows enumerated VID/PID **`1d6b:0104`**, USB class **EF/02/01**, using Microsoft's UsbNcm driver.

Windows helper `work/windows-network/Set-MirrorUsbNcmV3.ps1` (SHA256 `5f8af4aaccd46e9f7dadbbca2e8699e0b838437df020e2a7641dc879aca89fef`) added only a temporary ActiveStore IPv4 address on the identified NCM adapter. It added no gateway, DNS, NAT or default route. Earlier helper guards rejected existing default IPv6 DNS placeholders or an empty PersistentStore route enumeration before mutation; V3 handled those observed states.

SSH used a dedicated key and **strict host-key checking**, with the host key recovered from the owner's verified rootfs capture and pinned under alias `mirror-installed`. A prepared checklist mentioned `accept-new`; the executed verified path used strict checking instead. `work/Invoke-MirrorPython.ps1` transported scripts and supplied sudo authentication through protected local storage and stdin, not passwords in argv.

The first live SSH checks established hostname `mirror`, kernel `6.18.60-dirty`, device-tree model `lululemon Mirror V1.1`, read/write ext4 root `/dev/mmcblk2p9`, the first-boot marker, active NetworkManager/SSH, and zero failed systemd units. `wlan0` existed but had no IP. The owner subsequently confirmed a test pattern with all four edges visible, supporting that Linux and the panel worked; graphics/dashboard setup is outside this report.

**Evidence:** `outputs/mirror-install-2026-12-09/usb-diagnostic-first-attempt.json`; `work/usb-diagnostics/boot-image-v2-manifest.json`, runtime script and `boot-diagnostic-v2.cmd`; `outputs/mirror-install-2026-12-09/usb-diagnostic-write-receipt.json`, `usb-diagnostic-v2-write-receipt.json`; late installation chat's SSH outputs and user display confirmations.

### Wi-Fi repair and live LAN SSH

Read-only live diagnostics established a loaded `brcmfmac` driver, managed `wlan0`, no rfkill block, visible strong target access points and a loaded saved secret. Association logs moved through config/need-auth/failure with status 16 and later `no-secrets`. Those messages alone did not prove a particular RF-band, country-code or firmware defect.

A private comparison with the laptop's working saved Wi-Fi profile established that the originally entered Mirror PSK **differed**. Only the comparison result was reported; the working secret was transferred over SSH stdin. The repair script changed only that PSK through GLib keyfile serialization, retained a private original under `/run`, atomically replaced the mode-0600 connection file and reloaded NetworkManager.

**Recorded Windows command excerpt:**

```powershell
& .\work\Send-MirrorWifiFromLaptop.ps1 -ExpectedScriptSHA256 983e328c6909d5abc08d0fef63b8a367414392261b633ae67c56c3b28eff58bd
```

That command's initial activation returned exit 1 even though the credential update was applied. The next executed helper explicitly retried a cached 2.4 GHz access point:

```powershell
& .\work\Invoke-MirrorPython.ps1 -ScriptPath .\work\wifi-diagnostic\try-cached-24ghz.py -Sudo -TimeoutSeconds 75
```

Inside that helper the activation argv was `nmcli --wait 45 connection up uuid <CONNECTION_UUID> ifname wlan0 ap <SELECTED_BSSID>`. This succeeded in about 21.4 seconds without persisting a band restriction. Later verification showed the actual connection at **5 GHz, 5765 MHz**. Therefore the evidence does **not** support “this Mirror only supports 2.4 GHz” or “5 GHz was the root cause.” No driver, firmware-offload or country-code change was ultimately required. Survey warnings about other channels were not proof of the target AP's failure.

Two further issues were corrected:

- The Mirror still had a 1970 clock. A helper set it from laptop UTC and restarted time synchronization; HTTPS then succeeded and the final check reported NTP synchronized.
- The temporary diagnostic script's `umask 077` had created `/run/NetworkManager` and `/run/NetworkManager/conf.d` with mode 0700. Root DNS worked, but ordinary users and `_apt` could not traverse the directory containing NetworkManager's runtime resolver data. Inspection established that cause; changing those two root-owned directory modes to 0755 restored user DNS. Config files remained 0600, and DNS-server values were not changed. Restoring ordinary boot removed this diagnostic script from future startup.

Successful live checks then established a DHCP IPv4 address, working routing/DNS/HTTPS, and an authenticated SSH session to the **Mirror's LAN address** with its pinned host key. An old router entry and a separate IP later identified as the laptop were rejected as evidence of the new Mirror installation.

Normal access was **SSH port 22**, username **`mirror`**, dedicated key authentication. The Linux/sudo password was owner-chosen; it was not a universal image password. A later source-restricted temporary password SSH listener on port 2222 was an optional other-PC access experiment, not part of the base installation or its persistent SSH configuration.

**Recommendation for new-owner documentation, not an additional recorded execution:** once the owner's Mirror address and host key are verified, a client command can be presented as:

```powershell
ssh -i <SSH_PRIVATE_KEY> -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o HostKeyAlias=mirror-installed -o UserKnownHostsFile=<KNOWN_HOSTS> mirror@<MIRROR_LAN_IP>
```

**Evidence:** `work/wifi-diagnostic/live_wifi_auth_readonly.py`, `repair_wifi_from_stdin.py`, `try-cached-24ghz.py`, `verify-online.py`, `sync-clock-and-inspect-apt.py`; `work/Send-MirrorWifiFromLaptop.ps1`; `work/webpage-test/inspect-dns-permissions.py`, `fix-runtime-dns-and-simulate.py`; `work/wifi-repair-result.json`, `work/wifi-24ghz-after-repair.json`; `outputs/mirror-install-2026-12-09/wifi-online-verification.json`, `linux-and-webpage-verification.json` and the corresponding live command outputs. These source files contain unit-specific values; sanitize/generalize them before publication.

### Final ordinary-boot restoration and diagnostic cleanup

Once LAN SSH worked, the workflow replaced **only `boot.scr`** on the FAT filesystem from diagnostic SHA256 `29da3cdd8ed97a5bbe1597d36942d0bd41da10f2876dd4842881e8a8fdbeb6f1` to the ordinary script SHA256 `7f6acdb815c5d65ec10616f42d97b97a26f1feb92ae001a85e691e6cd8207938`. Kernel, DTB and every other FAT file were verified unchanged.

`work/boot-restore-review/restore_ordinary_boot.py` (SHA256 `bfb293127a55ec7ea77bd0cfced14d332489f9db74beb18ad1ddf603d5f7a544`) checked model/root/partition identities, mounted read-only for inspection, retained a runtime backup, remounted read/write, used a same-filesystem temporary file with fsync/rename, then unmounted and remounted read-only for verification. It did not rewrite a whole raw boot partition while Linux was running. The executing apply wrapper prepended `sys.argv=['restore_ordinary_boot.py','--apply']`.

**Recorded PowerShell invocation excerpts, after generating that apply wrapper:**

```powershell
& .\work\Invoke-MirrorPython.ps1 -Address <MIRROR_LAN_IP> -ScriptPath .\work\boot-restore-review\restore_ordinary_boot_apply.py -Sudo -TimeoutSeconds 120
& .\work\Invoke-MirrorPython.ps1 -Address <MIRROR_LAN_IP> -ScriptPath .\work\stop-usb-diagnostic.py -Sudo
```

Between those calls, an elevated cleanup removed the temporary Windows NCM address and restored DHCP using the V3 setup receipt. The stop helper invoked the pinned runtime control script to remove the gadget. Final live checks showed USB diagnostics gone, Wi-Fi/SSH still working and NTP synchronized. PROG1 remained open. The ordinary screen-off service would again apply on a later normal boot; the running webpage test was a separate transient display exercise.

**Limit:** there is no recorded reboot **after** the final ordinary-boot-script restoration/cleanup. The evidence proves persisted script/readback and a working live Linux/SSH system, not an observed post-cleanup reboot or a tested restore to Android.

**Evidence:** `outputs/mirror-install-2026-12-09/ordinary-boot-restore-result.json`, `ncm-cleanup-result.json`, `usb-stop-and-final-live-check.json`; `work/boot-restore-review/ordinary-boot-manifest.json`, `boot-ordinary.cmd`, `restore_ordinary_boot_apply.py`; late chat command execution records.

## 8. Recovery, failed approaches and final sequence

### Failures to preserve accurately in public instructions

| Attempt/observation | Actual outcome and correction | What not to claim |
| --- | --- | --- |
| Initial WSL installation without elevation | Failed; guarded elevated installer succeeded | Windows was replaced or the laptop needed repartitioning |
| Upstream macOS build wrappers | Linux-specific builders/toolchain/packaging checks were supplied | Unchanged upstream one-command setup was demonstrated on Windows |
| First raw first-boot diagnostic read | Buffered 4 MiB sequential stream could read ahead beyond the tiny final GPT range; I/O failure/USB storage stall. Recovery used a power cycle and fresh RO RAM boot; V2 used buffer size 1, RandomAccess and exact bounded reads | The initial ROM/RAM loader failed, or a successful PnP restart message alone proved storage recovery |
| Initial environment inspection | Refused changed GPT anchor; exact primary-header difference reviewed, then narrowly accepted | The writer repaired GPT, or the responsible component was identified |
| First rootfs writer | Int32 `Math.Min` overflow before the first copy-loop read/target write, after preflight hashing; explicit 64-bit V2 retry succeeded | A partial rootfs was flashed merely because `WriteAttempted` was true |
| USB NCM diagnostic V1 | Image write/readback passed, gadget setup failed; literal `mirrorusb%d` fixed a demonstrated blocker | A verified boot-image write implies a functioning gadget |
| Early NCM Windows helper revisions | Conservative guards failed before mutation; V3 handled observed default/empty states | An arbitrary adapter or persistent host network route was changed |
| No router hostname / dark display | Offline firstboot capture and then USB SSH proved Linux startup | Missing mDNS, an old offline lease or a black panel proves no boot |
| Initial Wi-Fi settings | Saved PSK differed from the working laptop profile; corrected privately, then association succeeded | Firmware or 5 GHz incapability was established as the cause |
| Initial user DNS after Wi-Fi | Diagnostic-created runtime directory modes blocked traversal; chmod 0755 fixed it | Router DNS settings needed replacement |
| Clock at 1970 | Set time and restart synchronization; HTTPS/NTP verified | Device timestamps before synchronization are trustworthy chronology |

The raw-read correction is evidenced by `work/windows-backup/Read-MirrorFirstBootDiagnosticsV2.ps1`, `Test-DiagnosticTailReadsOffline.ps1`, failed `work/firstboot-diagnostics-boot-status.json` and completed `work/firstboot-diagnostics-v2-boot-status.json`. A PnP restart was attempted; the later successful acquisition after physical recovery is the decisive evidence. Upstream reference documentation also discusses earlier macOS Fastboot experiments; those are **not** automatically failures from this laptop's history.

### Final working sequence, in order

1. Verify execution host is the laptop, not the desktop; inspect the attached Mirror and original SDP identity.
2. Keep Windows; install WSL 2 Ubuntu and provision the pinned Linux compiler/source workspace.
3. Obtain/verify the reference SPL and boot0, parse its FIT components, build/check the Linux U-Boot/shim variants.
4. With PROG1 closed, perform the seven-command ROM → SPL → RAM payload/jump sequence for **RO user area**; identify and acquire/verify the complete original user-area backup.
5. Power-cycle into recovery and repeat with **RO boot0**, then **RO boot1**; verify each backup independently.
6. Inspect own backups, actual stock defaults and partition geometry. Prepare Linux rootfs, personalized FAT boot image, test environment and final environment offline.
7. Load the writable user-area RAM UMS variant. Review the GPT discrepancy and write/read back EnvTest with the guarded writer.
8. Disconnect power/USB, open PROG1, reconnect USB then power. Verify **stock U-Boot starts UMS without another RAM download**.
9. Write/read back rootfs, boot image and finally the environment; recheck complete rootfs/boot before the final environment switch.
10. Power-cycle with PROG1 open. First boot imports own-unit firmware, sets account/network/SSH, expands ext4, removes the settings file and requests reboot.
11. In this case, because Wi-Fi was absent, return to closed-PROG1 recovery, acquire read-only firstboot diagnostics and deploy the corrected V2 USB NCM boot diagnostic. Reopen PROG1 and boot Linux.
12. Pin the SSH host key from the verified own-unit capture, configure the temporary laptop NCM address and confirm Linux through USB SSH.
13. Correct the Wi-Fi PSK privately, retry association, repair diagnostic-created runtime permissions, synchronize time, and verify LAN SSH/routing/DNS/HTTPS.
14. Restore/read back ordinary `boot.scr`, remove the laptop's temporary NCM address and stop the runtime gadget over LAN SSH. Leave PROG1 open. Record that no further reboot was observed in this installation record.

This ordered list summarizes the observed successful path. It does not authorize applying this unit's raw offsets, identifiers or private helpers to another board revision without validation.

### Missing evidence and work needed before publishing a reproducible installer

- The precise top-level child build/extraction/preparation launch commands were not all recovered. The **internal successful build argv**, output artifacts and persistent write launches were recovered. The initial user-area builder's exact earlier source revision is identified by hash but its original file copy was not found.
- There is no complete historical host-package lockfile/version inventory, nor a clean second-machine rebuild proving byte-identical outputs. Fixed timestamps and matching retained hashes are not that test.
- Physical pad geometry, connector/adapter details, measured power-off intervals and per-cycle photographs were not recorded. Do not add an invented wait duration or UART wiring step.
- The actor responsible for the observed pre-write GPT normalization remains unknown. Public tooling should diagnose such differences and stop for review rather than silently bypass checks.
- RPMB/OTP/eMMC configuration backup and a hardware restoration test were not performed. Retained Android partition anchors were checked, but their complete contents were not rehashed after every write.
- Offline firstboot verification did not have persistent logs proving the initial association failure. The later PSK comparison and live results are stronger evidence for the actual recovery.
- No post-cleanup reboot, broader hardware-variant compatibility, camera/audio validation or full power-loss recovery test is established here.
- **Recommendation:** extract/generalize the local helpers into reviewed public source, parameterize paths/device identifiers, preserve fail-closed identity/range/hash checks, use private credential input, add ordinary-user DNS and final-reboot acceptance checks, and test on a fresh owner-controlled unit. These improvements are proposals, not completed work in this chat.

### Credits and publication boundary

Credit **jmurzy/mirror1.1** for the reference investigation, scripts and patches; **Gouda-percha / Failed Attempts** for the original recovery research, reference image links and shim code; **LemonadeMirror / ikiiftekhar2** for the Debian/kernel release and firstboot/install logic; **NXP** for UUU, U-Boot and imx-mkimage; and the respective Linux, Debian, Ubuntu, GNU and xPack projects for their components. Sources and pinned revisions are linked in section 3.

The retained reference repository's `THIRD_PARTY_NOTICES.md` explicitly limits its MIT grant to its own original material. It excludes reproduced shim code, patches containing upstream context, external software and firmware/images. No explicit upstream license is recorded for the reproduced `shim.c`/`atf_common.h` code; attribution alone is not redistribution permission. Preserve each upstream project's applicable notices/source obligations when distributing derived software.

Do **not bundle** this owner's disk dumps, personalized boot image, settings, SSH keys, host-key inventory, captured rootfs, DPAPI files or unsanitized logs. Treat reference vendor SPL/ATF/TEE/FDT and extracted Broadcom/amplifier firmware as third-party/proprietary assets whose redistribution rights have not been established by this procedure. Link to provenance and document owner-local extraction instead of presenting them as freely redistributable family-mirror assets. A checksum verifies identity, not licensing, authenticity or compatibility.

### Evidence index for contributors

| Claim group | Primary retained evidence |
| --- | --- |
| Host/WSL installation | Initial chat commands; `work/install-wsl.ps1`, `wsl-install.log`, `wsl-install-status.json`, `provision-mirror-build.sh` |
| Reference/source/compiler/build | WSL `build/reference-components-manifest.json`; four WSL build directories in section 4; Windows RAM bundle manifests, payloads and transfer logs |
| Original storage acquisition | `outputs/mirror-backup-2026-12-09/*.img.receipt.json`, region provenance/audits; Windows backup readers |
| Layout, GPT review, persistent writes | `work/offline-audit/`; `outputs/mirror-install-2026-12-09/gpt-header-change.json`, `payload-manifest.json`, `stock-boot-proof.json`, `verified-install-writes.json`, per-operation receipts/failure records |
| First boot | Pinned firstboot script; `firstboot-rootfs-diagnostic.json`, `firstboot-service-diagnostic.json`; private capture receipt |
| USB diagnostic recovery | `work/usb-diagnostics/`; V1/V2 write receipts; Windows NCM helper and setup/cleanup receipts; live chat output |
| Wi-Fi and SSH success | `work/wifi-diagnostic/`; `wifi-online-verification.json`, `linux-and-webpage-verification.json`; authenticated live command results |
| Final normal script and cleanup | `ordinary-boot-restore-result.json`, `ncm-cleanup-result.json`, `usb-stop-and-final-live-check.json`; `work/boot-restore-review/` |
| Audit navigation | New `work/reconstruction-20261211/environment-history-evidence.json`, `environment-build-evidence.json`, `ram-boot-audit.md`, `ram-bundle-hashes.json`, `backup-install-evidence.md`, `backup-install-recorded-commands.redacted.json` |

The new audit indexes aid navigation; original execution logs and receipts take precedence over summaries. No files were uploaded to GitHub and no repository publication was performed as part of this reconstruction.
