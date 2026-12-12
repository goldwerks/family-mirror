# Original-board graphics investigation

Status: December 11, 2026. This is a categorized record for the BOE lululemon Mirror conversion, including useful fixes, unsuccessful comparisons, and ideas that have only been researched. It is not a boot or flashing guide.

**Native edge wrapping is now corrected on the tested board.** The UI overlay now reserves a 64-byte backing prefix to match the driver's existing DMA-address adjustment. The owner confirmed aligned edges with the complete dashboard visible; the permanent restart reported 24.004 advancing video presentations/s with zero skipped generations. The accepted mask is inset 12px, with 80px corners and a 4px inward fade. See the [display-wrap fix guide](DISPLAY_WRAP_FIX.md) for the source-backed explanation, inconclusive tests and update procedure. Historical measurements below retain their original scope.

**The corrected native Ocean and Cyberpunk Retro/live-UI integration is installed and retained after service-restart verification.** Two actual display-buffer captures six seconds apart preserved all sections, clock rollover had zero mismatches, post-start video progress was **23.975 advancing presentations/s**, and the owner confirmed the complete UI looks right. That activation selected native rendering only for Ocean; Cinematic was restored as the selected style and uses the normal renderer. Later loop/style checks and the separately retained Cyberpunk activation are recorded below. The existing 540 × 960 video and native 1080 × 1920 geometry were unchanged; no board reboot was tested.

The first native activation was withdrawn because only the clock remained in actual UI SHM and overlay pixels despite a complete WebKit API snapshot. Its historical **23.9863/s** is still video-only evidence. The exact-build private WebKit correction then retained the full UI and restored a temporary chore region exactly after deletion, without reload. Its 180-second bounded trial completed; 120-second aggregate progress was **23.9848/s**, but raw-ring rows were not captured. These new checks do not retroactively qualify the earlier missing-UI measurements.

The normal renderer uses the established WebKitGTK configuration, private browser Mesa, two scoped GStreamer compatibility fixes, permanent guarded GTK optimization and visible GLMemory video route. The earlier WebKit appsink DMA-BUF flag trial remains withdrawn after losing the Ocean picture. The newer native GStreamer/Wayland plus ARGB overlay route was separately withdrawn for missing UI, then corrected and retained after actual-pixel and restart verification. Base Style 1 remains a static option. Historical measurements and stage-specific conclusions are retained below.

## Contents

- [Hardware and platform](#hardware-and-platform)
- [Measurement definitions](#read-the-measurements-correctly)
- [Browser paths and Chromium versions](#browser-and-presentation-paths)
- [Decoder and video integration](#decoder-and-video-integration)
- [Driver and composition experiments](#driver-buffers-and-composition-experiments)
- [Profiling results](#profiling-what-the-long-wait-actually-means)
- [Retained UI and data work](#ui-and-data-work-that-remains-useful)
- [Audio, camera and backlight](#existing-audio-camera-and-backlight)
- [Researched alternatives](#researched-alternatives-not-completed-fixes)
- [Exact hardware manuals and community projects](#exact-hardware-manuals-and-community-projects)
- [Direct decoded video with cached transparent UI](#direct-decoded-nv12-with-cached-transparent-ui-2026-12-10)
- [Live native video and hardware UI integration](#live-native-video-and-hardware-ui-integration-2026-12-10)
- [Recent loop and style checks](#recent-loop-and-style-checks)
- [Native overlay wrapping correction](#native-overlay-wrapping-correction-2026-12-11)
- [Reproduction and next steps](#reproduce-the-reasoning-without-repeating-the-dead-ends)

## Hardware and platform

| Component | Tested configuration |
| --- | --- |
| Mirror | Original lululemon Mirror Model 1.1, BOE display; original processor board retained |
| SoC | NXP i.MX8M Mini, ARM64 |
| 3D GPU | Vivante GC600 revision 4653 as reported by etnaviv; GLES 2.0 |
| Other accelerators | Separate 2D GPU and Hantro hardware video decoder |
| Display | Native 1920 × 1080 scanout, rotated 90°, scale 1; dashboard 1080 × 1920 |
| Ocean source | Original 1080 × 1920, 24-fps H.264 clip |
| Linux | Debian 13; kernel 6.18.60 with board-specific changes |
| Browser baseline | WebKitGTK 2.54.3, GTK 3.24.49, GStreamer 1.26.2 |
| Graphics baseline | Browser/UI use private Mesa 26.1.6; Cage 0.2.0/wlroots 0.18.2 retain system Mesa 25.0.7 |

GC600 is the kernel-reported identity of the Mini's marketed NanoUltra 3D core, not evidence that the board was misidentified. Different i.MX8 models have different GPUs and display controllers. In particular, an i.MX8M Quad/DCSS video-overlay example does not establish the same path on a Mini. [Upstream Mini GPU identification](https://lkml.iu.edu/hypermail/linux/kernel/2004.3/08070.html)

The Mini's upstream `mxsfb` scanout path accepts linear RGB buffers and exposes no plane-rotation property. NV12 video therefore needs color conversion, and the portrait installation needs rotation somewhere in the pipeline. A DMA-BUF connection alone does not eliminate those operations. [Linux 6.18 display implementation](https://github.com/torvalds/linux/blob/v6.18/drivers/gpu/drm/mxsfb/mxsfb_kms.c#L578-L650)

Earlier smaller-video and scaling comparisons are historical diagnostics. The driver, compositor and rail comparisons below preserve the original video and native display resolution. A later, explicitly requested Ocean comparison separately tests a 540 × 960 background video while retaining the native 1080 × 1920 dashboard. A 1088-pixel buffer storage width in traces is alignment padding, not a changed visible resolution.

## Read the measurements correctly

| Measurement | What it establishes | What it does not establish |
| --- | --- | --- |
| `requestAnimationFrame` | JavaScript callback cadence | Frames actually reaching the panel |
| `requestVideoFrameCallback` | In this WebKit/GStreamer backend, progress of video samples handed toward composition | Final GTK/Cage presentation, visible playback or smoothness |
| GStreamer sink/FPS counters | Pipeline throughput and reported drops | Physical display presentation |
| GTK frame-clock updates | Updates observed at the GTK window | Exact physical FPS |
| Wayland presentation feedback | Compositor-reported presentation cadence | Every visual-quality property or the duration of an individual GPU operation |
| Kernel fence timestamps | When submitted graphics work was recorded complete | Pure shader execution time; dependencies and scheduling may contribute |
| GPU idle-status samples | Global hardware-block activity at sample times | Continuous utilization or attribution to one browser job |

This distinction corrected two misleading early impressions:

- UI callback counts around 43–60 per second did not mean the physical dashboard was smooth. Later GTK measurements were around 8–9 updates/second.
- A frozen Ocean image still produced about 22.5 video callbacks/second. Physical observation and unchanged scanout captures exposed the freeze.

The display is configured for 60 Hz. No active WebKit refresh-throttle override was found. The evidence does **not** establish a universal 12-fps browser cap.

In WebKitGTK 2.54.3, `presentedFrames` comes from a sample count incremented **before** `setDisplayBuffer` requests composition. It has no GTK/Cage scanout acknowledgment. Both reported presentation timestamps are currently assigned from `MonotonicTime::now()`, with a source FIXME about precision. Thus roughly 24 samples/second can coexist with only 8–10 GTK updates/second; it does not establish 24 visible frames/second. [Sample counting](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebCore/platform/graphics/gstreamer/MediaPlayerPrivateGStreamer.cpp#L3557-L3575), [rVFC metadata](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebCore/platform/graphics/gstreamer/MediaPlayerPrivateGStreamer.cpp#L4383-L4417)

This backend's `getVideoPlaybackQuality()` maps `totalVideoFrames` to appsink's **rendered** count and reports dropped frames separately. It is not a rendered-plus-dropped total from which to derive another displayed-frame count. GStreamer resets these statistics on new segments/seeks, including loops; WebKit's nonzero-value cache can briefly hide the zero. Measurements split at resets instead of interpreting a negative delta as playback failure. [WebKit quality mapping](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebCore/platform/graphics/gstreamer/MediaPlayerPrivateGStreamer.cpp#L4165-L4206), [GL-sink delegation to appsink](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebCore/platform/graphics/gstreamer/GLVideoSinkGStreamer.cpp#L237-L245), [GStreamer reset](https://github.com/GStreamer/gstreamer/blob/1.26.2/subprojects/gstreamer/libs/gst/base/gstbasesink.c#L2870-L2884)

## Browser and presentation paths

| Attempt | Observation | Disposition |
| --- | --- | --- |
| GTK3/WebKitGTK with `GDK_GL=gles` and acceleration policy Always | Native diagnostics identify Mesa/GC600, GLES2, DMA-BUF page buffers and GPU rendering. Hardware acceleration is active, but full-page animation remains slow. | **Retained baseline.** Forcing GLES2 again is not a new fix for this already-GLES2 path. |
| Cog/WPE comparison | Full dashboard roughly 9 compositor-reported presentations/second. Separate bare-video comparisons reached roughly 19 fullscreen and 24 for a smaller video. | **Tested, not retained.** Demonstrates scene/path dependence; does not establish smooth original-resolution playback. |
| Cog scale-override plugin | Built separately to explore scaling behavior. | **Prepared, not activated.** Do not count it as a performance result. |
| Chromium 156, Wayland + ANGLE GLES | GPU startup requested GLES3 and logged `EGL_BAD_ATTRIBUTE` with ES-version fallback disabled. DevTools reported software compositing/rasterization/video decoding and disabled GL; sandbox remained enabled. | **Tested, rejected as configured.** This is a specific Chromium startup incompatibility, not proof that Linux cannot use the GPU. |
| Chromium 150.0.7871.181 | ANGLE used Mesa/GC600 GLES2 with hardware compositing. Initial runs used software video decoding; explicitly enabling `AcceleratedVideoDecoder` later selected the real stateless Hantro decoder. Both configurations remained visibly choppy. | **Graphics and hardware-decoder compatibility established; smooth playback unresolved.** Double buffering did not establish an improvement. No permanent browser switch. |
| Current WPEPlatform instead of the older Cog/FDO path | Upstream WPE provides Wayland and direct DRM/KMS backends without GTK. | **Source-only option.** Not tested here; portrait conversion remains necessary. Its new API does not yet reproduce the legacy hardware-video-plane extension. |

WebGL strings exposed to a webpage can be privacy-masked. A page reporting an unrelated vendor such as Apple is not hardware identification. Use native browser diagnostics, loaded libraries and render-device access together.

### Chromium version boundary

Chromium 150 retains `FallbackToSWIfGLES3NotSupported`. Disabling that feature permits the startup EGL context to fall back to GLES2. Chromium 151 removed the Linux opt-out; the old `UseGles2ForOopR` and `--disable-es3-gl-context` options are absent in the examined newer versions. [150 feature](https://chromium.googlesource.com/chromium/src/+/refs/tags/150.0.7871.181/ui/gl/gl_features.cc#275), [startup context](https://chromium.googlesource.com/chromium/src/+/refs/tags/150.0.7871.181/gpu/config/gpu_info_collector.cc#92), [151 removal](https://chromium.googlesource.com/chromium/src/+/de84df1762ae0298c2de90c18432655ae33b18ff)

The narrowly scoped 150 arguments successfully enabled hardware graphics in the isolated test. They are **not a successful smooth-video configuration**:

```text
--ozone-platform=wayland
--use-gl=angle
--use-angle=gles
--disable-features=FallbackToSWIfGLES3NotSupported
```

Stock Ozone/Wayland's allowed implementations do not include native `--use-gl=egl`. These arguments select ANGLE's GLES backend and permit fallback; success in graphics initialization does not establish hardware video decoding or smooth presentation. Use a separate profile and extracted package directory for an older-browser comparison, retain the sandbox, and keep the existing kiosk available for recovery. An old browser is a diagnostic candidate, not an automatic long-term deployment choice. [150 allowed backends](https://chromium.googlesource.com/chromium/src/+/refs/tags/150.0.7871.181/ui/ozone/platform/wayland/gpu/wayland_surface_factory.cc#223)

Official Debian ARM64 150 packages were verified and extracted privately. The initial service attempt failed with `208/STDIN` before the browser launched; explicitly stopping the original kiosk before starting the comparison resolved that startup-order problem without adding sandbox-disabling arguments.

Both controlled runs kept the 1080 × 1920 viewport, device-pixel ratio 1 and original video. Native diagnostics identified `ANGLE (Mesa, Vivante GC600 rev 4653, OpenGL ES 2.0 Mesa 26.1.6)` and enabled GPU composition/rasterization. Media diagnostics identified `FFmpegVideoDecoder` with `kIsPlatformVideoDecoder=false`.

The actual GPU-process sandbox status was also a limitation: DevTools reported `sandboxed=false` in both runs, despite no `--no-sandbox`, `--disable-gpu-sandbox` or `--in-process-gpu` argument being passed. Its cause was not resolved. This bounded experiment must not be described as verified sandboxed or production-ready, and the old browser was not retained as the kiosk.

| Chromium 150 comparison | Window | Video-quality total / dropped counters | Non-dropped counter rate |
| --- | ---: | ---: | ---: |
| With `--double-buffer-compositing` | 20.0907 s | 470 / 361 | 5.4254/s |
| Control, without that switch | 20.0735 s | 477 / 364 | 5.6293/s |

These are browser video-quality counters, **not scanout FPS**. The single pair shows no benefit from double buffering here, and the owner reported that the physical picture was still choppy. The successful GLES2 startup therefore answers the compatibility question while leaving the video-performance problem unresolved. The original WebKit kiosk and prior Ocean appearance were restored; the temporary service override and recovery timer were removed and saved settings were unchanged.

Separately, trailing 20-second windows of Wayland feedback contained 198 distinct presentations each: about 9.850/s with double buffering and 9.858/s in the control, with 100-ms median intervals. These windows were not exactly time-aligned to the video-quality-counter windows above. They measure compositor presentations, not unique video frames; both measurements support the same limited conclusion that this comparison established no useful improvement.

**Hardware-decoder follow-up:** Debian's ARM64 150 build includes V4L2 support, but its `AcceleratedVideoDecoder` feature is disabled by default in this build. Adding `--enable-features=AcceleratedVideoDecoder` selected `V4L2VideoDecoder`, reported a platform decoder, and negotiated the real Hantro stateless `S264` → NV12 path at 1080 × 1920. Thus the first software-decoded result was not evidence of a missing or incompatible backend. [Debian build rules](https://sources.debian.org/src/chromium/150.0.7871.181-1~deb13u1/debian/rules/#L91), [Chromium feature gate](https://chromium.googlesource.com/chromium/src/+/refs/tags/150.0.7871.181/media/base/media_switches.cc#744)

| Chromium 150, hardware decoder enabled | Window | Video-quality total / dropped counters | Non-dropped counter rate |
| --- | ---: | ---: | ---: |
| Control, without double buffering | 20.0502 s | 221 / 147 | 3.6907/s |
| With `--double-buffer-compositing` | 20.0446 s | 225 / 153 | 3.5920/s |

These remain video-quality counters, **not physical FPS**, and the separate software-decoder pair is not a controlled decoder-speed comparison. During these windows the media clock advanced only 9.26 and 9.42 seconds, with decoder-underflow reports. The owner described it as somewhat smoother but still very choppy; no useful double-buffer improvement was established. An earlier readiness-gate abort was corrected before this completed pair. The GPU-sandbox limitation above remained present. Hardware-decoder compatibility is established; smooth sustained presentation is not.

## Decoder and video integration

| Attempt | Observation | Disposition |
| --- | --- | --- |
| Original GL video-sink path | Video callbacks advanced while the physical image remained frozen. | **Failure confirmed.** Callback-only testing was insufficient. |
| Disable WebKit's GL video sink | Restored visible movement through a software sink while page compositing still used the GPU; motion remained choppy. | **Superseded workaround.** Current baseline restores the GL sink. |
| Mesa 26.1.6 native GStreamer path | Hardware-decoded NV12 retained an external-OES texture through the sink; pipeline reported 24 fps without drops at original resolution. | **Useful pipeline result.** Physical presentation was not independently established by that counter. |
| Scoped VideoMeta allocation helper | Declares VideoMeta for the actual `v4l2slh264dec` allocation query; normal negotiation then reaches WebKit's GL sink. | **Retained compatibility fix.** Does not force caps, texture targets or decoder choice. |
| H.264 flush/loop backport | Preserves `GST_FLOW_FLUSHING` instead of converting an ordinary loop/seek flush into fatal decode failure. Controlled playback passed the first loop and continued without a media error. | **Retained compatibility fix.** Not a general frame-rate fix. |
| Force a particular GL texture/caps route | Successful baseline ultimately negotiated RGBA GLMemory/external-OES normally once allocation metadata was fixed. | **No forced-caps workaround retained.** An attempted uploader path is not proof of final negotiated caps. |

The observed successful chain is:

```text
H.264 → Hantro v4l2slh264dec → NV12 DMA-BUF
      → GL upload/import → RGBA GLMemory, external-OES → WebKit composition
```

Hardware decoding is therefore established in this WebKit baseline. It does not mean the entire path is zero-copy or that all conversion/composition costs disappear.

Before the direct-buffer comparison below, the video-sink selection used `WEBKIT_GST_DMABUF_SINK_DISABLED=1` while leaving `WEBKIT_GST_DISABLE_GL_SINK` unset. In the exact WebKit 2.54.3 source, the former suppresses DMA-BUF caps advertised by the appsink inside the existing WebKit GL video sink; it does **not** select an entirely separate sink or mean that decoder/page buffers stop using DMA-BUF. That earlier route still imported decoder DMA-BUF into GL. This corrects the earlier "separate sink" shorthand. The distinct direct DMA-BUF negotiation/import path was subsequently measured, temporarily promoted with flag `0`, then withdrawn after missing visible video; current startup uses flag `1`. See [promotion and withdrawal](#retained-direct-buffer-startup). [Exact WebKit sink construction](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebCore/platform/graphics/gstreamer/GLVideoSinkGStreamer.cpp#L94-L152).

The [video compatibility source bundle](../hardware-tools/linux/video-compat/README.md) records the narrow scopes, tests and pinned inputs. The loop correction is an H.264-only backport of an [upstream GStreamer fix](https://github.com/GStreamer/gstreamer/commit/ac07f625c320a5b3ab38b0bdd098ed69104247dc). Plugin selection was verified with a fresh private registry; otherwise the system duplicate could win discovery. The normal separate plugin scanner is retained.

## Driver, buffers and composition experiments

All rates in this table are **GTK updates/second**, not physical FPS.

| Attempt | Result | Disposition |
| --- | --- | --- |
| System Mesa 25.0.7 | Hardware GLES2 works, but this version predates etnaviv's native multi-planar YUV support. | **Baseline reference.** System packages remain installed. |
| Private Mesa 26.1.6 | Provides the newer NV12 import path. Actual GTK and playback-owning WebKit processes were verified to load it. | **Retained with video fixes.** Did not solve full-page smoothness. |
| Mesa 25.1.7 for legacy Cog/FDO compatibility | Cog GPU initialization worked with the older compatible driver, but playback used software decoding, preventing an equivalent hardware-video comparison. | **Compatibility tested, not retained.** No smooth-playback result claimed; version, backend and decoder must be considered together. |
| Remove duplicate CSS Ocean poster once video starts | Before/change/restore: 7.40 → 7.90 → 7.32. Loading, missing-media fallback and recovery checks passed. | **Retained small optimization.** Video keeps its own poster; CSS poster returns on media empty/error. No per-frame polling added. |
| Treat known opaque Ocean GL video as opaque metadata | Actual WebKit maps matched; 7.3735 → 7.5501 in one pair. | **Reverted.** Small difference did not justify a custom metadata hook; matching video dimensions do not establish arbitrary video opacity. |
| Force linear page buffers (`XR24:0`) | GBM logs proved allocation changed from supertiled to linear; rate fell to 6.8564. | **Reverted.** A supported modifier is not necessarily the faster one. |
| Larger WebKit backing-store tiles (`1080x1920`) | 7.8881 → 7.9027, about 0.18%. Mean draw-packet count dropped 41.4%, but submission-to-completion stayed about 93.6 ms. | **Reverted.** The setting changed rendering work without a useful cadence gain. |
| WebKit 2.54.3 Skia compositor versus older TextureMapper | With the same native scene and instrumentation, selecting TextureMapper reduced updates from 7.887 to 5.897/s (25.23% lower); mean page submission-to-signal time increased from 93.55 to 136.30 ms. | **Reverted.** Default Skia restored; no compositor-setting change retained. |
| Localize Ocean's sparse decorative SVG rails to tightly cropped panel strips | Control/change/restored-control: 7.8905 → 8.6252 → 7.9626 updates/s. The installed implementation subsequently measured 8.5654/s and an 82.31-ms page wait versus 92.92 ms in the restored control. | **Retained small optimization.** Native video and visible rail design preserved; geometry, paint, style and motion checks passed. The remaining page-completion tail was reduced, not eliminated. |
| `GDK_GL=always,gles` | Source shows WebKit already creates the relevant paint context. | **Source-only rejection.** Eager context creation is not a steady-state fix here. |
| CSS opacity/transform audit | Video and relevant ancestors have opacity 1, no active filters/masks/perspective; affine transforms alone do not prove an extra opacity surface. | **No demonstrated fix.** Avoid attributing every pass to `translateZ(0)` or isolation without tracing it. |
| Force linear rendering or disable tile-status handling generally | Historical GC600 workarounds address specific correctness issues; the earlier kernel tile-status limitation has an upstream fix already present in this kernel generation. | **Not applied as speculative fixes.** No evidence supports bypassing synchronization or correctness workarounds. |

Mesa preparation records are available for [26.1.6](../hardware-tools/linux/mesa-26.1.6/README.md) and [25.1.7](../hardware-tools/linux/mesa-25.1.7/README.md). Libraries were selected per process rather than replacing system packages. The [Mesa 25.1 release notes](https://docs.mesa3d.org/relnotes/25.1.0.html) and [NV12 import change](https://github.com/chaotic-cx/mesa-mirror/commit/042138093f6e48134f073199b3d800161f258baf) explain why upgrading was relevant. The [Cog compatibility report](https://github.com/Igalia/cog/issues/774) concerns a different legacy-backend problem.

WebKit 2.54.3 defaults to Skia page composition. Its `WEBKIT_USE_SKIA_FOR_COMPOSITION=0` override selects TextureMapper; an explicit `1` control leaves the default enabled rather than forcing a disabled application preference on. The comparison kept the original 1080 × 1920 video, viewport and device-pixel ratio 1. WebKit API screenshots showed the layout remained intact, but those snapshots do not prove physical video presentation or smoothness. The older path was slower by both measured proxies, so it was not retained. A GPU renderer string alone cannot distinguish these two compositors. [Default preference](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WTF/Scripts/Preferences/UnifiedWebPreferences.yaml), [exact override](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebKit/WebProcess/WebPage/CoordinatedGraphics/DrawingAreaCoordinatedGraphicsGLib.cpp), [compositor selection and diagnostics](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebKit/WebProcess/WebPage/CoordinatedGraphics/ThreadedCompositor.cpp)

**Source checks, not measured optimizations:** although the ARM Skia default is four MSAA samples, both the exported page framebuffer and normal recorded tile surfaces explicitly request zero samples. Other canvas/image surfaces can use MSAA; no blanket full-page 4× cost has been established. Recorded tile commands are consumed only for queued updates, and unchanged image snapshots are cached; this does not eliminate the cost of blending those images into each changing frame. WebKit also already disables Skia's negative-LOD texture bias because it can be slow on Vivante/etnaviv. These findings provide no justification for an MSAA flag change or an unchanged-tile replay fix without further runtime evidence. [MSAA defaults and texture-bias correction](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebCore/platform/graphics/skia/PlatformDisplaySkia.cpp), [page surface](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebKit/WebProcess/WebPage/CoordinatedGraphics/AcceleratedSurface.cpp), [tile sample count](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebCore/platform/graphics/texmap/coordinated/CoordinatedTileBuffer.cpp), [queued tile updates](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebCore/platform/graphics/skia/SkiaBackingStore.cpp), [cached snapshots](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/ThirdParty/skia/src/image/SkSurface.cpp)

### Ocean tint and smaller background video

Three bounded comparisons used the same instrumented WebKit/Skia path and native **1080 × 1920 UI at DPR 1**. The control was re-encoded with the same RGB roundtrip and H.264 settings as the treatments, while retaining the live CSS tint. The full-size treatment bakes that exact WebKit-rendered tint into the video and removes its live overlay. The third additionally changes only the background video to 540 × 960. Actual `v4l2slh264dec` allocation was confirmed after each source switch, rather than inferred from the installed decoder or file format.

| Video treatment | Video dimensions | GTK updates/s | Status |
| --- | --- | ---: | --- |
| Matched re-encoded control, live CSS tint | 1080 × 1920 | 8.217358 | Measured reference |
| Tint baked offline, live tint removed | 1080 × 1920 | 8.893347 | Measured improvement; full-size candidate preserved |
| Baked tint, smaller video, 25% softened blend | 540 × 960 | 9.760753 | Retained after native production validation |
| Same smaller clip with fixed header/calendar background fills also baked | 540 × 960 | — | Integration attempt timed out before a valid comparison; cleanup passed. Inconclusive and not retained. |

The full-size tint bake was 8.23% higher than the matched control; the smaller softened variant was 18.78% higher. These are **GTK update rates, not physical FPS**, from one bounded comparison per treatment. The control's original postprocessing rejected a loop-reset video-quality counter; the captured GTK samples remained valid and were analyzed separately. All three comparisons preserved production assets and restored the prior appearance. The smaller softened video is retained as a separate media asset; the original remains unchanged. A subsequent uninstrumented production check sampled nine states over 40.28 seconds, observed two continuing video loops with no reported media error, and measured 9.881 GTK updates/s. Video remained 540 × 960 while the canvas and viewport stayed 1080 × 1920. The baked-frame marker disabled only the live scene tint; header/calendar fills remained live. The Hantro allocation was confirmed again, all four services were active, temporary overrides/media/guard were absent, and rollback timers were stopped after validation.

"25% blur" means **75% sharp + 25% Gaussian-softened pixels**, after Lanczos downsampling, with sigma 3 at 540 × 960 and three approximation steps. It is entirely offline, with no browser blur filter. The smaller-video result combines resolution, softening and encoding differences; it does not isolate a GPU gain from blur alone. Both native encodes use high-quality CRF 18 and are larger than the original, so this is not a compression-saving claim. The [reproducibility guide](../hardware-tools/ocean-video-preparation/README.md) records exact scripts, color handling, hashes, codec options and decoded-frame checks. The final fixed-panel-fill candidate left borders, text and shadows in the UI, but its integration timeout produced no valid performance result. It was cleaned up and not retained; no faster/slower conclusion is justified.

A newly added rule that made the video `visibility:hidden` before its first frame coincided with an unresponsive WebKit evaluation API during deployment. Removing that rule and restarting restored responsiveness; the successful production loop check followed. The earlier visibility behavior is retained. This is a scoped startup observation, not a proven driver root cause. The original poster remains configured and error/empty events reset tint markers; a retained-frame decode-error fallback was not visually established.

## Profiling: what the long wait actually means

The investigation progressed from callbacks to GTK drawing, then kernel fence completion and exact GPU submissions. Temporary helpers preserve submission arguments/results, do not modify command buffers, and do not add GPU waits. They are not part of normal kiosk startup.

The detailed long-wait captures in this section predate the later smaller/baked video, simplified translucent surfaces and permanent GTK fix. Their approximately 100-ms waits and 55–57-ms tails must not be reused as today's isolated rendering cost. The latest 74.73-ms GTK update interval is a cadence measurement; its approximately 0.425-ms GDK call leaves the rest unattributed between current graphics work, dependencies and pacing.

| Check | Established result | Limit |
| --- | --- | --- |
| GTK GL drawing and Cairo fallback interception | About 23.2 ms inside the observed full-size GL drawing call; about 0.32 ms at frame end. Zero scoped Cairo fallback-image allocations. | Rejects that specific readback fallback, not every Cairo upload or copy elsewhere. |
| GTK fence registration → kernel signal → dispatch | One capture averaged 100.124 ms before kernel-recorded completion and 0.361 ms afterward. | The large interval is not a roughly 100-ms delay in dispatching an already-signaled fence. |
| Exact submission/fence correlation | 119/119 measured page fences matched by complete active fence identities. Submit call 0.322 ms; return → registration 1.245 ms; registration → signal 91.604 ms; signal → dispatch 0.329 ms. | Submission return → completion includes dependencies, queueing and execution; not an isolated draw timer. |
| Bounded command metadata | Both scenes repeatedly had two GTK batches and one Cage batch per update. Native-size conversion/resolve patterns were present. | Counts and dimensions do not establish duration, redundancy or which operation dominates. |
| Jittered GPU idle-state sampling | All 546 enclosed samples across Ocean and Cyan showed rendering-block activity during matched long waits; separate 2D GPU stayed idle in those samples. Matched control differences were under 1%. | Global snapshots, not continuous 100% utilization or per-job timing. Non-idle blocks can be memory/dependency stalled. |
| GPU counter capability discovery | Two GPU pipes, nine domains, 48 advertised signals enumerated. | Names are not validated counter measurements. Hardware PMR/HUD collection was researched but **not activated**. |
| Kernel scheduler tracing availability | The running kernel lacks the required FTRACE/KPROBES configuration and usable tracefs path. | No kernel rebuild or boot change was made. Bounded nonblocking userspace completion queries were used instead; they do not provide job-start timestamps. |

A native-resolution video/nonvideo comparison is particularly important:

| Scene | GTK updates/s | Exactly matched page fences | Submission return → completion | Completion → dispatch |
| --- | ---: | ---: | ---: | ---: |
| Ocean | 7.837 | 118/118 | 93.321 ms | 0.356 ms |
| FUI Cyan, no video | 7.698 | 116/116 | 98.169 ms | 0.363 ms |

Cyan was similarly slow without a decoder or video conversion workload. Most matched Cyan page jobs contained no resolve-engine trigger writes yet still had the long completion interval. Video decoding alone cannot explain the shared bottleneck.

A subsequent native-resolution Ocean capture observed completion for **all 476 uniquely matched jobs** across the three rendering processes. All 119 WebKit jobs with exact kernel signal timestamps fell inside the sampled completion bounds. The control measured 7.903 GTK updates/s and the sampled run 7.939; mean page submission-to-signal time was 93.027 versus 93.903 ms. This pair did not show a substantial measurement slowdown or a performance fix.

| Process | Matched jobs | Mean submit-return → completion/retirement bounds |
| --- | ---: | ---: |
| GTK UI | 238 | 16.83–18.95 ms |
| Cage compositor | 119 | 40.99–43.01 ms |
| WebKit page process | 119 | 92.87–95.02 ms |

These intervals overlap and include queueing/dependencies; **do not add them or read them as pure GPU execution times**. In 118 complete cycles, the previously submitted GTK/Cage jobs had completed about 36.65–38.67 ms after the page submission. The page job then remained pending for another 55.24–57.26 ms. Earlier toolkit/compositor work therefore cannot explain the entire roughly 93-ms page wait. The largest remaining interval belongs to the page's rendering/dependency path, although the exact draw, memory operation or dependency responsible has not been isolated. The [completion helper](../hardware-tools/etnaviv-completion-trace-v1/README.md) documents the nonblocking query semantics and conservative bounds; no rendering workaround was activated.

A bounded [GL metadata probe](../hardware-tools/webkit-gl-metadata-v1/README.md) then recorded requested draw state, attachment sizes, shader source markers and submission identities without adding GL queries, fences or draws. The original 1080 × 1920 video, native viewport and device-pixel ratio 1 were preserved. Both control and sampled runs retained the same submission/completion/GTK instrumentation; only the sampled run added the GL probe.

| GL metadata comparison | Control | Probe enabled |
| --- | ---: | ---: |
| GTK updates/s | 7.8942 | 7.8897 |
| Mean page submit-return → kernel signal | 93.6115 ms | 93.6390 ms |

This pair showed negligible perturbation: −0.057% in GTK cadence and +0.028 ms in page wait. The 15.083-second steady window contained 3,314 draws and 119 color-clear calls; all 119 WebProcess submissions joined uniquely to the existing submission trace. The complete log had no dropped records, unknown contexts, table overflows or shader-source read failures. No explicit GL copy/blit calls were recorded in the steady window, and every observed draw target requested zero multisampling. This does not exclude driver-internal copies or resolves.

A typical page batch cleared an alternating native-size page framebuffer, drew one quad with an external-OES shader declaration, then drew 26 blended 2D quads. **The full-size framebuffer/viewport does not prove that those 26 quads cover the whole screen**: their vertex geometry was not captured. A small 84 × 84 target also appeared once per second. Together with the source's update-only tile replay and cached snapshots, this points toward composition of existing images rather than evidence that the entire static UI is rasterized repeatedly. The probe does not measure individual draws' GPU cost; the earlier 55–57 ms remains a completion-latency tail, not a measured shader duration.

A focused control/change/restored-control comparison then replaced Ocean's canvas-sized sparse rail SVG with two tightly cropped strips, retaining the original rectangle, path length, dash, stroke and screen positions. The native video, viewport and all tracing helpers were identical across the three runs. Before/after audits confirmed exact geometry and paint properties, zero screen-position change, and crop rounding below 0.013 pixels; the visible strokes and their padding remained inside the crops.

| Ocean rail comparison | Original | Cropped strips | Restored original |
| --- | ---: | ---: | ---: |
| GTK updates/s | 7.8905 | 8.6252 | 7.9626 |
| Mean page submit-return → kernel signal | 92.14 ms | 82.40 ms | 92.92 ms |
| Mean remaining completion-tail bounds after preceding GTK/Cage jobs | 55.14–57.17 ms | 44.53–46.54 ms | 55.51–57.54 ms |

Cadence improved 8.3–9.3% against the two controls. The remaining-tail midpoint fell about 10.6–11.0 ms; even conservative differences between the sampled bounds put the reduction above 8.6 ms. All exact page signal timestamps in the steady windows fell inside their completion bounds. This validates a useful reduction in this scene's composition work, **not an individual draw's GPU time or physical playback FPS**.

The installed implementation was then measured separately, without temporary rail injection, against the restored control using the same instrumentation. It reached **8.5654 GTK updates/s**, with an **82.31-ms page wait** and a **44.95–46.96-ms remaining-tail interval**. That is 7.57% higher cadence and about 10.6 ms less page wait; the conservative difference between tail bounds is 8.56–12.59 ms. All 128 exact page signals were contained in their sampled completion bounds, and all 129 steady GL submission markers joined. Trace coverage passed with no dropped records; target multisampling remained zero. Eight style/motion checks preserved the rail geometry and visibility rules. Saved settings were unchanged within the run, and the owner's selected style was restored afterward. The optimization is retained. This is a bounded verification, not a long-duration or physical-smoothness guarantee.

One apparent extra Ocean resolve resembled Mesa's YUV tiler operation, which can leave unrelated regular-resolve registers unchanged. Its recorded old dimensions cannot safely be called a second full-frame copy. Likewise, GTK's GLES2 path can upload a Cairo background before drawing a texture even when the pixel-readback fallback is absent. These are targeted source findings, not proven removable operations. [Mesa YUV tiler](https://github.com/chaotic-cx/mesa-mirror/blob/mesa-26.1.6/src/gallium/drivers/etnaviv/etnaviv_rs.c), [GTK texture drawing](https://github.com/GNOME/gtk/blob/3.24.49/gdk/gdkgl.c#L364)

The exact page-presentation path is WebKit's imported DMA-BUF texture → `gdk_cairo_draw_from_gl` → GTK's Wayland window buffer → Cage/wlroots composition and portrait rotation. GTK 3.24.49 marks texture-parameter queries unavailable on GLES2, so its texture-drawing function conservatively assumes alpha even for the observed opaque XR24 page buffers. It can then upload a Cairo background before drawing the page; on Wayland that upload maps the Cairo surface and calls `glTexImage2D`, rather than the separate `glReadPixels` fallback already excluded. Skipping only that background work for a proven opaque full-window source is a **source-derived candidate, not an implemented fix or a proven bottleneck**. Existing batch counts do not yet identify which GTK calls produced each batch. [WebKit buffer paint](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebKit/UIProcess/gtk/AcceleratedBackingStore.cpp#L274-L283), [GTK GLES capability](https://github.com/GNOME/gtk/blob/3.24.49/gdk/gdkglcontext.c#L838-L841), [background handling and upload](https://github.com/GNOME/gtk/blob/3.24.49/gdk/gdkgl.c#L543-L565), [wlroots transform/composition](https://gitlab.freedesktop.org/wlroots/wlroots/-/blob/0.18.2/types/scene/wlr_scene.c#L1266-1281)

A subsequent [GTK background audit](../hardware-tools/gtk-opaque-page-v1/README.md), using the retained 540 × 960 baked Ocean clip and native 1080 × 1920 UI, confirmed the extra work. All 336 complete captured page draws, including 147 in the steady measurement window, mapped and uploaded a full 1080 × 1920 Cairo background and drew it before drawing the page. The second background region was empty. Independent reconstruction linked every page texture to one of two native XR24 imports, with context-handle reuse accounted for. Event sequences were contiguous, with no observed drops or I/O errors; the copied log was a mid-run snapshot, so this establishes the measured window rather than future behavior. The upload call averaged 5.52 ms and the entire GDK call 22.53 ms of CPU-side wall time, not pure GPU execution time. The audit measured 9.757 GTK updates/s, changed no drawing results, and restored the normal kiosk, settings and assets. This established the candidate for the separate matched comparison below.

The subsequent guarded comparison used the same final helper binary, native UI, current smaller Ocean clip, application files, settings and GDK library in both modes. The bypass changed only the two exact background-region checks when live XR24 texture provenance, native geometry and clipping were verified. Unknown or replaced state retained the original result. Cairo forwarding, actual-libepoxy dispatch and 20 tracker fixture groups passed before activation.

| Measurement | Original drawing behavior | Guarded GTK background bypass |
| --- | ---: | ---: |
| GTK updates/s | 9.7649 | 12.5446 |
| Mean update interval | 102.408 ms | 79.716 ms |
| Mean GDK call wall time | 22.716 ms | 0.452 ms |
| Background maps / uploads / draws per steady page | 1 / 1 / 1 | 0 / 0 / 0 |
| Final page draws per steady page | 1 | 1 |

Independent review confirmed the work counts in all 147 steady control scopes and all 189 steady treatment scopes. The recorded update rate increased **28.47%**, saving **22.69 ms per update**. Texture generations, context sharing and explicit import-display identity remained valid; event sequences were contiguous with no measured drops or errors. Both runs restored all four normal services, the original appearance and unchanged application/media/settings, with no active experimental helper. A later helper-free 20.07-second check measured 9.815 updates/s, or 101.88 ms/update. **Tested, effective in this bounded comparison, not permanently activated.** That initial comparison did not include physical confirmation; the subsequent observed comparison is recorded below. Longer-term behavior remains unverified. GTK updates are not physical panel FPS, and GDK call wall time is not pure GPU execution time.

The long waits coincide with global 3D rendering activity, and the completion-order measurement separates earlier GTK/Cage work from a substantial remaining WebKit-page interval. The retained rail optimization demonstrates that reducing a sparse transparent backing can remove part of that interval while preserving its visible design. About 45–47 ms of completion tail remained in that native-video comparison; it is not a current measurement of the later smaller-video configuration. Removing GTK's redundant background work is a separate measured gain, not an explanation for the entire remaining delay; no individual draw's GPU execution cost has been isolated.

Instrumentation sources and limitations are documented separately: [GTK fence timeline](../hardware-tools/gtk-frame-timeline-v4/README.md), [submission and command metadata](../hardware-tools/etnaviv-submit-trace-v2/README.md), [GL draw metadata](../hardware-tools/webkit-gl-metadata-v1/README.md), [idle-status sampler](../hardware-tools/gpu-idle-sampler-v1/README.md), and the unactivated [counter/HUD source review](../hardware-tools/etnaviv-counter-hud-review/README.md). These are diagnostic artifacts, not default installation steps. Private capture logs and device-specific connection records are not linked here.

## Basic checks after independent review

Two independent reviews identified missing current-stack controls and a separate looping defect. The following checks used the retained 540 × 960, 24 fps baked Ocean clip, with native 1080 × 1920 portrait output. They did not lower the display resolution.

**Standalone native playback was smooth to the owner.** A bounded one-pass `qtdemux ! h264parse ! v4l2slh264dec ! glimagesink sync=true` test ran as Cage's sole application. Runtime mappings, device descriptors and negotiated caps confirmed the private Mesa 26.1.6 GC600 GLES2 path and private Hantro decoder, with NV12 DMA-BUF to RGBA external-OES textures. The output retained its 1920 × 1080, 60 Hz panel mode, 90-degree transform and scale 1; actual client buffers were 1080 × 1920. Playback reached natural EOS in 20.001 seconds. The client submitted 480 native-sized buffers at approximately 24.02 submissions/s, averaging 41.64 ms apart. These are client submissions, not measured physical presentation FPS. The owner answered **“Smooth.”**

The native sink made no surface-frame or per-surface presentation-feedback requests. Its `wl_display.sync` callbacks must not be counted as displayed frames. Smooth native playback establishes that this Linux/driver/decoder stack can display the current smaller clip smoothly; it does not establish smooth playback of the original full-resolution source. It removes the entire browser/page/GTK integration path, and Cage's downstream composition or scanout choice was not independently instrumented, so it does not identify GTK alone as the remaining cause. The dashboard, all four normal services, application/media/settings hashes and original appearance were verified restored; the independent recovery timer was stopped.

**HTML video looping cut the clip short.** The file contains 480 frames over 20 seconds. With `loop=false`, settled playback reached `ended` at media time 20 after 20.007 seconds, but the owner still saw choppiness throughout. With `loop=true`, explicit seek events repeatedly reset playback near 17.2 seconds, losing roughly 2.8 seconds of media progression per cycle. Local browser timestamps and bounded request latency distinguish this from slow polling. A temporary `ended`-driven restart reached media time 20 in both observed cycles; restart seeks took 507 and 521 ms. This prevents the early cutoff but leaves a visible-capable half-second loop seam and does not fix continuous frame rate.

The source-level explanation is plausible but is not a complete runtime causal trace: WebKit's looping GStreamer path connects `segment-done` to `didEnd()`, while GStreamer documents that segment completion may be posted before queued sink data finishes. [WebKit segment handler](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebCore/platform/graphics/gstreamer/MediaPlayerPrivateGStreamer.cpp#L3313-L3324), [GStreamer seeking design](https://gstreamer.freedesktop.org/documentation/additional/design/seeking.html). The first completion-driven application change passed nine lifecycle tests and was initially kept local because its half-second seam was not a smoothness improvement. It was subsequently deployed with bounded stall recovery after the observed frozen-playback incident below.

### Ocean playback stall and retained recovery

After approximately 40 minutes of the retained direct-buffer session, the owner reported missing Ocean motion. The actual media clock stayed at zero across separate reads, despite `paused=false`, `readyState=4` and no media error. Decoder warnings existed around native loop boundaries, but they do not prove that direct DMA-BUF caused the stall. A single media pause/play recovered media-clock movement without changing the driver or direct-buffer setting; visible pixels were not confirmed at that point. Thirteen samples over 60.17 seconds then showed continuous progression through four native-loop wraps.

Only `public/styles/ocean-scene.js` was subsequently deployed: completion-driven replay replaces native segment looping, and an active-Ocean-only check samples the media clock every five seconds. After 15 seconds without progress it tries pause/play; one later load is permitted after a cooldown if progress still fails. Actual sustained progression re-arms the budget. Hidden, inactive, reduced-motion, sleeping and failed-media states stop checking; stale promise completions cannot own newer recovery attempts.

All nine prior lifecycle cases and seven new stall/race cases passed. On the mirror, 21 samples over **80.455 seconds** verified three completed full-length media-clock loops, no media error, native UI geometry and the then-current direct-buffer/GTK configuration. This was not a visible-picture check; the subsequent missing-picture report required the flag-1 restoration described below. A per-run lock and independent rollback timer guarded the single-file deployment. The timer was stopped after validation; the other 16 protected files remained unchanged and all four services stayed active. Source SHA-256 is `990b15c9235f39d784d586a02c5f4ed5e6ffc42480c9ae2ef92345a49c12b468`.

This is a playback-lifecycle fix, not a frame-rate optimization. A brief replay seam can remain. The live check was not a 40-minute soak, and the watchdog detects a stopped media clock rather than compositor pixels frozen while the clock advances.

**The GTK gain repeated with physical confirmation.** A control/treatment/control comparison reused the exact guarded helper and matched runner, current live assets and native viewport. The owner described the treatment as **“Smoother, UI looks correct,”** then clarified **“smoother but obviously needs more FPS.”**

| Arm | GTK updates/s | Mean update interval | Mean GDK call wall time |
| --- | ---: | ---: | ---: |
| Original behavior A1 | 9.7575 | 102.485 ms | 22.694 ms |
| Background bypass B | 12.6142 | 79.276 ms | 0.524 ms |
| Original behavior A2 | 9.6945 | 103.151 ms | 22.677 ms |

The treatment increased the update rate by 29.28% against A1 and 30.12% against A2. Independent log reconstruction verified the unchanged opaque page identity, native geometry and clip, and the intended removal of one background map/upload/draw per page, while retaining the final page draw. The steady windows contained 147, 190 and 146 complete scopes respectively, without measured drops or errors. The reviewed runner used roughly 15-second steady measurement windows after stabilization, rather than the draft plan's 20-second windows. Every arm restored all four services, unchanged assets/settings and the original scene; no experimental helper, override or recovery timer remained active afterward. The bypass remains a bounded diagnostic experiment, not a permanent startup setting. GTK updates and CPU call durations are not physical FPS or isolated GPU execution times.

### Video-only WebKit versus the dashboard

The follow-up comparison kept the guarded GTK bypass active in both scenes. Each arm started a fresh kiosk process, used the same retained 540 × 960 clip at rate 1 with native looping, and retained the 1080 × 1920 viewport, video rectangle and display output. The video-only document used opaque black roots, one viewport-filling video with the same `object-fit: cover` and `translateZ(0)`, and no dashboard scripts or styles. It was a fresh same-origin Blob navigation, not a hidden dashboard; the HTML fullscreen API was not used. Production application files and routes were unchanged.

| Scene, with GTK bypass | GTK updates/s | Mean update interval | Mean GDK call wall time |
| --- | ---: | ---: | ---: |
| Full dashboard | 12.5257 | 79.836 ms | 0.493 ms |
| Video-only, first pass | 16.4423 | 60.819 ms | 0.468 ms |
| Video-only, repeat | 17.2875 | 57.845 ms | 0.580 ms |

The owner missed the first bare-page observation, then watched the repeat and reported **“it looks very good, almost 24 fps, or at 24 fps.”** That establishes a strong visual improvement, not measured physical 24 fps. GTK update rates increased 31.27% and 38.02% relative to the dashboard arm; the observed interval dropped by approximately 19–22 ms. These differences are not an additive accounting of individual GPU operations.

The unchanged strict helper analyzer passed all three captures, including the navigation transitions, with native XR24 page provenance and the expected background removal. The steady windows contained 189, 248 and 261 complete page draws, respectively, each with no background map/upload and one retained page draw. Captured pipelines selected the same Hantro `v4l2slh264dec` → NV12 DMA-BUF → WebKit GL video sink → RGBA external-OES/appsink path, at 540 × 960 and 24 fps, in all three arms. The measured windows ended approximately 51 seconds before the helper deadline, with fewer than 7,200 of 16,384 log slots used. All arms restored the original dashboard, all four services and unchanged application/media/settings hashes; experimental helpers and recovery timers were absent afterward. The exact tested sources, bounded runner, manifests, observations and private raw evidence were retained locally.

GStreamer logs were not error-free: all three contain an external-OES copy diagnostic near a loop boundary, and both bare runs also contain H.264 finish/reference-picture warnings there. The first bare run records an old-player source error during navigation before the new player reaches the matched PLAYING state. No sampled `video.error` was reported. These diagnostics do not resolve the separate loop issue and were retained rather than discarded from the evidence.

This makes dashboard/page composition a productive optimization target on the current stack. It does not identify a particular widget, gradient, shadow or transparent layer as the culprit: simplifying the page also changes stacking/containment and can enable a simpler browser composition path. A focused next comparison would retain the dashboard's information and layout while temporarily flattening its visual layers, before changing drivers or replacing the browser architecture. No permanent GTK activation or dashboard visual change was made by this test.

### Simplifying dashboard surfaces while preserving transparency

The next comparison retained all dashboard information, pill geometry, native resolution and the current video. A fresh control again measured 12.5225 GTK updates/s with the guarded GTK bypass. The initial opaque-surface candidate measured 13.2759 updates/s, approximately 6% higher, but the owner rejected its appearance: the pills must remain transparent. It was restored and was not retained.

The revised candidate uses one translucent Ocean color per existing surface instead of multiple gradients, removes box/text shadows and gradient text fills, and hides decorative rails, atmospheric elements, old clock ornaments and heading/weather flourishes. Header/calendar/chores fills have alpha 0.78, nested event/all-day/chore pills 0.76, and the quote surface 0.5. All content, border radii, typography, calendar accent colors and the next-meeting outline pulse remain. Video source, geometry, transform and playback settings are unchanged.

| Scene, with guarded GTK bypass | GTK updates/s | Mean update interval | Decision |
| --- | ---: | ---: | --- |
| Original dashboard | 12.5225 | 79.856 ms | Control |
| Simpler translucent surfaces | 13.6497 | 73.262 ms | Retain the visual simplification |
| Same surfaces plus simpler panel stacking | 13.5737 | 73.672 ms | No additional gain; do not retain stacking change |

The transparent surface simplification improved the measured update rate by approximately 9% in this matched comparison. Removing per-panel isolation and direct-child z-index grouping added no useful improvement. Outer display isolation, negative-z video positioning, clipping and all content geometry were preserved even in that separate stacking test.

Independent review re-ran the strict helper analysis and verified hashes, native XR24 provenance, work counts, matching hardware decoder/sink/caps, and complete restoration. Original-control and both translucent-arm content fingerprints, geometry, typography, radii, event states and functional pulse settings matched exactly. Computed-style checks verified actual translucent fills, not just the presence of a test attribute. The owner confirmed that the transparency and layout looked right.

A subsequent comparison in the **normal kiosk, with the experimental GTK bypass absent**, measured 9.6928 → 10.0800 updates/s, or 103.169 → 99.207 ms/update: approximately **4%** improvement. This is the practical normal-startup result; it must not be substituted with the larger result measured while the GTK experiment was active. These remain short GTK frame-clock proxy measurements, not physical presentation FPS or a 24 fps claim.

**Retained at this stage:** only the translucent paint simplification in [Ocean's stylesheet](../public/styles/ocean.css). The installed CSS was reloaded and verified at 1080 × 1920 with identical content/pill geometry, active video and no temporary test attribute. Only `ocean.css` changed among the protected application/media/settings files; backups were kept. Opaque fills and the stacking modification were excluded. GTK activation was still temporary at this stage; its separately verified permanent successor is described below. All four normal services remained active.

**No obvious low-clock setting was found.** A live clock snapshot during Ocean showed enabled 3D/AXI clocks at 800 MHz and the CPU core clock at 1.2 GHz; temperature was approximately 65°C. These snapshots are not residency measurements or proof against throttling. Existing tracefs instance/DRM-event paths were unavailable even under root, so this check did not introduce a new kernel profiler. GTK frame-clock counters remain proxies; GTK 3 Wayland's presentation time is an estimate, not a `wp_presentation` acknowledgment. [GTK frame timing](https://github.com/GNOME/gtk/blob/3.24.49/gdk/wayland/gdkwindow-wayland.c#L459-L500).

### Permanent guarded GTK background optimization

The proven background skip now has a separate [production runtime](../hardware-tools/gtk-opaque-page-runtime-v1/README.md), installed through a persistent kiosk service drop-in. It is loaded only into Python's GTK UI process after the private Mesa wrapper. The launcher removes its preload from the child environment before importing GI; live process maps confirm that Cage and WebKit subprocesses do not load it. The earlier bounded audit library remains a separate diagnostic artifact.

This skips GTK's background behind an already opaque, fully composed WebKit page. It **does not make the calendar or chore pills opaque**: their transparency is still composed with Ocean inside WebKit. Display/UI geometry remains 1080 × 1920 at scale one, and the existing 540 × 960 baked background clip is unchanged. This is not evidence of original-size video playback at 24 fps.

The runtime verifies the actual loaded GDK file's SHA-256 and mapped inode, exact callsites, native geometry and observed opaque DMA-BUF texture provenance. Unsupported or uncertain states use normal drawing. It has fixed-size tracking tables and one atomically replaced status file below 2 KB, with five-second monotonic-clock scheduling. The old 90-second timeout, event buffer and per-frame log formatting are absent. Status I/O or provenance failures disable treatment conservatively. The root-owned startup manifest pins the built library and GDK; a changed or missing artifact makes the wrapper launch the original kiosk command without the optimization.

| Live check | GTK updates/s | Time per GTK update | Actual background work |
| --- | ---: | ---: | --- |
| Runtime in observe mode, 30 seconds | 10.0503 | 99.500 ms | One map, one upload and two draws per page call |
| Enabled runtime, 185 seconds | 13.6202 | 73.420 ms | Zero background maps/uploads; one retained page draw per call |
| Final monotonic-clock build after permanent service restart, 185 seconds | 13.3820 average | 74.727 ms | Skips and final draws continue beyond 90 seconds; zero background maps/uploads |

The first enabled window retained 2,521 page draws while skipping 2,521 redundant passes. Independent receipt analysis found GDK-call wall time falling from approximately 22.49 to 0.47 ms. The final restarted run's later intervals reached about 13.6 GTK updates/s. These are GTK counters and wall times, **not measured physical presentation FPS**, and they do not establish 24 fps.

On-device tracker, Cairo forwarding, libepoxy dispatch and runtime guard fixtures passed, including unsupported GDK fallback, simulated time/call counts beyond the audit limits, bounded lifetime reuse and independent I/O-failure checks. Twelve wrapper fixtures passed. Live Base/Ocean switching, application-level sleep/wake events and two page reloads retained valid tracking in the same UI process; Ocean paused and resumed correctly. A normal kiosk service restart then loaded the final production binary and passed another 185-second counter check. No board reboot or hardware power cycle was required or tested. Captured binary pins and the consolidated startup reference are in [the Linux startup directory](../hardware-tools/linux/README.md).

### Small follow-up dashboard checks with the permanent runtime

Two separate baseline/treatment/baseline comparisons kept the current clip, native display, transparent fills, content and geometry fixed. Each arm used a 12-second interior video window, after aligning the clip to avoid the known loop seam. The next-meeting outline remained visible when its opacity animation was temporarily frozen. The clipping test changed only outer-panel child clipping; rounded background paint and inner list/text clipping remained.

| Temporary treatment | Baseline before | Treatment | Baseline after | Result |
| --- | ---: | ---: | ---: | --- |
| Freeze next-meeting pulse | 13.0792 updates/s | 13.2462 | 13.6623 | -0.93% versus bracketed mean; no useful gain |
| Remove outer-panel child clipping | 13.6618 updates/s | 13.0761 | 13.0798 | -2.20% versus bracketed mean; no useful gain |

The control runs themselves varied by about 4.3–4.5%, so these short comparisons do not establish a small regression or zero cost. They provide no evidence that removing either feature recovers meaningful performance. Both treatments were restored; the pulse and original clipping remain. Invariant checks and automatic cleanup passed. All four services remained active, the recovery timer was stopped, and ten protected application/settings/media hashes were unchanged. The persistent GTK optimization is the retained change from this round; 24-fps browser presentation remains unproven.

### Adversarial review of the remaining path

Three independent reviews re-examined the saved measurements, exact-version video code and a possible native-video/transparent-UI architecture. The reviews themselves changed no live configuration. They proposed the checks below; the first two were subsequently completed, with results in the following sections. The conditional architecture control remains untested. Effort ranges were preparation/validation estimates.

| Priority | Check | Why it is new | Estimated effort and stop rule |
| --- | --- | --- | --- |
| First control | Play/pause-last-frame/play on the current dashboard, retaining a visible running meeting pulse, native geometry and translucent pills | Old Cyan and video-only comparisons changed the whole scene; the recent pulse test changed the opposite variable | 30–45 minutes. Reject a lost frame or changed animation demand; use natural video windows and restore playback. Compare actual draw counts as well as cadence. |
| First candidate | Permit direct DMA-BUF samples at the existing WebKit GL sink by temporarily setting `WEBKIT_GST_DMABUF_SINK_DISABLED=0` and restarting | No controlled enabled comparison after the Mesa update was found in retained receipts | 30–60 minutes. Actual DMA-BUF NV12/DMA_DRM appsink input must establish treatment. Unchanged GLMemory caps mean no treatment occurred. Restore for import/color/black-frame errors or no repeatable practical gain. |
| Conditional architecture control | Native video plus one cached native-size RGBA image of the actual translucent pill layout | Native-only smoothness does not establish the cost of the additional UI blend | 30–90 minutes. Require correct stacking/transparency, a non-repainting overlay and smooth physical motion. Static-overlay success alone does not establish live clock/pulse performance. |

The video review corrected two assumptions. `glcolorconvert` in a pipeline graph does not establish an additional conversion: the retained graph has identical RGBA/external-OES caps on both sides, and the exact converter supports same-caps passthrough. WebKit's existing external-OES Skia path borrows a texture; it does not show an obligatory full-frame copy at that handoff. Conversely, the mapped GL-video path calls `gst_gl_sync_meta_wait_cpu` before Skia access, while the direct DMA-BUF branch avoids that particular call. Its actual device cost has not been measured. Direct NV12 plane import follows a different R8/GR88/YUV path that may fail or be slower, so source availability alone is not a performance result. [GStreamer converter](https://github.com/GStreamer/gstreamer/blob/1.26.2/subprojects/gst-plugins-base/ext/gl/gstglcolorconvertelement.c), [WebKit external-OES borrowing](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebCore/platform/graphics/texmap/coordinated/CoordinatedPlatformLayerBufferExternalOES.cpp), [WebKit video synchronization](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebCore/platform/graphics/texmap/coordinated/CoordinatedPlatformLayerBufferVideo.cpp).

If those controls do not identify a useful change, a narrowly scoped 1–2-hour synchronization or current completion/pacing capture is more informative than treating the old GPU trace as current. Native playback requested no surface-frame callbacks; GTK's path waits on those callbacks, so the native comparison changed scheduling as well as drawing. Record when a page becomes ready, when GTK paints/commits it, and when the callback allows the next frame. An old GDK wrapper placed ahead of the permanent runtime can break its direct-WebKit-caller guard and silently disable the speedup; every new capture must prove skips still advance and background maps/uploads remain zero. [GTK commit/callback handling](https://github.com/GNOME/gtk/blob/3.24.49/gdk/wayland/gdkwindow-wayland.c), [WebKit buffer/FrameDone handling](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebKit/UIProcess/gtk/AcceleratedBackingStore.cpp).

The architecture review found that the native trace's normal buffer transform versus the rotated output should already prevent direct scanout under wlroots 0.18.2. That makes additional RGBA blending a useful next capacity test, although the earlier run did not directly log Cage's scanout decision. A live transparent WebKit surface must use the normal GTK fallback: the current XR24-only proof cannot safely be broadened to alpha surfaces. A successful cached-overlay control therefore precedes a separate estimated 1–3-hour live prototype; robust looping, stacking, recovery and style switching are additional production work. [wlroots exact scanout condition](https://raw.githubusercontent.com/live-clones/wlroots/0.18.2/types/scene/wlr_scene.c), [WebKit transparency API](https://webkitgtk.org/reference/webkit2gtk/stable/method.WebView.set_background_color.html).

### Pausing only Ocean with the live meeting pulse retained

Two unattended play/pause-last-frame/play comparisons kept the same video object, native 1080 × 1920 dashboard, translucent pills, content and actual next-meeting pulse. Each arm used a 12-second window; playing arms aligned naturally inside the clip rather than seeking or measuring the loop boundary. The retained source remained the previously approved 540 × 960, 24 fps baked video. No resolution or visual styling changed.

| Comparison | Playing before | Paused on the last frame | Playing after |
| --- | ---: | ---: | ---: |
| First bracket, GTK updates/s | 13.5799 | 23.0767 | 13.5798 |
| Repeat bracket, GTK updates/s | 13.0799 | 23.0759 | 13.5796 |

Pausing improved the measured update rate by approximately 70–73% relative to the surrounding playing controls. The paused mean interval was approximately 43.3 ms, versus 73.6–76.5 ms while playing. Both runs checked that the real meeting pulse continued changing opacity and that actual GTK page draws and guarded background skips advanced; neither background maps nor uploads returned. Both completed and restored advancing Ocean playback with unchanged dashboard invariants.

This is strong evidence that producing and integrating changing video frames is a substantial remaining cost on the current scene. It does **not** isolate decoder time, GPU execution, synchronization or copying, nor does the interval difference measure an additive cost for one of those operations. GTK update cadence is still a proxy rather than confirmed physical video presentation FPS. No physical observer was required for this comparison, and no new claim about visible color correctness or smoothness is made.

### Direct DMA-BUF input: matched A/B/A comparison

**Usability failure discovered later:** the counter improvement below did not establish visible video. After promotion, the owner reported that Ocean was absent while the dashboard and media clock continued running. Reverting the route restored visible video. These numbers remain diagnostic evidence, not an accepted production optimization.

The second test temporarily changed only `WEBKIT_GST_DMABUF_SINK_DISABLED` from `1` to `0`, then returned to `1`. Each arm restarted the same kiosk, retained the permanent GTK optimization, warmed the current process for at least 120 seconds, and measured two naturally aligned 10-second windows away from the loop transition. Display/UI resolution stayed 1080 × 1920, with the same translucent pills, actual meeting pulse and existing 540 × 960 video. No app, media, persisted setting, kernel or driver file changed.

The same bounded [sample observer](../hardware-tools/video-sample-audit-v1/README.md) was present in all three arms. Its on-device fixtures passed before use. It examined actual appsink sample memory through public GStreamer APIs without mapping pixels or adding GPU waits, and recorded sparse samples at startup and approximately every 15 seconds. Each measured window overlapped a usable non-preroll sample; caps alone were not accepted as evidence of direct buffers.

| Arm | Actual WebKit appsink input | Two GTK update rates | Mean interval in each window |
| --- | --- | --- | --- |
| A1, flag `1` | RGBA external-OES GLMemory caps; actual `gst_is_dmabuf_memory=false` | 13.0957, 13.0954 /s | 76.361, 76.363 ms |
| B, flag `0` | NV12 / DMA_DRM DMA-BUF caps; actual `gst_is_dmabuf_memory=true` | 15.8954, 15.8953 /s | 62.911, 62.912 ms |
| A2, flag `1` | Restored RGBA external-OES path and non-DMA-BUF sample memory | 13.0955, 13.5920 /s | 76.362, 73.573 ms |

B improved steady GTK update cadence by **20.24%** relative to the pooled surrounding controls. The repeated B windows agreed closely, and returning to A brought cadence back down. Actual GTK drawing and guarded background skips continued, with zero background map/upload calls. The monitor, scene invariants and loaded library sets matched across arms. This is a real buffer-path change and a promising optimization, but **15.9 updates/s remains below the 24 fps target**. These counters do not establish physical presentation FPS, and the saved interval cannot be assigned entirely to one synchronization call or copy.

The B capture contained no external-OES-copy errors, whereas A1 recorded those diagnostics around loop transitions. Existing H.264 loop warnings remained. Candidate journal inspection found no recorded import/crash/assertion failure; this is not a substitute for checking visible video colors and smoothness. The owner was away, so candidate appearance was not approved and the change was **not made permanent during that comparison**. Exact allocator names and plane-layout metadata were not inferred from memory allocation sizes.

Every arm restored the baseline. Final checks confirmed all four mirror services active and boot-enabled, 16 protected file hashes unchanged, normal flag `1`, audit unloaded, temporary overrides removed and recovery timers inactive. The permanent GTK helper remained confined to the Python UI process, and Ocean playback advanced at native dashboard resolution. Private raw receipts, source hashes, recovery records and independent reviews are retained under `.verification/video-path-ab-v1/`; they are excluded from the release source archive.

### Retained direct-buffer startup

**Subsequently withdrawn.** The following records the historical promotion, not the current startup configuration.

The owner subsequently authorized keeping the candidate. A persistent flag-only `zz-video-direct-buffer-v1.conf` was added with `WEBKIT_GST_DMABUF_SINK_DISABLED=0` after the older video drop-in. A normal kiosk restart, at least 120 seconds of warmup, and two natural ten-second windows measured **15.7686 and 15.7693 GTK updates/s**, approximately **63.42 ms/update**, without the sample-audit library. The acceptance threshold required both windows to remain above 14.5 updates/s, but lacked the necessary visible-picture confirmation.

Native 1080 × 1920 UI geometry, the existing 540 × 960 clip, transparent pills, content and the real meeting pulse matched the prior scene. The permanent GTK fix remained effective with advancing drawing/skipped-region counts and zero background maps/uploads. All 16 prior protected files remained unchanged; the single new persistent drop-in was recorded separately. All four services remained active and enabled, and the independent promotion rollback timer was stopped. These checks established process/layout/counter state, not visible Ocean pixels.

After the overlay experiment, the owner clarified that the dashboard was live but Ocean was absent. The DOM still reported visible video, advancing media time, decoded frames and no media error. Switching only the video-route setting back to `WEBKIT_GST_DMABUF_SINK_DISABLED=1` and restarting the kiosk restored visible playback; the owner confirmed seeing the video. The GTK optimization and Ocean lifecycle fix were retained. Current startup sources and hashes reflect flag `1`. The exact failure inside the direct import/render path remains unidentified; no GPU-time saving or usable FPS improvement is claimed for the flag-0 candidate.

## UI and data work that remains useful

These changes reduce avoidable work and remain deployed. They do not, individually or together, prove smooth physical presentation.

| Area | Retained change |
| --- | --- |
| Decorative motion | Broad/full-panel motion remains avoided. Cinematic uses 12 small moving highlights on static tracks. Amber removes decorative moving outlines and uses six small interior gradient patches in Subtle/Lively, retaining the functional meeting pulse. Physical WebKit checks confirm their transforms advance; motion-off, sleep, dialog and reduced-motion gates remain. These are movement checks, not measured GPU-layer sizes or FPS gains. |
| Ocean | One continuous video; oversized CSS panning, live filters and animated full-screen color blending removed. Duplicate poster drawing stops after playback begins. The retained surface simplification uses translucent flat fills and removes decorative shadows, gradient text, rails and flourishes while preserving rounded geometry and the functional meeting pulse. Earlier cropped-rail work remains in source but Ocean's simplified appearance hides those decorations. |
| Static content | Unchanged calendar, all-day, chore and weather sections are not rebuilt. A short unchanged-state observation recorded zero mutations in these sections. |
| All-day and continuing events | Timestamp-based events spanning exact local calendar-day boundaries, including out-of-office entries, are normalized to all-day dates with an exclusive end. Classification uses time-zone boundaries rather than titles or an assumed 24-hour duration. Actual timed events spanning a prior day show “Continues”; full-day absences do not become current or suppress the next meeting. |
| Chores and phone state | Authenticated server-sent events replace five-second polling. Hidden/unpaired phone pages close their streams; failed visible connections use a slower recovery check. Lightweight heartbeats do not fetch application data. |
| Timers and weather | Recurring-chores expiry is checked server-side once per minute. Weather is cached for 12 hours with persisted request deadlines; restarts do not automatically refetch it. |
| Clock and power | Seconds sit beside hours/minutes in matching type and theme colors, using the same wall-clock timestamp. The separate circular dial and its tick updates were removed. Decorative motion, video and clock scheduling pause when the display is off and resynchronize on wake. |
| Layout | Fixed portrait canvas, compact Today/Tomorrow columns, stacked all-day items, compact two-column chores and a shallow combined clock/weather header. No scrolling dashboard or lowered display resolution required. |

## Existing audio, camera and backlight

- **Speakers:** an initial quiet test was not heard; a later test was heard by the owner. This confirms usable audio output, not calibrated loudness, every audio route or browser media playback under every configuration.
- **Camera:** a live frame feed and sampling were verified. The local motion/wake helper processes small grayscale images in memory without recording or uploading them. Simulated sleep/wake/error behavior passed; reliable real walk-up wake still needs a physical check. Motion detection is not continuous human-presence detection.
- **Backlight:** 0 turns the panel off; 1 was a usable low setting on this unit. Phone-controlled brightness and display off/on behavior were checked. A dark panel is therefore not, by itself, evidence of GPU failure.

## Researched alternatives, not completed fixes

| Option | Why it is relevant | What remains |
| --- | --- | --- |
| NXP vendor graphics stack and G2D Weston | Uses the separate 2D engine for conversion, scaling, rotation and composition, reducing 3D-GPU work. | Requires a compatible vendor kernel driver, userspace libraries and NXP-patched compositor; not a drop-in Cage flag. |
| NXP Chromium and Toradex ARM64 package | Vendor builds provide GLES/V4L2 integration for their supported BSPs. | **Source-verified decoder mismatch here.** Examined builds exclude the stateless Hantro backend needed by the current kernel; no vendor installation was attempted. |
| New WPEPlatform | Removes GTK; DRM backend can also remove the separate compositor. | Must handle this display's formats and rotation and verify visible presentation. No claimed FPS gain. |
| Native GStreamer display path | Removes web-page/toolkit video integration overhead. | Does not by itself provide the calendar/chores dashboard; Wayland may still compose, and NV12 cannot directly scan out through the current RGB-only display path. |
| Hardware performance counters / hidden Gallium HUD | Could investigate cycles, stalls and per-context work. | Kernel PMR sampling pauses/restarts command execution; HUD hook coverage and counter-wrap/aggregation need validation. Not used for the occupancy result above. |

NXP documents G2D color conversion and right-angle rotation, and its Weston G2D renderer. Stock Weston is not equivalent. [NXP Graphics Guide](https://www.nxp.com/docs/en/user-guide/UG10159.pdf), [Mini BSP integration example](https://www.ezurio.com/documentation/buildroot-2023-08-release-for-i-mx-platforms)

The mirror's live Hantro decoder advertises `S264` (H.264 parsed slice data) and stateless H.264 controls. NXP's 129 recipe and current `wrynose-6.18.54-2.2.0` recipe instead enable `use_linux_v4l2_only=true`; their patches exclude the stateless decoder sources, `H264_SLICE` input format and backend construction. Despite its name, that build option does not enable this upstream Request-API path. NXP describes its vendor Hantro implementation as a V4L2 kernel driver plus a daemon and Hantro userspace library. [129 recipe](https://github.com/nxp-imx/meta-imx/blob/walnascar-6.12.20-2.0.0/meta-imx-sdk/dynamic-layers/chromium-browser-layer/recipes-browser/chromium/chromium-ozone-wayland_%25.bbappend#L57), [129 decoder patch](https://github.com/nxp-imx/meta-imx/blob/walnascar-6.12.20-2.0.0/meta-imx-sdk/dynamic-layers/chromium-browser-layer/recipes-browser/chromium/chromium-ozone-wayland/0102-V4L2VideoDecoder-Add-macro-use_linux_v4l2.patch), [current recipe](https://github.com/nxp-imx/meta-imx/blob/wrynose-6.18.54-2.2.0/meta-imx-sdk/dynamic-layers/chromium-browser-layer/recipes-browser/chromium/chromium-ozone-wayland_%25.bbappend), [current decoder patch](https://github.com/nxp-imx/meta-imx/blob/wrynose-6.18.54-2.2.0/meta-imx-sdk/dynamic-layers/chromium-browser-layer/recipes-browser/chromium/chromium-ozone-wayland/0101-V4L2VideoDecoder-Add-macro-use_linux_v4l2.patch), [NXP VPU manual, §1.2](https://www.nxp.com/docs/en/reference-manual/RM00294.pdf#page=2)

A ready-made Toradex ARM64 package, Chromium `117.0.5938.132-2+toradex1`, was found, but its build rules and patches make the same exclusion. Extracting it alongside Mesa cannot restore a decoder backend removed at compile time. No vendor packages were installed because this mismatch was established from source. This rejects those supplied builds as unchanged hardware-decoding fixes; it does **not** establish that replacing the kernel/vendor stack is necessary. Stock 150 subsequently selected the existing stateless decoder when its feature was enabled, as recorded above. [Toradex ARM64 build rules](https://github.com/torizon/chromium-imx-deb/blob/d562491c673ef5a8b2f57a23c4f7b8191344b244/debian/rules#L63-L65), [decoder exclusion patch](https://github.com/torizon/chromium-imx-deb/blob/d562491c673ef5a8b2f57a23c4f7b8191344b244/debian/patches/v4l2/0103-V4L2VDA-Add-macro-use_linux_v4l2.patch), [package version](https://github.com/torizon/chromium-imx-deb/blob/d562491c673ef5a8b2f57a23c4f7b8191344b244/debian/changelog#L1-L10)

A reported Mini portrait-display Chromium problem was solved with double-buffer compositing after native GStreamer already worked. This is useful evidence that browser integration can be the issue, but not a WebKit fix or a reason to copy vendor flags into a different build. [Complete solved report](https://community.nxp.com/t5/i-MX-Processors/1080p-video-playback-in-Chromium-freezes/m-p/1868043)

Current WPE's architecture and legacy-video-plane limitation are described in its [platform migration notes](https://wpewebkit.org/blog/2026-10-06-wpe-platform.html). NXP's [Chromium release notes](https://www.nxp.com/docs/en/release-note/RN00210.pdf#page=61) and [native GLES2 patch](https://github.com/nxp-imx/meta-imx/blob/walnascar-6.12.20-2.0.0/meta-imx-sdk/dynamic-layers/chromium-browser-layer/recipes-browser/chromium/chromium-ozone-wayland/0007-Enable-native-GLES2-for-Ozone-wayland.patch) document the vendor route.

## Exact hardware manuals and community projects

The live device tree identifies `lululemon,mirror-v1.1` and `fsl,imx8mm`. Live Etnaviv IDs are GC600 revision 4653 and GC520 revision 5341. These match the Mini's GCNanoUltra 3D and GC320 2D names in the [original upstream identification](https://lkml.iu.edu/hypermail/linux/kernel/2004.3/08070.html). No public manufacturer schematic or service manual for this exact lululemon carrier board was found. The processor documentation and [community board reference](https://github.com/ikiiftekhar2/lemonademirror/blob/main/docs/hardware-reference.md) serve different purposes.

Relevant graphics, display and decoder sections of the official 5,319-page [IMX8MMRM Rev. 3 reference manual](https://www.nxp.com/docs/en/reference-manual/IMX8MMRM.pdf) were inspected, not every page:

| Section / printed page | Relevant finding |
| --- | --- |
| 14.3.1.1 / 4337; Table 14-8 / 4339 | 3D has one vec4 shader and a 64-bit AXI interface. |
| 14.2.1.1 / 4323; Tables 14-1 and 14-3 / 4325-4328 | Separate 2D engine has four pixel pipes, a 128-bit AXI interface, NV12 input and rotation/blending support. This is not a fourfold application-speed prediction. |
| 14.2.2.4.13 / 4335 | Filter-blit alpha blending is unsupported; operation combinations matter. |
| 13.3.2.2 / 3927 | eLCDIF requires raster buffers, not tiled scanout. |
| 15.2.2 / 4350 | G1 supports H.264 Baseline/Main/High through level 4.1. |

[NXP Graphics User's Guide UG10159 Rev. 11.1, section 11.3.2.2, page 85](https://www.nxp.com/docs/en/user-guide/UG10159.pdf#page=85) documents a Weston G2D renderer that offloads composition from the 3D engine. This is a vendor-stack integration, not a switch for the installed Cage compositor.

**New live capability check:** `modetest -M mxsfb-drm -p` exposes primary plane 33 and unused overlay plane 35. Both accept LINEAR RGB; the overlay also accepts AR24 transparency. Neither advertises NV12 or rotation. The active mode remains 1920 x 1080 at 60 Hz, with native portrait UI unchanged. This corrects any single-plane assumption; it does not establish successful overlay playback.

wlroots 0.18.2 has optional libliftoff and an explicit output-layer API, but Cage 0.2.0's scene-rendering path does not assign those layers. More fundamentally, Cage currently receives video and UI already combined into one WebKit/GTK buffer. A backend flag cannot separate them. [wlroots backend](https://raw.githubusercontent.com/live-clones/wlroots/0.18.2/backend/drm/drm.c), [Cage frame handler](https://raw.githubusercontent.com/cage-kiosk/cage/v0.2.0/output.c), [layer example](https://raw.githubusercontent.com/live-clones/wlroots/0.18.2/examples/output-layers.c).

A bounded experiment subsequently adapted that layer example in a private Cage build; its results are recorded below. A live transparent browser would still need normal GTK handling rather than broadening the retained opaque-only optimization.

### Hardware overlay: cached transparent UI capacity test

The original-board hardware overlay was exercised with a private Cage 0.2.0 build and the installed wlroots 0.18.2/libliftoff libraries. No compositor or graphics package was installed or replaced. A startup-only guard was corrected after the initial control rejected GStreamer's not-yet-fullscreen window; that aborted launch supplied no performance result. The corrected guard waits at most 15 seconds for exact geometry and remains strict throughout measurement.

The UI was captured from the actual dashboard at **1080 x 1920**, using WebKit's transparent snapshot option. Calendar, chores, quote and pill styles were checked around capture. All four outer pill interiors matched their DOM colors and alpha; 328,470 pixels were fully transparent, 1,722,435 fractional-alpha, and 22,695 opaque. The image was rotated once, without scaling, into a **1920 x 1080 AR24 LINEAR** buffer. The entire first physical row was transparent. The existing **540 x 960, 24-fps baked Ocean asset** was unchanged; native display/UI resolution must not be confused with source-video resolution.

| Matched 15-second arm | Advancing buffer presentations/s after initial 5 seconds |
| --- | ---: |
| Video-only control before | 18.1074 |
| Video plus cached transparent UI on hardware overlay | 17.3403 |
| Video-only control after | 18.0199 |

These counters associate damaged client buffer attachments with hardware-completed output presentations. Raw commit sequences, buffer generations and hardware timestamps were retained for audit. They are stronger than browser callbacks, but do not independently identify decoded PTS or prove that every buffer contains different pixels. They also differ from earlier GTK redraw counters, so the table must not be used as a direct percentage gain over the earlier 15.8 GTK updates/s.

**Actual overlay use was verified:** all 265 treatment commits accepted the output layer; plane 35 repeatedly scanned the same AR24 framebuffer, while plane 33 carried changing XR24 video composition. The controls verified plane 35 disabled. No software fallback path existed for the cached UI. Native scanout stayed 1920 x 1080 at 60 Hz, with the original 90-degree portrait transform and scale 1. All three receipt audits passed, and each arm restored the normal dashboard with the 17 protected files unchanged.

**Result:** the hardware overlay works, but this split path did not reach 24 fps. The treatment was about 4% below the bracketed video-only controls. The remaining limit is already present in this particular native-video/compositor path; the experiment does not isolate conversion, rotation, GPU execution, synchronization or scanout scheduling. This is a capacity test using a frozen clock and meeting pulse, not a production replacement for live calendar/chores updates.

Straight alpha was selected explicitly from related eLCDIF documentation. Pixel alpha and actual AR24 assignment were verified, but the exact Mini blend equation and physical appearance were not independently confirmed by an observer during this run. No appearance approval or full live-dashboard 24-fps claim is made. The private prototype, exact source patch, bounded controller, alpha checks and receipts remain in `.verification/hardware-overlay-v1/`; the normal production compositor and transparent UI were retained.

Related original-board projects were also checked:

- [LemonadeMirror](https://github.com/ikiiftekhar2/lemonademirror) documents Linux and the existing peripherals on this board family. Its README explicitly distinguishes working hardware decoding from unsmooth panel playback.
- [jmurzy/mirror1.1 GUI guide](https://github.com/jmurzy/mirror1.1/blob/main/docs/gui.md) reports Cage/Chromium and user-confirmed YouTube video/audio, without a measured equivalent translucent-dashboard frame rate.
- [Glass Panes Mirror Linux](https://github.com/git-nimrod/glass-panes/tree/main/mirror-linux) documents an original-board Home Assistant kiosk. Its optional native video is above the page; that differs from video beneath translucent widgets.

These projects establish substantial prior work and should be credited. No matching published 24-fps transparent-dashboard result was found in the reviewed sources; that is not a claim of being first or unique. Their unrelated historical frame-rate figures are not controlled comparisons with this dashboard.

### Native video: locating the 18 fps limit (2026-12-10)

The overlay experiment exposed an approximately 18-fps limit even with the browser absent. This follow-up used a private Cage 0.2.0 build with the **unchanged stock scene-commit and frame-done calls**, plus bounded in-memory observation. No renderer, output test, output layer, readback, resolution reduction or forced frame scheduling was added. The normal dashboard returned after each arm; the visually confirmed GLMemory route (`WEBKIT_GST_DMABUF_SINK_DISABLED=1`), GTK fix and transparent pills remain the production configuration.

Native display/UI remained **1080 x 1920**, physical scanout **1920 x 1080 at 60 Hz**, transform 90, scale 1. The approved **540 x 960, 24-fps baked Ocean asset** was unchanged. The native pipeline was `v4l2slh264dec ! glimagesink sync=true`. Actual process maps confirmed system Mesa 25.0.7 in Cage and private Mesa 26.1.6 in GStreamer; a child-only wrapper does not update Cage's driver.

Each arm measured at least 15 seconds, excluding the first 5 seconds for the reported rate. Successful stock output commits were associated with the damaged native attachment generation and hardware presentation timestamp. These are advancing-buffer presentations, not decoded PTS/pixel identity measurements.

| Native-only arm | Advancing presentations/s | Stock scene call, mean | Return to hardware presentation, mean |
| --- | ---: | ---: | ---: |
| Normal atomic backend, before | 18.0200 | 0.784 ms | 54.493 ms |
| Forced libliftoff backend | 18.2402 | 0.888 ms | 53.609 ms |
| Normal backend, `ignore-alpha=false` | 18.0481 | 0.769 ms | 54.339 ms |
| Normal atomic backend, after | 18.0104 | 0.755 ms | 54.560 ms |

The no-blend setting was only 0.18% above the bracketed control mean; libliftoff was 1.25% above it in one short arm. Neither approached 24 fps, and neither was retained. The original custom overlay code is not required to reproduce the limit. The source-informed blending hypothesis was reasonable but did not deliver a meaningful improvement. No physical appearance equivalence is claimed for that rejected candidate.

Incoming damaged attachments arrived every approximately **41.66 ms (24/s)**. The stock CPU-side scene call returned in under 1 ms; hardware-present notification delivery added only approximately **0.27 ms**. Hardware presentation intervals were principally **50 and 66.7 ms**. This locates the dominant elapsed interval after submission, not in CPU scene traversal or late delivery of presentation callbacks.

#### Separate GPU completion from display waiting

A second bounded capture reused the existing completion observer, without the command-stream-reading submit profiler. It queried returned Etnaviv fence IDs asynchronously with `ETNA_WAIT_NONBLOCK`; it did not force rendering, block on the GPU, read pixels or change command buffers. Both Cage and GStreamer were observed.

The first attempt was rejected: GStreamer's driver initialization reported `ENOSYS`, the completion helper could not resolve its forwarding target in that load configuration, and no GStreamer completion records were produced. Explicitly preloading the **same installed libdrm** after the helper corrected forwarding. An otherwise matched observer-only control also preloaded that library. This was confined to temporary native test overrides; it is not a production setting or a GPU-performance result.

The corrected sampled run measured **18.0482/s**, versus **18.0105/s** in its matched control. All **189** steady-window presentations associated with exactly one Cage GPU submission inside the corresponding unchanged scene-call interval. The completion bounds were derived conservatively from the last busy query's entry through the first ready query's exit:

| Portion after the stock call returned | Mean bounded elapsed time |
| --- | ---: |
| Until Cage's GPU submission completed or retired | **41.05-43.09 ms** |
| From that completion to hardware presentation | **11.37-13.41 ms** |

The completion brackets averaged about 2.04 ms; maximum approximately 6.16 ms. One of the 189 polling brackets straddles hardware presentation, so a strictly positive post-completion wait is not established for every individual frame; the mean bounds retain that uncertainty. No sample/pending drops, query/submit errors, or ready-first records affected these matched Cage samples. The GStreamer file has a stale final aggregate header, which is disclosed rather than treated as a clean shutdown receipt; its complete individual records remain available. Polling overhead and both process traces are preserved with the receipts.

**Conclusion:** most of the approximately 54 ms post-submit interval is spent before the compositor's GPU work/dependencies finish. The remaining interval is consistent with waiting for the next 60-Hz refresh. This is not a 54-ms CPU call, a universal browser cap, or evidence of 41-43 ms of pure shader execution: completion latency includes GPU queueing and dependencies. Exact wlroots 0.18.2 and Linux 6.18 source inspection found no deliberate fixed three-vblank delay in this path.

The confirmed native route draws a full-screen frame in `glimagesink`, then Cage draws it again with the portrait output transform. Final GStreamer caps indicate external-OES texture passthrough, so an additional steady conversion render pass must not be assumed merely from `glcolorconvert` appearing in the pipeline. This led to testing direct decoder NV12 DMA-BUF delivery to Cage through `waylandsink`, eliminating the intermediate player render. The following section records that separate experiment.

Receipts and reviewed helpers are retained under `.verification/native-path-v1/`, including raw native/stock-call/presentation samples, paired completion bounds, loaded-library evidence, actual backend startup proof and recovery reports. Four corrected basic arms passed independent recomputation. An initial run without backend log proof and the failed completion-probe attempt are retained as excluded diagnostics. All arms used fresh hashes of 17 protected production files; no candidate was installed permanently.

### Direct decoded NV12 with cached transparent UI (2026-12-10)

**Two corrected direct-video runs reached 23.98 advancing hardware presentations/s with the approved transparent pill image on a hardware overlay.** The matched `glimagesink` control reached 17.31/s. This is a useful native rendering path, not a completed replacement for the live WebKit dashboard.

All three arms kept the same existing **540 × 960, 24-fps baked Ocean file**, the same freshly captured transparent UI image, and native **1080 × 1920** dashboard geometry. Physical output remained **1920 × 1080 at 60 Hz**, transform 90 and scale 1. The native UI image was rotated once into a 1920 × 1080 AR24 LINEAR buffer with no resampling. Clock, pulse, calendar and chores in that image were static for the bounded comparison. Native display resolution does not mean the source video was 1080p in this test.

The initial capability check found no NV12 import support in Cage's system Mesa 25 path. Selecting the existing private Mesa 26.1.6 **before Cage starts** exposed NV12 on the actual GC600 device. Process maps verified private Mesa in Cage for both the direct and GL arms; merely applying the wrapper to the video child would not establish this. Actual `waylandsink` display caps advertised NV12, and the selected direct-video surface delivered two-plane LINEAR NV12 DMA-BUFs to Cage. GStreamer logs identify their `v4l2codecallocator` origin. The direct player did not map the EGL/GLES/gallium libraries used by the GL control.

The direct route was `v4l2slh264dec ! video/x-raw(memory:DMABuf),format=DMA_DRM,drm-format=NV12 ! waylandsink fullscreen=true sync=true`; the control used the same decoder with `glimagesink sync=true`. Both used the same private Cage candidate, libliftoff, output mode and cached UI. An initial direct launch was rejected because the decoder's storage width was 544 rather than 540. The corrected guard allows only observed 540/544 storage while requiring the visible source rectangle to remain exactly `(0,0,540,960)` and the destination 1080 × 1920. Padding is not a resolution change, and the rejected launch contributes no FPS result.

Each corrected arm ran for 15 seconds, excluding the first 5 seconds. Rates below were independently recomputed from integer hardware timestamps and selected-video attachment generations:

| Corrected arm | Advancing hardware presentations/s | Mean interval | Advancing samples in steady window |
| --- | ---: | ---: | ---: |
| Direct NV12, first run | **23.9805** | **41.700 ms** | 242 |
| Direct NV12, repeat | **23.9802** | **41.701 ms** | 242 |
| Matched GL player control | 17.3142 | 57.756 ms | 175 |

The mean direct result is **38.50% higher** than the matched control. Incoming video attachments remained approximately 24/s in all three runs. Every raw presentation receipt carried both `HW_CLOCK` and `HW_COMPLETION`; rates are not inferred from JavaScript, GTK ticks or media-clock progress. Each direct run recorded 362 advancing presentations with no duplicate or skipped generations between its presented frames. The GL control recorded 261 advancing presentations and 101 skipped generations. A final submitted frame can remain pending when a bounded arm ends; these counts do not claim that every submitted input was displayed.

Actual hardware layering remained intact: every real commit accepted the UI layer—363 commits in each direct run and 262 in the GL control. Eight checks per arm found the same AR24 overlay framebuffer, with the primary plane carrying XR24. The shared cached UI contained 328,470 fully transparent, 1,721,402 fractional-alpha and 23,728 opaque pixels. This removes the browser from the measured scene but preserves its captured pill transparency and native pixel layout; no opaque-panel substitution or software UI fallback was accepted.

The useful result is removal of the intermediate full-screen player render. It is **not direct NV12 KMS scanout**: Cage still samples/converts the video and applies portrait rotation into the RGB primary framebuffer. The logs and original DMA-BUF metadata establish the imported video route; they do not time every driver-internal operation or prove decoded-PTS/pixel uniqueness. Output `ZERO_COPY` flags alone would not prove direct-client scanout on this backend.

Each measured arm restored the ordinary WebKit dashboard, with all 17 protected files unchanged and all four services active. The production video flag remains `WEBKIT_GST_DMABUF_SINK_DISABLED=1`; neither the native prototype nor compositor-level Mesa selection was promoted. The subsequent requested Today/Tomorrow divider removal is an independent CSS edit made after these timing runs. Its fresh capture belongs to the later appearance preview, not this FPS comparison.

A separate 90-second appearance-preview run then completed with the freshly captured divider-free UI. Its receipts recorded four accepted natural end-of-stream seeks, no compositor failures, and all 2,164 commits accepting the UI overlay. It returned automatically to the normal dashboard with the protected files unchanged; normal Ocean media time advanced through another loop afterward. This establishes bounded loop operation, not a long-term reliability result. The looping preview is labeled separately and is not included in the 15-second benchmark.

**At this cached-UI stage, physical appearance confirmation and production integration remained pending.** The owner was away during the longer preview. The frozen UI tests did not demonstrate live clock/pulse cost, changing calendar/chores buffers or style switching. The following section records the separate live integration. Private receipts, exact source hashes, immutable UI hash, capture checks and independent recomputation are retained under `.verification/direct-decoder-v1/`; screenshots and calendar metadata must not be published in the release.

### Live native video and hardware UI integration (2026-12-10)

**This path was initially activated, withdrawn for missing UI pixels, then corrected and retained after separate actual-pixel and service-restart checks.** It keeps the original board, native 1080 × 1920 geometry and the same 540 × 960 at 24-FPS video asset. No Windows OS changes or additional public web-asset edits were needed for this integration. The [canonical source and activation history](../hardware-tools/linux/live-dashboard-v1/README.md) remains a device-specific reference, not a published release or complete boot image.

The native player keeps strict decoded NV12 DMA-BUF delivery to `waylandsink`. Private Mesa 26.1.6 is selected before the modified Cage compositor; the normal renderer's system-Cage/private-browser-Mesa boundary is preserved for fallback. Cage still converts/rotates the video into the RGB primary framebuffer. A second Wayland socket exposes a renderer-free compositor for a mapped, transparent GTK/WebKit UI. That UI supplies physical 1920 × 1080 premultiplied ARGB SHM; changed pixels are converted into straight-alpha AR24 for the hardware overlay. This is live UI, not periodic screenshot replacement, and is not direct NV12 scanout or a claim of no GPU work.

The first live prototype spent excessive CPU time converting all 2,073,600 UI pixels whenever GTK reported full-surface damage, limiting video to roughly 10 FPS. The candidate optimization compares the current raw UI against a bounded previous-image cache, skips equal rows/chunks, and converts only changed spans. Each of three overlay buffers accumulates stale damage; selected or consumer-locked buffers remain immutable. Independent requested frame callbacks let UI loading and the clock progress even before video starts or while it is deliberately paused. The browser Ocean script is privately blocked to avoid a duplicate decoder; clock, calendar, chores, quote, SSE and pulse logic remain application code. That logic continuing to run did not establish correct persistent displayed pixels.

| Evidence | Result | Scope |
| --- | --- | --- |
| V5 raw window, geometry-relative seconds 10–110 | **23.986318852 advancing video presentations/s**, 2,398 unique advancing generations, zero skipped generations between counted presentations | Every counted raw record has `HW_CLOCK` and `HW_COMPLETION`; 100 repeated-video/UI-only presentations excluded |
| V5 unique-video intervals | Mean **41.6904 ms**; p95 **50.365 ms**; p99 **66.346 ms**; maximum **83.326 ms** | Approximately 33/50-ms alternation is expected for 24-FPS content on a 60-Hz output; occasional longer intervals remain in the result |
| V5 UI workload | Approximately **1 clock/UI update/s** | Full dashboard pixel integrity was not established and subsequently failed; does not qualify a complete dashboard or continuously pulsing meeting |
| V4 heavier animated UI | Approximately **26 UI updates/s** with **23.95 video updates/s** from aggregate counters | Raw ring was not captured before the wrapper deadline; not a raw cadence comparison or complete-UI performance result |

The V5 raw ring covered the whole selected window without wrapping. The calculation is `(2398 - 1) / 99.931966 seconds`. These remain valid advancing-video timing records, not a decoded-PTS/pixel-identity proof or full-dashboard qualification. V5 later ended during an intentional style transition; its teardown contains UI-unmapped/video-surface-disappeared failures after the analyzed window. Those records are retained. The earlier video measurement does not turn the entire run into a successful bounded completion or overcome the subsequent missing-UI finding. Source now emits bounded raw rings once on either completion or controlled shutdown, preserving the termination label.

Separate functional and V6 lifecycle trials established:

- **Clock:** 116 DOM samples, zero wall-time mismatches and a minute rollover; clock updates continued while native video was paused.
- **Chores:** temporary add/complete/delete changes reached the DOM in under 0.56 seconds without a page reload or forced refresh. The application uses its existing SSE route. This did not establish visible chore pixels. The test chore was removed and owned motion fields restored; unrelated settings were not overwritten.
- **Motion:** lively/subtle rates and pause/resume passed.
- **Backlight:** the same application API used by the phone switched actual brightness off and on successfully. The first test had written sysfs directly while the presence service also controlled brightness and failed to observe the off state. That failed test is retained; corrected API-driven checks passed. This is not a new physical walk-up detection certification.
- **Styles:** Base, Cyan, Cinematic and Amber selected the normal renderer; returning to Ocean selected the native renderer.
- **Recovery:** killing the native player caused normal-dashboard fallback. Leaving for Base and returning to Ocean retried native playback successfully.

The historically activated root-owned Cage binary SHA256 is `21dd94b50ff6d4d601bdf66bb2d87dc6df54f80f7108d1e3f57e3abd40eb9228`, from `/usr/local/lib/family-mirror/live-dashboard-v1/`. The late persistent override left the original unit and graphics drop-ins intact. Its keep check initially passed more than 60 seconds of KMS counters above 23 advancing video presentations/s, process health, API geometry and all four active/enabled services. The 300-second timer was stopped after that kept receipt. Those gates omitted persistent UI pixel verification, so the acceptance was insufficient and was subsequently withdrawn. That historical kept receipt does not prove the later corrected activation; its separate checks are below.

At this stage the supervisor used native Ocean only for that style and had tested process fallback, log bounds and run retention. Those safeguards could not detect a still-running renderer with missing content, so the corrected activation also required actual-pixel verification. Private runtime receipts remain under `.verification/live-dashboard-v1/`; no screenshots, private calendar data or credentials belong in the public source bundle.

#### Withdrawal and software repaint investigation

After the owner reported that only the clock was visible, comparison of actual UI SHM and selected overlay-plane pixels confirmed missing calendar/chores. A WebKit API snapshot still contained the complete page; it was not a faithful check of the buffers being displayed. Moving the host's explicit transparent clear from the parent window to WebView draw did not fix the issue. Removing that host clear also failed to establish persistent complete UI. Both diagnostic trials are retained as unsuccessful, without promoting their code.

The pinned [WebKitGTK 2.54.3 renderer](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebKit/WebProcess/WebPage/CoordinatedGraphics/NonCompositedFrameRenderer.cpp) clears the transparent canvas before damage-only painting. [Its swap-chain implementation](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebKit/WebProcess/WebPage/CoordinatedGraphics/AcceleratedSurface.cpp) retains targets and accumulates damage since each target's previous use. The early global clear destroys the pixels outside that damage. Removing only this call preserves the later damage-local Src clears and full-paint path for initial/invalid buffers; it does not introduce periodic whole-page repainting.

Official Debian symbols matching the installed ELF build ID and disassembly identify the unique early call at `0x146b410`, original AArch64 word `97ffee43`. The diagnostic substitutes a NOP in a private exact-build library copy. Original SHA256: `683b51f8a5edae2a8e0d27c1584e4e161826c49f3c76fffd06a480dda4b9e5e4`; corrected copy: `d3375b29e994a20a4b240c9480c8b706f7d0bdf4b4fc6e0e8cc0167d03041b06`. The actual test WebKitWebProcess mapped the corrected ELF. This is a device/build-specific diagnostic; the installed system library is untouched and this is not an upstream-release claim.

The corrected bounded test verified complete actual incoming SHM and selected plane-35 content before a temporary chore, after adding it and after deletion. The chore region after deletion exactly matched its baseline hash; alpha coverage remained, no page reload occurred, the test chore was cleaned up, and the investigator inspected the actual overlay image with all calendar/chores/time sections visible. The 180-second trial completed; its 120-second aggregate progress reported **23.9848 advancing video presentations/s**, but raw-ring output was not captured. Do not present that trial as a newly recomputed raw cadence distribution.

Permanent restart verification then retained all sections in two actual display-buffer captures six seconds apart, verified ancestry of the WebKit process mapping the private corrected ELF, observed a clock rollover with zero mismatches, and reported **23.975/s** post-start video progress. The owner confirmed that all UI looked right, and the corrected activation was kept. This activation remained Ocean-only; Cinematic was restored as the selected style. These checks address the earlier acceptance omission, but do not establish reboot recovery, long-term reliability, uniform frame spacing or continuous-pulse raw performance. Private images/calendar data are excluded from public reports.

## Recent loop and style checks

**Ocean loop continuity:** a later raw hardware-presentation trace covers eight native loop joins at rate 1. After startup it averages **23.9802 advancing presentations/s**, with zero skipped input generations. In seconds 5–164, the maximum interval is **67.048 ms**, with none above 83.33 ms. Each join's surrounding window stays within the ordinary run's maximum. The existing 540 × 960, 20-second asset and loop logic were retained. This is a bounded continuity result; the eventual surface disappearance was the intentional switch to Cinematic, not a successful whole-run completion claim.

**Cyberpunk Retro candidate:** the new baked 540 × 960, 24-FPS, 16-second background passed the same direct NV12/native UI path. At 120.17 seconds, hardware-presentation counters reported **23.9795 advancing presentations/s**, zero skipped generations and 122 UI-only/repeated-generation presentations excluded. The player recorded nine loops. Native 1080 × 1920 UI, fractional-alpha overlay content, and complete time/calendar/chores pixels were retained before/add/after-delete; deletion restored the chore region exactly. The bounded controller completed and restored its baseline. The later permanent activation is recorded separately below. The log lacks the raw presentation ring, so no video-only percentile, worst interval or exact loop-join cadence is inferred from it.

**Cyberpunk retained activation:** the guarded permanent update passed a fresh service restart, video progress checks beyond 60 seconds and again at 120 seconds, and two actual complete translucent SHM/plane-35 captures six seconds apart. The WebKit process ancestry matched the same corrected private library, and protected hashes stayed unchanged. The keep decision was recorded. The permanent run's independently analyzed 10–100-second raw window reached **23.97983 advancing presentations/s**, mean **41.7017 ms**, p95 **50.368 ms**, p99 **66.4765 ms** and maximum **67.042 ms**, with zero skipped video generations; aggregate progress remained **23.9826/s** through 120.236 seconds. This is a service-restart result, not a board-reboot or long-term reliability claim.

**Cinematic lines:** the old bright SVG trails had been deliberately frozen to avoid full-display repaint. Twelve small HTML highlights now move along the static tracks in Lively mode, using transform-only animation and existing resize/style geometry updates. All 12 changed transform over 1.3 seconds on the physical mirror's WebKit. Existing small flutters remain animated. Other styles and Subtle do not receive these runners; motion-off, sleep, dialogs and reduced-motion gates remain intact.

**Amber waves:** decorative border rails, outlines, flutters and dial motion were removed. Two small radial-gradient patches inside each of the header, calendar and chores pills provide six slow transform-only waves over static warm fills. All six advanced in physical WebKit. Reading text, calendar-owned event edges and the functional next-meeting pulse remain. There is no per-frame DOM update, animated full-panel gradient or new blur filter. Neither style check establishes physical FPS or GPU allocation.

Public source and appearance contracts are in [Cinematic](../design-presets/fui-cinematic/STYLE.md), [Amber](../design-presets/fui-amber/STYLE.md), [Cyberpunk Retro](../design-presets/cyberpunk-retro/STYLE.md), and the [native runtime](../hardware-tools/linux/live-dashboard-v1/README.md). Private calendar images and raw device receipts stay outside the public source bundle.

## Native overlay wrapping correction (2026-12-11)

The visible mask wrapped only on the fast native path; the ordinary WebKit renderer aligned correctly. Source screenshots and framebuffer readbacks were already aligned, and DRM reported offset zero. The remaining address change occurs inside `mxsfb_plane_overlay_atomic_update()`: the pinned driver adds 64 bytes before programming the overlay. At four bytes per pixel, that corresponds to 16 physical pixels, with the displacement rotated vertically in portrait. [Linux 6.18.60 source](https://github.com/gregkh/linux/blob/v6.18.60/drivers/gpu/drm/mxsfb/mxsfb_kms.c#L511-L541)

The retained userspace correction adds a zeroed 64-byte backing prefix and copies dirty UI spans after it. An extra backing row provides space; the exposed 1920 × 1080 AR24 framebuffer, pitch 7680, offset zero, full-resolution UI, alpha guard and video route remain unchanged. Physical confirmation with the mask present established the fix on this device. It does not prove that primary-video pixels moved, nor establish a controller FIFO fault.

The successful production restart reported **24.004 advancing video presentations/s** after warm-up at 60 seconds, with zero skipped generations and verified planes. A later Deep Sea session with the accepted 12px inset mask reported **23.9822/s** and zero skipped generations. No new reboot, long-term soak or per-frame cadence claim follows. The video source remains 540 × 960 while the UI/display remain native resolution.

An overlay-disabled comparison could not establish alignment because the owner needed the mask as a reference. Its first implementation also failed before presentation due to a registered-layer state omission; that rejection was corrected and is not a display-performance result. The [complete fix guide](DISPLAY_WRAP_FIX.md) records these limits, installation steps, prefix-aware readback and kernel-change revalidation.

## Reproduce the reasoning without repeating the dead ends

1. Record the exact board, GPU revision, kernel, Mesa, browser, compositor, video and output mode. Keep native resolution and the scene constant.
2. Verify the real renderer and loaded driver in the process doing playback, not only the launcher. Establish final decoder/sink caps and distinguish CPU fallback from hardware operation.
3. Check visible motion and multiple loops. Record presentation feedback where available; label callback and frame-clock counters as proxies.
4. Change one scoped variable. Match warm-up and measurement windows, retain a control, and restore the baseline after an inconclusive result.
5. Verify absence of temporary helpers/settings after recovery. Do not turn a diagnostic preload or an old browser into a default without separate validation.
6. Separate application correctness, decoder throughput, composition cost and presentation. A successful result in one layer does not prove the others.

The source archive contains preparation notes and tested helper sources, not yet a complete release installer. Its [canonical Linux startup files](../hardware-tools/linux/README.md) record the normal-renderer fallback, permanent GTK integration, and the separately [corrected native Ocean integration](../hardware-tools/linux/live-dashboard-v1/README.md). Historical failure hashes and receipts remain available alongside the corrected activation evidence. Temporary GPU profilers and the bounded appsink audit helper remain excluded from normal startup.

Chromium 150 can use both this GLES2 GPU and the existing stateless hardware decoder, but its completed native-resolution comparisons remain choppy. The native path removes the expensive intermediate player draw; its exact-build software repaint correction passes complete-UI pixel checks and is retained after service restart. There is no measured universal browser FPS cap and no evidence that Linux is intrinsically unable to play video on the board. A usable dashboard requires both the performance and the correct pixels.
