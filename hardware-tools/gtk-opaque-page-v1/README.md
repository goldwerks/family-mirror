# GTK opaque-page background audit

**The bounded audit/treatment comparison completed; normal operation was restored.**
Audit remains the default and never changes a drawing decision. No permanent
bypass is deployed by these files.
This is a narrow candidate for GTK 3.24.49, WebKitGTK 2.54.3 and the measured
native portrait kiosk. It is not a generic GTK transparency workaround or a
production-ready deployment. Runtime ownership remains with the bounded
comparison harness; normal services and system libraries are unchanged.

## What the source establishes

WebKit's GTK3 buffer paint passes its imported page texture to
`gdk_cairo_draw_from_gl`. Its EGL-image path preserves the DMA-BUF format and
binds the image to `GL_TEXTURE_2D`.
[WebKit buffer paint/import](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebKit/UIProcess/gtk/AcceleratedBackingStore.cpp)

GTK's GLES2 texture path cannot query alpha size, so it assumes alpha. In the
direct texture branch, two `cairo_region_is_empty` calls guard uploads/draws of
the existing Cairo background. The page draw follows; its flushed/blend-region
bookkeeping remains outside those guards. A nonempty region reaches
`gdk_gl_texture_from_surface`; the Wayland class has no accelerated
`texture_from_surface` override, so this maps a Cairo image, uploads it, and
draws a textured quad. This is separate from the GL pixel-readback fallback.
[Branch and upload](https://github.com/GNOME/gtk/blob/3.24.49/gdk/gdkgl.c),
[GLES capability and upload](https://github.com/GNOME/gtk/blob/3.24.49/gdk/gdkglcontext.c),
[Wayland implementation](https://github.com/GNOME/gtk/blob/3.24.49/gdk/wayland/gdkglcontext-wayland.c)

This source explains a possible redundant background pass; it does not prove
that the live call takes it, how large its regions are, or its cost. Existing
GPU batch metadata alone does not identify the call that produced each batch.

## Implemented audit

The helper wraps exported `gdk_cairo_draw_from_gl` and delegates unchanged. It
keeps a thread-local, depth-checked call scope. It observes these existing
calls without adding any GL query, wait, draw, upload or readback:

- Successful EGL DMA-BUF import attributes, including format and dimensions;
  EGL context/share-group creation and successful make-current transitions;
  texture binding, image association, deletion and storage redefinition.
- The real results of the two directly called `cairo_region_is_empty` tests,
  their contained rectangle bounds, and each caller address relative to the
  loaded `gdk_cairo_draw_from_gl` symbol.
- Nested `cairo_surface_map_to_image` calls and actual texture-upload
  dimensions; no pixel contents or source addresses need to be logged.
- Entry/exit times, unique draw-call identity, source texture ID,
  requested geometry, clip containment and matched background
  operations. These are CPU call observations, not GPU operation timers.

Coverage must include ordinary EGL/GLES entry points, libepoxy function-pointer
symbols and dynamically obtained entry points. The existing
[GL metadata helper](../webkit-gl-metadata-v1/README.md) demonstrates those call
routes, but its WebProcess-only filter and requested-state tracking are not
already sufficient for a treatment in the GTK UI process.

The implementation uses a capped in-memory log with a periodic writer, finite
deadline and overflow/error counters. Audit preserves all arguments/results/errno. Its
Python UI process filter excludes WebKit child executables; draw scopes must
originate in `libwebkit2gtk`. Version 2 also maintains bounded context/share-group,
image and texture generations. It requires an observed texture generation and
native XR24 import before opacity is eligible, and revokes proof on relevant
storage/content/parameter changes, deletion or unknown mutation targets.
Unsafe texture parameters taint that texture generation even after an image is
reassociated. Unknown parameter targets taint the known share group, or disable
treatment when the group is unknown. Proof requires the observed texture unit
to be zero; it does not assume the currently bound temporary texture is the page.
Both modes run this tracking. No new GL queries or waits are added: GL state is
inferred from observed API calls, not queried driver success. The fresh final-
binary audit must establish valid normal call coverage before treatment.

Forwarding uses `RTLD_NEXT`, with an explicit GDK-provider fallback for Python
GI's local-loaded libraries. Caller bounds come separately from the actual
`libgdk-3.so.0` ELF symbol, initialized once; another preload wrapper must not be
mistaken for GDK. The runner must verify the live mapped GDK matches its pinned
file, not merely hash an unrelated pathname.

Build with `sh build.sh`; it needs existing Cairo development headers, a C
compiler, libdl and pthreads, but no GTK development headers. `sh test-fixture.sh`
checks real Cairo with a fake GDK provider: empty/nonempty results, errno,
unchanged matrix and exact map/query records. `sh test-epoxy.sh` then exercises
actual installed libepoxy against fake EGL/GLES providers only, checking alias
and getProcAddress dispatch, failed make-current and import/lifetime metadata.
`sh test-tracker.sh` checks the CPU-only provenance and geometry predicates,
including reuse, unknown mutations, sticky parameter state and unit eligibility.
None of these fixtures opens a window or uses a real GPU provider. Fixture outcomes and
live coverage must be recorded before treating the audit as verified.

Runtime contract:

| Setting/output | Meaning |
| --- | --- |
| `libmirror-gtk-opaque-page-v1.so` | Process-local audit library; no system install |
| `MIRROR_GTK_OPAQUE_PAGE_MODE=audit` | Default, return-preserving observation |
| `MIRROR_GTK_OPAQUE_PAGE_MODE=skip-background` | Explicit bounded treatment, subject to every gate below |
| `MIRROR_GTK_OPAQUE_PAGE_GDK_SHA256` | Exact reviewed GDK hash; runner must independently verify the live mapped file |
| `MIRROR_GTK_OPAQUE_PAGE_AUDIT_CONFIRMED=1` | Runner receipt of accepted positive audit; not a substitute for runtime provenance |
| `MIRROR_GTK_OPAQUE_PAGE_SECONDS=90` | Deadline, maximum 90 seconds; expiry returns to original behavior |
| `MIRROR_GTK_OPAQUE_PAGE_MAX_RECORDS=16384` | Fixed log capacity, maximum 32768 |
| `MIRROR_GTK_OPAQUE_PAGE_DIR=/tmp` | Output directory |
| `mirror-gtk-opaque-page-v1-PID.jsonl` | Header, events, periodic/final summaries; 50-ms writer drain |

The log records `gdk_enter`/`gdk_exit`, `region_query` real and returned values,
`map_image`, texture uploads/storage, scoped draws, and EGL/context/texture
lifetime events. All are tied to monotonic time, thread and scoped draw identity.
No shader source, pixels, file descriptors or calendar content is logged.

## Treatment and positive gate

Only after an accepted audit, the explicit opt-in mode can return true for
those two region-emptiness checks when the real result is false. This suppresses
the guarded background passes. It must not change the region itself, the final
page draw, blend state, flushed-region bookkeeping, fences or buffer release.
With a proven XRGB source the original blended page draw remains opaque.

Every condition below is required for each affected call:

1. Exact loaded GTK 3.24.49 binary identity is pinned by hash. The real
   exported draw symbol has a valid ELF function extent. The region query's
   direct caller PC lies inside that exact extent; a library-name match alone
   is insufficient. Audit must confirm that the loaded build retains the
   expected two call sites and does not outline them elsewhere.
2. The draw came from the selected WebKit UI path, at TLS depth one. Nested
   draws and calls outside that thread's selected scope use their original result.
3. A successful `EGL_LINUX_DMA_BUF_EXT` import explicitly reported
   `DRM_FORMAT_XRGB8888` and 1080 × 1920. The source texture has a traced
   `GL_TEXTURE_2D` image association in the correct share group. Handle reuse,
   texture deletion, image replacement or storage redefinition cannot inherit
   stale proof. Unknown mappings fail closed.
4. Source type is `GL_TEXTURE`, source origin is (0,0), source size is exactly
   1080 × 1920, and both buffer/window scale are one. The Cairo transform is
   identity, with no translation. Target and group-target device scales are
   one and offsets zero; unexpected redirected surfaces are rejected.
5. The Cairo clip is representable as rectangles, has no error, and lies inside
   the destination page. Every rectangle of each queried background region
   must also lie inside the page. A larger clip must never skip uncovered
   background pixels. Empty, failed or unbounded queries are left unchanged.
6. The loaded direct branch was proven by the audit, with real nonempty region
   queries and associated map/upload activity for the same native page. An
   environment switch alone is not proof of this prerequisite.

The original audit observed 336 complete scopes: two direct region queries,
one native image map/upload and two draws per scope. The first region was
nonempty and covered 1080 × 1920; the second was empty. Two XR24 page imports
were independently linked to the alternating source textures. Cadence was
9.757 GTK updates/s. This confirms that the pass exists; it does not measure its
GPU cost or establish a bypass benefit. The mean upload call was 5.51 ms and
whole GDK call 22.52 ms of CPU wall time, not isolated GPU execution.

The matched comparison must use the same final helper binary in audit and
treatment. A fresh audit must prove the new runtime gates before treatment;
the earlier event-stream audit alone is insufficient. A treatment receipt
requires actual false-to-true region returns at the two exact reviewed call
sites, with positive texture provenance and no coverage/logging failures.

## Bounded comparison result

The matched comparison used the same final helper binary and native
1080 × 1920 UI in both arms, with the existing 540 × 960 baked Ocean video.
The Cairo forwarding fixture, actual-libepoxy dispatch fixture and all
20 CPU-only tracker fixture groups passed. The tested library SHA256 was
`2b8e06a57491e07b4354e025a87e1a75ec96653c76170999441505c70441fb55`.
An independent review accepted the fresh final-binary audit before treatment.

| Arm | GTK updates / measured seconds | GTK updates/s | Complete scopes across capture | Region checks / maps / uploads / draws per scope |
| --- | --- | --- | --- | --- |
| Audit, original drawing behavior | 147 / 15.053961803 | 9.764871329 | 335 | 2 / 1 / 1 / 2 |
| Guarded background bypass | 189 / 15.066244980 | 12.544598887 | 430 | 2 / 0 / 0 / 1 |

GTK update cadence increased by about 28.5% in this single bounded pair.
Every complete treatment scope retained the page draw and eliminated the
background image map, texture upload and background draw. The scope totals
cover the whole capture; cadence uses the separate measured interval.
Independent verification passed for all 147 steady audit scopes and all 189
steady treatment scopes: current XR24 texture provenance and the final page
draw were preserved, with contiguous records and no measured loss. The update
interval fell from 102.408 to 79.716 ms. GDK call wall time fell from 22.716 to
0.452 ms; that is CPU-side elapsed time, not isolated GPU execution time.
These are GTK update counts, not physical presentation FPS or
per-operation GPU timings. The result supports this specific redundant-pass
candidate, not a general transparency bypass. Normal operation was restored;
no permanent treatment activation is implied.

## Why not replace the private GTK function directly?

GTK's build uses hidden symbol visibility and `-Bsymbolic`. The upload and
capability helpers are private, so ordinary `LD_PRELOAD` wrappers cannot be
assumed to intercept internal calls. The cross-library Cairo query is a
smaller interception point that still needs live coverage verification.
[GTK build configuration](https://github.com/GNOME/gtk/blob/3.24.49/meson.build)

A private GDK build is feasible if that coverage fails: use the exact matching
source/configuration and change only the alpha classification for a separately
verified page, inside the existing direct-texture branch. It still needs an
explicit texture/format provenance channel; the public draw API does not carry
the DMA-BUF format. Reimplementing the function against copied private structs,
pretending GLES2 supports unavailable texture queries, or altering global
alpha detection would widen the risk unnecessarily. No private build has been
started, and no system GDK replacement is proposed.

## Required verification before any retained change

- Negative fixtures for ARGB/unknown import, reused/deleted/redefined texture,
  wrong share group, outside clip, nonidentity transform/scale/offset,
  nested/other-thread calls, wrong caller/build and exhausted tracking tables.
- Original result/errno and unmodified region contents in audit and every
  rejection case; runtime cap expiry restores pass-through behavior.
- A real-libepoxy fixture and an audit capture prove the intended live call
  route. Match each background query to its upload/draw evidence.
- Matched native control/treatment with the same video/UI/instrumentation,
  bounded recovery and automatic restoration. Compare actual removed work,
  GTK cadence and completion bounds; do not infer physical FPS from rVFC.
- Check normal content, popup/overlay, resize, error/fallback and sleep/wake
  behavior. Any visual corruption or unverifiable gate rejects the treatment.

The goal is to remove a proven redundant background pass. It does not remove
GTK's final page draw, Cage's rotation/composition, or the remaining WebKit page
work, and therefore cannot promise smooth 24-fps physical presentation.
