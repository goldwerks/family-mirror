# Live video backgrounds on the original BOE mirror board

New installations should follow the ordered [runtime setup guide](../../../docs/NATIVE_RUNTIME_SETUP.md), starting with the [complete installation roadmap](../../../docs/START_HERE.md). This document records the retained architecture, evidence and recovery behavior.

This device-specific source package separates background video playback from the web interface on the original lululemon Mirror V1.1 board. A native GStreamer player supplies decoded video, while a small Cage extension supplies the transparent live UI to the display's hardware overlay plane.

**The corrected native Ocean and Cyberpunk Retro paths are installed and retained after service-restart verification.** The owner confirmed the complete UI looks right. Two actual display-buffer captures six seconds apart retained all sections; clock rollover checks had zero mismatches and post-start progress reported **23.975 advancing video presentations/s**. At that activation, native rendering was Ocean-only; Cinematic was restored as the selected style and uses the normal renderer. The later Cyberpunk candidate and retained activation are qualified separately below. No board reboot was tested. See the [graphics investigation](../../../docs/GRAPHICS_INVESTIGATION.md) for the preserved chronology.

The initial native activation was withdrawn because only the clock remained in actual incoming SHM and overlay pixels despite a complete WebKit API snapshot. Its historical **23.9863/s** counters are still video-only evidence. The exact-build private WebKit correction subsequently preserved time, calendar and chores before/add/after-delete, with the deleted chore region matching its baseline hash without reload. The 180-second trial completed; its 120-second aggregate progress was **23.9848/s**. Raw presentation rows were not captured for that trial, so it is not a new raw cadence result.

The earlier WebKit appsink DMA-BUF flag experiment that lost the Ocean picture remains withdrawn. This newer architecture uses a separate native video client and the corrected transparent UI host. Normal styles and fallback retain the established WebKit GLMemory configuration.

The display remains at its native **1080 × 1920 logical resolution**, with a 1920 × 1080 physical output rotated 90 degrees and scale 1. The existing Ocean source remains **540 × 960 at 24 FPS**; Cyberpunk uses a separate baked asset with the same dimensions and frame rate. This integration does not reduce UI resolution or re-encode the Ocean asset. The Ocean subtle setting deliberately plays at 0.7 speed; lively plays at normal speed, so their advancing-frame rates should not be compared without recording the setting.

## Latest style and loop checks

- **Ocean:** eight native loop joins retained advancing hardware presentations at **23.9802/s** after startup, with zero skipped input generations. Across seconds 5–164, the longest interval was **67.048 ms**; no join window exceeded that ordinary-run maximum. This bounded result supports retaining the existing 20-second asset and loop logic, not a long-term reliability guarantee.
- **Cyberpunk Retro:** the candidate uses a separate baked 16-second, 540 × 960, 24-FPS background through the same native route. At 120.17 seconds, counters reported **23.9795 advancing video presentations/s** with zero skipped generations. The complete player receipt records nine loops. Actual UI pixel checks passed before/add/after-delete, including an exactly restored chore region. The bounded run completed and restored its baseline. The later permanent activation passed the separate checks below. Raw presentation rows were not captured; this is not a new jitter or per-loop cadence distribution.
- **Cinematic:** 12 small replacement highlights advanced in the physical mirror's WebKit while the full-size SVG tracks remained static. Geometry remains event-driven; no per-frame JavaScript or full-display SVG dash animation was added.
- **Amber:** decorative moving rails/outlines were removed. Six small interior gradient patches advanced in physical WebKit, with static pill fills and the functional next-meeting pulse retained. This verifies movement, not a physical FPS or GPU-allocation result.

**Cyberpunk retained activation:** the guarded permanent update passed a fresh service restart, video progress checks beyond 60 seconds and again at 120 seconds, and two actual complete translucent SHM/plane-35 captures six seconds apart. The WebKit process ancestry matched the same corrected private library, and protected hashes stayed unchanged. The keep decision was recorded. The permanent run's independently analyzed 10–100-second raw window reached **23.97983 advancing presentations/s**, mean **41.7017 ms**, p95 **50.368 ms**, p99 **66.4765 ms** and maximum **67.042 ms**, with zero skipped video generations; aggregate progress remained **23.9826/s** through 120.236 seconds. This is a service-restart result, not a board-reboot or long-term reliability claim.

Both video backgrounds keep native **1080 × 1920 UI geometry** and translucent pills. Cinematic and Amber use the normal WebKit renderer. See the [style definitions](../../../design-presets/README.md) for appearance and motion gates.


**Aquarium device progress and first loop:** the initial 120-second observation reported **24.0055 advancing buffers/s**, zero skipped generations, complete UI in two actual display-buffer captures, and unchanged protected runtime files. A subsequent session completed the first full 330-second asset loop: at **360.4228 seconds** it reported **23.9997 advancing buffers/s**, zero skipped generations, and a first player-loop event at **335.1478 seconds**. The warning CSS was temporarily injected during that session. These are bounded progress/loop checks, not the later permanent CSS promotion or a new raw cadence, seam-jitter, owner visual-approval or reboot result.

## Rendering and control

The [supervisor.py](supervisor.py) source allowlists `ocean`, `cyberpunk-retro`, `digital-rise`, `deep-sea` and `aquarium`, each mapped to one fixed local media path in [live_common.py](live_common.py). Switching between them starts a fresh native renderer family; settings cannot inject an arbitrary media URI. The historical diagnostic mode name `native-ocean` is retained, while `background_style` identifies the selected video. Other styles use the existing system Cage and [normal GTK/WebKit kiosk](../kiosk.py), including the permanent [GTK optimization](../with-gtk-runtime-v1.py). The application and phone-control servers continue to run separately. The deployment record distinguishes tested source from a retained activation.

**New artwork device checks:** Digital Rise's upward particles reported **23.981 advancing buffers/s** at 120 seconds; Deep Sea's dark Pexels jellyfish reported **23.9821/s** at 60 seconds; the new black Cyberpunk terrain reported **23.9857/s** at 60 seconds with four player loops. All had zero skipped generations. The guarded four-file runtime update was retained with protected runtime files unchanged. Actual plane-35 captures retained the complete UI and fractional alpha for Digital Rise (two captures) and Deep Sea (one), without a duplicate browser video. Final Cyberpunk checks retained calendar content and the correct chore filtering. Native 1080 × 1920 UI and transparent pills remain intact. These are progress-counter and UI checks, not new raw cadence, owner visual approval or reboot results; earlier Cyberpunk measurements above describe its previous artwork. Both phone selectors include the new styles. See the [main README](../../../README.md#styles-and-optional-video) for current choices and [recurring-chore behavior](../../../README.md#what-it-does).

For an allowlisted native background, the supervisor starts the private Cage binary through the existing [Mesa 26.1.6 wrapper](../mesa-26.1.6/with-mesa-26.1.6.sh). Mesa must be selected **before the native Cage process**, because that renderer needs the tested NV12 import support. The supervisor itself is launched directly with Python. Normal fallback still starts system Cage first and applies the Mesa wrapper only to its GTK/WebKit child, preserving the established working boundary.

[launch-native.py](launch-native.py) configures native portrait geometry, checks the actual Wayland display's NV12 capabilities, then starts two children:

- [native-player.py](native-player.py) uses `filesrc → qtdemux → h264parse → v4l2slh264dec → NV12 DMA-BUF → waylandsink`. It uses one decoder and keeps the pipeline through pauses and loop seeks. The selected video surface is still rendered by Cage onto the native primary output; this is not a claim of direct NV12 hardware scanout or zero GPU work.
- [kiosk-live.py](kiosk-live.py) hosts the real local application in mapped GTK/WebKit with a transparent background and browser hardware acceleration disabled. Private CSS rotates the logical portrait UI into a physical 1920 × 1080 surface. A separate Wayland socket exposes a renderer-free compositor for this UI, accepting ARGB8888 shared-memory buffers rather than uploading the UI into the video renderer.

The Cage extension converts changed premultiplied UI pixels into straight-alpha AR24 buffers for the overlay plane. It compares incoming damaged pixels with the preceding UI image, so broad GTK damage does not require converting every pixel again. Three buffers retain accumulated damage; a selected or locked buffer is never modified. Unsupported format, geometry or plane assignment ends the native path rather than silently using a different compositing route.

The ordinary Ocean, Cyberpunk, Digital Rise, Deep Sea and Aquarium video scripts are blocked only in this private host, preventing a second browser decoder. The private [rails script](ui/fui-rails.js) retains the approved animations while mapping their geometry through the physical rotation. Production web assets are unchanged by these injections.

The clock, calendar phases, upcoming-meeting pulse, chores, quote and server-sent events remain the application's existing code. This path does not capture periodic screenshots or rebuild the dashboard from exported calendar data. Phone changes continue through the same application APIs and event stream. Shared settings select the style; the supervisor checks the local settings file metadata every 0.5 seconds and rereads JSON only when that file changes.

The [native bridge](native-ui-bridge.js) sends only changed playback/lifecycle state: style, motion, speed, visibility, dialog state, reduced-motion preference and whether the screen is awake. It does not export event or chore content. Backlight state comes from the existing sysfs brightness value, checked every two seconds. Sleep pauses native video and UI motion; wake resumes them. The separate presence/camera and audio services are not replaced, and the UI host denies browser camera/microphone permission requests.

## Overlay scanout alignment

The retained native path supplies `MIRROR_LIVE_MXSFB_OVERLAY_PREFIX_BYTES=64` to match the tested `mxsfb` overlay DMA-address adjustment. [live-ui.c](cage-source/live-ui.c) reserves one extra backing row, zeroes the storage and places canonical UI spans after a 64-byte prefix. The exposed framebuffer remains 1920 × 1080 ARGB8888, linear, pitch 7680, offset zero; the portrait UI remains 1080 × 1920. Triple buffering, transparency and the first-physical-row guard are unchanged.

The compositor accepts only an absent value, `0`, or `64`; absent/zero retains the original layout and invalid values abort initialization. [supervisor.py](supervisor.py) supplies 64 only in its native branch, after filtering inherited native variables. Browser fallback remains unchanged. To change this retained setting deliberately, update the native child configuration rather than assuming an inherited service environment will survive that filtering.

The owner confirmed that the prefix corrected visible top-to-bottom wrapping. After permanent installation and a service restart, the 60-second report measured 24.004 advancing video presentations/s with zero skipped generations and verified KMS planes. A later Deep Sea report with the accepted 12px inset mask measured 23.9822/s. These are bounded checks on one tested board, not a reboot or uniform-cadence guarantee.

The [display-wrap guide](../../../docs/DISPLAY_WRAP_FIX.md) explains the driver source, failed and inconclusive comparisons, installation and future-kernel limitations. Raw overlay inspection must read canonical pixels after the 64-byte backing prefix without changing the mmap or framebuffer offset; incoming WebKit SHM and primary video retain their normal origins. Revalidate this compensation after a kernel, driver or display-controller change.

## Device and binary dependencies

This is a device-specific reference, not a general installer or boot image. It expects the existing `mirror` account with UID 1000, device-tree model `lululemon Mirror V1.1`, the working LVDS/backlight configuration, the local application at `http://127.0.0.1:8792/`, and the current original-board Linux kernel and display driver. It has been developed against Debian ARM64, wlroots 0.18.2, GTK3, WebKitGTK 2.54.3 and GStreamer 1.26.2. Other versions require new validation.

The private compositor is derived from Cage 0.2.0, upstream commit `e128a9f2511644529fa47701a7147d65d9920488`. Preserve [Cage's MIT license](cage-source/LICENSE) with source or binary distribution. [build-private-cage.sh](build-private-cage.sh) builds the local source using matching extracted development headers and the existing system runtime libraries. It uses `-Wall -Wextra -Werror`, disables Xwayland in this build, prints the resulting SHA256 and linked libraries, and does not install packages or activate a service. Its private header directory is supplied through `MIRROR_DIRECT_DEPS`; the development-directory default is not a production runtime dependency.

Keep the source manifest, actual ARM64 binary SHA256, compiler/build output and dependency list together. The [deployment record](deployment.json) preserves earlier tested builds, including the pre-prefix binary `21dd94b50ff6d4d601bdf66bb2d87dc6df54f80f7108d1e3f57e3abd40eb9228`. The retained overlay-prefix build is `11385be94fc0fea1131786b2dd1f9f313a8fc103bc6b077882a34ddbef633b2d`; its matching supervisor source is `27f40faae8a871b7ea7ed2f7323bcf235a5c96c6e24fd552ba69970d28dbfb03`. Historical measurements still describe their recorded builds. A locally rebuilt binary can have a different hash; do not substitute an unverified binary or incompatible wlroots ABI. This device-specific source record is not a universal installer.

The canonical compositor source includes the isolated live SHM UI path, bounded frame-callback pacing, changed-pixel cache/conversion, immutable three-buffer hardware overlay, and bounded raw presentation receipts emitted on completion or controlled shutdown. The latter preserves the shutdown label; it does not turn an aborted run into a successful whole-run benchmark.

Required existing graphics components include:

- The privately extracted [Mesa 26.1.6 package set and provenance](../mesa-26.1.6/README.md). It does not replace the installed system Mesa packages.
- The [VideoMeta compatibility helper and H264 flush backport](../video-compat/README.md), with their source and device hash manifests. The private GStreamer plugin directory is the complete prepared plugin set, not just one decoder `.so`.
- The normal [GTK runtime pins](../gtk-opaque-runtime-v1.json) and [startup reference](../README.md), retained for fallback. The opaque-page optimization is disabled only for the native transparent UI host.

The Python helpers use GI, Pycairo, GTK/WebKit and public opaque GStreamer APIs already present on the mirror. No Windows installation, repartitioning or host-driver change is part of this integration.

## Installation layout and activation history

The public source location is `hardware-tools/linux/live-dashboard-v1/`. The root-owned versioned installed package is `/usr/local/lib/family-mirror/live-dashboard-v1/`, retaining the same layout, including `build/cage-live-dashboard-v1`, the Python helpers, private CSS/JavaScript and `ui/fui-rails.js`. Code is readable/executable as needed by `mirror`; writable runtime files do not belong in that package.

The existing systemd unit creates `/run/family-mirror-kiosk` with private permissions. Native runs are created as `/run/family-mirror-kiosk/live/run-<32-hex-token>/`, owned by `mirror` with mode 0700. They hold control/status files, logs, private WebKit data and capability receipts. Unlimited runtime is accepted only with the explicit production flag and this production run-directory contract. Development experiments use separate private run directories and fixed deadlines.

The first activation based on process, DOM and counter checks was withdrawn. Reactivation with the scoped WebKit correction passed actual-pixel verification and a service restart before the permanent keep. Its override path is:

`/etc/systemd/system/family-mirror-kiosk.service.d/zzzzzz-live-dashboard-v1.conf`

```ini
[Service]
ExecStart=
ExecStart=/usr/bin/python3 -B /usr/local/lib/family-mirror/live-dashboard-v1/supervisor.py
```

Keep the base unit and established graphics drop-ins unchanged. The supervisor inherits their service environment, PAM/TTY settings, private runtime directory and restart policy. Native-only environment switches are added to the native child and removed from normal fallback. Do not wrap this supervisor command in Mesa, make the transparent-UI switches service-wide, or copy the development `Restart=no` override into production.

The historical temporary supervisor trial used an independent restore timer. Initial persistent activation used its own 300-second rollback, exclusive installation under the restore lock and atomic receipts. It reported **23.9861 advancing video presentations/s** at 60.120472 seconds, but omitted complete overlay-pixel verification and was withdrawn. That old kept receipt is not current acceptance. The later corrected activation was kept after a service restart, two actual-pixel captures six seconds apart, verified ancestry of the WebKit process using the private library, a correct clock rollover, and **23.975/s** post-start video progress. The owner then confirmed the complete layout visually. Cinematic was restored as the selected style after the test.

## Failure handling and recovery

If a native child exits, fails its strict capability/geometry/alpha checks, stops making required progress, or exceeds its diagnostic log limit, the supervisor stops the old renderer family and starts the established normal WebKit dashboard. The native failure remains latched while the same native style stays selected within that supervisor run. Changing away and returning retries it. A complete service restart starts a fresh supervisor and may retry a native style; the latch is not persisted across supervisor restarts.

Each renderer family has its own process group while retaining the systemd/PAM session. Switching modes sends TERM, waits, then KILLs remaining group members before another renderer starts. Native UI errors terminate the host instead of hiding a failing page behind an unbounded reload loop. Actual backlight-off and motion-off states are distinguished from stalled playback so deliberate pauses are allowed.

### Updating web assets in native mode

After deploying HTML, CSS or JavaScript, finish any required application-server restart and wait until the local application is responding. Then restart the kiosk on the mirror:

```sh
sudo systemctl restart family-mirror-kiosk.service
```

Use that fresh session instead of the private `/navigate` endpoint or a page reload inside an already-running native compositor. A hot navigation during a Deep Sea update ended a previously healthy native run with `UI_first_physical_row_not_transparent`; the supervisor then selected normal WebKit and latched `native_failed: true`. Restarting the kiosk restored native playback. The slower fallback can still show the requested style, so the visible theme alone does not establish which rendering path is active.

The compositor requires a transparent first physical row for the display driver's edge constraint. Its initial loading gate tolerates intermediate frames before the first valid alpha UI, but that gate is not reset by page navigation. Once ready, a nontransparent edge immediately fails the native run. The first hot-navigation receipt identified the rejected alpha condition without identifying the painter. A later application-server outage exposed the body-level `#connection-alert`: it sits outside the rotated `.mirror-stage` and its normal position paints the first physical row. The native-only CSS now rotates and insets that warning at portrait coordinates (48, 1820). A synthetic before/after alpha check reduced nontransparent pixels on that row from 1100 to zero while retaining a visible warning. A deliberately displayed synthetic connection notice in a running native session also retained zero first-row alpha in both incoming SHM and the actual overlay, while the visible warning covered 57072 pixels and the same native Aquarium player continued. That trial did not stop the application server and is not an actual outage/recovery test. The permanent CSS promotion subsequently passed its keep check in a fresh native session: **24.0003 advancing buffers/s** through **120.2131 seconds**, zero skipped generations, verified KMS assignment and two complete AR24 UI captures retaining fractional calendar/chore alpha. Protected runtime hashes and native 1080 × 1920 UI geometry were unchanged. These post-promotion checks are separate from Aquarium's earlier first-loop session. A further fresh Deep Sea session, with no trial stylesheet, confirmed the permanent visible warning at physical bounds x1820, y48, width57.5, height984 and transform `matrix(0,-1,1,0,0,0)`. After its 15-second automatic hide, the same native player continued without a failed-native latch; its first 60.1500 seconds reported **23.9859 advancing buffers/s** and zero skipped generations. This was a controlled notice display, not an application-server outage. The compositor guard and fallback remain unchanged; this does not classify every future UI-process exit as the same fault.

After the restart, check `/run/family-mirror-kiosk/live/status.json` for mode `native-ocean` (the historical name used for every supported native video style), the requested `background_style`, and `native_failed: false`. Confirm advancing native video progress and the complete physical dashboard. The normal browser fallback should remain available if those checks fail.

The application has no timed full-page reload: clock, calendar, chores, weather and SSE recovery update data in the existing document. The Refresh button also reloads data only. Google sign-in navigates only after its explicit Connect action; the private host's `/navigate` API is an explicit maintenance action. Style switches handled by the supervisor start a new renderer when required.

Compositor logs keep one rotated file at a 4 MiB threshold. UI and video child logs trigger fallback at 4 MiB. Detailed player events stop after 1024 records; current status continues to update. The supervisor retains the active run and three recent owned run directories. These are diagnostic bounds, not an archival store.

To undo a permanent activation, operate **on the mirror**, after any temporary experiment has completed/restored. Remove only this integration's persistent override, then reload and restart the existing service:

```sh
sudo rm -- /etc/systemd/system/family-mirror-kiosk.service.d/zzzzzz-live-dashboard-v1.conf
sudo systemctl daemon-reload
sudo systemctl restart family-mirror-kiosk.service
```

That restores the unchanged base/drop-in startup command. Do not remove the GTK runtime or video compatibility drop-ins. If a temporary experiment is active, use its token-owned restore procedure first; deleting a permanent override alone does not cancel an independent runtime experiment. Verify the service is active, the normal kiosk API has loaded, and the physical dashboard is visible. Removing the installed package is unnecessary for rollback.

## Validation record

Offline checks cover supervisor lifecycle/cache behavior, native-to-native style transitions, fixed style/media allowlisting, player/control behavior, bridge lifecycle behavior and 15 rails geometry cases. The pixel-difference helper has display-free C fixtures for initialization, unchanged rows, alpha conversion, chunk boundaries, partial damage and stride padding. These checks do not launch services or establish physical display performance.

The following historical measurements and functional checks are separate evidence sets. None overrides the subsequent failure of complete UI pixel integrity:

| Check | Result and scope |
| --- | --- |
| V5 raw steady window, geometry-relative seconds 10–110 | **23.986318852/s**, 2,398 advancing generations, zero skipped generations between counted presentations. The 100 repeated-video/UI-only presentations were excluded. Every counted record carried `HW_CLOCK` and `HW_COMPLETION`. |
| V5 cadence | Mean **41.6904 ms**, p95 **50.365 ms**, p99 **66.346 ms**, maximum **83.326 ms** between advancing video presentations. A 24-FPS video on a 60-Hz display naturally alternates approximately 33/50 ms; occasional longer intervals remain visible in these statistics. |
| V5 UI workload | Approximately one clock/UI update per second. Persistent full-page pixels were not established; later capture showed clock-only UI. This window does **not** qualify a complete dashboard, continuously pulsing meeting or all animations together. |
| V4 heavier animated UI | Preliminary aggregate counters showed approximately **26 UI updates/s** with **23.95 video updates/s**. The wrapper deadline prevented raw-ring capture, so this is supporting aggregate evidence, not an independently recomputed raw cadence result. |
| Clock and chores | **116 DOM clock samples, zero mismatches and a minute rollover.** Temporary chore add/complete/delete updated the DOM in under **0.56 seconds** without reload or forced refresh; the application uses SSE. This did not establish visible chore pixels. The test chore was removed and motion settings restored. |
| Playback controls | Lively/subtle rate, pause/resume and an advancing clock while video was paused passed. |
| V6 backlight and styles | The control API used by the phone switched actual backlight off/on successfully. Base, Cyan, Cinematic and Amber used the normal renderer; Ocean returned to the native renderer. |
| V6 failure recovery | Killing the native player selected the normal dashboard; leaving for Base and returning to Ocean retried the native path successfully. |

The initial sleep test wrote sysfs brightness directly while the presence service was also controlling it, and did not observe the expected off state. That failed test is retained. The corrected test used the normal control API and passed actual brightness off/on checks; this does not newly certify real human walk-up detection.

V5 ended during an intentional style transition after the analyzed window. Its raw measurements are valid for that earlier stable window, while the whole run retains its controlled-stop/teardown failure labels. These results count advancing damaged video-buffer attachments, not decoded PTS or pixel identity. They establish neither direct NV12 scanout nor uniform 41.7-ms cadence, continuous-pulse raw qualification, long-term reliability, or reboot recovery.

Native display geometry and the existing video asset were retained. The initial complete-UI failure was corrected and separately verified as described below. The integration made no Windows OS changes and no additional changes to public web assets; its adaptations are private host injections. **Corrected Ocean and Cyberpunk activation are retained after service-restart verification. Reboot recovery, long-term reliability and continuously pulsing full-scene raw cadence remain unqualified.**

## Missing-pixel investigation

Moving the host's explicit transparent clear from the parent window into the WebView draw callback did not fix the failure. Removing that host clear also failed to establish complete persistent pixels. These private diagnostic trials do not change the canonical candidate's status.

The pinned [WebKitGTK 2.54.3 noncomposited renderer](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebKit/WebProcess/WebPage/CoordinatedGraphics/NonCompositedFrameRenderer.cpp) cleared the transparent target before repainting only damaged regions. The [swap-chain code](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebKit/WebProcess/WebPage/CoordinatedGraphics/AcceleratedSurface.cpp) retains each target and accumulates its outstanding damage. A whole-target clear destroys the untouched pixels that this partial repaint relies on.

An exact-build private-library diagnostic removes only the redundant early clear call. The subsequent damage-local Src clears and full-target initial/invalid-buffer repaint remain. Official Debian symbols and installed-library disassembly identify the unique AArch64 call at virtual address `0x146b410`, original instruction word `97ffee43`; the diagnostic replaces that single instruction with a NOP in a private copy. The original library SHA256 is `683b51f8a5edae2a8e0d27c1584e4e161826c49f3c76fffd06a480dda4b9e5e4`; the corrected private copy is `d3375b29e994a20a4b240c9480c8b706f7d0bdf4b4fc6e0e8cc0167d03041b06`. The tested WebKitWebProcess mapped that private ELF. This is tied to the exact Debian ARM64 build, not a generic binary patch or an upstream release fix; the system library is unchanged.

The corrected trial verified complete incoming SHM and selected plane-35 content before/add/after-delete, retained alpha coverage, and an exactly restored chore region after deletion. The investigator inspected the actual overlay image and confirmed the time, calendar and chores were present. The temporary chore was removed and no reload occurred. The 180-second bounded trial completed, with **23.9848/s** aggregate progress at 120 seconds; its raw-ring output was not captured. Permanent restart verification then retained full UI in two actual-pixel captures six seconds apart, checked the private WebKit process ancestry, observed a correct clock rollover with zero mismatches, and recorded **23.975/s** post-start video progress. The owner confirmed that all UI looked right. No reboot, long-term reliability, continuously pulsing full-scene raw qualification or uniform frame spacing is established. Private UI images remain outside the public source bundle.
