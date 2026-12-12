# From a stock lululemon Mirror to Linux

The [matching-hardware installer](../installer/README.md) implements the USB-only route used on the reference BOE Mirror V1.1: PROG1 recovery, a temporary RAM bootloader, verified backups, and Linux in the existing partitions. Use its commands in order, then continue to [application setup](APP_SETUP.md) and the [display runtime](NATIVE_RUNTIME_SETUP.md).

The source is adapted from the owner's installation-laptop bundle. The [historical reconstruction](INSTALLATION_RECONSTRUCTION.md) records the successful original conversion. Automated checks exercise the adapted code; they do not claim that a second stock unit has already been flashed with this release. Owners can record their results using [installation acceptance](INSTALL_ACCEPTANCE.md).

## Supported hardware

| Identifier | Reference profile |
| --- | --- |
| External model | `M1.1-10024980` |
| Main board | Mirror V1.1 EVT rev A08 |
| Panel | BOE `DV430FHM-NN6` |
| Processor | NXP i.MX8M Mini |
| ROM recovery | UUU `MX8MM`, `SDP`, USB `1fc9:0134` |
| SPL transfer mode | `SDPV`, USB `0525:b4a4` |
| USB mass storage | USB `0525:a4a5` |
| eMMC user area | 15,758,000,128 bytes, the documented 12-partition layout |
| eMMC boot regions | 4,194,304 bytes each |
| Linux base | LemonadeMirror `v1.0-kernel-6.18.60`, Debian 13 ARM64 |

This is one fixed hardware/stock-firmware profile. The installer checks the reference geometry and stock bootloader. Each owner's disk numbers, USB location, serial values and partition GUIDs are identified locally; copying the reference owner's unique values would prevent a matching unit from working and could select the wrong disk. The FCC ID identifies the wireless module, not the entire board.

## What the installation changes

The custom U-Boot runs in RAM and disappears on power loss. Persistent writes are restricted to the stock bootloader's 4 KiB environment window, existing `userdata`, and existing `boot_b`. The original bootloader in boot0/boot1 is retained. `boot_a` and `super` remain available for importing the device's original firmware. No fuse change, OEM unlock, disk repartitioning or host operating-system replacement is part of this route.

“Unlock” here means entering USB recovery and configuring the stock bootloader to start Linux. It does not mean disabling secure boot.

## Prepare PROG1

Use the [owner-confirmed photographs](PROG1_REFERENCE.md). The exact pair is the round and square pads inside the white rectangle beside L2/C163. The owner soldered one separate wire to each pad, then joined the free ends only when recovery was needed. **PROG1 is not UART.** No UART or JTAG adapter was used.

The enclosure contains exposed mains circuitry. Disconnect wall power and USB before wiring or changing these connections, and insulate the exposed wire ends. Use the photographs for this board revision; do not infer pads on another board from appearance alone.

The recorded sequence is:

1. Disconnect mirror wall power and USB.
2. Join the PROG1 wire ends for recovery; separate them for ordinary boot.
3. Reconnect USB to the same host port, then reconnect wall power.
4. Identify the resulting USB device before the next stage.

A dark panel in ROM recovery is expected. Keep the device on wall power during the storage operations. Decline Windows requests to initialize or format its disk.

## Follow the installer

The [installer guide](../installer/README.md) links these executable stages:

1. Build four pinned RAM-boot variants on Linux. Windows handles the subsequent USB and disk operations. An existing separate Linux machine is suitable; a host OS change is not required.
2. Download and verify the documented reference boot inputs; assemble the RAM bundles. Reference files are boot ingredients, **not backups of your device**.
3. RAM-boot and back up UserArea, Boot0 and Boot1 separately. Verify all three and retain a second private copy.
4. Prepare the Linux images offline using those backups and your private account/network settings.
5. RAM-boot writable UserArea and write/read back EnvTest.
6. Power-cycle with PROG1 open. Confirm that the retained stock bootloader now exposes UMS without a RAM download.
7. Write/read back Rootfs, Boot and finally EnvFinal, in that order.
8. Power-cycle with PROG1 open, connect through SSH and complete the dashboard/display setup.

The tools default to inspection or require an explicit write stage. They reject unsupported geometry, changed input files, wrong USB identity and inconsistent stage receipts. A failed check needs investigation; do not remove a check or substitute a generic raw-disk command.

## First boot and network access

The pinned Linux image imports Wi-Fi/Bluetooth firmware from retained Android partitions, configures the local account and SSH key, expands the root filesystem within `userdata`, and removes its first-boot settings file. Your personalized boot image and original backups remain private even after installation.

Find the new Wi-Fi lease in your router. Do not assume another owner's IP address or rely on hostname resolution. Verify the SSH host-key fingerprint through a trusted local channel. The installer also includes an optional [temporary USB bootstrap](../installer/network/README.md) for obtaining access when Wi-Fi setup needs repair. Its runtime directories use the corrected permissions; it does not need an earlier captured diagnostic image.

The Linux base includes an intentional screen-off service. A dark screen alone does not prove a failed boot. The [display guide](NATIVE_RUNTIME_SETUP.md#remove-the-base-images-deliberate-screen-off-behavior) explains its removal after SSH is available.

Verify the base before installing the app:

```sh
tr -d '\000' < /sys/firmware/devicetree/base/model
uname -m
uname -r
timedatectl status
df -h /
```

Expect `lululemon Mirror V1.1`, `aarch64`, and the documented `6.18.60` kernel family. Then use [Start here](START_HERE.md#2-install-the-application-on-the-machine-that-will-own-the-data) to install the app, display, phones and optional features.

## Recovery and retained limits

Keep your three original verified backups, receipts and working PROG1 access. The installer does not provide a generic full-disk restore button or claim an Android restoration test. Boot0/boot1 and RPMB are not installation write targets; RPMB/OTP were not backed up by the original procedure.

The original installation observed an unexplained primary GPT-header normalization before intentional writes. The adapted checks accept only the documented equivalent header forms while retaining the same partition map; they do not repair GPT or accept arbitrary differences. The original writer's 32-bit length overflow is addressed using 64-bit lengths.

<a id="missing-helper-inventory"></a>

## Helper inventory

The earlier missing-helper list is now supplied by the reviewed source adaptation:

| Work | Public source |
| --- | --- |
| Pinned Linux builders, shim checks, RAM manifests | [installer/build](../installer/build/README.md) |
| Verified Windows RAM transport | [installer/usb](../installer/usb/README.md) |
| Read-only backups, stock-boot proof and bounded writes | [installer/windows](../installer/windows/README.md) |
| GPT, boot environment and image preparation | [installer/prepare](../installer/prepare/README.md) |
| Temporary USB networking | [installer/network](../installer/network/README.md) |
| Installed-system checks | [verify_runtime.py](../installer/verify_runtime.py) and [acceptance](INSTALL_ACCEPTANCE.md) |

Original event history remains in the [reconstruction](INSTALLATION_RECONSTRUCTION.md). The [release gaps](RELEASE_GAPS.md) distinguish external dependencies and remaining hardware qualification from source that is now included.
