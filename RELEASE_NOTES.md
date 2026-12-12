# v0.2.0 — BOE Mirror installer and dashboard updates

FamilyMirror v0.2.0 brings the current dashboard, full-resolution native video fixes and the recovered stock-to-Linux installer into one versioned source release for the original **BOE lululemon Mirror V1.1 / EVT A08 / DV430FHM-NN6** hardware.

## Start here

- [Complete setup order](https://github.com/goldwerks/family-mirror/blob/v0.2.0/docs/START_HERE.md)
- [Stock BOE Mirror installer](https://github.com/goldwerks/family-mirror/blob/v0.2.0/installer/README.md), including the confirmed PROG1 wiring photographs
- [Application setup](https://github.com/goldwerks/family-mirror/blob/v0.2.0/docs/APP_SETUP.md) and [native graphics setup](https://github.com/goldwerks/family-mirror/blob/v0.2.0/docs/NATIVE_RUNTIME_SETUP.md)

Download the source ZIP or TAR.GZ below, or clone the `v0.2.0` tag. The guides can be followed directly or with an LLM assistant; retain the hardware identification, hash checks and stage checkpoints in either case.

## Added since v0.1.0

- **Matching-hardware installer source:** four pinned RAM-boot builds, verified UserArea/Boot0/Boot1 backups, offline image preparation, guarded Windows installation stages, stock-boot confirmation and clean temporary USB networking.
- **Oura and device services:** two-person readiness, steps, sleep and stress; camera motion wake; brightness control; direct USB management alongside independent Wi-Fi operation.
- **Current dashboard:** incremental Oura updates, calendar refreshes following cache deadlines, compact recurring chores, a steady next-meeting highlight, and the newer phone/theme controls.
- **Full-resolution backgrounds:** 1080 × 1920 preparation recipes, with the rounded black edge baked into the video. Media remains a separate owner-supplied input.

## Graphics fixes

- Corrected the overlay address offset responsible for top-to-bottom wrapping, while retaining full resolution and transparent pills.
- Fixed native-renderer failures during dashboard reload and added automatic recovery after genuine failures.
- Retained the faster direct decoded-video path, GTK/WebKit corrections and decoder compatibility fixes. The documented reference-device Aquarium run measured **24.0075 advancing buffers/s at 1080 × 1920**, with zero skipped generations. This is a bounded measurement, not a claim of perfectly even frame timing or an extended reliability test.

## Validation

The installer passed **123 offline checks**, hosted Windows and Ubuntu test jobs, and a fresh Ubuntu build of **all four RAM-boot variants**. [Build results](https://github.com/goldwerks/family-mirror/actions/runs/48942061203) and the [validation record](https://github.com/goldwerks/family-mirror/blob/v0.2.0/release-tools/validation-report.json) distinguish these checks from the original mirror's physical results. Release preparation changed version metadata and documentation; the tested installer logic is unchanged.

The public installer adaptation has not been used for a fresh physical installation on another stock unit. Follow the [acceptance checklist](https://github.com/goldwerks/family-mirror/blob/v0.2.0/docs/INSTALL_ACCEPTANCE.md) on matching hardware. Other board revisions, complete Android restoration and long-duration reliability are not qualified by this release.

## Updating an existing installation

Back up private application data first. Updating the repository does **not** rebuild native binaries or deploy service changes; follow the application and native-runtime guides for the components you use. Keep the previous working runtime until the updated installation passes its checks.

## Distribution

This is a source release, not a ready-to-flash firmware image. Boot references, the Linux image, compiler, matching graphics packages and optional media are obtained separately. Credentials, personal settings, account data, device backups, proprietary boot blobs, built runtime binaries and licensed video are excluded. Each owner creates their own Google and optional Oura application.

Original project code is MIT-licensed; third-party licenses remain in force. The v0.1.0 tag and its [historical notes](https://github.com/goldwerks/family-mirror/blob/v0.2.0/docs/releases/v0.1.0.md) are preserved.
