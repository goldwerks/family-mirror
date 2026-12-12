# Optional background media

This source release includes no background videos, stock footage, posters or old media archives. The default Base Style 1 and the FUI themes work without media. A video theme without its optional files cannot show its video; choose a nonvideo style until the assets are prepared.

The interface stays 1080 × 1920. The supplied recipes produce silent 540 × 960 H.264 High level 4.0, yuv420p, limited-range BT.709 at 24 FPS. Current native source also accepts 1080 × 1920 video for all five allowlisted video styles, including the observed 1088-pixel decoder row padding. The latest Aquarium reload check used full-resolution video; see [its evidence](RELOAD_RECOVERY_FIX.md#validation-and-its-limits). The newer full-resolution and longer Jellyfish recipes are not yet in this package. Existing filenames and the browser mask remain unchanged; do not disable the mask without baking an equivalent edge into your own asset. Re-encoding with a different FFmpeg/x264 build can produce different bytes, so a historical output hash alone is not a universal rebuild requirement. Source hashes guard the stock inputs used by the supplied recipes.

## Original procedural backgrounds

Cyberpunk Retro and Digital Rise are generated from included Canvas source, with no external footage. They render offline into a single loop; the live dashboard does not run their particle or terrain generator.

Use your own existing Playwright/Chromium and FFmpeg with libx264. The release scripts have no personal machine-path defaults and install nothing. From each preset folder:

```sh
node render.mjs --playwright /path/to/playwright/index.mjs --ffmpeg /path/to/ffmpeg
```

The generator writes beside itself. Use a fresh working copy of that preset when rebuilding. Copy the finished video and poster into `public/media/` using these exact names:

| Style | Video | Poster | Recipe |
| --- | --- | --- | --- |
| Cyberpunk Retro | `cyberpunk-retro-loop.mp4` | `cyberpunk-retro-poster.jpg` | [Terrain source](../design-presets/cyberpunk-retro/SOURCE.md) |
| Digital Rise | `digital-rise-loop.mp4` | `digital-rise-poster.jpg` | [Upward particles](../design-presets/digital-rise/SOURCE.md) |

Both recipes produce 16-second loops. Their source notes preserve historical output hashes and the endpoint/continuity checks; the release's personal-path changes affect tool selection, not the artwork generator.

## Deep Sea stock footage

The source is Pexels video [17177445, by Nothing Ahead](https://www.pexels.com/video/jellyfish-in-the-dark-with-green-and-blue-lights-17177445/). Review the [Pexels License](https://www.pexels.com/license/) and [project provenance](../design-presets/deep-sea/PROVENANCE.md) before obtaining it. It is licensed stock media, not CC0 or MIT-licensed artwork.

Download from the provider's page or its recorded official endpoint, then verify the original:

```text
15,266,665 bytes
SHA256 b6e044f4b183ba4a123521f4e67649d10b41133e5d5d4b076ca1fbd5d514905a
```

The build refuses a different input and requires a new output directory:

```sh
python design-presets/deep-sea/build-media.py --source /path/to/pexels-17177445.mp4 --ffmpeg /path/to/ffmpeg --output-dir /path/to/new-deep-sea-output
```

It applies the recorded crop, dark grade, slowdown and forward dissolve offline. Copy `deep-sea-loop.mp4` and `deep-sea-poster.jpg` into `public/media/`. Keep the provenance with any separately distributed permitted derivative; this repository does not redistribute the clip.

## Aquarium stock footage

Aquarium uses five distinct Pexels takes by Engin Akyurt, with a dark grade and forward dissolves, for **330 seconds / 5 minutes 30 seconds**. Some takes show the same aquarium from different framing or moments; it is not one short clip repeated or one uninterrupted camera shot.

The [provenance table](../design-presets/aquarium/PROVENANCE.md) lists all five source pages, original lengths and SHA-256 hashes. [grade-plan.json](../design-presets/aquarium/grade-plan.json) records their official download links and exact filenames. Obtain those originals under the [Pexels License](https://www.pexels.com/license/); the build verifies each hash before encoding:

```sh
python design-presets/aquarium/build-media.py --source-dir /path/to/originals --ffmpeg /path/to/ffmpeg --output-dir /path/to/new-aquarium-output
```

Copy `aquarium-loop.mp4` and `aquarium-poster.jpg` into `public/media/`. The approximately 81 MB derivative and all raw footage are omitted from this repository. Source/media/browser checks alone do not establish physical-mirror performance. Later bounded device checks, including a full loop and the retained wrapping correction, are recorded in the [runtime evidence](../hardware-tools/linux/live-dashboard-v1/README.md#latest-style-and-loop-checks) and [display-wrap guide](DISPLAY_WRAP_FIX.md); repeat playback and UI checks on your installation.

## Ocean historical recipe

Ocean is based on Mixkit's [Foaming waves on the shore of a beach](https://mixkit.co/free-stock-video/foaming-waves-on-the-shore-of-a-beach-51505/) under the **Mixkit Stock Video Free License**. The [source record](../public/media/SOURCE.md) preserves the original provider URL and preparation parameters.

The later [baked tint/half-resolution preparation](../hardware-tools/ocean-video-preparation/README.md) requires the previously prepared `ocean.mp4` with SHA256 `8dc6251a0e47f3bc87358b44ab2f25d7acd939d105b9307c26d2d153b0fb41c5`. That is the project's prepared intermediate, **not** the original provider download. This initial public package does not claim a one-command, byte-identical reconstruction of that intermediate from the stock download. Do not disable the input-hash check or silently substitute another clip.

The current browser/native scene expects `public/media/ocean-tint-baked-half-blur25.mp4` and `public/media/ocean-poster.jpg`. Use a procedural style or Deep Sea's complete recipe if you do not already have the verified Ocean intermediate. The preserved Ocean tooling remains useful for understanding the measured tint/conversion comparison.

## Validation and distribution

Check the encoded dimensions, frame rate, H.264 profile/level, YUV420 pixel format and BT.709 tags; fully decode the result and inspect the loop before testing the actual display. A valid MP4 is not proof that a browser/compositor presents every frame. The graphics investigation explains the difference.

Do not commit downloaded footage, generated videos, private screenshots or large encodes to the source repository. The synthetic README screenshot is a separate, explicitly reviewed exception and contains no stock video or real account data.
