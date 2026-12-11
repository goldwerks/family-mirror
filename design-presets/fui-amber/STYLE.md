# FUI Amber

This note describes the current public style. The adjacent `style.css` remains the original saved preset snapshot; its historical motion is not the current deployed treatment.

Saved 2026-12-04 as a distinct experimental style alongside Base Style 1, FUI Cyan, and FUI Cinematic.

## Direction

Warm instrument details inside the GOLOVINOV pill system: black surroundings, matte charcoal reading surfaces, softly beveled rounded modules, pale warm-white type, and restrained amber/bronze edges. It keeps the familiar hierarchy and practical typography instead of replacing them with a military console or decorative data.

The original Google Calendar accent colors remain on event edges. Amber identifies interaction, active time, and running chore timers; it is not a substitute for calendar identity.

## Palette

| Role | Color |
| --- | --- |
| Page | `#050505` |
| Panel | `#191816`, subtle `#1d1c19` to `#171715` depth |
| Inner card | `#25231f` |
| Main text | `#f5f1eb` |
| Metadata | `#b6b0a7` |
| Accent / focus | `#ffbd69` |
| Phone primary action | `#e7b16a` with `#211a12` text |
| Fine bronze edge | `#c79542` at low opacity |

## Motion

The current treatment removes decorative moving outlines, SVG rails, flutters, dial motion and the phone filter's breathing edge. Ordinary pill borders and calendar-owned event edges remain.

Two small interior radial-gradient patches sit behind the content of each main mirror pill: merged time/weather, calendar and chores. Header patches are 192 × 80 pixels; calendar/chores patches are 256 × 144 pixels. Their transforms drift slowly over static warm fills, with fixed restrained opacity. Subtle uses 30/34-second cycles; Lively uses 22/26-second cycles. Inner event and chore gradients remain still. No animated full-panel background, blur filter or per-frame JavaScript is added.

The functional next-meeting pulse, current-event cues and chore-completion feedback remain. Text and card geometry do not move. Effects pause with motion off, display sleep, hidden-page state or an open dialog; reduced-motion disables the loops. Decorative elements ignore pointer input.

All six patch transforms advanced in the physical mirror's WebKit. Synthetic browser checks also preserved card bounds, calendar-edge colors and other styles. This establishes intended motion, not a measured display FPS or GPU-allocation size.

## Integration

Load `public/styles/fui-amber.css` and the current `public/styles/fui-amber-lively.css` after the existing mirror or phone CSS and set `body[data-style="fui-amber"]`. The latter supplies both Subtle and Lively wave settings. Every ordinary selector is scoped to that exact style. Existing font sizes, spacings, radii, 1080 × 1920 mirror dimensions, eight-chores-per-page layout, phone two-column list, and touch targets are inherited unchanged.

This preset adapts the approved GOLOVINOV direction to the user's requested animated FUI experiment. It does not modify the portfolio or replace Base Style 1.
