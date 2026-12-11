# Permanent GTK opaque-page optimization, version 1

This is the production successor to the separately retained, bounded `../gtk-opaque-page-v1` experiment. It removes GTK's redundant background draw only when the already opaque, final WebKit page covers the native **1080 × 1920** window. Transparency inside that page, including the approved translucent pills over Ocean, remains part of WebKit's normal composition.

It does not change CSS, the video source, decode settings, window resolution, Mesa, the WebKit renderer, or the compositor. An unsupported or uncertain drawing path retains GTK's original result. The original diagnostic helper and its evidence remain unchanged.

## Launch contract

Build with `sh build.sh`, using the mirror's existing compiler, Cairo development files, libdl and pthread. The resulting file is `libmirror-gtk-opaque-page-runtime-v1.so`. Production is built **without** `GO_TEST`.

Preload this file only into the GTK UI process with exactly this argv:

```
/usr/bin/python3 -B /usr/local/lib/family-mirror/kiosk.py
```

Set `MIRROR_GTK_OPAQUE_RUNTIME_MODE=enabled`. `observe` enables tracking and counters but never changes a Cairo result. An absent or unrecognized mode disables tracking and treatment. The UI process must remove this library from its inherited `LD_PRELOAD` before loading GI/starting WebKit subprocesses. Preserve other required preloads, including the retained VideoMeta helper (`libmirror-meta-probe-v1.so`). Private Mesa is selected separately by the existing launcher and library paths. Do not preload this file into Cage or WebKit subprocesses.

Set `MIRROR_GTK_OPAQUE_RUNTIME_STATUS_DIR=/run/family-mirror-kiosk` to an existing directory owned by the kiosk user, mode 0700. No symlink directory is accepted. The service should manage and clean this private runtime directory between service instances. The helper writes only `gtk-opaque-runtime-v1-PID.json` and its matching temporary file in this directory. It atomically replaces the JSON every five seconds and at orderly shutdown. Each snapshot is smaller than 2048 bytes; there is no event history or append log. Treat a stale snapshot as stale, not as proof that the process is still running.

Treatment waits for the first successful status write. Status publication failure permanently disables treatment for that process; API provenance tracking continues. A failed or full provenance table also permanently disables treatment. Restarting the UI process reestablishes tracking from its first EGL calls. There is no deadline, record capacity, per-frame formatting, frame log buffer, or periodic reset of tracking.

## Exact proof retained

The runtime preserves the audit helper's provider forwarding, libepoxy pointer aliases, `eglGetProcAddress` mapping, errno behavior and thread-local nested GDK scope restoration. `opaque-tracker.h` is copied unchanged. Fixed tables hold 64 contexts, 128 images and 512 textures; observed destruction releases slots while generations prevent stale handle reuse from passing proof.

Every changed region query requires all of the following:

- An explicitly enabled, exact kiosk process with working diagnostics.
- The loaded provider of `gdk_cairo_draw_from_gl` hashes to `4e6c156bd76bf00ad727cdf5f9760e75da00b4c7f6798aeac97330f171c31be0`. The verifier uses `dladdr` on the real provider symbol, binds the opened regular file to the executable `/proc/self/maps` device and inode, hashes the descriptor, and checks its metadata and mapping again. An environment assertion cannot substitute for this check.
- The pinned GDK function has offset 281568 and size 3548; the direct region-query return address is offset 3224 for ordinal 1 or 3292 for ordinal 2. Nested scopes and all other callers keep original behavior.
- The real caller is WebKitGTK, depth is one, the final page is a GL texture, window and source are exactly 1080 × 1920 with scale one, origins zero, identity Cairo matrix and device transforms, successful Cairo state, and contained clips/regions.
- The page texture belongs to an observed context/share-group and has observed generation, binding and lifetime. It is associated with a complete native XRGB8888 dma-buf EGL import. Unknown contexts, uncertain mutations, nonzero active texture units, alpha-capable imports, stale generations, unsafe texture parameters or tracker overflow cannot qualify.

Only the existing nonempty region result is changed to empty at those exact background-work callsites. The final page draw remains. There is no generic promise that an opaque source can bypass an arbitrary GTK draw.

## Verification

Run these in this directory without the kiosk being altered:

```
sh build.sh
sh test-tracker.sh
sh test-fixture.sh
sh test-epoxy.sh
sh test-runtime.sh
```

The existing tracker fixture covers the provenance/geometry/callsite cases. Cairo fixture validates forwarding and fallback against an intentionally unpinned fake GDK. The actual installed libepoxy dispatch fixture uses fake EGL/GLES providers, validates return values, errno, direct aliases and getProcAddress, and verifies tracking before any GDK identity is loaded. Runtime fixtures cover SHA-256 known vectors, mapped-library identity/mismatch, first-status gating, synthetic uptime beyond 90 seconds, 200,000 qualifying checks past the old log cap, 20,000 lifetime reuse cycles, bounded replacement status and sticky table/I/O fallback. Synthetic elapsed time is explicitly not a physical long-running graphics test.

After integration, live verification must inspect two current PID snapshots after 90 seconds. The production GDK hash must match, `tracker_failed` must remain false, `io_error` zero, and `skipped_regions`/`changed_scopes` must increase. These are actual changed-return counters; `qualified_region_queries` alone is not evidence of treatment, especially in `observe` mode. `map_calls`, `upload_calls`, `draw_calls` and `gdk_wall_ns` permit before/after interval comparisons. Counts accumulated before identity or status became ready remain included.

Confirm the display stays 1080 × 1920 and the translucent pill layout remains intact. This removes previously measured redundant work; it does not guarantee 24 FPS. If anything unexpected appears, remove this runtime library from the Python-only preload or select `observe`, then restart only the kiosk service. No driver replacement or mirror reboot is necessary.
