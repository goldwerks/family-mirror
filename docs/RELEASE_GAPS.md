# Reproduction status and remaining qualification

The public tree now includes the running-mirror application features and the [matching BOE Mirror V1.1 installer](../installer/README.md). These are packaged in [v0.3.0](https://github.com/goldwerks/family-mirror/releases/tag/v0.3.0). Earlier `v0.1.0` and `v0.2.0` tags remain historical; `main` carries subsequent development.

## Included

- Fixed-profile RAM builds and transport, verified three-region backups, offline image preparation, staged Windows writers and temporary USB bootstrap, adapted from the installation laptop's source bundle.
- Owner-confirmed PROG1 photographs, pinned boot references and Linux release, original installation reconstruction and a sequential stock-to-dashboard guide.
- Oura, camera wake, direct USB management, current UI behavior, full-resolution native rendering and media preparation recipes.
- Offline contract/failure tests, a Linux compilation workflow, and a read-only runtime checker with a physical acceptance checklist.

## External inputs

Boot references, the pinned LemonadeMirror Linux images and a Linux cross-compiler are downloaded separately. They are not supplied under the project's MIT license. Each owner creates their own verified storage backups, private first-boot settings, SSH key, Google application and optional Oura application.

The [native runtime](NATIVE_RUNTIME_SETUP.md) requires the documented kernel/device tree, exact compatible WebKit, wlroots and GStreamer packages, and private Mesa build. The guide provides the commands and hash gates; the repository is not a self-contained binary distribution or a guarantee that every future Debian mirror retains those versions. Do not replace pinned libraries silently when a download or check fails.

Licensed source footage and finished backgrounds are not bundled. The [media guide](MEDIA.md) covers permitted source downloads and procedural recipes. Base and FUI styles work without video.

## Hardware qualification still required

The original owner's BOE mirror runs the system. The new public installer adaptation has not been flashed onto that working unit or another stock unit. Its automated tests check source builds, parsing, guard behavior and synthetic write/readback behavior; they cannot establish a successful physical installation on a new unit.

Run the [acceptance procedure](INSTALL_ACCEPTANCE.md) on your matching hardware. Record boot/SSH, the complete visible dashboard, video loop/presentation rate, phone changes and optional wake/USB results. Reboot, cold start, long-duration operation and Android restoration must not be inferred from compilation or one successful service restart. No generic whole-device restoration is supplied; retain your original verified backups and recovery access.

Other boards, panels, stock bootloaders or partition layouts are outside the fixed installer profile. A mismatch is a request for separate validation, not permission to bypass a guard.

## Deliberate exclusions

Credentials, tokens, personal settings, real calendar/health data, camera captures, owner device identifiers, storage backups, proprietary boot blobs, licensed video and generated build outputs stay out of GitHub. Historical graphics experiments remain documented so others can avoid repeating them; only the current setup guides define the installation order.
