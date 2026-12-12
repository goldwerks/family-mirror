# What remains outside the public package

The current source now includes the two-account Oura integration, newer UI/data optimizations, complete camera-wake service chain, direct USB networking, full-resolution native media paths, and portable media preparation recipes. Credentials and household data are not part of this synchronization. The original `v0.1.0` tag remains unchanged.

## Remaining reproduction gaps

- **Stock-to-Linux helper source from the installation laptop.** The [inventory](STOCK_TO_LINUX.md#missing-helper-inventory) identifies the missing pinned U-Boot builders, RAM loaders, own-unit backup tools, guarded image preparation/writers and recovery helpers. The successful sequence is documented, but these executable pieces and some original outer commands are not yet here. Do not guess destructive flash commands.
- **Verified PROG1 close-up and pad orientation.** The conversion guide still needs a reviewed board photograph showing the exact connection. A board label alone does not establish a pinout.
- **A clean installation on another mirror.** Source and service checks against the reference device are not an end-to-end stock-to-dashboard test on a second unit. Cold boot and long-duration reliability still need that validation.
- **Complete Ocean original-to-intermediate preparation.** Its full-resolution builder is included but requires a previously prepared 1080p Ocean intermediate and tint PNG. The public recipes for procedural backgrounds, Aquarium and longer Jellyfish have their source inputs and preparation steps documented.

## External prerequisites

The [native runtime](NATIVE_RUNTIME_SETUP.md) needs a compatible kernel/device tree and the documented versions of WebKit, GStreamer, wlroots, libdrm and private Mesa. [Camera wake](DEVICE_SERVICES.md) also needs the matching sensor and v4l2loopback support. These are source/setup packages, not a universal prebuilt firmware image. Fixed device assumptions need revalidation on another board or Linux stack.

Each owner registers and authorizes their own [Google](APP_SETUP.md) and [Oura](OURA_SETUP.md) developer application. Their credentials are not dependencies that should be copied from the reference mirror.

## Deliberate exclusions

Account tokens, passwords, private settings, real calendar/health data, camera captures and device backups stay out of GitHub. Licensed stock footage, generated videos, extracted libraries and build intermediates are also excluded. Use the [media recipes](MEDIA.md) with permitted source downloads and your own installed tools; source hashes and provenance are provided.

The largest remaining addition is the installation-laptop helper source. Until it is reviewed and packaged, this remains a documented conversion project rather than a complete stock-to-dashboard installer.
