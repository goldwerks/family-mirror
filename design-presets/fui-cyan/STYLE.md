# FUI Cyan

Saved December 4, 2026. Preset ID: `fui-cyan`.

The restrained FUI variation of Base Style 1. Keep GOLOVINOV's rounded module hierarchy, matte reading surfaces, fine bevels, close typography, and quiet controls. Cool charcoal and cyan edge light suggest a precise instrument without changing the calendar-first layout.

## Visual identity

| Role | Value |
|---|---|
| Page / mirror canvas | `#040709` / `#020506` |
| Large reading surface | `#121a1e` |
| Calendar and chore cards | `#1b272d` |
| Primary clock numerals | `#e5f9ff` |
| Interactive cyan | `#8fe4ef` |
| Metadata | `#a3b7bf` |
| Active pill | `#29434e` to `#1a2d35` |

Preserve the base Helvetica Neue / Arial stack, every text size and layout measurement, the 1080 × 1920 mirror canvas, four all-day cards, and two-column chore layouts. Keep calendar source colors on their rounded left edges and amber for overdue chores. The phone uses the same cool surface and interaction family with its existing touch targets.

## Motion

The mirror clock and weather each have a short, slow edge glint. The phone filter pill has one matching glint. The glints move only 22 pixels, with 14-, 18-, and 16-second cycles. Only transform and opacity animate; text and layout remain still. These are decorative accents, not progress or connection indicators.

All loops default to paused. They run only when `body[data-style="fui-cyan"]` has `style-motion-active` and does not have `data-motion="off"`. The shared controller pauses them when the page is hidden or a dialog is open. The reduced-motion media query makes them static. No text overlays, simulated telemetry, moving scanlines, or external assets are needed.

## Implementation

Load `public/styles/fui-cyan.css` after the page's base stylesheet. Every selector is scoped to `body[data-style="fui-cyan"]`, and keyframes use the `fui-cyan-` prefix. Switching away leaves the other presets untouched. The current CSS is the authoritative implementation; this file records the intended character and reusable decisions.
