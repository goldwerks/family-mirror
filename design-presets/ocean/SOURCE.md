# Ocean background source

Prepared on 2026-12-04 for the MagicMirror dashboard.

## Source and license

- Title: **Foaming waves on the shore of a beach**
- Provider / credited contributor: **Mixkit** (the item links to Mixkit's contributor profile; no individual creator is named).
- Item page: https://mixkit.co/free-stock-video/foaming-waves-on-the-shore-of-a-beach-51505/
- Official download: https://assets.mixkit.co/videos/51505/51505-1080.mp4
- Applicable license: **Mixkit Stock Video Free License**. The item page explicitly identifies this license.
- License text: https://mixkit.co/license/modal/videoFree/
- General license page: https://mixkit.co/license/
- User terms: https://mixkit.co/terms/

The official license permits free commercial and non-commercial projects, including downloading and modifying the footage. Attribution is optional; credit is retained here. The footage remains licensed stock media, not public domain. The user terms prohibit, among other things, resale of unaltered copies and redistribution as a stock library. This asset is incorporated into a household dashboard, not offered as stock footage.

## Local deliverables

| File | Details |
| --- | --- |
| `ocean.mp4` | 1080 x 1920 portrait, 20.000 seconds, 24 fps, H.264 High Level 4.0, yuv420p / BT.709, no audio, 11,284,524 bytes (10.76 MiB), MP4 fast start |
| `ocean-poster.jpg` | 1080 x 1920 JPEG extracted at 3 seconds, 194,607 bytes |

MP4 SHA-256: `8DC6251A0E47F3BC87358B44AB2F25D7ACD939D105B9307C26D2D153B0FB41C5`

The source was 1080 x 1920, approximately 21.23 seconds at 23.976 fps, and 78,430,747 bytes. It was transcoded locally with FFmpeg/libx264 at CRF 25, a 4.5 Mb/s maximum rate, and a 9 Mb buffer. Frame rate was normalized to 24 fps. Source seconds 1-21 form the body, with a one-second dissolve from the tail into source seconds 0-1, creating a soft loop join. No color grading, scene replacement, or rotation was applied.

Use one full-canvas video with `object-fit: cover; object-position: center`. The native 9:16 composition exactly matches the 1080 x 1920 mirror, so no rotation is needed. Turquoise water occupies the upper area, with a diagonal foam line and sand below. Sampled frames show no people, structures, or logos. Any additional slow panning should move this single scene as a unit across the panels.

The entire final MP4 was decoded without errors. The poster and five frames distributed through the loop were visually checked. All playback and poster assets are local; the mirror does not need third-party video streaming.
