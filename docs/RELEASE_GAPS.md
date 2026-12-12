# What is still missing from the public package

This inventory separates a runnable public dashboard from everything used on the owner's completed mirror. The current source includes the [reload recovery fix](RELOAD_RECOVERY_FIX.md); the original `v0.1.0` tag remains unchanged.

## Needed for an end-to-end stock conversion

- **Installation-laptop helper source.** The [stock-to-Linux inventory](STOCK_TO_LINUX.md#missing-helper-inventory) identifies the missing pinned U-Boot builders, RAM loaders, own-unit backup tools, guarded image preparation/writers and networking recovery helpers. The successful sequence is documented, but those executable pieces and some original outer commands are not yet here. Do not reconstruct destructive flash commands by guessing.
- **Verified PROG1 close-up and pad orientation.** The conversion guide does not yet contain a reviewed board photograph showing the exact connection. A board label alone is insufficient to infer a pinout.
- **A clean installation on another mirror.** Existing evidence comes from the owner's device. The complete public instructions have not been run from a second stock unit through cold boot, networking and an automatically starting dashboard.

## Working private features not yet packaged

| Feature | Remaining public-release work |
| --- | --- |
| Oura readiness, steps, sleep and stress | Admit the complete server/client integration and tests, then document OAuth scopes, callback, private storage and account removal |
| Camera wake and power controls | Package the actual camera/presence services and their dependencies; the existing optimization wrapper alone is insufficient |
| Permanent USB networking | Package the device service, address/DHCP configuration and desktop connection instructions |
| Recent dashboard optimizations | Port and test the calendar cache-deadline scheduling, incremental Oura cards, static next-meeting highlight and simplified Cyan/Cinematic artwork as a coherent app update |
| Current full-resolution media recipes | Publish reproducible recipes and provenance for the newer 1080 × 1920 backgrounds and longer Jellyfish compilation; existing public recipes still produce 540 × 960 assets |
| Ocean source-to-output preparation | Complete the recipe from the original licensed download; the current recipe requires an already prepared intermediate |

The native compositor now accepts the tested full-resolution NV12 geometry as well as the older half-size assets. That code change does not automatically update the public browser asset paths or regenerate a video. See [media preparation](MEDIA.md).

## External inputs and deliberate exclusions

The [native runtime guide](NATIVE_RUNTIME_SETUP.md) requires a compatible kernel/device tree and matching versions of WebKit, GStreamer, wlroots, libdrm and private Mesa. Source, preparation steps and exact-build checks are included where documented; no universal prebuilt runtime or firmware image is supplied. Different board or library builds require separate validation.

Credentials, account tokens, private settings, real calendar/health data, camera captures and device backups must stay out of the repository. Licensed stock footage and generated videos are also excluded; owners obtain permitted sources separately. These omissions are intentional, not missing setup secrets.

The highest-priority next addition is the installation-laptop helper source. Until it is reviewed and packaged, this is a source preview with a documented conversion history, not a complete stock-to-dashboard installer.
