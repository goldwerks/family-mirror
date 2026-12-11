# Bounded WebKit video sample audit v1

This is an observational helper for the direct DMA-BUF A/B/A experiment. It does not change the decoder, pipeline, display, sample ownership, or retained VideoMeta/GTK fixes. It uses opaque public GStreamer functions through `dlsym`; no development headers, private struct layouts, package installation, or Windows build is required.

## Exact interception surface

WebKitGTK 2.54.3's `GStreamerVideoSinkCommon.cpp` new-sample and new-preroll callbacks call `gst_app_sink_pull_sample` and `gst_app_sink_pull_preroll`, respectively. These are the only intercepted APIs. Each wrapper forwards first, returns exactly the original pointer, and preserves both incoming errno at the original call and outgoing errno from it. No sample, buffer, or memory is retained. [Pinned WebKit source](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebCore/platform/graphics/gstreamer/GStreamerVideoSinkCommon.cpp)

Only an opt-in process whose `/proc/self/exe` basename is exactly `WebKitWebProcess` can log. Samples must come from a sink named `webkit-gl-video-appsink-` followed only by digits. NULL results are returned unchanged and do not count. Preroll is identified separately from real samples.

The helper records sample caps (including memory features), the actual memory-block count, public `gst_is_dmabuf_memory` classification when available, known `gst_memory_is_type` matches for DMABuf/GLMemory/SystemMemory, and each block's size/offset/maximum allocation size. The last fields are memory allocation metadata, **not video plane strides or offsets**. Exact allocator names and VideoMeta fields are marked unavailable because the opaque API does not expose those layouts. Caps alone must never be treated as proof of actual DMA-BUF memory. [Public memory APIs](https://gstreamer.freedesktop.org/documentation/gstreamer/gstmemory.html), [DMA-BUF allocator API](https://gstreamer.freedesktop.org/documentation/allocators/gstdmabuf.html)

The receipt key `known_types.DMABuf` checks the allocator type string `dmabuf` (lowercase), distinct from the caps feature `memory:DMABuf`. This spelling comes from GStreamer 1.26.2's `GST_ALLOCATOR_DMABUF`; the authoritative `gst_is_dmabuf_memory` check is unchanged. [Pinned allocator header](https://github.com/GStreamer/gstreamer/blob/1.26.2/subprojects/gst-plugins-base/gst-libs/gst/allocators/gstdmabuf.h)

There are no EGL/GDK/GL wrappers, buffer maps, descriptor reads, pixel copies, decoding calls, GPU waits, or subprocesses. Caps strings are transiently allocated by the public API only on selected samples. The JSON encoder byte-escapes non-ASCII text; normal format and memory-feature identifiers are ASCII.

## Fixed production limits

- First preroll once; first real sample immediately; subsequent real samples no more often than every 15 seconds.
- Up to 14 sample records within 180 seconds, with a hard 32 KiB file ceiling. Capture covers the 120–150 second steady measurement window after several loops.
- Each caps string is limited to 1,024 bytes; at most eight memory blocks are described. Original counts and truncation flags are retained.
- Between sampling instants only the state/deadline checks run; no caps or memory inspection. Once finished, an atomic flag bypasses observation.
- Deadline checks happen on pull calls; no timer thread is created. There are no log writes after the deadline is observed. A quiet process can retain an idle file descriptor until its next pull or normal exit; it performs no ongoing work.
- Writes and receipt sequencing are mutex-protected. Failure to initialize metadata APIs or open a safe log destination disables observation while forwarding normally. A write failure, deadline, file ceiling, or sample ceiling closes the receipt and disables further observation.
- No original pull symbol means the helper cannot forward correctly: it emits a fixed message and aborts instead of inventing a return value. The fixture validates forwarding on the actual runtime before any kiosk use.

## Build and test on the mirror without installing anything

Run in a private experiment directory using the existing compiler and GStreamer runtime libraries:

```sh
sh hardware-tools/video-sample-audit-v1/build.sh /path/to/private/audit-build
python3 hardware-tools/video-sample-audit-v1/verify.py /path/to/private/audit-build
```

`build.sh` writes only the requested build directory. The fake pull library and fixture executables are **test-only and must never enter kiosk LD_PRELOAD**. The fixture constructs genuine GstCaps, GstBuffer, GstMemory, and GstSample objects, while a fake next-symbol provider controls pull return values and errno. Weak-reference callbacks verify that observation neither steals nor leaks references, including concurrent calls. A memfd-backed GstDmaBufAllocator object tests memory-class detection without requiring a decoder, GL context, pixel mapping, or real DMA-BUF import; it is not a hardware DMA-BUF compatibility test.

Tests cover an unpreloaded control, both pull functions, NULL returns, missing caps/buffer, misleading DMA-BUF caps with real system memory, genuine DMA-BUF memory-class detection, bounded long caps and memory lists, concurrent recording limits, a shortened deadline, opt-in, process-name exclusion, and output-directory restrictions. Tests use lower interval/deadline limits to complete quickly. They do not prove rendering speed or visual correctness. No build or fixture execution was performed on Windows.

## Temporary experiment wiring

Create a dedicated existing directory owned by the kiosk user with mode exactly 0700. Set only these observation variables in the temporary experiment scope:

```text
MIRROR_VIDEO_SAMPLE_AUDIT=1
MIRROR_VIDEO_SAMPLE_AUDIT_DIR=/absolute/private/experiment-directory
```

Add the **audit library only** to the WebKit child preload chain while preserving the existing metadata helper. The permanent GTK helper retains its current Python-only loading policy; do not propagate it into WebKit. This audit itself is inert in the Python process because its executable name does not match. Do not replace or edit the retained metadata helper. Use identical audit configuration in A, B, and restored A, and verify the actual WebKit process environment and loaded objects.

Output uses an owner-only 0600 file opened exclusively under the verified directory, with PID and monotonic-start time in the filename. Final directory symlinks, unsafe modes, non-owned directories, and relative paths are rejected. Existing files are never overwritten. No user calendar content or environment values are logged.

The optional `MIRROR_VIDEO_SAMPLE_AUDIT_SAMPLES`, `_SECONDS`, and `_INTERVAL_MS` variables only permit positive integers up to 14, 180, and 15000, respectively; invalid values use defaults. **Leave them unset in the real comparison.** Their shortened values exist for fixtures, not performance-arm tuning.

## Accepting a receipt

For each A/B/A arm, require a non-preroll receipt at elapsed 120–150 seconds with untruncated usable caps and memory details. A header or preroll alone is insufficient. A direct-route treatment must show actual DMA-BUF memory at the WebKit appsink, not just DMA-BUF caps upstream. Require `is_dmabuf` to be available in control A before running B, then positive on B's relevant decoded-memory blocks. A null classifier means incomplete evidence; the weaker string-based memory-type match is diagnostic only and must not be silently promoted to confirmed direct-memory acceptance. Do not infer missing VideoMeta plane fields from allocation offsets.

Keep the observation helper matched in all arms. Metadata collection is sparse but not zero cost, so never compare an instrumented B against uninstrumented A. Restore the temporary preload and audit environment after the experiment; the retained app, decoder, GTK fix, and metadata helper remain unchanged.

## Validation on the original mirror

The header-free build and all runtime fixture checks passed on the original mirror. The first fixture run caught the allocator-name/caps-feature distinction described above; correcting the secondary query to lowercase `dmabuf` preserved the authoritative classifier and existing assertions.

The subsequent matched A/B/A capture observed non-DMA-BUF samples with GLMemory/external-OES caps in both controls, and actual DMA-BUF samples with NV12/DMA_DRM caps in the candidate. The secondary exact `GLMemory` type-name query returned false in the controls; that string query does not classify every GL allocator subtype. Do not treat it as proof of system memory or override the observed caps/authoritative DMA-BUF predicate.

The observer was removed from the live preload chain after the temporary comparison. Performance, restoration and unverified visual limitations are recorded in the [graphics investigation](../../docs/GRAPHICS_INVESTIGATION.md#direct-dma-buf-input-matched-aba-comparison).
