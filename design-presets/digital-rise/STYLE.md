# Digital Rise

Separate Family Mirror style, ID `digital-rise`. It preserves the GOLOVINOV rounded transparent pills, type sizes, calendar identity edges, compact chores and functional next-meeting pulse.

Deep navy carries 1,720 cyan/turquoise square particles and fine blue dots. Curved sheets are strongest toward the right, with a lighter ribbon at the left and a calmer center. Every particle travels upward; short trails fade below the leading square. Sparse tiny glints add depth. No screenshot pixels, branding or watermark are included.

One original baked video supplies all color, glow and motion: 16 seconds at 540 x 960 and 24 FPS. UI/display stay native 1080 x 1920. No live filter, runtime canvas or particle DOM is added. The scene reuses the bounded Ocean/Cyberpunk lifecycle, including manual EOS replay, limited stall recovery, and motion/visibility/dialog/sleep gates. Native mode exits before constructing a browser decoder. Subtle plays at 0.7x and Lively at 1x. Phone controls are static navy/cyan and load no scene media.

## Staged integration assets

- `digital-rise.css` -> `/styles/digital-rise.css`
- `digital-rise-phone.css` -> `/styles/digital-rise-phone.css`
- `digital-rise-scene.js` -> `/styles/digital-rise-scene.js`
- `digital-rise-loop.mp4` -> `/media/digital-rise-loop.mp4`
- `digital-rise-poster.jpg` -> `/media/digital-rise-poster.jpg`

Scene class: `.digital-rise-scene`. Shared selectors/controls, style allowlists and the native fixed-media map belong to the integration owner; this staged build does not change them.

## Verification

All 384 encoded frames decode without errors. SPS confirms H.264 High level 4.0, 8-bit yuv420p and limited BT.709. Source frame 0 equals the virtual 16-second endpoint; the duplicate endpoint is omitted. All 658,727 non-wrap sampled particle transitions go upward, and 1,753 wraps occur beyond the off-screen margins. Source wrap difference matches an ordinary step. Encoded wrap mean absolute RGB difference is 1.2313/255, versus 0.9613/255 for the first ordinary step. These check direction and image continuity, not physical decoder-loop smoothness or display FPS.

Independent source review found no scope/lifecycle blocker. Public/shared files, native helpers, services and the physical mirror were not modified by this asset task.
