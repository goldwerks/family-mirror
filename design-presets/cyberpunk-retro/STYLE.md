# Cyberpunk Retro

Separate experimental Family Mirror style, ID `cyberpunk-retro`. Base Style 1, Ocean and the three FUI presets remain independent.

The setting is a dark retro cyberspace: large connected cyan/violet/magenta wireframe mountains surround a sweeping valley during slow forward flight. Sky and terrain faces are pure black; sparse nearby crest segments have faint baked bloom. The scene has no words, logos or false status displays. The clock, calendar and chores remain the useful foreground.

GOLOVINOV's existing pill geometry, compact calendar, Today/Tomorrow columns, dense chores, typography and shallow borders are inherited. Main reading surfaces use dark translucent violet/navy fills; inner event pills stay translucent. The scene remains continuous across the display and visible through the pills. Calendar source colours retain their own left edges; the existing next-meeting pulse is preserved. There is no browser backdrop blur, live tint, full-screen filter or animated SVG layer added by this style.

## Playback and phone

`/media/cyberpunk-retro-loop.mp4` is a pre-rendered, silent 16-second H.264 loop at 540 × 960 and 24 FPS. The display/UI remain native 1080 × 1920. Line colour and selective ridge bloom are baked into the source; empty space and terrain faces are pure black. The JPG poster is used before playback or when motion is disabled. Subtle runs at 0.7×; Lively at 1×. The normal browser scene follows the existing hidden-page, dialog, screen-power, motion and reduced-motion gates. It keeps bounded stall recovery and starts the next play only after completion.

In the fast native host, the native player owns the background. The scene script returns before constructing any browser video when `nativeVideo=1`, and the native CSS hides its scene container. The native player, bridge and supervisor source now allowlist this style and its fixed local media path alongside Ocean. Switching native backgrounds restarts the renderer family, and normal styles retain the normal WebKit renderer. Production promotion is tracked separately in the runtime deployment record.

Phone controls share the cyan/violet palette and existing touch targets. They do not load the mirror video. No external fonts or network artwork are required.

## Physical candidate verification

The bounded native candidate reported **23.9795 advancing hardware presentations/s** at 120.17 seconds, with zero skipped input generations, while keeping native 1080 × 1920 UI and transparent pills. Actual UI checks retained all sections before/add/after-delete and restored the deleted chore region exactly. The player logged nine 16-second loops, and the controller completed and restored the baseline.

These are presentation counters and actual UI-integrity checks, not an independently reconstructed jitter distribution: the raw presentation ring was not captured. Nine loop events alone do not certify visible seam quality. The subsequent permanent activation is retained: a fresh service restart, progress checks through 120 seconds, two complete translucent SHM/overlay captures six seconds apart, the corrected WebKit process ancestry and unchanged protected hashes all passed. No board reboot was tested. See the [native runtime record](../../hardware-tools/linux/live-dashboard-v1/README.md).

## Sources and reproducibility

- `style.css`, `phone.css`, and `scene.js` freeze the new public style files.
- `render-scene.js` contains original deterministic Canvas 2D artwork.
- `render.mjs` uses already available Playwright/Chromium and FFmpeg to bake frames and encode the loop. Both dependency paths can be supplied by arguments; it installs nothing.
- `SOURCE.md` records artwork and media provenance; `render-receipt.json`, decode receipts and the manifest preserve the build checks.
- Synthetic UI preview images, when present, contain invented events and chores only.

The procedural frame at 16 seconds equals the frame at zero exactly. The video stores frames 0 through 383, omitting that duplicate endpoint. The mean pixel change across the wrap is comparable to an ordinary adjacent frame, preserving forward travel without a reversal or live crossfade. This establishes the asset's loop construction; seamless decoding and actual frame rate on the physical mirror are separate integration checks.
