# v0.3.0 — Surf/AQI/water alerts, Aquarium Static, calendar refinements & on-device open-palm gesture

FamilyMirror v0.3.0 builds on the `v0.2.0` BOE Mirror V1.1 installer and native full-resolution video runtime with daily-life dashboard enhancements, a second steady full-resolution aquarium theme (**Aquarium Static**), and a fully offline, on-device open-palm camera gesture for cycling calendar views.

## Start here

- [Complete setup order](https://github.com/goldwerks/family-mirror/blob/v0.3.0/docs/START_HERE.md)
- [Stock BOE Mirror installer](https://github.com/goldwerks/family-mirror/blob/v0.3.0/installer/README.md), including the confirmed PROG1 wiring photographs
- [Application setup](https://github.com/goldwerks/family-mirror/blob/v0.3.0/docs/APP_SETUP.md) and [native graphics setup](https://github.com/goldwerks/family-mirror/blob/v0.3.0/docs/NATIVE_RUNTIME_SETUP.md)
- [On-device open-palm gesture setup](https://github.com/goldwerks/family-mirror/blob/v0.3.0/hardware-tools/linux/gesture-voice-v1/README.md)

Download the source ZIP or TAR.GZ below, or clone the `v0.3.0` tag.

## Added since v0.2.0

- **Combined Weather + Surf, Water Quality & US AQI Pill:**
  - Integrates surf height, groundswell period/direction, live interpolated NOAA tides, and ocean water temperature into the header weather pill (`surf.mjs`, `public/surf.js`, `public/surf.css`, currently configured for South Bay Los Angeles / El Porto & Manhattan Beach).
  - Adds compact amber/red `!` alerts only when action is needed: US AQI alerts (`> 100` amber caution, `> 150` red warning) alongside air temperature, and beach water-quality / 72-hour rain runoff advisories alongside water temperature.
  - Moves stale-weather warnings off the mirror glass into the paired phone app and retries failed weather fetches every `30 minutes` (keeping successful forecasts cached for `12 hours`).
- **Calendar Refinements:**
  - **Meeting-overlap alert:** Highlights cross-calendar overlapping timed meetings (`is-overlap`) so two-parent scheduling conflicts stand out immediately, while ignoring same-calendar holds, back-to-back meetings, and all-day events.
  - **7-column Week view & 3-view cycle:** Reworked `Week` into a compact 7-column layout matching `Today + Tomorrow`, streamlined the calendar cycle to `Today`, `Today + Tomorrow`, and `Week`, and removed redundant event-count labels.
  - **Smooth wake fade:** Added a `3.0 s` ease-out display wake fade while keeping calendar view switches instant and responsive on CPU-rendered native video themes (`0%` idle GPU/CPU cost).
- **Aquarium Static Theme Support:**
  - Adds a second aquarium background option (`aquarium-static`, **Aquarium Static**) alongside the original 5-shot **Aquarium** theme, wired through the app, phone controls, and native `1080 × 1920 @ 24 fps` playback path (`docs/MEDIA.md`). Video files remain owner-supplied and excluded from GitHub.
- **On-Device Open-Palm → Next View Gesture (`family-mirror-gesture.service`):**
  - Offline MediaPipe LiteRT two-stage hand detector (`palm_detector.py`, `hand_pose.py`, `mirror_gesture_voice.py`) running on the mirror's i.MX8M Mini CPU (`384 × 216 rgb24 @ 6 fps`, 2 threads) via `camhub`, automatically pausing whenever the display sleeps.
  - Holding an open palm facing the mirror steps smoothly to the next calendar view (`Today → Today + Tomorrow → Week → Today`) with a `1.8 s` cooldown and zero walk-by false triggers. No microphone capture or cloud calls are used.

## Validation

- **Application test suite:** `191/191` Node tests pass on the staged `v0.3.0` release tree (including surf/AQI/water-quality parsing, UI rendering, cross-calendar meeting overlap, 30-minute weather retry, and phone weather status checks).
- **Gesture controller tests:** `4/4` offline Python unit tests pass (`hardware-tools/linux/gesture-voice-v1/test_gesture_voice.py`).
- **Package & privacy verification:** Passed `release-tools/verify-package.py` with zero admission, hash, asset, or privacy issues (`RELEASE_MANIFEST.json`, `release-tools/audit-report.json`).
- **Reference mirror verification:** Verified live on the BOE Mirror V1.1 with all five systemd services (`family-mirror`, `family-mirror-kiosk`, `family-mirror-presence`, `family-mirror-usb`, `family-mirror-gesture`) `active` and `enabled`, **Aquarium Static** playing at **24.0008 advancing buffers/s** with zero skipped frames across an 8+ minute soak (pausing cleanly to `0.0000` on sleep), live `/api/state`, `/api/agenda`, `/api/weather`, and `/api/surf` responses, and `58–60 °C` CPU temperature under active operation.

## Known issues

- **Occasional i.MX8M Mini `eLCDIF` (`mxsfb`) scanout wrap on restart:** Under heavy startup memory bursts (such as restarting the server and full-resolution native video kiosk together), the hardware display FIFO can slip phase and wrap the portrait image vertically while DOM geometry stays normal. Switching the mirror theme to `Base Style 1` and back in the phone app (or running `sudo systemctl restart family-mirror-kiosk`) forces a clean DRM modeset and restores alignment immediately. See [DISPLAY_WRAP_FIX.md](https://github.com/goldwerks/family-mirror/blob/v0.3.0/docs/DISPLAY_WRAP_FIX.md#known-hardware-quirk-occasional-elcdif-mxsfb-scanout-phase-wrap).

## Updating an existing installation

Back up private application data first. Updating the repository does **not** rebuild native binaries, download MediaPipe `.tflite` models, or deploy systemd units automatically; follow the application, native-runtime, and gesture guides for the components you use.

## Distribution

This is a source release, not a ready-to-flash firmware image. Credentials, personal settings, account data, device backups, MediaPipe model binaries, proprietary boot blobs, built runtime binaries, and licensed video remain excluded.

Original project code is MIT-licensed; third-party licenses remain in force. Previous tags and historical notes are preserved in [v0.1.0](https://github.com/goldwerks/family-mirror/blob/v0.3.0/docs/releases/v0.1.0.md) and [v0.2.0](https://github.com/goldwerks/family-mirror/blob/v0.3.0/docs/releases/v0.2.0.md).
