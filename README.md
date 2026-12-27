# FamilyMirror

My wife and I have a fairly busy life with a newborn, and we needed a simple way to stay organized so we could both work out, surf or swim, and get our jobs done. I thought a large calendar hanging in the living room would keep us on the same page, as long as it stayed minimal and easy to use. I wanted the mirror as large as possible with a great fit and finish, and the easiest way to do that was to take the hardware from Lululemon's Mirror, bridge the two PROG1 pads, and install Linux on it.

I scoured the internet and saw a software-only takeover was possible. Once I scoped out the features I wanted, it was clear everything would work just fine on the original hardware. I think the only reason to rip out the original internals is if they actually can't get you to your final result.

The mirror itself stays pretty straightforward: multiple Google Calendars, surf and ocean data, and a simple household chores list. My wife loves fishtanks, so I also got 24fps video working so the mirror can be swapped to something a bit more lively whenever she wishes. I researched an IR frame to make it a touchscreen, but in the end I went with a phone web page to control it (plus holding up a palm to switch calendar views). I didn't want to constantly clean smudges and fingerprints off the mirror.

This was a super fun project, I hope it can be helpful to someone else, enjoy!

-Dmitriy Golovinov

**Mirror hardware:**
- Mirror 1.1 (`FCC ID: VPYLBEE5HY1MW`)
- Purchased on OfferUp for $250

---

**[Download v0.3.0](https://github.com/goldwerks/family-mirror/releases/tag/v0.3.0)** · [Release notes](RELEASE_NOTES.md) · [Installation guide](docs/START_HERE.md)

A private calendar, weather and chores dashboard for a repurposed lululemon Mirror. This project keeps the original i.MX8M Mini processor board and drives a native **1080 × 1920** interface with transparent, rounded panels over animated video.

On the tested BOE Mirror V1.1, the native video path reaches approximately **24 advancing video frames per second** while the clock, calendar and chores remain live. The latest retained Aquarium reload test also used **1080 × 1920 video**, reporting **24.0075 advancing buffers/s** with no skipped generations. Current media recipes target **1080 × 1920**, including the rounded black edge baked into the video; the compositor retains support for older half-size assets. This is a device-specific source release, not a universal firmware image or one-click conversion kit.

<img src="docs/images/dashboard-demo.png" width="420" alt="FamilyMirror with three calendar columns and compact chores on a black background">

*Synthetic demonstration: all people, events and chores shown above are fictional.*

## Conversion photos (BOE lululemon Mirror V1.1)

<table>
  <tr>
    <td align="center" width="33%">
      <img src="docs/images/build-01-model-label.jpg" width="260" alt="Rear housing label showing MODEL: Model 1.1 and FCC ID VPYLBEE5HY1MW"><br>
      <sub><strong>1. Verify Mirror Model 1.1</strong><br>Rear housing label (<code>MODEL: Model 1.1</code>).</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/images/build-02-rear-internals.jpg" width="260" alt="Open rear chassis of the BOE Mirror V1.1 showing speakers, power board, LCD chassis, and bottom mainboard"><br>
      <sub><strong>2. Open Rear Chassis</strong><br>Speakers &amp; power at top, LCD panel in middle, green i.MX8M Mini mainboard at bottom.</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/images/build-03-panel-label.jpg" width="260" alt="BOE DV430FHM-NN6 LCD panel identification sticker"><br>
      <sub><strong>3. BOE Panel Identification</strong><br>Reference LCD panel sticker (<code>DV430FHM-NN6</code>).</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <img src="docs/images/build-04-mainboard-prog1.jpg" width="260" alt="Mirror v1.1 EVT rev A08 green mainboard with red circle around PROG1 recovery pads"><br>
      <sub><strong>4. Mainboard &amp; PROG1 Location</strong><br><code>Mirror v1.1 EVT rev A08</code> with <code>PROG1</code> circled beside the USB-C port.</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/images/build-05-prog1-jumper.jpg" width="260" alt="Close-up of temporary jumper wire bridging the two PROG1 pads next to the SanDisk eMMC"><br>
      <sub><strong>5. Temporary PROG1 Jumper</strong><br>Bridging the two <code>PROG1</code> pads next to the eMMC to enter USB Serial Download Mode.</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/images/build-06-debian-tty1.jpg" width="260" alt="First Debian GNU/Linux 13 tty1 login prompt glowing through the mirror glass"><br>
      <sub><strong>6. First Debian 13 Boot</strong><br>Native ARM64 Linux console booting directly on the original board.</sub>
    </td>
  </tr>
  <tr>
    <td align="center" colspan="3">
      <img src="docs/images/build-07-display-calibration.jpg" width="280" alt="Full-height 1080 by 1920 portrait framebuffer alignment and color test on the mirror glass"><br>
      <sub><strong>7. 1080 × 1920 Portrait Calibration</strong><br>Verifying 90° CCW rotation, 0–100 px edge framing, and RGBW colors through the two-way glass.</sub>
    </td>
  </tr>
</table>

## Installing on your own mirror

**Begin with [Start here: your own lululemon Mirror](docs/START_HERE.md).** It connects the hardware, operating-system, application and display steps in order, with a working checkpoint after each stage.

1. [Identify the board and get from stock firmware to Linux](docs/STOCK_TO_LINUX.md).
2. [Install the app, connect Google, pair phones and configure automatic startup](docs/APP_SETUP.md).
3. [Prepare the original-board display and accelerated video runtime](docs/NATIVE_RUNTIME_SETUP.md).
4. [Prepare optional background media](docs/MEDIA.md), then verify the [display alignment fix](docs/DISPLAY_WRAP_FIX.md).
5. [Check the completed installation](docs/INSTALL_ACCEPTANCE.md), including independent startup, phones and optional device features.

For the stock USB-only route, use the [BOE Mirror V1.1 installer](installer/README.md): pinned RAM builds, verified backups, offline image preparation, guarded Windows writes and temporary USB recovery. It targets the reference board, panel and stock layout; owner-specific disk identities and partition GUIDs are detected locally.

The [owner's installation reconstruction](docs/INSTALLATION_RECONSTRUCTION.md) documents the successful Windows/WSL **USB-only PROG1 route**. The laptop helpers have now been adapted into the public installer. Boot references, the community Linux image and matching graphics libraries remain external dependencies. Oura, camera wake, power control and permanent USB networking have their own [Oura](docs/OURA_SETUP.md) and [device-service](docs/DEVICE_SERVICES.md) guides. Automated checks and the original device evidence are distinguished from a fresh installation on another mirror; use the [acceptance checklist](docs/INSTALL_ACCEPTANCE.md) to validate yours.

## What it does

- Combines read-only Google calendars, including shared schedules; events are still edited in Google Calendar.
- Offers Today, Today + Tomorrow, and 7-column Week views, compact all-day events, cross-calendar meeting overlap alerts, and smaller finished appointments.
- Highlights the next timed meeting with a steady brighter outline when no timed meeting is in progress. All-day events do not receive that treatment. Calendar reads follow the server cache deadline.
- Shares one-off and repeating chores with paired phones. Completing a repeating chore starts its next interval; it stays out of the main list until 24 hours before it is due. The phone's Timers view keeps every running timer manageable.
- Shows a synchronized clock, combined weather/surf/tide/water-temp pill with conditional US AQI and beach water-quality alerts (currently configured for South Bay Los Angeles / El Porto & Manhattan Beach), and a daily Buddhist quote. Weather requests are cached for twelve hours (with 30-minute retries on network failures, surfacing any stale-forecast notice in the phone app rather than on the mirror glass).
- Shows two Oura accounts side by side: readiness, steps, sleep duration/score, estimated wake-ups and daytime stress. Only changed values update.
- Includes original-board camera motion wake (with a 3-second ease-out wake fade on static themes and instant HUD wake on video backgrounds), on-device MediaPipe open-palm calendar view cycling (`hardware-tools/linux/gesture-voice-v1/`), brightness control, and a direct USB management network. Wi-Fi operation remains independent of the USB cable.
- Lets a phone change the mirror's appearance and supported display settings. The phone's own theme is independent.
- Runs locally with Node.js. Home Assistant and a cloud-hosted application server are not required.

## Try it on a computer

For a quick preview, install Node.js 22 or later, clone or download this repository, then run these commands from its folder. The [application guide](docs/APP_SETUP.md) covers the full setup and remote-mirror case.

```sh
npm ci
npm start
```

Open [http://127.0.0.1:8792](http://127.0.0.1:8792). Use [mirror mode](http://127.0.0.1:8792/?display=1) for the fixed portrait canvas; it scales to fit the browser window. The source package starts with the nonvideo FUI Amber theme and contains no connected accounts or household data. Choose Base Style 1 for an initial static display check. Change the example London location, Celsius units and time zone in Settings.

On Windows, `Start Mirror.ps1` optionally runs the server in the background and opens the browser; `Stop Mirror.ps1` stops only its launcher-owned process. Neither script installs an automatic startup task. The terminal method above also works on Windows.

On Raspberry Pi or another Linux desktop, the same Node.js app can run in a normal browser. Configure portrait output and browser kiosk mode yourself. The specialized original-board native renderer below is a separate integration; it is not required for a desktop preview or a Pi deployment.

## Connect Google Calendar

Each installation uses its owner's Google Cloud project and credentials. No shared Google client or token is included.

1. Open the local [setup guide](http://127.0.0.1:8792/setup.html), create a Google Cloud project and enable the Calendar API.
2. Configure the OAuth audience. For an External project in Testing, add every account that will sign in as a test user.
3. Create a **Desktop app** OAuth client and download its JSON file. Import it through the local app's Settings.
4. Connect each account in the regular browser and select the calendars to display. One account is enough if it can already read the shared calendars.

The requested scopes are `calendar.calendarlist.readonly`, `calendar.events.readonly`, `openid` and `email`. The app cannot create, edit or delete Google events. Authorization uses a system-browser flow, PKCE, nonce and a one-use callback state. Complete it on the host serving the loopback address, or through a deliberate SSH loopback tunnel to that host. See Google's [desktop authorization guide](https://developers.google.com/identity/protocols/oauth2/native-app).

Google's External/Testing refresh tokens normally expire after seven days when Calendar scopes are requested. Reconnect when prompted and review the appropriate audience/publishing setup for continued use; publishing this source repository does not publish or verify anyone's OAuth app. See Google's [token-expiration guidance](https://developers.google.com/identity/protocols/oauth2#expiration).

Optional local labels in `config.calendarLabels` change how calendar sources appear without renaming the original Google calendars. See [configuration and data boundaries](docs/CONFIGURATION.md).

## Connect Oura

Follow [Oura setup](docs/OURA_SETUP.md) to register your own application and connect up to two accounts. Use `http://localhost:8792/oauth/oura/callback` and begin sign-in at `http://localhost:8792/` on the computer hosting the app or SSH tunnel. The server refreshes every 15 minutes; paired phones can view summaries and request a refresh without receiving credentials.

## Use a phone as the remote

Keep the server running and connect the phone to the same trusted home network. In the desktop app, open **Settings → Phone controls**, generate a pairing code, then open the displayed address on the phone and enter it. Each code expires after five minutes and works once. Pair each phone separately.

The phone offers To do, Timers and Finished chore views, Oura summaries, and mirror settings. **Mirror settings → Style** changes the shared display; **Appearance → Phone style** changes only that phone. Browser Add to Home Screen creates a convenient shortcut. It does not make the server independent of the host or provide offline writes.

Phone controls use a separate listener, normally port 8793, with pairing, session and CSRF checks. The local dashboard and Google setup stay on loopback port 8792. No router port forwarding is needed. This is a trusted-LAN HTTP interface, not an internet-facing hosted service. See [security and privacy](SECURITY.md).

## Styles and optional video

| Style | Direction |
| --- | --- |
| Base Style 1 | Static GOLOVINOV rounded panels |
| FUI Cyan | Simplified cool blue artwork with two small moving accents |
| FUI Cinematic | Simplified indigo artwork with two small moving accents |
| FUI Amber | Warm copper gradients and soft light inside the panels |
| Ocean | Aerial shoreline video |
| Cyberpunk Retro | Black terrain with cyan/violet/magenta wireframe mountains |
| Digital Rise | Cyan squares and short trails rising through deep navy |
| Deep Sea | A 16-shot, roughly 4¾-minute dark Jellyfish sequence from twelve 4K sources |
| Aquarium | Five distinct dark aquarium takes in a 5½-minute sequence |
| Aquarium Static | Steady center-framed 25-minute deep-reef aquarium loop |

Motion can be disabled and respects reduced-motion, hidden-page, dialog and display-power states. Video styles use one baked background; phone themes do not load the video.

**Video clips and posters are deliberately not bundled.** Full-resolution preparation recipes and source provenance are included. Base and FUI styles work without media. [Media preparation](docs/MEDIA.md) explains the included procedural generators, licensed source links, exact source hashes and output filenames. Installing media is optional and does not require changing UI resolution.

## The original-board rendering path

The tested hardware is the original BOE lululemon Mirror V1.1 with an NXP i.MX8M Mini, etnaviv-reported Vivante GC600 revision 4653 and Hantro hardware decoding. The reference stack uses Debian ARM64, WebKitGTK 2.54.3, GTK3, GStreamer 1.26.2 and a private Mesa 26.1.6 alongside system libraries.

The efficient video route is:

```text
H.264 → Hantro decoder → NV12 DMA-BUF → Wayland → Cage → RGB display plane
Live WebKit UI → transparent SHM buffer → ARGB hardware overlay
```

Cage still converts and rotates video into the display's RGB primary plane. This is not direct NV12 scanout or a claim that every operation is zero-copy. The UI uses an exact-build WebKit repaint correction so partial updates retain the static calendar and chore pixels.

- [Runtime architecture, dependencies and fallback](hardware-tools/linux/live-dashboard-v1/README.md)
- [Top-to-bottom wrapping: the overlay address correction](docs/DISPLAY_WRAP_FIX.md)
- [Reload fallback: cause, retained-frame fix and automatic recovery](docs/RELOAD_RECOVERY_FIX.md)
- [Source patch and evidence for the WebKit correction](hardware-tools/linux/live-dashboard-v1/webkit-software-fix/README.md)
- [Graphics investigation: useful fixes, failures and measurement limits](docs/GRAPHICS_INVESTIGATION.md)
- [Preservation index for source and private test evidence](docs/GRAPHICS_TEST_ARCHIVE.md)

Recent device counters were approximately 23.98 advancing video buffers/s, with zero skipped generations in the recorded 60–120-second checks. Actual display-buffer checks retained the complete translucent UI. Earlier cached-UI, callback-only and withdrawn tests are labeled separately. No universal hardware compatibility, uniform frame spacing, reboot reliability or indefinite soak-test result is claimed.

**Display alignment update:** the tested BOE board's native overlay now stores UI pixels behind a 64-byte backing prefix to compensate for the driver's overlay address adjustment. The owner confirmed that this resolved the apparent top-to-bottom wrapping. The video-edge mask uses a 12px black inset, 80px rounded corners and a 4px inward fade. Full-resolution UI, transparent panels and approximately 24 advancing video frames/s are retained. See the [cause, implementation and validation](docs/DISPLAY_WRAP_FIX.md) before applying this device-specific correction to another driver or board.

The native package assumes a particular working Linux installation, kernel/display setup, user and paths. It contains source and build records, not the kernel, bootloader, root filesystem, extracted development packages or prebuilt libraries. Follow the [stock-to-Linux guide](docs/STOCK_TO_LINUX.md) for the external operating-system prerequisite and the [runtime setup guide](docs/NATIVE_RUNTIME_SETUP.md) for the retained dependency chain. Do not apply exact-build offsets to a different WebKit binary.

**Reload recovery is fixed in current source.** A reload could briefly paint an invalid opaque edge, terminating native rendering; the supervisor then stayed on the slower browser until a restart or theme change. The compositor now retains the last valid dashboard for a fixed five-second recovery window, while the supervisor retries genuine failures after 5 seconds, 15 seconds and then five-minute intervals. Seven ordinary reloads and an application restart/reload retained the native process; a deliberately stopped UI recovered automatically. The earlier warning-banner placement fix remains intact. See [the diagnosis, evidence and update instructions](docs/RELOAD_RECOVERY_FIX.md). Updating Git alone does not rebuild or install the native compositor.

Aquarium's follow-up native session completed one full 330-second asset loop. At 360.4228 seconds, progress was **23.9997 advancing buffers/s** with zero skipped generations; the player recorded its first loop at 335.1478 seconds. That session used a temporary injected warning-banner CSS correction. This bounded progress/loop result does not qualify the later permanent promotion, raw frame-spacing or owner visual approval. The original v0.1.0 tag and release notes retain their earlier local-tests-only status.

## Development and release contents

```sh
npm test
```

Tests use synthetic accounts, clocks and temporary stores; they do not authorize a real Google account. Hardware helper tests and exact-source checks have their own READMEs. The [release notes](RELEASE_NOTES.md), [source admission list](release-tools/admission.json), [package verification](release-tools/README.md) and generated release manifest explain what is included and what was deliberately excluded.

Original code is [MIT licensed](LICENSE), copyright 2026 goldwerks. Existing third-party components retain their own licenses; see [third-party notices](THIRD_PARTY_NOTICES.md). This independent conversion project is not affiliated with or endorsed by lululemon, BOE, NXP or Google.
