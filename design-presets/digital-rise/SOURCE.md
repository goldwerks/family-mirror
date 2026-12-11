# Digital Rise media provenance

Original deterministic Canvas 2D artwork created for Family Mirror. The supplied screenshot informed color, density and composition only. No screenshot pixels, watermark, external footage, fonts or third-party artwork were used. `render-scene.js` is the complete procedural source and runs offline only.

Particles follow upward periodic trajectories through a padded vertical interval. Integer cycle counts over 16 seconds return all positions to the start. Wrapping happens off screen, with no reversed footage or dissolve. The final duplicate endpoint is omitted.

Rebuild using existing tools: `node render.mjs --ffmpeg <existing executable> --playwright <existing module>`. The script writes only beside itself and installs nothing. `--preview-only` skips encoding.

- Video: 540 x 960 visible; 24 FPS; 16 seconds; 384 frames; no audio.
- H.264 High level 4.0, yuv420p, limited BT.709 matrix/primaries/transfer.
- libx264 slow, CRF18, refs3/B-frames2, GOP48, scene-cut disabled, MP4 faststart, timescale12288.
- Size: 2853251 bytes.
- Video SHA256: `ec1f5264c0d9b4f8f63e8c3d047b7978e4aa37535847fdddd160b938b303dbfc`.
- Poster SHA256: `dac63654445a16898a91601d0e8bc3dc4739f9da88f8af2a3ffe4348acdac039`.

`render-receipt.json` records the exact encode and source seam. `media-check.json`, `headers-receipt.txt` and `decode-framehash.txt` verify the encoded file. `motion-check.json` verifies upward trajectories. Actual hardware presentation and loop behavior require the integration test; native display resolution remains 1080 x 1920 independently of this background resolution.
