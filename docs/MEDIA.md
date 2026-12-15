# Optional background media

The current public application and native renderer use **1080 × 1920, 24 FPS** backgrounds with the black edge already baked into each video and poster. Media files remain excluded from GitHub; Base Style 1 and FUI themes work without them. Selecting a video style does not download its footage.

The [full-resolution recipe guide](../hardware-tools/media-fullres-v1/README.md) now includes the current procedural, Aquarium and longer Jellyfish preparation scripts, source provenance, HDR conversion and edge generator. It preserves the earlier scripts under `design-presets/` as historical 540 × 960 recipes; those older outputs do not directly match the new runtime's baked-edge asset contract.

## Install generated assets

Create `public/media/fullres-v1/` in the application folder. Copy only the completed videos and their generated masked posters into it:

| Style | Video filename | Poster filename | Duration |
| --- | --- | --- | --- |
| Ocean | `ocean-loop.mp4` | `ocean-poster.jpg` | 20 seconds |
| Cyberpunk Retro | `cyberpunk-retro-loop.mp4` | `cyberpunk-retro-poster.jpg` | 16 seconds |
| Digital Rise | `digital-rise-loop.mp4` | `digital-rise-poster.jpg` | 16 seconds |
| Deep Sea | `deep-sea-loop.mp4` | `deep-sea-poster.jpg` | 284.5 seconds / 4:44.5 |
| Aquarium | `aquarium-loop.mp4` | `aquarium-poster.jpg` | 330 seconds / 5:30 |
| Aquarium Static | `aquarium-static-loop.mp4` | `aquarium-static-poster.jpg` | 1500 seconds / 25:00 |

The browser uses URLs under `/media/fullres-v1/`; the native player uses the matching fixed paths under `/home/mirror/family-mirror/public/media/fullres-v1/`. That native root assumes the documented original-board setup. Do not change only one side of the path contract when adapting it.

## Edge and encoding contract

The approved edge is symmetric, with a **12px black inset, 80px corners and a 4px inward fade**, generated at full output resolution. It is composited offline after crop, grade and loop assembly. The current UI disables duplicate edge painting for these baked assets. Using an old unmasked clip with the new code leaves the edge absent; baking a second edge produces a darker or narrower border.

The native UI's transparent edge row and 64-byte framebuffer-prefix correction are separate display invariants. Keep them intact; changing the video mask is not a substitute for the [wrapping correction](DISPLAY_WRAP_FIX.md).

Delivery is silent H.264 High level 4.0, YUV420, limited-range BT.709, square pixels and constant 24 FPS. The common recipes use CRF 18, a 48-frame GOP, two B-frames and three reference frames; Jellyfish additionally uses a 5 Mb/s maximum rate and 10 Mb buffer. The native compositor supports both established half-size storage and full-size NV12 storage, including 1088-pixel decoder padding around a 1080-pixel visible crop. UI/output resolution stays 1080 × 1920 throughout.

## Source and recipe choices

- **Cyberpunk and Digital Rise:** original project Canvas artwork is rerasterized at full resolution, not upscaled from a 540 × 960 video. Both keep deterministic 16-second loop checks.
- **Aquarium:** five distinct licensed Pexels takes by Engin Akyurt, retaining the [source hashes and crops](../design-presets/aquarium/grade-plan.json) and [provenance](../design-presets/aquarium/PROVENANCE.md). The new builder normalizes full-resolution intermediates before joining and masking them.
- **Deep Sea:** 16 selected shots from 12 native 4K Pexels originals, with dark matched grades and two-second transitions. The [source table](../hardware-tools/media-fullres-v1/JELLYFISH_SOURCES.md) and [shot plan](../hardware-tools/media-fullres-v1/jellyfish-plan.json) retain creators, original hashes, actual dimensions, crop/trim/rate choices and official source links. One source requires genuine BT.2020/HLG-to-SDR conversion before assembly.
- **Ocean:** the [source record](../public/media/SOURCE.md) identifies Mixkit footage. The [complete recipe](../hardware-tools/media-fullres-v1/README.md#ocean) now includes the original-to-loop preparation and exact offline tint CSS. It verifies the original download, fully decodes the intermediate, and records that new derivative's hash for the final builder. Tint generation requires the documented WebKitGTK 2.54.3 offscreen environment; the historical PNG hash remains enforced. No private prepared media file is required as the only source of either input.

Obtain stock footage under the provider's applicable license. Pexels footage is not CC0 or MIT-licensed project artwork; retain its [license](https://www.pexels.com/license/) and source provenance with permitted derivatives. Ocean uses the source's stated Mixkit license. This source release does not redistribute those clips or promise permission to redistribute them as a stock collection.

## Validation and deployment

The builders use explicit tool/source paths and refuse existing output directories. They verify source hashes and retain build receipts. The background builder decodes each completed video to check frame count and dimensions; the Jellyfish builder checks its final frame count and full decode. Inspect colors, the black edge and closing transition before copying assets to the mirror.

Do not overwrite a file while the native player is reading it. Stage completed media separately, then deploy during a controlled kiosk restart or swap the finished files atomically as part of your update process. Preserve the previous working files until the full dashboard and native playback pass checks. The [native runtime guide](NATIVE_RUNTIME_SETUP.md) explains status and FPS verification; a 24 FPS encoded file does not prove that every frame is presented on time.

The [full-resolution qualification](../hardware-tools/linux/live-dashboard-v1/fullres-video-qualification-v1.json), [longer Jellyfish qualification](../hardware-tools/linux/live-dashboard-v1/jellyfish-five-minute-qualification-v1.json) and [reload test](RELOAD_RECOVERY_FIX.md#validation-and-its-limits) describe bounded retained-device observations. Portable packaging checks do not claim a new full encode, a second mirror installation, board-reboot reliability or uniform frame cadence.

Never commit downloaded footage, build intermediates, rendered videos or real household screenshots. The synthetic README screenshot is a separate reviewed exception.
