# Opaque Ocean diagnostic, v1

This is an app-specific experiment for the mirror's known opaque NV12-derived Ocean clip. It is **not suitable for arbitrary RGBA video**, which can contain meaningful transparency. No performance benefit is assumed.

The helper interposes `gst_video_frame_map`, calls the real function first, and changes nothing by default. Setting `MIRROR_OPAQUE_OCEAN=1` enables a substitution only when every condition matches:

- The direct caller belongs to `libwebkit2gtk-4.1.so` or `libwebkit2gtk-4.0.so`.
- The real map succeeded and the requested flags are exactly `GST_MAP_READ | GST_MAP_GL`.
- Both input and mapped info report RGBA, one plane, 1080 x 1920, and 24 fps (or an unspecified zero numerator).
- The mapped info uses GStreamer's canonical RGBA format descriptor.
- The actual buffer has exactly one memory object, identified by GStreamer as GL memory with the external-OES target.

Only the returned frame's `finfo` pointer changes. Its private process-lifetime descriptor is an exact canonical RGBA descriptor copy with only `GST_VIDEO_FORMAT_FLAG_ALPHA` cleared. Format enum, component layout, caps, strides, offsets, texture, mapped memory, metadata, and ownership stay intact. GStreamer's global descriptor remains untouched. The clone is initialized with `pthread_once` and never rewritten. The real function's return value and errno are preserved. No GL queries, GL state changes, renegotiation, or buffer conversion are performed.

The post-map location matters: GStreamer's map implementation replaces `frame->info.finfo` from VideoMeta, so a caps-parser-only hook would not reliably reach WebKit's alpha check. WebKit reads that mapped descriptor immediately when building its video layer. The narrow scope leaves CPU image/canvas mapping and unrelated GStreamer element calls alone.

Logs are limited to a startup line, the first three matches, and a normal-exit summary in `/tmp/mirror-opaque-ocean-v1-PID.log`. Match counters distinguish audit from changes. The target compositor draw still needs live verification: audit match counts alone do not prove GL blending or improved frame cadence.

`build-and-test.sh` builds the shared library and runs 20 isolated synthetic cases using real GStreamer VideoMeta and real frame map/unmap. Only the caller-origin and GL-memory classifier are mocked, so these tests do not establish live GL-memory classification. Tests cover matching, audit default, non-WebKit/CPU/writable/non-RGBA/nonmatching size or rate/2D/rectangle/multiple-memory exclusions, failure passthrough, errno, preservation of fields, global descriptor, map ownership, unmap cleanup, concurrent initialization, and bounded logging.

The script also loads the production library into a disposable CPU-only `test-loader` process in audit and enabled modes. This checks the actual dynamic linker lookup and non-WebKit passthrough; it cannot match the replacement scope and does not connect to the browser or GPU.

No installation or browser activation is performed by the build script. Root will decide whether to load this into a temporary, selected browser process and compare fence completion and native update cadence at unchanged resolution. Remove the process-specific preload and restart that test process to roll back.

## Live comparison result, December 10, 2026

Temporary audit and enabled captures both matched the actual WebKit external-OES RGBA 1080 × 1920, 24 fps video path. Independent analysis found 7.3735 → 7.5501 GTK frame-clock updates/second and 100.646 → 97.550 ms from rendering-fence registration to kernel-recorded signal. The single-pair 2.4% difference is too small to justify retaining this custom workaround. These are not physical display FPS measurements.

The temporary activation was removed; this helper is not loaded by the normal kiosk. Its source and tests remain staged for reproducibility. It identifies a video profile, not the Ocean asset identity or actual pixel opacity, so it must not be enabled generally for arbitrary video.

On this mirror, reuse its existing privately extracted, matching GStreamer 1.26.2 headers without installing packages:

```sh
GST_HEADERS_ROOT=/home/mirror/family-mirror-browser-test/meta-probe-v1/headers/usr sh build-and-test.sh
```

## Initial live comparison

Live applicability was confirmed: actual WebKit maps of the external-OES, RGBA, 1080 x 1920, 24 fps Ocean video matched in both audit and enabled modes. The initial native update cadence changed only from 7.3735 to 7.5501 ticks/second, too small an improvement to retain this workaround. These are measured update ticks, **not physical display FPS**.

The temporary activation was removed. There is no permanent activation. The known-opaque-asset scope warning above still applies; this profile does not uniquely identify Ocean or establish that arbitrary matching RGBA video is opaque.
