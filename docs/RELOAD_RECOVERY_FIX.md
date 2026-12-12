# Native rendering survives a dashboard reload

The reload-recovery update fixes two connected faults: a temporary loading frame could terminate the native compositor, and the supervisor could then leave the selected video theme on the slower browser renderer indefinitely. The updated compositor retains its last valid transparent dashboard during a bounded reload; the updated supervisor retries native rendering after a genuine failure.

This update applies to the original BOE Mirror V1.1 native runtime. It is in the current source tree, not the original `v0.1.0` tag. The [original release notes](../RELEASE_NOTES.md) deliberately preserve that older release's limitation.

## What caused the fallback

The native UI arrives as an ARGB shared-memory surface. Its first physical row must remain transparent for the tested display path. That check is separate from the [64-byte overlay-address correction](DISPLAY_WRAP_FIX.md).

A page reload can briefly submit a loading frame with nonzero alpha on that row. The old compositor tolerated loading frames during initial startup, but treated the same intermediate state as fatal once the UI was ready. It updated its retained pixel caches before testing the edge and reported `UI_first_physical_row_not_transparent`. Cage then exited with code `79`. GTK's subsequent `Error reading events from display: Broken pipe` was a consequence of the compositor closing the connection, not evidence of a GPU or video-decoder failure.

The supervisor correctly opened the normal WebKit dashboard so the display remained usable. However, its `failed_ocean` state prevented another native attempt for the same selected theme. Changing themes or restarting the kiosk reset that state; simply waiting or reloading the page did not. The theme could still look like Aquarium or Ocean while using the slower rendering path.

The earlier connection-warning CSS correction removed one source of invalid edge pixels. It did not cover intermediate page-reload frames or remove the supervisor's persistent failure state. These were two additional fixes, not a reason to remove the transparent-edge requirement.

## What changed

### Validate before changing the retained image

[ui-frame-guard.h](../hardware-tools/linux/live-dashboard-v1/cage-source/ui-frame-guard.h) and [live-ui.c](../hardware-tools/linux/live-dashboard-v1/cage-source/live-ui.c) inspect the incoming edge before modifying the previous image, converted pixels, damage history or hardware-overlay slots.

- An invalid edge after startup starts one fixed **five-second** recovery interval. The last valid overlay stays available while the video continues independently.
- Repeated invalid frames do not extend the deadline. The health check also enforces it if new frames stop arriving.
- During recovery, a replacement must have the transparent edge and satisfy the existing startup alpha-content thresholds. A blank transparent or opaque loading page cannot end recovery.
- The first accepted replacement is compared against the **whole retained image** once. Its reported damage may refer to a rejected frame, so trusting only that small damage region could leave stale pixels. Normal incremental comparison resumes afterward.
- If recovery expires, the compositor still fails with `UI_reload_did_not_restore_valid_alpha`. Geometry, format, buffer ownership, alpha, prefix and scanout checks remain enabled.

This is a bounded retained-frame mechanism, not a loop that hides a permanently broken UI or disables validation.

### Retry native rendering after a real failure

[supervisor.py](../hardware-tools/linux/live-dashboard-v1/supervisor.py) uses the normal browser dashboard during a retry delay. It retries after **5 seconds**, then **15 seconds** after a second consecutive failure, then every **300 seconds** for further failures. Sixty seconds of stable native operation resets the count. An explicit theme change or a fresh supervisor process also resets recovery.

The previous renderer's entire process group is stopped before the next starts, so retrying does not leave two renderers competing for the display. A small private `last-native-failure.json` receipt retains bounded reason codes and timing across temporary-directory cleanup, without page text or calendar/health content.

## Validation and its limits

The [sanitized qualification record](../hardware-tools/linux/live-dashboard-v1/reload-recovery-qualification-v1.json) describes the December 11, 2026 device test:

| Check | Result |
| --- | --- |
| Seven ordinary dashboard reloads | Retained the native renderer process. |
| Application-server restart followed by reload | Retained the native renderer process. |
| Deliberate UI-process termination | Automatically returned to native rendering; measured native-process restart delay was 5.2807 seconds. |
| Stable operation after recovery | Observed for 65 seconds; failure count reset. |
| Recovered Aquarium session | 24.0075 advancing video buffers/s after startup, zero skipped video-buffer generations, verified KMS planes. |
| UI checks | Clock, calendar, chores and both health cards remained present in the tested private application. |

The tested device used **1080 × 1920 video and UI**. The updated [video geometry contract](../hardware-tools/linux/live-dashboard-v1/cage-source/cached-overlay.c) accepts that visible video size, including the tested 1088-pixel decoder storage width with the corresponding crop, while retaining support for 540 × 960 assets. The original focused reload-fix commit retained the older half-resolution recipes and excluded the newer health-card feature. The subsequent parity update now includes [full-resolution media preparation](MEDIA.md) and [Oura integration](OURA_SETUP.md); the actual video files and private account data remain excluded. Use an appropriately sized, compatible source asset to reproduce full-resolution video rather than assuming an upscale adds detail.

Offline validation covered the ten existing changed-pixel fixtures, new frame-guard/cache tests and 84 mocked supervisor lifecycle/cache/receipt checks. The new fixtures check a fixed deadline, retained caches, stride padding, complete replacement comparison and return to incremental updates.

These are bounded reload, service and progress-counter results. They do not establish a board reboot, an indefinite soak, uniform frame spacing or new human visual approval. Repeated long failure backoffs were tested with mocked time rather than repeated live crashes. The recorded executable hash identifies the tested device build; locally rebuilt hashes may differ.

## Updating an existing native installation

1. Follow the prerequisites and build layout in [native runtime setup](NATIVE_RUNTIME_SETUP.md). Keep the previous installed package and effective service configuration for rollback.
2. Rebuild the updated Cage sources using [build-private-cage.sh](../hardware-tools/linux/live-dashboard-v1/build-private-cage.sh) with matching wlroots/libdrm headers supplied through `MIRROR_DIRECT_DEPS`. Copying the C header or source onto an installed mirror does not update its executable.
3. Install the rebuilt `build/cage-live-dashboard-v1` with the matching `supervisor.py` and its runtime helpers in a root-owned versioned package. Retain the previously qualified private WebKit, Mesa, decoder and normal-renderer dependencies. This fix does not require replacing those libraries.
4. Point the existing kiosk service at the updated supervisor, preserving its established session and environment. Wait for the local application to respond, then restart the kiosk. This is an update to an already working Linux/native installation, not a stock-firmware installer.
5. Check `/run/family-mirror-kiosk/live/status.json`: supported video themes use mode `native-ocean` (the historical name), the intended `background_style`, and `native_failed: false`. Reload the dashboard and verify that the native PID stays unchanged, video progresses, and all expected UI remains present. A held intermediate frame may log `reload_frame_held` followed by `reload_frame_restored`.

The tested installation uses `/usr/local/lib/family-mirror/reload-recovery-v1` and a dedicated systemd override. Its exact override path is recorded in the qualification JSON. For rollback, restore the previous effective supervisor command and restart the kiosk; the older installed package remains available. The [runtime recovery notes](../hardware-tools/linux/live-dashboard-v1/README.md#failure-handling-and-recovery) describe the general service structure. Adapt paths to the actual installation instead of replacing unrelated drop-ins.

A power cycle used to reset the supervisor's failure state, but it did not repair the underlying reload fault; the next reload could trigger it again. With this update, ordinary reloads need neither a reboot nor a kiosk restart. Persistent failures still select the normal dashboard and now receive bounded automatic native retries.
