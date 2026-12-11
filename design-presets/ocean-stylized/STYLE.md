# Ocean — stylized revision

Saved December 4, 2026. This is a revision of the existing **Ocean** selection, not a sixth style. The original Ocean snapshot remains in `../ocean/`; the registry's `currentRevision` points here.

The GOLOVINOV pill geometry now carries richer turquoise, navy, seafoam and sand gradients. One shared aerial shoreline still spans the entire mirror. Slow color currents travel across that global scene, with small highlights tracing the rounded panel edges. In Lively mode, expanding clock ripples, a floating weather symbol and flowing heading accents add movement without changing text or layout. Calendar source colors remain on the event edges.

The phone uses matching lagoon gradients, sandy highlights and compact two-column chores. Its pairing panel has a gentle shimmer; it does not download the mirror video. Typography, the fixed 1080 x 1920 mirror canvas, compact calendar and chore organization, and existing controls are retained. The main clock and seconds dial continue to use the shared synchronized timestamp; this revision does not change clock scheduling.

The shared scene pans and loops as before. Subtle slows video playback and the global currents; Lively adds the edge, ripple and weather details. Decorative animation starts paused and runs only with the shared active-page state. Off, hidden tabs, open dialogs and system reduced motion stop movement. Decoration stays noninteractive and hidden from assistive technology.

`scene.js` also preserves the rapid video-resume fix: if a pending `play()` is interrupted and Ocean/motion is re-enabled before that promise settles, the explicit return queues one retry. A playback failure alone does not trigger repeated retries. The poster remains available when video cannot play.

## Snapshot contents

- `style.css`: frozen copy of `public/styles/ocean.css`.
- `phone.css`: frozen copy of `public/styles/ocean-phone.css`.
- `scene.js`: frozen copy of `public/styles/ocean-scene.js`.
- `manifest.json`: SHA-256 hashes for these files and this reference.

The existing video, poster and attribution are reused from the original Ocean snapshot. Their hashes remain in `../ocean/manifest.json`; they are not duplicated in this revision. Runtime media stays in `public/media/`, which must accompany the app when moving to the Pi.

Style ID: `ocean`. Preview: `http://127.0.0.1:8792/?style=ocean`. Keep all earlier preset snapshots intact when revising the live files again.
