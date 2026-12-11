# Rebuilding Aquarium

See `PROVENANCE.md` and `grade-plan.json` for the five original Pexels pages, official download endpoints, authorship, exact hashes and licensed use. Obtain those five files as `pexels-ID.mp4` in a private source directory. Original stock footage is deliberately excluded from this preset and must not be republished as standalone stock.

Use an existing FFmpeg build with libx264 and FFV1; install nothing on a working machine solely for this recipe. The verified build is identified by SHA256 in `render-receipt.json`. Choose a new output directory:

```text
python build-media.py --source-dir /path/to/private-sources --ffmpeg /path/to/ffmpeg --output-dir /path/to/new-output
```

The script rejects existing output directories and mismatched source hashes. It leaves all originals unchanged. Allow roughly 3 GB temporary disk space: lossless portrait intermediates are kept in the output folder for inspection, alongside logs. Only `aquarium-loop.mp4` and `aquarium-poster.jpg` are runtime assets.

Each original is 30 FPS. Exactly frames 30..1709 form 56 seconds from each source. Timestamps become N/24, producing a 70-second segment without repeated or interpolated frames. Four landscape clips use exact 9:16 even-sized1188×2112 crops; the portrait clip retains its full frame. All are proportionally scaled to540×960, graded once and normalized to lossless intermediates.

Five 70-second segments joined with four 4-second dissolves give 334 seconds. The first 4 seconds are shifted to the end and dissolved into the last 4 seconds, yielding 330 seconds with forward motion across the wrap. No reverse or loop repetition is used. The grade, crop offsets, source order and timing are recorded in `grade-plan.json`; the final encoder settings are in the executable recipe.

Public release packaging may omit the stock-derived MP4/JPG and preview while retaining this recipe, provenance and hashes. Runtime deployment requires the two final media files. Do not represent this footage as an original procedural artwork or as five separate aquarium locations.
