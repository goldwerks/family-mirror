# Changelog

## Unreleased â€” native connection-warning correction

- Identified a concrete fallback trigger: when the application server disconnects, the body-level connection warning can paint the first physical row outside the rotated dashboard. The compositor correctly rejects that nontransparent edge.
- Added a native-only CSS rule that rotates and insets the warning inside the portrait layout. The warning remains visible; the Cage alpha guard, video route and renderer fallback are unchanged.
- Synthetic alpha checks and a manually displayed test notice in actual SHM/overlay buffers passed, with the same native player continuing. The notice test did not stop the application server; actual server-outage recovery is not claimed.
- Retained the permanent CSS update after a fresh native session: 24.0003 advancing buffers/s through 120.2131 seconds, zero skipped generations, verified KMS assignment and two complete translucent UI captures. Protected runtime hashes and native 1080 × 1920 UI geometry were unchanged. A fresh Deep Sea session also verified the permanent visible-warning geometry and automatic hide without a trial stylesheet or native fallback; first-minute progress was 23.9859/s with zero skipped generations.
- Added bounded Aquarium device observations: 24.0055 advancing buffers/s at 120 seconds with two complete UI captures and protected runtime files unchanged; a later session reached 23.9997/s at 360.4228 seconds with one player-loop event at 335.1478 seconds. Both reported zero skipped generations. The full-loop session had temporarily injected warning CSS and is separate from permanent promotion; no raw seam-cadence or owner visual-approval claim is made.
- Kept the v0.1.0 app snapshot: no Oura feature code, account data, stock media or new binary artifacts were added. Historical runtime hashes and release notes remain unchanged.

## v0.1.0 â€” public source preview

See [the original release notes](RELEASE_NOTES.md). The tag preserves the initial audited source snapshot and its stated limitations.
