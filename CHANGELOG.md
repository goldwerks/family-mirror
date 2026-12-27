# Changelog

## Unreleased

- Made camera motion wake instant (no opacity fade) for video background themes (`ocean`, `cyberpunk-retro`, `digital-rise`, `deep-sea`, `aquarium`, `aquarium-static`, and native video mode) so CPU-rasterized WebKit HUD overlays stay crisp on wake, while preserving the 3-second ease-out wake fade on static themes.

## v0.3.0 - 2026-12-14

- Added combined weather + surf/tide/water-temperature pill with conditional US AQI and beach water-quality / 72-hour rain runoff `!` alerts (`surf.mjs`, `public/surf.js`, `public/surf.css`, currently configured for South Bay Los Angeles / El Porto & Manhattan Beach).
- Added cross-calendar timed meeting-overlap alerts, a 7-column Week view, streamlined 3-view calendar cycle (`Today`, `Today + Tomorrow`, `Week`), hidden event counts, and a `3.0 s` display wake fade.
- Added on-device MediaPipe LiteRT open-palm gesture cycling (`hardware-tools/linux/gesture-voice-v1/`, `family-mirror-gesture.service`) sharing `camhub` only while awake, with zero microphone capture or cloud traffic.
- Added **Aquarium Static** (`aquarium-static`) full-resolution native video background theme support alongside the original 5-shot **Aquarium** theme.
- Moved stale-weather notices off the mirror glass into the paired phone app and shortened failed weather-fetch retries from 12 hours to 30 minutes (keeping successful forecasts cached for 12 hours).
- Hardened loopback session caps, constant-time UTF-8 token checks, streaming upstream response bounds, and gesture client session reuse.
- Documented the occasional i.MX8M Mini `eLCDIF` (`mxsfb`) scanout phase-wrap quirk and phone theme-toggle recovery in [DISPLAY_WRAP_FIX.md](docs/DISPLAY_WRAP_FIX.md).
- See [v0.3.0 release notes](RELEASE_NOTES.md).

## v0.2.0 - 2026-12-11

- Published the matching BOE Mirror V1.1 installer, recovered laptop source, confirmed wiring reference and stock-to-dashboard instructions.
- Included current Oura, camera wake, USB networking, phone/UI behavior and full-resolution media recipes.
- Included the native overlay wrapping and reload-recovery fixes, with separate device evidence and passing installer CI/build records.
- Aligned package, lockfile, staging and manifest version metadata. Runtime behavior and dependency versions were unchanged by release packaging.
- See [v0.2.0 release notes](docs/releases/v0.2.0.md). The development snapshots below preserve the implementation sequence; their then-missing components are superseded by this release. [v0.1.0 notes](docs/releases/v0.1.0.md) remain historical.

## Development snapshot - matching-hardware stock installer

- Adapted the installation laptop's source bundle into a fixed BOE Mirror V1.1 / A08 workflow. Preserved the original Linux builders and added pinned workspaces, four-variant manifests, reviewed RAM transport and per-owner identity binding.
- Added verified UserArea/Boot0/Boot1 backups, offline GPT/FAT/environment preparation and bounded EnvTest, Rootfs, Boot and EnvFinal writes with stock-boot proof and reopened readback checks.
- Added clean temporary USB bootstrapping, removing dependence on an earlier private diagnostic capture and correcting runtime-directory permissions.
- Added synthetic failure tests, an automated Linux compile workflow and a read-only installed-system checker. Updated the installation order and helper inventory; account credentials, owner backups and vendor binaries remain excluded.
- The adapted installer has not been used to reflash the working reference mirror or a second stock unit. Original device evidence and new automated checks remain separately identified.

## Development snapshot - installation preparation and acceptance

- Added pinned-source preparation, reference-file verification and tested offline FIT extraction commands, with enumeration-only recovery checks.
- Added actual board/detail photographs after the owner confirmed the exact recovery pad pair. No electrical pinout or other-board compatibility is inferred.
- Added a source-only handoff request for the still-missing installation-laptop helpers, dependencies, synthetic manifest schemas and tests.
- Filled missing Debian runtime/header setup steps, documented the stock screen-off service, clarified USB dependencies, and added a full installation acceptance checklist.
- Recovered Ocean's original-to-intermediate encoding recipe and historical offline tint CSS. Verified the original and fully decoded a rebuilt 1080 × 1920 / 24 FPS intermediate; checked receipts admit rebuilt derivatives without changing historical input checks.
- No installation, reboot, flash or live-device change was performed for this update. A complete portable stock installer still requires the laptop source review and a fresh-unit qualification.

## Development snapshot - running-mirror feature parity

- Added the two-account Oura integration for readiness, steps, sleep duration/score, graph-derived wake-ups and daytime stress, including localhost OAuth setup, private storage and paired-phone summaries.
- Ported the current incremental Oura UI, calendar cache-deadline scheduling, steady next-meeting highlight, compact chores, and simplified Cyan/Cinematic artwork. Active app sources matched the running mirror; public defaults/examples remain neutral.
- Included the actual camera capture/presence service chain and demand wrapper, with upstream attribution, module prerequisites and sleep/wake verification instructions. Added direct USB NCM networking and DHCP service without copying Wi-Fi or SSH credentials.
- Updated native/browser media paths to fullres-v1 and included portable 1080 x 1920 preparation recipes, baked edge generator, longer Jellyfish shot plan, source provenance and HDR conversion. Licensed video files remain separate.
- Retained the reload-recovery fix, strict graphics checks and original release history. Updated [remaining gaps](docs/RELEASE_GAPS.md), [Oura setup](docs/OURA_SETUP.md), [device services](docs/DEVICE_SERVICES.md) and [UI update behavior](docs/UI_PERFORMANCE.md).

## Development snapshot - native reload recovery

- Fixed two causes of persistent slow rendering after a dashboard reload: an intermediate loading frame could violate the native transparent-edge guard, then a same-theme failure latch prevented another native attempt.
- Validate reload frames before changing retained pixels or damage history. Keep the last valid overlay for a fixed five-second recovery interval, fully compare the valid replacement once, and retain strict geometry, alpha, ownership and scanout checks.
- Retry native rendering after genuine failures with 5-second, 15-second and then 300-second delays, resetting after 60 stable seconds or a theme change. Stop the old renderer family before replacement and retain a bounded private failure receipt.
- Added a backwards-compatible full-resolution NV12 geometry contract for all five native video styles: accept 1080 × 1920 visible video with validated decoder padding/crop while retaining 540 × 960 support. Public media filenames and older half-resolution recipes remain unchanged; full-resolution assets are supplied separately.
- Added frame-guard regression tests and expanded supervisor checks. Seven reloads and an application-server restart/reload retained the native process; an intentionally stopped UI recovered automatically. A full-resolution Aquarium device session measured 24.0075 advancing video buffers/s with zero skipped generations. No reboot, indefinite soak or uniform-cadence result is claimed.
- Documented the [root cause, implementation, evidence and update procedure](docs/RELOAD_RECOVERY_FIX.md). The original `v0.1.0` notes remain historical; the qualification record does not add private media or health-card features to the public application.

## Development snapshot - successful stock-to-Linux reconstruction

- Added the owner's [sanitized installation evidence](docs/INSTALLATION_RECONSTRUCTION.md) and rewrote the [stock-to-Linux guide](docs/STOCK_TO_LINUX.md) around the actual Windows/WSL, PROG1 USB-only path. No UART/JTAG or persistent custom-U-Boot flash was used in that record.
- Documented own-unit user-area/boot0/boot1 backups, RAM transport and build pins, EnvTest and independent stock-UMS proof, Rootfs/Boot/EnvFinal writes, firstboot firmware import, temporary NCM recovery, Wi-Fi PSK repair and ordinary boot-script restoration.
- Added a stage-by-stage inventory of missing local helpers and explicit limits: unknown GPT-normalization cause, incomplete original outer build/preparation commands, no RPMB/OTP backup or tested restoration, and no recorded reboot after final cleanup. Working LAN SSH and persisted boot-script readback are not presented as that missing reboot test.
- Removed unnecessary laptop/chat identifiers from the public report. No firmware, vendor blobs, private helpers, backups, credentials, application code or graphics changes are included in this documentation update. The historical v0.1.0 release notes and graphics measurements remain unchanged.

## Development snapshot - installation guides

- Added a sequential installation guide for new owners, covering board compatibility, the external stock-to-Linux route, application and Google setup, paired phones, services, native-runtime dependencies, backups, troubleshooting and explicit unbundled features. Instructions distinguish source review from a fresh-board installation test.

## Development snapshot - native overlay alignment and inset mask

- Corrected the visible top-to-bottom wrap on the tested BOE original-board native path by reserving a 64-byte prefix before each ARGB UI buffer. The driver already adds 64 bytes to the overlay DMA address; the exposed framebuffer remains 1920 × 1080, pitch 7680, offset zero.
- Added a strictly validated, native-only prefix setting while preserving the existing transparency guard, full-resolution portrait UI and browser fallback. The owner confirmed physical alignment before permanent installation.
- Verified 24.004 advancing video presentations/s with zero skipped generations in the first production 60-second report; a later Deep Sea report measured 23.9822/s with the accepted mask. These bounded counters do not claim uniform cadence, reboot reliability or 1080p source video.
- Added the accepted video mask: 12px black inset, 80px corners and a 4px inward fade, with the one-pixel native guard retained.
- Documented the cause, inconclusive comparisons, update procedure and future-driver limitations in [the display-wrap fix guide](docs/DISPLAY_WRAP_FIX.md). Existing v0.1.0 feature boundaries and historical evidence remain intact.
- Added native-prefix/fallback regression checks and made the calendar-label fixture use one explicit time zone for settings and all-day dates. Application tests pass independently of the household default time zone.

## Development snapshot - native connection-warning correction

- Identified a concrete fallback trigger: when the application server disconnects, the body-level connection warning can paint the first physical row outside the rotated dashboard. The compositor correctly rejects that nontransparent edge.
- Added a native-only CSS rule that rotates and insets the warning inside the portrait layout. The warning remains visible; the Cage alpha guard, video route and renderer fallback are unchanged.
- Synthetic alpha checks and a manually displayed test notice in actual SHM/overlay buffers passed, with the same native player continuing. The notice test did not stop the application server; actual server-outage recovery is not claimed.
- Retained the permanent CSS update after a fresh native session: 24.0003 advancing buffers/s through 120.2131 seconds, zero skipped generations, verified KMS assignment and two complete translucent UI captures. Protected runtime hashes and native 1080 × 1920 UI geometry were unchanged. A fresh Deep Sea session also verified the permanent visible-warning geometry and automatic hide without a trial stylesheet or native fallback; first-minute progress was 23.9859/s with zero skipped generations.
- Added bounded Aquarium device observations: 24.0055 advancing buffers/s at 120 seconds with two complete UI captures and protected runtime files unchanged; a later session reached 23.9997/s at 360.4228 seconds with one player-loop event at 335.1478 seconds. Both reported zero skipped generations. The full-loop session had temporarily injected warning CSS and is separate from permanent promotion; no raw seam-cadence or owner visual-approval claim is made.
- Kept the v0.1.0 app snapshot: no Oura feature code, account data, stock media or new binary artifacts were added. Historical runtime hashes and release notes remain unchanged.

## v0.1.0 - public source preview

See [the original release notes](docs/releases/v0.1.0.md). The tag preserves the initial audited source snapshot and its stated limitations.
