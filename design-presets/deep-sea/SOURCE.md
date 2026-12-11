# Rebuilding the Deep Sea media

Obtain the licensed original through the Pexels page/download endpoint in `PROVENANCE.md`; the raw stock file is not bundled. The build refuses an input whose SHA256 differs from the verified original. Use an existing FFmpeg executable with libx264 and Python; nothing is installed by this script.

```powershell
python build-media.py --source 'C:\path\pexels-17177445.mp4' --ffmpeg 'C:\path\ffmpeg.exe' --output-dir 'C:\path\deep-sea-rebuild'
```

The output directory must not exist, protecting the frozen preset and existing work. The source is read only. Different FFmpeg/libx264 versions can produce different encoded bytes; compare decoded appearance and stream properties as well as hashes.

The source range 7.5–19.5 seconds is slowed 2× to 24 seconds. Crop 608 × 1080 at x656,y0, then resize proportionally to 540 × 960. `grade-plan.json` records the exact baked highlight-preserving dark curve and saturation. No per-frame live tint or filter is required.

For the 20-second loop, start at slowed source time 4 seconds. The last four output seconds dissolve slowed source 20–24 into 0–4; the next iteration resumes slowed source 4. Movement remains forward. This is a natural footage crossfade, not mathematically periodic animation; overlapping silhouettes may briefly blend.

Encode: 480 frames at 24 FPS; H.264 High 4.0; libx264 slow/CRF18, refs3/B-frames2, GOP48, scene cut disabled, yuv420p, limited BT.709, timescale12288, MP4 faststart, no audio. Poster is output time 11 seconds (source 15 seconds, outside the dissolve).

`render-receipt.json`, `media-check.json`, and `darkness-check.json` describe the frozen asset. The video is 2,260,285 bytes. UI resolution stays 1080 × 1920 independently of this background's dimensions. On-device FPS and player loop behavior require separate integration checks.
