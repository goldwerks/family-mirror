# Ocean video preparation

**Measured candidates, December 10, 2026.** Offline encoding, decoded-frame
checks and bounded device comparisons passed. Actual stateless hardware-decoder
allocation was confirmed for all three clips. Production selection and final
fallback checks are not yet recorded as complete. No script installs software,
changes services or replaces production media. See the [measured comparison](../../docs/GRAPHICS_INVESTIGATION.md#ocean-tint-and-smaller-background-video)
for GTK rates and their presentation limits.

## Inputs and variants

The original remains immutable: SHA256
`8dc6251a0e47f3bc87358b44ab2f25d7acd939d105b9307c26d2d153b0fb41c5`,
11,284,524 bytes. It is H.264 High/level 4.0, yuv420p, limited-range BT709,
1080 × 1920, square pixels, 24 fps, 480 frames and 20 seconds, without audio.
The scripts reject a different original. Video files and private device logs
are not included in this source bundle.

| Candidate | Video size | Purpose | Encoded bytes |
| --- | --- | --- | ---: |
| `ocean-roundtrip-control.mp4` | 1080 × 1920 | Same RGB roundtrip and encoder, with the existing CSS tint retained during playback | 30,852,874 |
| `ocean-tint-baked.mp4` | 1080 × 1920 | Bake the exact static tint so its live overlay can be omitted | 28,499,333 |
| `ocean-tint-baked-half-blur25.mp4` | 540 × 960 | Separately requested smaller, partially softened background video | 8,804,735 |

Every candidate retains 24 fps, 480 frames and 20 seconds. **The dashboard stays
1080 × 1920 in all cases.** Only the third clip changes video resolution.

## Reproduce the preparation

1. Run [render-tint.py](render-tint.py) with the deployed Ocean CSS in the
   existing WebKitGTK 2.54.3 environment. It uses an ephemeral
   `Gtk.OffscreenWindow`, not the running dashboard. It extracts the four original
   gradients, captures a transparent native PNG, and checks viewport/DPR,
   dimensions and alpha. Its static offscreen acceleration policy does not
   change the kiosk. A failed capture stops rather than changing compositor or
   sandbox settings.
2. Run [encode-pair.py](encode-pair.py) using an existing FFmpeg with libx264.
   Outputs go into a fresh directory; existing files are never overwritten.
3. Run [compare-appearance.py](compare-appearance.py) to extract matching frames
   0, 120 and 360, calculate RGB PSNR/SSIM, and make side-by-side images. Inspect
   these as well as the numerical checks.

```text
python3 render-tint.py --css ocean.css --out tint
python3 encode-pair.py --ffmpeg /path/to/ffmpeg --original original-ocean.mp4 --tint tint/ocean-tint.png --out encoded
python3 compare-appearance.py --ffmpeg /path/to/ffmpeg --original original-ocean.mp4 --tint tint/ocean-tint.png --encoded encoded
```

The recorded build was FFmpeg 9.0.2 with x264 core 165 r3223 `0480cb0`. The
portable FFmpeg executable's SHA256 was
`3256173f3f8bffd7df12227c68adf68025edb1832273a9530688a7bb1ed8edec`.
Other builds may produce different bytes. All outputs use libx264, `slow`,
CRF 18, eight threads, High/level 4.0, yuv420p, two B frames, three references,
a 48-frame GOP with scene-cut insertion disabled, and explicit BT709/range
tags. The MP4 track timescale is 12288. x264 normalizes the requested minimum
key interval to 25; the no-scene-cut 48-frame maximum is recorded in its log.

Each output is fully decoded into frame checksums, validating size, pixel-buffer
length, 480 sequential frame timestamps and duration. `encode-report.json`
records the exact command arrays, input/output hashes, sizes and checks.

## Color and the exact blur blend

The captured PNG uses straight alpha, despite Cairo's premultiplied in-memory
surface. The bake converts limited BT709 YUV to full-range RGB code values,
uses `overlay=format=rgb:alpha=straight`, then converts to limited BT709 YUV420.
It adds no new gamma/transfer-function conversion. This follows this WebKit
path's sRGB-tagged external-OES texture rather than introducing linear-light
blending. [PNG alpha](https://www.w3.org/TR/png-3/#6AlphaRepresentation),
[WebKit texture tagging](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebCore/platform/graphics/texmap/coordinated/CoordinatedPlatformLayerBufferExternalOES.cpp#L208-L215),
[FFmpeg overlay options](https://ffmpeg.org/ffmpeg-filters.html#overlay)

For the third variant, the opaque tinted frame is Lanczos-downsampled to
540 × 960. The result is **75% sharp + 25% Gaussian-softened**, using sigma 3
at that resolution and three approximation steps:

```text
scale=540:960:flags=lanczos+accurate_rnd,format=gbrp,split=2[sharp][soft];
[soft]gblur=sigma=3:steps=3[blurred];
[sharp][blurred]blend=all_expr=0.75*A+0.25*B
```

This is the precise interpretation of “25% blur”; it is a blend weight, not a
25-pixel radius. The effect is entirely offline. The browser performs no live
Gaussian filter. Compared with another 540 × 960 video, it has the same decoded
buffer size and sampling dimensions. Softening may reduce compressed detail
and bitrate, but no independent GPU-speed benefit from blur is established.
The observed file-size reduction combines smaller resolution, tint and blur.

## Decoder compatibility and limits

libx264 produces ordinary H.264, not a decoder-specific format. The original
already uses the same High/level-4.0, 8-bit 4:2:0 format on the mirror. These
variants preserve that format rather than switching to 10-bit, 4:4:4 or a new
codec. GStreamer's `v4l2slh264dec` accepts parsed H.264 and prepares the request
controls/reference state required by the stateless decoder; libx264 itself is
not needed on the playback device. Actual `v4l2slh264dec` allocation was verified
after each source switch in this comparison; a different deployment should
verify its own hardware selection and negotiated import path. [GStreamer
decoder](https://gstreamer.freedesktop.org/documentation/v4l2codecs/v4l2slh264dec.html),
[Linux stateless interface](https://www.kernel.org/doc/html/latest/userspace-api/media/v4l/dev-stateless-decoder.html)

CRF 18 targets high quality, **not the smallest file**: the native outputs are
larger than the 11.28-MB original. Re-encoding is lossy; matching settings does
not make the bitrate or decoder workload identical across differently tinted
content. The full bake measured RGB PSNR 43.94 dB / SSIM 0.984906 against the
three original-plus-tint reference frames, and 43.83 dB / 0.984367 against the
roundtrip-control-plus-tint frames. These are sampled appearance checks, not
proof of smooth playback or a compression improvement.

Compare native control with live CSS tint against native baked tint with that
overlay disabled only for a displayed baked frame. Preserve the original
poster/error fallback and avoid double tinting. Test the smaller clip separately
so reduced video work is not mislabeled as the full-resolution overlay gain.
Use matching instrumentation, verify actual decoder/import behavior and loops,
then restore the selected appearance. The completed comparison measured
8.217358 GTK updates/s for the native control, 8.893347 for the native bake,
and 9.760753 for the smaller softened clip. These are not physical video FPS;
the linked investigation explains why WebKit's roughly 24/s video sample
counter is a separate measurement. The smaller softened derivative is retained in the app as a separate media asset. A subsequent 40.28-second uninstrumented production check measured 9.881 GTK updates/s, preserved native UI bounds, and observed two continuing loops; original media is unchanged. See the investigation guide for the removed pre-ready visibility rule and fallback limits.
