# Full-resolution background recipes

These are portable versions of the offline recipes used for the current mirror backgrounds: **1080 × 1920, 24 FPS, silent H.264 High level 4.0, YUV420, limited-range BT.709**. They keep the native detail of the source images rather than enlarging the former 540 × 960 files. Each output includes the approved black edge: 12px inset, 80px corner radius and 4px inward fade. The current app and native UI therefore disable their duplicate video mask.

All work is offline. No tool installs dependencies, downloads a source, changes the mirror or installs output into the application automatically. Build into new directories outside this recipe folder, inspect the results, then copy the final video/poster pairs as described in [media setup](../../docs/MEDIA.md). Preserve your old media until the new playback is verified.

## Requirements and edge

Use Python 3.11 or later and an existing FFmpeg with `libx264`, `ffv1`, `zscale`, `tonemap`, `xfade` and `gblur`. Procedural styles additionally need Node.js and Playwright with its Chromium browser already installed. The frame-by-frame renders and lossless intermediates can take substantial disk space; Jellyfish's final mode requires at least 20 GiB free before starting, in addition to downloaded sources and its roughly 4.7 GB HDR intermediate.

Commands below run from the repository root. Replace every `/path/to/...` with your own path. A Windows FFmpeg executable and absolute Windows paths also work when properly quoted by PowerShell.

```sh
python hardware-tools/media-fullres-v1/edge_mask.py generate --output-dir /path/to/new-mask
```

The dependency-free generator verifies dimensions, both symmetries, black outer rows/columns and the inward fade. The builders require its production `edge-overlay-1080x1920.png` hash. Other generated images are local verification fixtures, not runtime assets.

## Cyberpunk Retro and Digital Rise

The builder makes isolated copies of the existing procedural recipes and rerasterizes their vector artwork onto a full-size canvas with a 2× context transform. It bakes the edge after rendering. Both loops remain 16 seconds / 384 frames; their deterministic endpoint check remains enabled.

```sh
python hardware-tools/media-fullres-v1/build-backgrounds.py procedures --ffmpeg /path/to/ffmpeg --playwright /path/to/playwright/index.mjs --mask /path/to/new-mask/edge-overlay-1080x1920.png --output /path/to/new-procedural-output
```

The output directory receives `cyberpunk-retro-loop.mp4`, `cyberpunk-retro-poster.jpg`, `digital-rise-loop.mp4` and `digital-rise-poster.jpg`. Frozen preset sources remain unchanged.

## Aquarium

Obtain the five originals named by the [Aquarium grade plan](../../design-presets/aquarium/grade-plan.json), using its [provenance](../../design-presets/aquarium/PROVENANCE.md). Place them together under the supplied source directory; their SHA-256 hashes are checked. The builder normalizes five full-resolution lossless intermediates, preserves the original four-second crossfades and closing transition, and encodes one 330-second / 7920-frame output.

```sh
python hardware-tools/media-fullres-v1/build-backgrounds.py aquarium --source-dir /path/to/aquarium-originals --ffmpeg /path/to/ffmpeg --mask /path/to/new-mask/edge-overlay-1080x1920.png --output /path/to/new-aquarium-output
```

Copy only `aquarium-loop.mp4` and `aquarium-poster.jpg` to the runtime media folder. The `.work` directory contains rebuild intermediates and is unnecessary on the mirror.

## Deep Sea / Jellyfish

Obtain the twelve originals in [JELLYFISH_SOURCES.md](JELLYFISH_SOURCES.md), retaining their listed basenames. The final [shot plan](jellyfish-plan.json) has 16 shots with nonoverlapping source intervals, real 4K input checks, slowdowns that retain enough source frames, restrained dark grades and a closing-to-opening dissolve. Its duration is **284.5 seconds**, not an exact five minutes.

First convert the one HDR source into real SDR. Do not simply retag it as BT.709:

```sh
python hardware-tools/media-fullres-v1/prepare-jellyfish-hdr.py final --source /path/to/jellyfish-originals/pexels-26592990.mp4 --ffmpeg /path/to/ffmpeg --output /path/to/new-hdr-output
```

Copy the resulting `pexels-26592990-sdr-bt709-3840x2160-5994.mkv` into the same source directory as the other originals. Use the converter's `jellyfish-plan-local.json`, which pins that newly generated derivative's hash while retaining every original input hash and all shot decisions.

```sh
python hardware-tools/media-fullres-v1/build-jellyfish.py --mode validate --plan /path/to/new-hdr-output/jellyfish-plan-local.json --source-dir /path/to/jellyfish-originals --mask /path/to/new-mask/edge-overlay-1080x1920.png --ffmpeg /path/to/ffmpeg
python hardware-tools/media-fullres-v1/build-jellyfish.py --mode final --plan /path/to/new-hdr-output/jellyfish-plan-local.json --source-dir /path/to/jellyfish-originals --mask /path/to/new-mask/edge-overlay-1080x1920.png --ffmpeg /path/to/ffmpeg --output /path/to/new-jellyfish-output
```

The final output is `deep-sea-loop.mp4` and `deep-sea-poster.jpg`. `--mode stills` or `--mode preview`, each with its own new `--output`, provides smaller local review artifacts before the final render. Original approval fields describe the historical production review; inspect any rebuilt or modified result yourself. The output uses a 5 Mb/s maximum rate, 10 Mb buffer and a single final lossy encode after lossless assembly. At most two video inputs are decoded together for a transition.

## Ocean

The complete input preparation is now included. Obtain **Full HD 1080 × 1920** from the [Mixkit item page](https://mixkit.co/free-stock-video/foaming-waves-on-the-shore-of-a-beach-51505/) under its stated license. The original [source record](../../public/media/SOURCE.md) identifies the official download. The reviewed original is 78,430,747 bytes, SHA-256 `cf93a2d40151e2a37e7e0c33cf844bfb056f8c8e78026d789c6362f6356c961e`; a changed provider file is rejected rather than silently substituted.

Prepare its native-resolution 20-second loop. [prepare-ocean.py](prepare-ocean.py) preserves the recovered original FFmpeg recipe: normalize to 24 FPS, trim seconds 1–21, dissolve the last second into source seconds 0–1, then encode with `libx264`, `fast`, CRF 25, 4.5 Mb/s maximum and 9 Mb buffer. It verifies a full decode of 480 frames at 1080 × 1920. This is an intermediate, not the final masked video.

```sh
python hardware-tools/media-fullres-v1/prepare-ocean.py --source /path/to/mixkit-51505-1080.mp4 --ffmpeg /path/to/ffmpeg --output /path/to/new-ocean-preparation
```

The original recipe used FFmpeg 9.0.2 / x264 core 165 r3223. A fresh build may differ byte-for-byte even with the recorded executable because automatic encoding/filter concurrency is not a reproducible binary contract. The generated receipt pins **your** verified intermediate while retaining the original source and filter recipe. Pass that receipt to the final builder; do not edit a hash to bypass its checks.

Next, render the historical four-gradient tint from the included [ocean-tint.css](ocean-tint.css). Current playback CSS intentionally no longer contains that overlay, because the tint is baked. Run the existing [offscreen renderer](../ocean-video-preparation/render-tint.py) in an installed WebKitGTK **2.54.3** / GTK 3 environment with its Python GI and Cairo bindings and access to its Wayland session:

```sh
test ! -e /path/to/new-ocean-tint || exit 1
python3 hardware-tools/ocean-video-preparation/render-tint.py --css hardware-tools/media-fullres-v1/ocean-tint.css --out /path/to/new-ocean-tint
```

This creates an offscreen window, not a second dashboard. Keep the generated `ocean-tint.png`; the final builder requires its recorded SHA-256 `f75c22e7ebb6cae681a411da28d43831ec91f2a23fd453fb80779a86b08885e5`. A renderer mismatch must be investigated rather than bypassed. `--prepare-only` checks/extracts the CSS and creates HTML without requiring GTK, but does **not** produce the PNG. Copy the tint PNG to the computer doing the offline encoding if needed. The [historical preparation notes](../ocean-video-preparation/README.md) explain the capture and alpha checks.

Finally combine the new intermediate, tint, softening and edge:

```sh
python hardware-tools/media-fullres-v1/build-backgrounds.py ocean --ocean-source /path/to/new-ocean-preparation/ocean-intermediate.mp4 --ocean-preparation /path/to/new-ocean-preparation/prepare-receipt.json --ocean-tint /path/to/new-ocean-tint/ocean-tint.png --ffmpeg /path/to/ffmpeg --mask /path/to/new-mask/edge-overlay-1080x1920.png --output /path/to/new-ocean-output
```

It preserves the 20-second loop, tint and 75% sharp / 25% softened blend with a six-pixel full-resolution blur radius, then bakes the black edge. Owners retaining the historical intermediate may omit `--ocean-preparation`; that route still requires the original intermediate hash. Both routes produce `ocean-loop.mp4` and `ocean-poster.jpg`. No footage, prepared intermediate or tint binary is bundled.

The publication check downloaded and hash-verified the original, rebuilt and fully decoded the intermediate, and confirmed the included tint CSS extracts the same four gradients as the historical capture. It did not rerender the WebKit tint, perform a new final Ocean encode or change the physical mirror. Inspect the completed loop and color before deployment.

## Evidence and limits

The published mask generator reproduces the production PNG hash. The portable Python commands pass parsing/help checks, and the Jellyfish plan was validated against the actual 16 selected source intervals and hashes. Current [full-resolution device evidence](../linux/live-dashboard-v1/fullres-video-qualification-v1.json), [Jellyfish device evidence](../linux/live-dashboard-v1/jellyfish-five-minute-qualification-v1.json) and [reload qualification](../linux/live-dashboard-v1/reload-recovery-qualification-v1.json) describe prior production builds, not a new full encode during publication.

Different FFmpeg/browser versions can produce different encoded bytes. Check dimensions, frame count, color, loop, decoded edge and actual playback after rebuilding. A 24 FPS file alone does not prove 24 FPS presentation. Source and build receipts contain file hashes and reproducible decisions; they do not include footage or credentials.
