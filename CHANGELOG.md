# Changelog

## Unreleased - successful stock-to-Linux reconstruction

- Added the owner's [sanitized installation evidence](docs/INSTALLATION_RECONSTRUCTION.md) and rewrote the [stock-to-Linux guide](docs/STOCK_TO_LINUX.md) around the actual Windows/WSL, PROG1 USB-only path. No UART/JTAG or persistent custom-U-Boot flash was used in that record.
- Documented own-unit user-area/boot0/boot1 backups, RAM transport and build pins, EnvTest and independent stock-UMS proof, Rootfs/Boot/EnvFinal writes, firstboot firmware import, temporary NCM recovery, Wi-Fi PSK repair and ordinary boot-script restoration.
- Added a stage-by-stage inventory of missing local helpers and explicit limits: unknown GPT-normalization cause, incomplete original outer build/preparation commands, no RPMB/OTP backup or tested restoration, and no recorded reboot after final cleanup. Working LAN SSH and persisted boot-script readback are not presented as that missing reboot test.
- Removed unnecessary laptop/chat identifiers from the public report. No firmware, vendor blobs, private helpers, backups, credentials, application code or graphics changes are included in this documentation update. The historical v0.1.0 release notes and graphics measurements remain unchanged.

## Unreleased - installation guides

- Added a sequential installation guide for new owners, covering board compatibility, the external stock-to-Linux route, application and Google setup, paired phones, services, native-runtime dependencies, backups, troubleshooting and explicit unbundled features. Instructions distinguish source review from a fresh-board installation test.

## Unreleased - native overlay alignment and inset mask

- Corrected the visible top-to-bottom wrap on the tested BOE original-board native path by reserving a 64-byte prefix before each ARGB UI buffer. The driver already adds 64 bytes to the overlay DMA address; the exposed framebuffer remains 1920 × 1080, pitch 7680, offset zero.
- Added a strictly validated, native-only prefix setting while preserving the existing transparency guard, full-resolution portrait UI and browser fallback. The owner confirmed physical alignment before permanent installation.
- Verified 24.004 advancing video presentations/s with zero skipped generations in the first production 60-second report; a later Deep Sea report measured 23.9822/s with the accepted mask. These bounded counters do not claim uniform cadence, reboot reliability or 1080p source video.
- Added the accepted video mask: 12px black inset, 80px corners and a 4px inward fade, with the one-pixel native guard retained.
- Documented the cause, inconclusive comparisons, update procedure and future-driver limitations in [the display-wrap fix guide](docs/DISPLAY_WRAP_FIX.md). Existing v0.1.0 feature boundaries and historical evidence remain intact.
- Added native-prefix/fallback regression checks and made the calendar-label fixture use one explicit time zone for settings and all-day dates. Application tests pass independently of the household default time zone.

## Unreleased - native connection-warning correction

- Identified a concrete fallback trigger: when the application server disconnects, the body-level connection warning can paint the first physical row outside the rotated dashboard. The compositor correctly rejects that nontransparent edge.
- Added a native-only CSS rule that rotates and insets the warning inside the portrait layout. The warning remains visible; the Cage alpha guard, video route and renderer fallback are unchanged.
- Synthetic alpha checks and a manually displayed test notice in actual SHM/overlay buffers passed, with the same native player continuing. The notice test did not stop the application server; actual server-outage recovery is not claimed.
- Retained the permanent CSS update after a fresh native session: 24.0003 advancing buffers/s through 120.2131 seconds, zero skipped generations, verified KMS assignment and two complete translucent UI captures. Protected runtime hashes and native 1080 × 1920 UI geometry were unchanged. A fresh Deep Sea session also verified the permanent visible-warning geometry and automatic hide without a trial stylesheet or native fallback; first-minute progress was 23.9859/s with zero skipped generations.
- Added bounded Aquarium device observations: 24.0055 advancing buffers/s at 120 seconds with two complete UI captures and protected runtime files unchanged; a later session reached 23.9997/s at 360.4228 seconds with one player-loop event at 335.1478 seconds. Both reported zero skipped generations. The full-loop session had temporarily injected warning CSS and is separate from permanent promotion; no raw seam-cadence or owner visual-approval claim is made.
- Kept the v0.1.0 app snapshot: no Oura feature code, account data, stock media or new binary artifacts were added. Historical runtime hashes and release notes remain unchanged.

## v0.1.0 - public source preview

See [the original release notes](RELEASE_NOTES.md). The tag preserves the initial audited source snapshot and its stated limitations.
