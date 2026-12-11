# Deep Sea

Separate experimental Family Mirror style, ID `deep-sea`. It preserves the small GOLOVINOV rounded translucent event, all-day and chore pills, compact calendar and chores, calendar identity edges, and functional next-meeting pulse. Base Style 1 and other presets remain separate.

Near-black navy water surrounds real jellyfish in cyan, blue, violet and pink. The large enclosing clock/weather, calendar, chores and quote panels have transparent backgrounds and invisible borders, so the smaller reading pills float directly over the scene. Their layout, padding and border widths remain unchanged; only the enclosing fill, edge color and shadow are removed. Pale aqua text, restrained lavender edges and translucent dark individual pills keep the schedule prominent. The selected crop shows different colored individuals together; the aquarium lighting also changes naturally through the clip. It does not promise every hue in every frame.

The background is one baked 20-second video at 540 × 960 and 24 FPS. The UI/display remain full 1080 × 1920. Crop, dark grade, slowdown and forward dissolve are encoded offline: no extra full-screen live filter, gradient, canvas, or animated particle layer is added. Existing small functional meeting emphasis remains intact.

The browser scene uses the established bounded playback lifecycle: motion, reduced-motion, visibility, dialog and sleep gates; manual replay after EOS; limited stall recovery. Subtle uses 0.7× playback and Lively uses 1×. Native mode exits before creating a browser decoder. Phone controls use static matching colors and load no background video; the mirror-only outer-panel change does not affect phone controls.

## Integration assets

- `deep-sea.css` → `/styles/deep-sea.css`
- `deep-sea-phone.css` → `/styles/deep-sea-phone.css`
- `deep-sea-scene.js` → `/styles/deep-sea-scene.js`
- `deep-sea-loop.mp4` → `/media/deep-sea-loop.mp4`
- `deep-sea-poster.jpg` → `/media/deep-sea-poster.jpg`

Scene class: `.deep-sea-scene`. Shared style registration and native media selection are integration responsibilities; this preset is a frozen asset package.

## Verification limits

All 480 frames decode with contiguous 24 FPS timestamps. SPS matches H.264 High 4.0, 8-bit yuv420p and limited BT.709. Boundary frames and the final poster were visually inspected; the encoded wrap difference is below the ordinary 95th-percentile frame difference. Sampled pixels are predominantly dark (96.16% below luma 32/255). Receipts are included. These checks do not establish physical mirror FPS, player loop pacing, or final on-device visual approval.
