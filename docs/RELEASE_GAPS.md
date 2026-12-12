# What remains outside the public package

The current source now includes the two-account Oura integration, newer UI/data optimizations, complete camera-wake service chain, direct USB networking, full-resolution native media paths, and portable media preparation recipes. Credentials and household data are not part of this synchronization. The original `v0.1.0` tag remains unchanged.

The [input-preparation guide](INSTALL_PREPARATION.md) now supplies pinned checkouts, reference verification, tested offline FIT extraction and recovery enumeration. [Owner-confirmed PROG1 photographs](PROG1_REFERENCE.md) identify the pad pair used on the reference unit. The [Ocean recipe](../hardware-tools/media-fullres-v1/README.md#ocean) now includes the original-to-intermediate step and historical tint CSS. The runtime guide supplies missing dependency/header commands and handles the base image's deliberate screen-off service. These additions close specific gaps without claiming that the remaining installer source or a second-unit qualification exists.

## Remaining reproduction gaps

- **Stock-to-Linux helper source from the installation laptop.** The [inventory](STOCK_TO_LINUX.md#missing-helper-inventory) identifies the missing pinned U-Boot builders, RAM loaders, own-unit backup tools, guarded image preparation/writers and recovery helpers. The [source handoff request](INSTALLER_SOURCE_HANDOFF.md) specifies source, dependencies, synthetic manifest schemas and tests to recover. The successful sequence is documented, but these executable pieces and some original outer commands are not yet here. Do not guess destructive flash commands.
- **A clean, version-matched graphics-stack installation.** Exact WebKit, wlroots and GStreamer packages must be obtainable together and pass the documented ELF/hash gates. The guide gives dependency and header-extraction steps; it is not a complete self-contained binary distribution or a guarantee that a future Debian mirror will retain every version. Ocean's tint renderer has the same exact-WebKit prerequisite; a fresh tint render and final masked encode were not part of the recipe-recovery check.
- **A clean installation on another mirror.** Source and service checks against the reference device are not an end-to-end stock-to-dashboard test on a second unit. Use the [acceptance checklist](INSTALL_ACCEPTANCE.md) to record actual reboot/cold-start, loop, phone, camera and USB results. Board variants, cold boot, full restore and long-duration reliability still need validation.

## External prerequisites

The [native runtime](NATIVE_RUNTIME_SETUP.md) needs a compatible kernel/device tree and the documented versions of WebKit, GStreamer, wlroots, libdrm and private Mesa. [Camera wake](DEVICE_SERVICES.md) also needs the matching sensor and v4l2loopback support. These are source/setup packages, not a universal prebuilt firmware image. Fixed device assumptions need revalidation on another board or Linux stack.

Each owner registers and authorizes their own [Google](APP_SETUP.md) and [Oura](OURA_SETUP.md) developer application. Their credentials are not dependencies that should be copied from the reference mirror.

## Deliberate exclusions

Account tokens, passwords, private settings, real calendar/health data, camera captures and device backups stay out of GitHub. Licensed stock footage, generated videos, extracted libraries and build intermediates are also excluded. Use the [media recipes](MEDIA.md) with permitted source downloads and your own installed tools; source hashes and provenance are provided.

The largest remaining addition is the installation-laptop helper source. Until it is reviewed and packaged, this remains a documented conversion project rather than a complete stock-to-dashboard installer.
