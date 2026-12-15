# Fixing the native display's top-to-bottom wrapping

The retained fix reserves **64 zero bytes before the UI pixels in each hardware-overlay buffer**. On the tested BOE Mirror V1.1, this removed the visible top-to-bottom wrap while keeping the transparent dashboard and approximately 24 advancing video presentations per second. The owner confirmed alignment on the physical mirror before the correction was installed permanently.

This is a display-buffer addressing correction for the original i.MX8M Mini board and its tested `mxsfb-drm` stack. It does not resize the dashboard, change video coordinates, replace the kernel, or alter bridge registers.

## Why the image looked wrapped

The standard WebKit renderer showed aligned edges. The fast native renderer showed the wrap, and switching back to it reproduced the problem. Browser snapshots, incoming UI shared memory and overlay framebuffer readbacks had aligned mask pixels; DRM also reported the expected dimensions and framebuffer offset zero.

Those checks stop before a relevant driver adjustment. Linux 6.18.60's `mxsfb_plane_overlay_atomic_update()` adds **64 bytes** to the overlay DMA address before programming `LCDC_AS_NEXT_BUF` and, when enabling the plane, `LCDC_AS_BUF`. Its comment describes an uncertain hardware prefix and an initial 16-pixel artifact. The primary-plane update has no corresponding addition. [Pinned Linux implementation](https://github.com/gregkh/linux/blob/v6.18.60/drivers/gpu/drm/mxsfb/mxsfb_kms.c#L500-L541)

For ARGB8888, 64 bytes equals 16 pixels. A horizontal displacement in the physical 1920 × 1080 buffer becomes a vertical displacement after the portrait rotation. A displaced transparent mask can expose the wrong edge of the background, making the video appear to wrap too. The successful correction establishes the overlay addressing problem on this setup; it does not prove that the primary video pixels were themselves relocated or explain every internal controller behavior.

## What changed

The changes are in [live-ui.c](../hardware-tools/linux/live-dashboard-v1/cage-source/live-ui.c) and [supervisor.py](../hardware-tools/linux/live-dashboard-v1/supervisor.py):

- Allocate each overlay's backing storage as 1920 × 1081 pixels, while continuing to expose a **1920 × 1080 ARGB8888, linear framebuffer**, with **7680-byte pitch and offset zero**.
- Zero the allocation and copy each changed UI span to `backing + 64 + y * pitch + x * 4`. The extra backing row safely accommodates the prefix and the image tail.
- Preserve damage tracking, triple buffering, buffer locks, transparency, KMS checks and the first-physical-row transparency guard.
- Supply `MIRROR_LIVE_MXSFB_OVERLAY_PREFIX_BYTES=64` only to the native renderer. The compositor accepts an absent value, `0`, or `64`; absent/zero retains the original layout and other values abort initialization. Normal browser fallback receives no native prefix setting.

The kernel still adds its existing 64 bytes. The DRM framebuffer offset remains zero: adding another offset to the framebuffer, CSS, source rectangle or video would be a different change.

The dashboard remains **1080 × 1920** in portrait. These retained backgrounds are **540 × 960 video**, presented on the full-resolution display; this result is not a claim of 1080p source-video playback.

## Evidence and unsuccessful comparisons

| Check | Result |
| --- | --- |
| Standard browser → native → standard/native comparison | Physical wrapping followed the native path. |
| Native video with UI overlay disabled | Inconclusive: without the mask, the owner could not judge edge alignment. The first attempt was rejected before presentation because it omitted a registered layer's state; the corrected attempt used a null buffer and verified that plane disabled. |
| Prefix enabled with the real mask and complete dashboard visible | Owner confirmed the wrapping was gone. Both display planes and all three prefixed UI slots passed their geometry checks. |
| Permanent Aquarium session after service restart | 24.004 advancing video presentations/s after warm-up in the 60-second report, zero skipped video generations, verified KMS assignment. |
| Later Deep Sea session with the accepted 12px mask | 23.9822 advancing video presentations/s after warm-up in the 60-second report, zero skipped generations and no native failure. |

These are advancing-video presentation counters; UI-only presentations are excluded from the video rate. They do not establish uniform frame spacing, reboot recovery or an indefinite soak result. Temporary test overrides and restoration timers were removed or stopped after permanent acceptance.

The [selective update record](../release-tools/display-wrap-update.json) records the source, mask and installed binary hashes alongside the bounded measurements. It contains no household captures or account data.

A controller FIFO/startup-sequence explanation was also researched, but no FIFO reset, timing adjustment or kernel change was used for this fix. Linux's separate underflow-recovery code describes another possible persistent-wrap condition; that is not evidence that it caused this instance. [Linux underflow-recovery discussion](https://github.com/gregkh/linux/blob/v6.18.60/drivers/gpu/drm/mxsfb/mxsfb_kms.c#L160-L187)

## Known hardware quirk: occasional eLCDIF (`mxsfb`) scanout phase wrap

Even with the 64-byte prefix active, the i.MX8M Mini `eLCDIF` display controller can occasionally experience a FIFO underflow during heavy memory bursts (most notably when restarting both the Node server and native full-resolution H.264 kiosk simultaneously). When that happens, the hardware scanout pointer slips horizontally — which on the 90°-rotated portrait panel looks like the entire UI wrapped vertically (for example, chores appearing at the top and the quote in the middle), even though WebKit DOM geometry and DRM plane checks remain completely normal.

Because `mxsfb-drm` does not notify userspace of the slip, the app cannot auto-detect it without kernel/DTB changes. Any fresh DRM modeset snaps the scanout back to pixel zero immediately:

- **From the phone app:** in `Mirror settings`, switch the theme to `Base Style 1` (wait ~2 seconds), then switch back to your video theme.
- **Over SSH:** run `sudo systemctl restart family-mirror-kiosk`.

## Updating an existing original-board installation

1. Retain the previous installed compositor and supervisor for rollback. Build the updated Cage source using [build-private-cage.sh](../hardware-tools/linux/live-dashboard-v1/build-private-cage.sh) and the matching wlroots development headers described in the [runtime guide](../hardware-tools/linux/live-dashboard-v1/README.md#device-and-binary-dependencies).
2. Deploy the resulting `build/cage-live-dashboard-v1` binary and matching `supervisor.py` to the existing runtime package. Merely copying `live-ui.c` or changing an inherited service environment does not activate the fix: the supervisor deliberately filters native environment variables before constructing its child configuration.
3. Deploy the updated application `public/index.html` and [video-edge.css](../public/styles/video-edge.css). The accepted mask has a **12px black inset, 80px corners and a 4px inward-only fade**. It changes the opening, not the video or dashboard dimensions; the existing one-pixel native guard remains.
4. Wait for the application server to be ready, then restart the existing kiosk service. Check for native mode, `native_failed: false`, three `overlay_slot` records with `prefix_bytes: 64`, verified KMS planes and advancing video. Inspect the physical edges with the mask visible. See [updating web assets](../hardware-tools/linux/live-dashboard-v1/README.md#updating-web-assets-in-native-mode).

The mask styling is separate from the addressing correction. Changing its radius, inset or fade cannot substitute for the compositor fix.

For raw overlay readback with the prefix enabled, map enough backing storage and compare the canonical UI with `backing[64:64 + UI_BYTES]`. Keep the mmap file offset and DRM framebuffer offset unchanged. Incoming WebKit SHM and primary-video reads still start at their ordinary origins.

Revalidate the prefix after changing the kernel, `mxsfb` driver or display controller. Do not generalize it to a Raspberry Pi, remove the kernel's adjustment simultaneously, or treat every future wrapping symptom as the same fault. This correction was verified on one BOE original-board installation running the tested Linux 6.18.60-based stack.
