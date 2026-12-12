# Install Linux on a matching BOE Mirror V1.1

This installer targets the owner's working hardware profile: **lululemon `M1.1-10024980`, Mirror V1.1 EVT rev A08, BOE `DV430FHM-NN6`, NXP i.MX8M Mini**, with the documented 16 GB-class eMMC layout and stock bootloader. It follows the original USB-only conversion and retains the stock bootloader. Read the [hardware and PROG1 guide](../docs/STOCK_TO_LINUX.md) before connecting anything.

The source includes the previously missing laptop build, backup, preparation and write stages. It uses the reference hardware configuration while binding each operation to your own connected device and backups. It is not a one-click binary image: boot references and the Linux image are separate downloads, and the commands below deliberately stop at observable checkpoints.

## What you need

- Matching mirror, wall power and a data-capable USB connection; access to the two [identified PROG1 pads](../docs/PROG1_REFERENCE.md). The original installation did not use UART or JTAG.
- Windows 11 with native PowerShell 7.2+, Python 3.11+, Git and the pinned NXP UUU executable. Run storage commands in an Administrator PowerShell window.
- A Linux x86_64 build environment, such as an existing Ubuntu 24.04 machine or WSL on a computer where you choose to install it. The scripts do not install WSL, partition a computer or change its boot configuration.
- Private local storage for roughly 16 GB of original backups, a second backup copy, prepared images and build trees. Keep these outside the public checkout and cloud-synced folders.
- Your Wi-Fi settings and a dedicated SSH key. Later you will register your own Google and optional Oura applications.

Clone the source on the Windows computer and Linux build environment:

```sh
git clone https://github.com/goldwerks/family-mirror.git
cd family-mirror
git rev-parse HEAD
```

Record that commit with your installation notes. Examples in the component guides use private paths such as `D:\MirrorPrivate` or `../work`; choose real paths on your machines and keep using those paths consistently. Never copy another owner's disk number, serial, partition GUID, receipt or backup.

## Installation order

| Step | Follow these commands | Continue only when |
| --- | --- | --- |
| 1. Identify and wire recovery | [Hardware / PROG1](../docs/STOCK_TO_LINUX.md#prepare-prog1) | Board and panel match; UUU sees `MX8MM / SDP / 1fc9:0134` |
| 2. Build and package RAM helpers | [Linux build guide](build/README.md) | All four builds pass their linked-output checks and each bundle has a recorded manifest hash |
| 3. Load read-only UserArea | [Windows RAM transfer](usb/README.md) | SPL and payload stages succeed at your recorded USB port; a transfer receipt is written |
| 4. Back up all three regions | [Storage section 1](windows/README.md#1-inspect-and-copy-each-read-only-region) | UserArea, Boot0 and Boot1 each have two matching full device reads, a matching saved-image hash and their own verified receipt |
| 5. Prepare Linux offline | [Image preparation](prepare/README.md) | Own backups, stock GPT/bootloader, release hashes and private settings validate; `install-plan.json` is emitted |
| 6. Test the stock boot environment | [Storage sections 2–4](windows/README.md#2-prepare-the-offline-installation-plan) | EnvTest readback passes, then stock U-Boot exposes UMS after an ordinary power cycle with PROG1 open |
| 7. Install Linux | [Storage section 5](windows/README.md#5-install-rootfs-then-boot-then-envfinal) | Rootfs, Boot and EnvFinal each pass their full reopened readback in that order |
| 8. Boot and connect | [First boot](../docs/STOCK_TO_LINUX.md#first-boot-and-network-access), optional [USB bootstrap](network/README.md) | Linux finishes provisioning, SSH works, time and networking are correct |
| 9. Install the dashboard/display | [Start here, step 2 onward](../docs/START_HERE.md#2-install-the-application-on-the-machine-that-will-own-the-data) | Base Style 1 works before adding native video, accounts and optional device features |
| 10. Validate your installation | [Acceptance checklist](../docs/INSTALL_ACCEPTANCE.md) | Software checks plus physical picture, phone, reboot/cold-start and selected optional features pass |

Repeat step 3 with the corresponding read-only bundle before each region in step 4. Boot0 and Boot1 are equally sized; the region is established by the verified RAM bundle/transfer, not guessed from disk size. Only after the backups and preparation succeed do you load the **writable-UserArea** bundle for EnvTest.

PROG1 must be open for the stock-boot proof and final Linux boot. The stock-boot proof records both measurable disk/environment checks and your confirmation of the physical power cycle. If an inspection or proof expires, follow the documented refresh checkpoint; do not change timestamps manually.

## SSH key and first-boot settings

If you do not already have a dedicated key, create one in a new private location on the computer from which you will administer the mirror:

```powershell
ssh-keygen -t ed25519 -f "$env:USERPROFILE\.ssh\family_mirror"
Get-Content "$env:USERPROFILE\.ssh\family_mirror.pub"
```

Use a different filename if that key already exists; do not overwrite an existing key. Copy only the `.pub` contents into the private settings file described in [preparation](prepare/README.md). Keep the private key on your computer. A key can have a passphrase; it is not the mirror's Linux login password.

Adding `--usb-bootstrap` during preparation creates a temporary direct USB network for first-boot recovery, independent of Wi-Fi. After Wi-Fi works, follow its [cleanup instructions](network/README.md#runtime-permissions-and-cleanup) before installing the dashboard's separate permanent USB service.

## Validate the source without attaching a mirror

These tests use synthetic data and ordinary temporary files. They do not enumerate disks, invoke UUU or flash hardware:

```powershell
python -B -m unittest discover -s installer/build -p "test_*.py" -v
python -B -m unittest discover -s installer/prepare -p "test_*.py" -v
python -B -m unittest discover -s installer/tests -p "test_*.py" -v
pwsh -NoProfile -File installer/usb/Test-RamGuards.ps1
pwsh -NoProfile -File installer/windows/Test-StorageGuards.ps1
```

The [GitHub Actions workflow](../.github/workflows/installer-validation.yml) also compiles all four RAM variants on a disposable Linux runner. It requires no device, stock firmware or credentials and does not distribute prepared boot bundles. Check the [build results](https://github.com/goldwerks/family-mirror/actions/workflows/installer-validation.yml) for the commit you use; a workflow file alone is not proof of a successful run.

After the dashboard is installed, `python3 installer/verify_runtime.py` checks the running reference system read-only. For video, follow the [measurement instructions](../docs/INSTALL_ACCEPTANCE.md#1-linux-and-the-local-app); the checker requires two progress reports, approximately two minutes, and verifies current frame progress rather than trusting a retained average alone.

## Evidence and scope

The [original reconstruction](../docs/INSTALLATION_RECONSTRUCTION.md) describes the owner's successful conversion. [Source provenance](SOURCE_PROVENANCE.md) separates unchanged recovered builders from the portable adaptations. The adapted public installer has not been used to reflash the working mirror or a second stock unit. A successful source test or build does not replace the physical acceptance checks on your device.

The fixed profile rejects incompatible stock bootloader, partition layout or device identity rather than trying an unverified flash. Keep original backups and recovery access. No complete Android restoration, RPMB backup or compatibility with a different Mirror revision is claimed.
