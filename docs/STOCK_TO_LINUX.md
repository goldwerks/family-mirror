# From a stock lululemon Mirror to Linux

FamilyMirror runs **after Linux is installed**. On the owner's BOE Mirror V1.1, the successful conversion used **PROG1 USB recovery, a Windows laptop with WSL build tools, RAM-loaded U-Boot, and guarded Windows storage writers**. No UART or JTAG adapter was used. The custom U-Boot stayed in RAM; the original bootloader was retained and its environment was changed to start Debian.

The owner supplied the [complete installation reconstruction](INSTALLATION_RECONSTRUCTION.md) on December 11, 2026. It records the December 9–10 installation, including verified backups, write receipts, USB SSH, Wi-Fi repair and working LAN SSH. This guide follows that sequence instead of presenting the separate UART-based community installer as the method used on this unit.

**This is a documented successful conversion, not a complete public installer.** The reconstruction references local build, inspection and guarded write helpers that have not been exported to this repository. Their filenames and missing interfaces are listed below. Public instructions cannot replace those safeguards with guessed `dd`, disk-number or flashing commands. No installation was rerun while preparing these docs, and the underlying private logs were not independently reacquired for publication.

## 1. Identify the hardware and understand the changes

| Item | Observed installation |
| --- | --- |
| External model | `M1.1-10024980` |
| Main board | Mirror V1.1 EVT rev A08 |
| SoC / panel | NXP i.MX8M Mini; BOE `DV430FHM-NN6` |
| ROM recovery mode | UUU `MX8MM`, `SDP`, USB `1fc9:0134` |
| Installed base | LemonadeMirror release `v1.0-kernel-6.18.60`: Debian 13 ARM64, kernel `6.18.60-dirty` |
| Successful access | Linux user `mirror`, SSH port 22 with the owner's dedicated key; LAN address verified from the running mirror |

A wireless-module FCC ID or similar enclosure does not establish compatibility. Compare the board, panel and recovery identity with the [community hardware reference](https://github.com/ikiiftekhar2/lemonademirror/blob/main/docs/hardware-reference.md). Other revisions require their own validation; a generic Pi or i.MX8MM evaluation-board image is not a substitute for the signed-SPL boot chain.

| Stage | What changed |
| --- | --- |
| Laptop preparation | WSL 2 Ubuntu and build tools were installed on the approved laptop; Windows remained installed. No host-drive repartitioning or Windows replacement was recorded. This **does** change the host's software configuration. |
| Reference SPL + RAM payloads | UUU loaded SPL, ATF, TEE, U-Boot, device tree and shim into RAM. Rebooting loses the custom bootloader. |
| Read-only backups | Separate user-area, boot0 and boot1 UMS variants exposed one region at a time for verified reads. |
| Persistent installation | A 4 KiB stock U-Boot environment window and the existing `userdata` and `boot_b` partitions were written. No custom bootloader was flashed to boot0/boot1, and no fuse/OEM-unlock operation was evidenced. |
| First boot | Imported firmware from retained Android partitions, configured the account/network, expanded the root filesystem and removed the first-boot settings file. |
| Recovery on this unit | Two diagnostic `boot_b` images were written to obtain temporary USB NCM networking. Ordinary `boot.scr` was later restored; temporary USB networking was removed. |

“Unlock” in this record means obtaining recovery access and arranging Linux boot through the stock bootloader. It does not mean disabling secure boot or proving unrestricted persistent firmware replacement.

## 2. Prepare PROG1 and the host

Use [the preparation guide](INSTALL_PREPARATION.md) for exact pinned-source checkout, reference size/hash checks, offline FIT extraction and enumeration-only UUU commands. These steps are reproducible independently of the missing installation-laptop helpers. They do not send a RAM payload or write storage.

The owner soldered a separate wire to each identified PROG1 pad and connected their free ends for recovery. For normal boot, those ends were separated. **PROG1 is not UART.** The [owner-confirmed board photographs](PROG1_REFERENCE.md) now show the exact round/square pad pair used on this unit and its orientation beside L2/C163. The original reconstruction did not include those photos; the owner confirmed the location separately. No measured electrical pinout, cable-connector identification or soldering qualification is supplied. Do not infer pads on another revision from a similar-looking board. Read [Gouda-percha's recovery research](https://failedattempts.neocities.org/) and the [pinned Mirror 1.1 research](https://github.com/jmurzy/mirror1.1/tree/2f48c62a6576f27bc0da5f26ce1f54d8a69ddde5) before choosing a connection method.

The recorded power sequence was:

1. Disconnect mirror mains power **and USB**.
2. Join the identified PROG1 wire ends for recovery, or separate them for normal boot.
3. Reconnect USB to the same laptop port, then reconnect mains power.
4. Inspect the resulting USB identity before sending anything.

The enclosure contains exposed mains circuitry. Make and insulate connections while unpowered. No specific power-off wait duration was retained in this installation record. A dark panel in ROM recovery was observed and did not establish a display fault.

The successful host used Windows 11, native Windows NXP UUU 1.5.243, PowerShell 7.6.9, WSL 2 with Ubuntu 24.04.5, and xPack AArch64 GCC 15.2.1-1.1. Native Windows handled USB and raw disks; WSL supplied the Linux filesystem/compiler environment. No USB passthrough into WSL, Docker build or separate full VM was recorded. Allow space for the approximately 15.8 GB original user-area backup, boot-region backups, another backup copy, Linux images and build outputs.

**Checkpoint:** confirm the intended host and independently identified mirror in SDP mode. An SDP device alone is not working U-Boot, a usable disk, or Linux.

## 3. Prepare the pinned RAM boot components

The [reconstruction's source table](INSTALLATION_RECONSTRUCTION.md#3-sources-and-boot-components) records these pins:

| Source | Revision / role |
| --- | --- |
| `jmurzy/mirror1.1` | `2f48c62a6576f27bc0da5f26ce1f54d8a69ddde5`; reference scripts, patches and shim research |
| `nxp-imx/uboot-imx` | `d26632454196662187c2562e404655fa88eea4cb`; local U-Boot build |
| `nxp-imx/imx-mkimage` | `1b577853ae1afe1f26cdef27548da52fb424af48`; Linux shim packaging |
| LemonadeMirror | [Release `v1.0-kernel-6.18.60`](https://github.com/ikiiftekhar2/lemonademirror/releases/tag/v1.0-kernel-6.18.60); boot/rootfs binaries, not locally compiled kernel/rootfs |

Reference SPL and boot0 came from the community-linked files, **not this mirror's backup**. The FIT parser extracted ATF, TEE and FDT from the verified reference; all successful RAM bundles used those inputs with the locally built U-Boot. The reference `spl_0-60k.img` is actually 384 KiB, and reference boot0 is 80 bytes longer than this unit's 4 MiB boot0. Do not truncate based on a filename. The appendix supplies original hashes and extraction details.

The upstream wrappers assumed macOS. The owner used separate Linux builders on the WSL filesystem, a pinned Linux compiler, normalized patches, and a fixed build epoch. They built four variants: read-only user area, read-only boot0, read-only boot1, and deliberately writable user area. Backup variants patched both the UMS LUN and write callback; linked disassembly and Windows write-protection checks supported their read-only behavior. All variants disabled persistent environment storage and `saveenv` in the **RAM-loaded custom U-Boot**. Later raw writes changed the stock bootloader's own environment separately.

The legacy header supplied UMS despite `.config` saying `CONFIG_CMD_USB_MASS_STORAGE` was unset. Verify linked UMS symbols, the actual boot command and callback behavior; do not “fix” a successful historical config by guessing a different option. Internal successful compiler/packaging arguments are in [section 4 of the reconstruction](INSTALLATION_RECONSTRUCTION.md#4-u-boot-and-shim-builds). Some original top-level launch commands and an early builder revision are missing.

**Availability gate:** obtain and review the Linux builders, shim verifier and guarded RAM transport helpers in the [inventory](#missing-helper-inventory) before proceeding. They are not installed by cloning FamilyMirror. Vendor firmware and shim redistribution rights are separate from this project's MIT license.

## 4. RAM boot and verify all three original backups

With PROG1 closed, native Windows UUU sent the following **historical RAM sequence** through a physically verified USB location:

```text
SDP:  boot reference SPL
SDPV: write ATF       at 0x00920000
SDPV: write TEE       at 0xbe000000
SDPV: write U-Boot    at 0x40200000
SDPV: write FDT       at 0x43000000
SDPV: write shim.imx  at 0x40000000
SDPV: jump           to 0x40000000
```

Exact recorded arguments and hash/mode preconditions are in [temporary USB boot](INSTALLATION_RECONSTRUCTION.md#5-temporary-usb-boot). These `SDPV: write` commands target RAM, not eMMC. UUU acknowledged transfers; Windows disk enumeration and completed backups established that the boot actually worked. UUU sometimes called the final `0525:a4a5` device `FB`; the demonstrated interface was UMS, not a Fastboot flashing channel.

The workflow power-cycled and repeated with one read-only region variant at a time:

| Region | Observed bytes | Verification |
| --- | ---: | --- |
| User area | 15,758,000,128 | Two full source reads plus a saved-image hash matched |
| boot0 | 4,194,304 | Two full source reads plus a saved-image hash matched |
| boot1 | 4,194,304 | Two full source reads plus a saved-image hash matched |

Readers opened the target read-only, checked the USB parent/identity, capacity and Windows write protection, and finalized images only after successful checks. Decline Windows initialization/format prompts. Disk numbers can change between modes; never copy a historical number. Boot0/boot1 attribution came from each verified single-region U-Boot command, not a host volume label.

Keep backups and receipts privately, with a second copy. No RPMB/OTP/eMMC-register backup or hardware restoration test was performed. The receipt does not prove that every read bypassed every cache. A reference dump or a successful backup is not a guarantee of complete recovery.

**Checkpoint:** all three own-unit backups and checks are complete. No persistent installation write belongs before this checkpoint.

## 5. Prepare images offline, then switch the stock bootloader

The preparation helper validated the owner's own GPT and stock U-Boot defaults, verified the matching LemonadeMirror boot/rootfs release files, customized FAT first-boot settings and generated CRC-bearing test/final environments. The owner supplied private Wi-Fi/account settings and an SSH public key. Personalized boot images contain credentials before first boot and must not be published. The upstream `flash-mirror.py` supplied selected preparation logic; it was **not observed directly flashing this Windows-connected mirror**.

The persistent sequence was:

1. Load the writable **user-area** RAM UMS variant with PROG1 closed.
2. Independently inspect the target and write/read back **EnvTest**, whose stock boot command is `ums 0 mmc 2`.
3. Disconnect mains/USB, open PROG1, reconnect USB then mains. Verify that **stock U-Boot starts UMS without another RAM download**.
4. Through that stock UMS session, write/read back **Rootfs to existing `userdata`**, then **Boot to existing `boot_b`**.
5. Rehash both full on-device payloads and require their successful receipts before writing/readback of **EnvFinal**.
6. Power-cycle with PROG1 open for Linux.

The stock U-Boot environment then loads `/boot.scr` from eMMC `mmc 2:4`; that script loads `Image` and `imx8mm-mirror.dtb`, selecting the owner's root PARTUUID. This is U-Boot command language, not a Bash script. Existing partitions were reused; `boot_a` and `super` were retained for firmware extraction, and no custom U-Boot was flashed to boot0/boot1.

The appendix's partition map and raw offsets are **evidence for this unit only**. The Windows writers used a fixed reviewed range allowlist, fresh target-identity records, source/write-stream hashes, flushes, closed/reopened readback, adjacent guards and GPT/environment prerequisites. These private helpers are missing from the public package; no generic raw write command here is equivalent to them.

Two findings must stay visible:

- The primary GPT header changed before the first intentional environment write. An exact eight-byte CRC/alternate-LBA/last-usable-LBA normalization was reviewed; partition entries and sampled anchors matched. **The cause is unknown.** The helpers accepted only that reviewed difference; they did not write a GPT repair. A different target discrepancy must stop for investigation.
- The first rootfs writer failed on a PowerShell `Math.Min` Int32 overflow before its copy-loop read/target write, after preflight hashing. The V2 helper used explicit 64-bit operands and completed matching readback. A bookkeeping `WriteAttempted` flag did not prove a partial flash.

**Checkpoint:** stock-boot proof, full Rootfs/Boot readbacks and final-environment receipt exist. A successful write alone is not working Linux or SSH.

## 6. First boot and the networking recovery actually used

First boot imported Broadcom Wi-Fi/Bluetooth firmware from the owner's Android `super` partition and amplifier DSP tables from `boot_a`. It set the account, hostname/timezone and SSH key, expanded ext4 within `userdata`, generated host keys, zeroed/unlinked the first-boot config, wrote a completion marker and requested reboot. Supplying an SSH key disabled normal password SSH; the sudo password remained owner-chosen. The pinned script hard-coded several partition paths, another reason not to reuse it on an unverified layout.

The initial dark screen and unresolved hostname did not prove boot failure. This Linux base included an intentional screen-off service; working mDNS was not established. With no Wi-Fi lease, the owner returned to recovery, captured read-only first-boot diagnostics and verified that first boot had completed.

The next steps were recovery for this installation, not mandatory steps when Wi-Fi works:

1. Prepare and write a diagnostic `boot_b` image that starts a temporary USB NCM gadget, then boot with PROG1 open. V1's write passed but gadget setup failed; V2 corrected the configfs name to literal `mirrorusb%d` and explicitly started `multi-user.target` after its `systemd.run` diagnostic.
2. On Windows, add only a temporary ActiveStore address to the verified NCM adapter, without gateway, DNS, NAT or default-route changes. USB appeared as `1d6b:0104`, class EF/02/01, with Microsoft's UsbNcm driver.
3. Pin the SSH host key obtained from the verified own-unit rootfs capture, then confirm Linux over USB SSH with strict host-key checking. Do not use an unverified discovered address as identity.
4. Diagnose Wi-Fi. A private comparison showed the supplied PSK differed from the laptop's working saved password. Correcting it and retrying association succeeded. A temporary 2.4 GHz AP retry did not persist a band restriction; later live verification showed **5 GHz**. No firmware, country-code or offload change was ultimately required.
5. Correct the unsynchronized 1970 clock. Repair diagnostic-created `/run/NetworkManager` directory permissions from 0700 to 0755 so normal users could resolve DNS; configuration files remained 0600. Verify ordinary-user DNS, routing, HTTPS, NTP and LAN SSH.
6. Restore **only ordinary `boot.scr`** on the FAT filesystem with verified file replacement, preserving kernel/DTB and other FAT files. Remove the temporary Windows NCM address, restore DHCP and stop the diagnostic gadget over LAN SSH. Leave PROG1 open.

This temporary diagnostic connection was removed. It is distinct from any later permanent USB-network work and is not installed by FamilyMirror. The optional later source-restricted SSH listener on port 2222 was also not the base installation.

**Observed result:** live Debian, panel test pattern confirmed by the owner, key-authenticated LAN SSH, working network services and synchronized time. **Limit:** no reboot was recorded after the final ordinary-script restoration/USB cleanup. The persisted script was read back, but that is not a post-cleanup reboot test, Android restore test, or camera/audio qualification.

## 7. Verify Linux, then install FamilyMirror

On your mirror over authenticated SSH, these identification and status checks inspect the running base:

```sh
tr -d '\000' < /sys/firmware/devicetree/base/model
printf '\n'
uname -r
uname -m
id
ls -l /dev/dri/by-path/
timedatectl status
df -h /
sudo mirror-hwcheck
```

The reference model is `lululemon Mirror V1.1`, architecture `aarch64`, kernel `6.18.60-dirty`. `mirror-hwcheck` belongs to LemonadeMirror, not the dashboard. Its output does not replace a physical picture/alignment check or low-volume sound test. Camera variants differ; identify yours separately. Check the upstream [reboot support](https://github.com/ikiiftekhar2/lemonademirror/blob/main/docs/drivers/reboot.md) before relying on unattended recovery, and record a cold start/reboot on your completed installation when recovery access is available.

Continue with [application setup](APP_SETUP.md), then the [original-board display runtime](NATIVE_RUNTIME_SETUP.md), optional [media](MEDIA.md) and [display alignment correction](DISPLAY_WRAP_FIX.md). Those are later work; the installation reconstruction does not claim that simply flashing Debian produces FamilyMirror's accelerated dashboard.

## Missing-helper inventory

The [source handoff request](INSTALLER_SOURCE_HANDOFF.md) gives the original installation workspace a precise export list and review requirements. Recover these sources and their dependencies before generalizing the installation route; a summary of their behavior does not supply their guards.

These are **private evidence-relative filenames from the reconstruction, not downloadable repository paths**. Export source only from the installation laptop for review; do not copy the surrounding directories wholesale. Parameterize identities and private paths, preserve all guards, review licensing, and test the result on a fresh owner-controlled unit before calling it a public installer.

| Stage | Exact retained filenames to locate | Purpose / remaining gap |
| --- | --- | --- |
| Host setup | `work/install-wsl.ps1`; `work/provision-mirror-build.sh` | Guarded WSL installation and pinned Linux workspace/toolchain provisioning; omit host inventory and private paths. |
| Reference extraction | `scripts/extract-boot-components.py`; `build/reference-components-manifest.json` in the WSL source workspace | FIT-aware extraction and hash checks. Upstream source is pinned, but the actual outer launch was not recovered. Do not export vendor inputs as project-owned assets. |
| Linux RAM builds | `work/mirror-linux/scripts/build-linux-backup.py`; `build-linux-install-userarea.py`; `verify-linux-shim.py` in the same scripts directory | Four U-Boot variants, Linux adaptations, zero-fuzz patches, linked callback/command checks and shim packaging. The earliest user-area builder revision is identified only by hash; original child launch commands are incomplete. |
| RAM transfer | `invoke-ram-boot.ps1` in each of `work/ram-boot-bundle/`, `work/ram-boot-boot0/`, `work/ram-boot-boot1/`, `work/ram-install-userarea/` | Per-stage hash/mode/USB checks for CheckOnly, SPL and LoadAndJump. Strip copied serial/location pins; derive them from the new target. |
| Original backup | `work/windows-backup/Backup-MirrorReadOnly.ps1`; `work/copy-mirror-userarea.ps1`; `work/run-boot-region-backup.ps1` | Guarded full reads and receipts. The exact boot-region reader filename was not recovered in this report; its hash and calling wrapper are recorded. Export that dependency too. |
| Offline image preparation | `work/install-prep/prepare_install.py`; `work/install-prep/mirror-firstboot.pinned.py` | Own-GPT/default-environment validation, release hashes, FAT/settings/CRC preparation and firstboot review. Outer preparation launch remains unrecovered; never export settings or personalized images. |
| EnvTest | `work/run-env-test-normalized.ps1`; `work/windows-install/Write-MirrorEnvTestNormalizedGpt.ps1`; `work/install-prep/env-test-manifest.json` | Reviewed environment-only write and exact GPT-difference gate; convert unit-specific values into newly generated private prerequisites. |
| Linux writes | `work/run-linux-install-v2.ps1`; `work/windows-install/Write-MirrorLinuxNormalizedGptV2.ps1`; `work/install-references.json`; `work/windows-install/Test-RootfsLargePathOffline.ps1` | Rootfs/Boot/EnvFinal sequence, 64-bit copy, fixed ranges and full readback. Private manifests need sanitized schemas/examples, not copied identities. |
| Read-only firstboot diagnosis | `work/windows-backup/Read-MirrorFirstBootDiagnosticsV2.ps1`; `Test-DiagnosticTailReadsOffline.ps1` (test parent directory not explicitly recovered) | Bounded reads that avoid the earlier buffered end-of-device failure. Export source/tests, not rootfs captures or host-key inventories. |
| Temporary NCM boot | `work/usb-diagnostics/mirror-usb-diagnostic-v2.sh`; `boot-diagnostic-v2.cmd` (parent directory not explicitly recovered); `work/run-bootdiag-retry-write.ps1` | Corrected gadget setup and boot-only recovery. The public report does not identify every image-builder/writer dependency by filename; recover those from the wrapper and manifest before reproducing it. |
| Temporary Windows NCM | `work/windows-network/Set-MirrorUsbNcmV3.ps1` | Adapter-identity guard, temporary address and cleanup receipt; derive an unused subnet and actual adapter. |
| SSH transport / Wi-Fi | `work/Invoke-MirrorPython.ps1`; `work/Send-MirrorWifiFromLaptop.ps1`; `work/wifi-diagnostic/live_wifi_auth_readonly.py`; `repair_wifi_from_stdin.py`; `try-cached-24ghz.py`; `verify-online.py`; `sync-clock-and-inspect-apt.py` in that directory | Strict-host-key transport, private stdin credentials, diagnostics/association and clock checks. Remove unit values and Windows secret-store dependencies before publication. |
| DNS repair | `work/webpage-test/inspect-dns-permissions.py`; `fix-runtime-dns-and-simulate.py` in the same directory | Diagnose/fix only the temporary script's runtime-directory permissions; do not generalize into replacement DNS settings. |
| Ordinary boot restoration | `work/boot-restore-review/restore_ordinary_boot.py`; `restore_ordinary_boot_apply.py`; `ordinary-boot-manifest.json`; `boot-ordinary.cmd` in that directory; `work/stop-usb-diagnostic.py` | Verified file-level boot.scr replacement and gadget removal. Recover the referenced pinned gadget-control dependency and Windows cleanup wrapper; their exact filenames are not fully supplied. |

The [full evidence index](INSTALLATION_RECONSTRUCTION.md#evidence-index-for-contributors) points to historical receipts. Raw backups, credentials, SSH/host keys, DPAPI files, personalized boot images and unsanitized logs remain private. Reference SPL/ATF/TEE/FDT, vendor firmware and reproduced shim code are not made MIT-licensed by inclusion in a report; preserve the original projects' licensing boundaries.

## Separate community installation route

LemonadeMirror also documents a [UART/U-Boot-prompt image installer](https://github.com/ikiiftekhar2/lemonademirror/blob/main/docs/06-flash-image.md). Its stated prerequisites include an A53 UART connection with **1.8 V logic levels**, distinct from M4 UART, and the platform-specific host procedure. That is an alternative, not evidence that this owner needed UART/JTAG or ran that installer unchanged on Windows. Follow one fully understood route; do not mix its write commands with the historical laptop helpers or bypass target checks.
