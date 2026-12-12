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

The current full-resolution recipe still requires two verified prepared inputs: the original 1080 × 1920, 20-second Ocean intermediate and the full-size tint PNG. Their source hashes are checked by the builder. The [historical preparation notes](../ocean-video-preparation/README.md) and [source record](../../public/media/SOURCE.md) explain their origin. **The public repository does not yet contain a complete source-download-to-intermediate recipe**, and neither input is bundled. Do not substitute the old half-resolution encode to claim added detail.

```sh
python hardware-tools/media-fullres-v1/build-backgrounds.py ocean --ocean-source /path/to/verified-ocean-intermediate.mp4 --ocean-tint /path/to/verified-ocean-tint.png --ffmpeg /path/to/ffmpeg --mask /path/to/new-mask/edge-overlay-1080x1920.png --output /path/to/new-ocean-output
```

It preserves the existing 20-second loop, tint and 75% sharp / 25% softened blend with a six-pixel full-resolution blur radius, then bakes the black edge. Use the complete procedural, Aquarium or Jellyfish recipes if those Ocean prerequisites are unavailable.

## Evidence and limits

The published mask generator reproduces the production PNG hash. The portable Python commands pass parsing/help checks, and the Jellyfish plan was validated against the actual 16 selected source intervals and hashes. Current [full-resolution device evidence](../linux/live-dashboard-v1/fullres-video-qualification-v1.json), [Jellyfish device evidence](../linux/live-dashboard-v1/jellyfish-five-minute-qualification-v1.json) and [reload qualification](../linux/live-dashboard-v1/reload-recovery-qualification-v1.json) describe prior production builds, not a new full encode during publication.

Different FFmpeg/browser versions can produce different encoded bytes. Check dimensions, frame count, color, loop, decoded edge and actual playback after rebuilding. A 24 FPS file alone does not prove 24 FPS presentation. Source and build receipts contain file hashes and reproducible decisions; they do not include footage or credentials.
