# From a stock lululemon Mirror to Linux

This is the starting point if the mirror still runs its original Android/Studio software. FamilyMirror runs **after Linux is installed**. Installing the dashboard does not unlock the board or install Linux, and the public package contains no bootloader or operating-system image.

The route below connects the community's board-access and Linux work to this project's application and graphics setup. It was checked against the linked upstream documentation on **December 11, 2026**. It is not a freshly repeated stock-to-FamilyMirror installation test. In particular, the hardware-access stage still requires research inputs that this repository cannot supply.

## 1. Identify the hardware before buying tools or flashing

FamilyMirror's original-board graphics work was tested on a **BOE Mirror V1.1 with an NXP i.MX8M Mini**. Record the external model label, main-board revision, processor and LCD-panel label. A matching brand name or wireless-module FCC ID alone does not establish compatibility. Other main-board, panel and camera revisions need their own verification.

Use LemonadeMirror's [hardware reference](https://github.com/ikiiftekhar2/lemonademirror/blob/main/docs/hardware-reference.md) to compare the board. Its documented platform has 2 GiB RAM, approximately 16 GB eMMC, a Vivante GC600 and a landscape 1920 × 1080 panel mounted in portrait. Its boot chain uses a signed SPL; a generic Raspberry Pi image or i.MX8MM evaluation-board image is not a replacement firmware for this product.

The FamilyMirror native launchers also check the Linux device-tree model, account and paths. Matching the chassis label does not satisfy those software checks automatically. If your board is different, stop at identification and seek a port for that revision.

## 2. Prepare the host and hardware access

For the documented UART-based Linux installation route, prepare:

- A Linux or macOS computer with Python 3 and enough storage for a complete eMMC user-area backup, a second copy and the downloaded installation files. A backup alone is about 16 GB.
- A micro-USB **data** cable for the mirror's USB port.
- A **1.8 V logic-level USB-UART adapter** and a serial terminal. Verify the adapter's actual I/O voltage; a power-output selector is not necessarily a logic-level selector.
- Suitable insulated connections and, if the selected access method requires soldering, electronics soldering tools. Use the identified board's reference photos and pinout rather than inferring pads from a similar board.

The upstream flash guide specifies the **A53 UART at 115200, 8N1** and warns against 3.3 V or 5 V UART signals. It is distinct from the M4 UART. [UART installation prerequisites](https://github.com/ikiiftekhar2/lemonademirror/blob/main/docs/06-flash-image.md#before-you-start)

Disconnect wall power and USB before opening the mirror, soldering or changing internal connections. The enclosure contains exposed mains circuitry. Make and insulate the identified connections while unpowered; do not adjust probes on a powered board. This guide does not require repartitioning the host computer. The later flashing stage must target the independently identified mirror disk.

Windows can run [NXP's UUU utility](https://github.com/nxp-imx/mfgtools), but that does not make the separate Linux/macOS image-flashing procedure a tested Windows workflow. Use a suitable host for the chosen upstream procedure. Do not install drivers or forward disks to a VM merely because UUU supports Windows.

## 3. Obtain bootloader access

Credit for the locked-board access research belongs to **gouda-percha**: [Making Lululemonade](https://failedattempts.neocities.org/). Read the hardware-access chapters and [RAM-only boot research](https://failedattempts.neocities.org/part3a) before acting. This route operates through local board interfaces; it does not depend on registering an account in the discontinued Studio phone app.

The original research separates JTAG/root access, firmware extraction and RAM-loaded boot components. It is not a single generic flashing command. Its RAM-boot article still labels the custom U-Boot build link as TODO. You need compatible boot inputs and a verified way to reach an interactive `u-boot=>` prompt before proceeding to the UART-based installer.

**PROG1 is not a UART connection.** Community research reports that connecting the identified PROG1 pads before startup enters the i.MX8MM USB download mode. Detection as `MX8MM SDP` / USB `1fc9:0134` confirms that mode only; it does not establish bootloader access, a readable disk, or permission to send an arbitrary image. [Board and download-mode research](https://github.com/jmurzy/mirror1.1/blob/main/docs/boot-research.md)

There is also a reported **USB-only route without UART/JTAG** in [jmurzy/mirror1.1](https://github.com/jmurzy/mirror1.1). Treat it as an alternative research path, not this project's turnkey installer. Its [fresh-checkout checklist](https://github.com/jmurzy/mirror1.1/blob/main/docs/downloads.md) explicitly describes local build-path/hash dependencies and device-specific partition checks. Do not bypass those checks or reuse that owner's disk identities. A downloaded reference dump is not a backup of your mirror.

**Checkpoint:** the selected access method works on your identified board, and you can use the bootloader/storage interface required by the installer. If you only see SDP, this checkpoint is not complete.

## 4. Preserve the original storage and firmware

Follow the upstream [backup procedure](https://github.com/ikiiftekhar2/lemonademirror/blob/main/docs/01-get-uboot.md) after gaining access. Identify the mirror's disk independently, read it to a backup file and compare hashes before any installation writes. Decline host prompts to initialize or format the exposed disk.

A USB mass-storage image of the eMMC **user area** contains its partition table and Android partitions; it does not include the separate boot0, boot1 or RPMB hardware regions. Record exactly what was saved. Keep two copies of the backup outside this repository. Restoration has not been verified end to end by the referenced image-installation guide, so a backup is not a recovery guarantee.

Preserve Android `boot_a` and `super`: the image's first boot uses them for per-device firmware. Speaker DSP tables and Wi-Fi/Bluetooth firmware are not bundled with FamilyMirror. See [vendor-firmware extraction](https://github.com/ikiiftekhar2/lemonademirror/blob/main/docs/05-extract-vendor-blobs.md) if preparing a root filesystem yourself. Do not use someone else's complete system image as your private-data backup.

## 5. Install the matching Linux base

The referenced base is [LemonadeMirror v1.0-kernel-6.18.60](https://github.com/ikiiftekhar2/lemonademirror/releases/tag/v1.0-kernel-6.18.60). Its [ready-made image guide](https://github.com/ikiiftekhar2/lemonademirror/blob/main/docs/06-flash-image.md) supplies the authoritative download, checksum, disk-identification, write-verification and boot-command sequence. Complete that guide rather than mixing commands from older research entries.

Use its boot image, root filesystem and installer as a matching set. If building instead, use matching kernel, DTB and modules. The image installer changes `boot_b` and `userdata`; it depends on the retained stock boot chain and firmware partitions. Review its target checks and verified writes before saving the Linux boot command. Select your own network, login, hostname and SSH key.

A successful image write is not the final checkpoint. Allow the first-boot setup to complete, then connect with SSH using the hostname or router-assigned address you chose. A dark display can be intentional: [backlight and display behavior](https://github.com/ikiiftekhar2/lemonademirror/blob/main/docs/drivers/D3-display.md#backlight-d3b) are independent of Linux or SSH availability.

## 6. Verify Linux before installing FamilyMirror

Run these on the mirror over SSH; they read identification and status:

```sh
cat /proc/device-tree/model
printf '\n'
uname -r
uname -m
id
ls -l /dev/dri/by-path/
timedatectl status
df -h /
sudo mirror-hwcheck
```

The reference model is `lululemon Mirror V1.1`, architecture `aarch64`, and the referenced kernel package uses `6.18.60-dirty`. Keep the exact output with your installation notes. `mirror-hwcheck` is a **LemonadeMirror** utility; absence means that base or its tools are not installed as assumed.

Confirm Wi-Fi/SSH, correct system time, storage and display devices before moving on. Also perform the upstream test-card and low-volume audio checks: a hardware-check report cannot judge colors, orientation, picture alignment or sound. A solid color-cycle screen is a display-link fault, not a running dashboard. [Display diagnosis](https://github.com/ikiiftekhar2/lemonademirror/blob/main/docs/drivers/D3-display.md)

Camera sensor revisions differ. The upstream reference describes OV5640; the [Mirror 1.1 journal](https://github.com/jmurzy/mirror1.1/blob/main/docs/camera-investigation.md) describes OV5645. Identify yours before changing its device tree or drivers. The dashboard can be brought up before optional camera wake is enabled.

Check the installed reboot support before relying on unattended recovery; the upstream [reboot fix](https://github.com/ikiiftekhar2/lemonademirror/blob/main/docs/drivers/reboot.md) includes a kernel-version-specific helper. FamilyMirror's successful kiosk restarts do not establish reboot reliability on your new installation.

## 7. Install the application, then the display runtime

Continue in this order:

1. [Application setup](APP_SETUP.md): install the Node.js app, set your location/time zone, connect Google Calendar, pair phones and verify persistent chores.
2. [Original-board runtime setup](NATIVE_RUNTIME_SETUP.md): establish the normal kiosk, then build and validate the optional native video path against its exact dependencies.
3. [Media preparation](MEDIA.md): supply licensed videos or generate the included procedural backgrounds. Clips are not bundled.
4. [Display wrapping fix](DISPLAY_WRAP_FIX.md): retain the tested overlay correction and approved mask only with the matching driver assumptions.

The Linux base provides hardware access. FamilyMirror provides the dashboard and a separately qualified graphics integration. Neither an upstream hardware PASS report nor a source build alone proves that the complete new installation works. Finish by checking the physical picture, a calendar refresh, a phone chore update, a service restart, and—when you have recovery access available—a cold start on your own mirror.
