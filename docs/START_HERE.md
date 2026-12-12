# Start here: your own lululemon Mirror

Use this guide as the installation order. The project has two separate parts: a Node.js dashboard that works on a computer, and an original-board Linux display integration. Get a basic dashboard working before adding accelerated video.

**The tested device is a BOE lululemon Mirror V1.1 with the original NXP i.MX8M Mini board.** The BOE panel label on that device is `DV430FHM-NN6`. A brand name, Wi-Fi module FCC ID, or similar-looking case does not establish board compatibility. Other panel/board variants need their own boot and display configuration.

This repository provides application and graphics source, not a ready-to-flash operating-system image. The [installation reconstruction](INSTALLATION_RECONSTRUCTION.md) records this owner's successful stock-to-Linux path using community boot inputs and a Debian image, Windows/WSL build tools, and local guarded USB/storage helpers. Those helpers are [identified but not bundled](STOCK_TO_LINUX.md#missing-helper-inventory). The fastest native video path also depends on specific external library builds. Those dependencies and their stop conditions are part of the instructions below; a successful `npm install` alone does not install them.

## Choose where you are starting

| Your starting point | Begin here | First success to aim for |
| --- | --- | --- |
| Trying the dashboard on a Windows, macOS or Linux computer | [Application setup](APP_SETUP.md) | Time, weather and a test chore in a regular browser |
| Original mirror still running its factory software | [Stock mirror to Linux](STOCK_TO_LINUX.md) | Supported Linux boots, panel works, and SSH works |
| Original board already boots compatible Linux | [Application setup](APP_SETUP.md), then [display runtime setup](NATIVE_RUNTIME_SETUP.md) | Static Base Style 1 on the physical mirror |
| Working original-board dashboard; adding smooth video | [Display runtime setup](NATIVE_RUNTIME_SETUP.md), then [media](MEDIA.md) | Complete translucent UI over advancing video |
| Raspberry Pi or replacement computer driving a compatible screen | [Application setup](APP_SETUP.md) | Normal browser kiosk at the correct portrait resolution |

The custom original-board runtime is not a Raspberry Pi image or a universal LCD controller. This guide does not specify an HDMI adapter or replacement panel controller for unverified panels.

## 1. Identify the hardware and prepare access

For the USB-only route, [prepare the pinned inputs](INSTALL_PREPARATION.md) first. That page supplies executable local verification and extraction commands and a recovery-enumeration check. The subsequent builders and storage writers still depend on the [installation-source handoff](INSTALLER_SOURCE_HANDOFF.md); do not interpret the preparation page as a complete installer.

Read the [stock-to-Linux guide](STOCK_TO_LINUX.md) before opening the mirror or buying an adapter. The successful documented route was USB-only through PROG1; it did not use UART/JTAG. The guide separates this path from the alternative community UART installer, identifies the Linux image and missing helpers, and preserves what remains unverified for a new unit. Save the original board/panel labels and your own backups privately.

The mirror contains exposed mains-voltage circuitry when opened. Disconnect wall power and USB before wiring or soldering; do not use the power board as a connection reference. Follow the board-specific connection instructions rather than guessing from connector shape. If choosing the separate UART route, verify its specified logic voltage; PROG1 is not UART. If the board does not match the documented variant, stop at identification.

**Checkpoint:** compatible Linux boots without an external computer serving its operating system, networking works, the display is usable, and you can log in over SSH. A USB recovery device appearing on the computer is not this checkpoint.

## 2. Install the application on the machine that will own the data

Follow [Application setup](APP_SETUP.md). For the original-board runtime, the supported layout is the `mirror` user (UID 1000), application at `/home/mirror/family-mirror`, and data at `/home/mirror/.local/share/FamilyMirror`. Other locations are fine for an ordinary desktop browser but require reviewed runtime changes for the original-board integration.

Install Node.js 22 or newer and the repository's locked dependencies. Start with **Base Style 1**, without any background footage. Set your location, units and time zone; the public defaults are examples.

**Checkpoint:** open the app through its documented loopback address and add, complete and remove a test chore. Check the clock and weather. If this fails, solve the app problem before installing graphics patches.

## 3. Connect calendars and phones

Create your own Google Cloud application, enable Calendar API, and import a **Desktop app** OAuth JSON as explained in [Application setup](APP_SETUP.md). The current public implementation does not accept a Web application OAuth JSON. Connect each person who needs a separate account, or use one account that already has access to the shared calendars.

When the server is on the mirror, use the documented SSH loopback tunnel from your computer for account authorization. `127.0.0.1` on a phone points to that phone; it does not point to your mirror. Use the separate paired-phone address for chores and settings.

Pair each phone with a fresh code on the same home network. Add the controls page to its home screen if desired. Reserve the mirror's Wi-Fi address in your router so the shortcut remains useful.

**Checkpoint:** a phone can add/check off a chore and the dashboard updates; selected Google events appear. Close the desktop tunnel and verify the server continues running on the mirror. The tunnel is for maintenance/sign-in, not a permanent cloud dependency.

## 4. Make the application and basic display start reliably

Install the application service from [Application setup](APP_SETUP.md), then follow the normal-renderer stage in [Display runtime setup](NATIVE_RUNTIME_SETUP.md). These are separate services: the application owns data and phone access; the kiosk displays it.

Do not install every old test override in `hardware-tools`. Many folders preserve experiments rather than current deployment steps. The runtime guide identifies the retained components and their order.

**Checkpoint:** Base Style 1 is visible at **1080 × 1920 portrait**, the calendar and chores remain after a clock update, and the application and kiosk can each restart. Keep SSH available while commissioning the display. A successful service restart is not proof of reboot recovery; check an ordinary reboot on your own completed installation before relying on unattended startup.

## 5. Add one optional video background

Follow [Media preparation](MEDIA.md). The source repository intentionally contains no stock footage or finished video files. Cyberpunk Retro and Digital Rise have procedural recipes; Deep Sea and Aquarium have source-verified stock recipes. Ocean now includes source-to-intermediate preparation and its offline tint CSS; rendering that tint requires the documented matching WebKit environment.

Use the exact documented filenames in `public/media/fullres-v1/`. Current recipes produce **1080 × 1920 H.264 at 24 FPS**, matching the native UI/display. Prepare and verify videos on a separate computer, then copy the outputs to the mirror. The rounded black edge is baked into current media.

Finish the native-runtime prerequisites before selecting that path. In particular, private Mesa, the prepared GStreamer plugin set, matching wlroots headers/runtime, and the exact-build private WebKit correction are separate requirements. The [runtime guide](NATIVE_RUNTIME_SETUP.md) lists each one. If your library versions differ, do not bypass hash checks to make installation proceed.

**Checkpoint:** native status reports the intended background and no failed-native latch; video advances behind the complete calendar and chores; adding and deleting a test chore leaves no missing or stale pixels. Check the physical corners and the [64-byte overlay alignment correction](DISPLAY_WRAP_FIX.md). The approved opening uses a **12px inset, 80px corners and 4px inward fade**.

Record a warmed-up video presentation rate with the scene awake, motion enabled and its speed set to **Lively**. Roughly 24 advancing frames/s is the tested target; Ocean's Subtle mode intentionally runs at 0.7 speed. DOM animation callbacks, decoder throughput and GTK frame counters alone do not prove the physical video presentation rate.

## 6. Add optional device features and accept the installation

Follow [Oura setup](OURA_SETUP.md) to connect each person using their own authorization. Follow [device-service setup](DEVICE_SERVICES.md) for camera wake and direct USB management. Pair phones over the home network; USB is a separate maintenance connection, not the phone's address.

Work through [installation acceptance](INSTALL_ACCEPTANCE.md) before considering the mirror self-contained. In particular, verify startup without a desktop tunnel, the complete visible dashboard, phone edits, optional sleep/wake, and continued Wi-Fi operation when USB is disconnected. Record actual results rather than treating enabled service files as proof of a successful boot.

## What the public package includes

| Capability | Public-package status |
| --- | --- |
| Time, weather, calendars, repeating chores, quotes and phone pairing | Application source and setup instructions included |
| Theme selection and calendar layout controls | Included; video files are separate |
| Original-board native video with transparent UI | Source, retained patches and build/deployment instructions; matching external Linux stack required |
| Stock firmware replacement / initial Linux boot | Successful USB-only Windows/WSL sequence documented, with pinned external sources and missing-helper inventory; no installer, firmware image or private write helpers bundled |
| Camera wake and physical power/brightness automation | Included source and [device-service setup](DEVICE_SERVICES.md); requires the supported camera/backlight drivers |
| Permanent USB networking | Included NCM service and [device-service setup](DEVICE_SERVICES.md); ordinary SSH authentication remains required |
| Original speakers and camera drivers | Depend on the selected Linux image/device tree; this dashboard is not their driver installer |
| Oura readiness, sleep, steps and stress | Included two-account integration; register your own app using [Oura setup](OURA_SETUP.md) |
| Google credentials, household settings and backups | Created locally by each owner; never included in the source release |

## If something fails

Diagnose the first failed checkpoint rather than reflashing everything.

| Symptom | Start with |
| --- | --- |
| No boot, no panel, recovery-device enumeration only | [Stock-to-Linux prerequisites and recovery](STOCK_TO_LINUX.md) |
| Cannot open the local page, OAuth error, phone cannot connect | [Application troubleshooting](APP_SETUP.md) |
| App works but physical display is black or a service fails | [Runtime prerequisite and service checks](NATIVE_RUNTIME_SETUP.md) |
| Video theme has no video | Confirm optional media filename, location and readable permissions in [Media preparation](MEDIA.md) |
| Video plays but is slow | Confirm native mode rather than browser fallback; follow [runtime checks](NATIVE_RUNTIME_SETUP.md) |
| Clock visible but calendar/chores disappear | Verify the exact private WebKit correction and actual visible pixels in the [runtime guide](NATIVE_RUNTIME_SETUP.md) |
| Top appears at the bottom / mask edge wraps | [Display wrapping fix](DISPLAY_WRAP_FIX.md); revalidate against the actual kernel/driver |

For a public issue, include board/panel model, OS/kernel and dependency versions, the first failing checkpoint, and sanitized errors. Keep account files, tokens and real calendar/camera screenshots private. See [security](../SECURITY.md).

The [graphics investigation](GRAPHICS_INVESTIGATION.md) records approaches that failed as well as those retained. It is a research history, not the installation order. The [configuration guide](CONFIGURATION.md) explains persistent data; the application guide covers backup and updates. Acceptance on one BOE board does not certify every lululemon Mirror revision.
