# FUI Cinematic

This note describes the current public style. The adjacent `style.css` remains the original saved preset snapshot; its historical motion is not the current deployed treatment.

Saved as a distinct exploratory style on December 4, 2026. This variation carries the GOLOVINOV pill geometry and restrained controls into a more expressive instrument-panel treatment. It is separate from the approved Base Style 1.

Use `body[data-style="fui-cinematic"]` with `public/styles/fui-cinematic.css`, after the normal mirror or phone stylesheet.

## Visual direction

- Deep ink backdrop `#05080b`, matte slate reading panels `#121a22`, raised event cards `#202c36`.
- Silver-white type `#eff5f8`, ice-cyan interaction accents `#b5e8f0`, small amber ornament `#e9bd7e`.
- Fine layered frames and shallow bevels retain the rounded GOLOVINOV silhouettes. Calendar identity colors remain on each event's curved left edge.
- Main reading surfaces remain still and opaque. The clock's slight tonal gradient and the control bevels provide depth without glass over text.
- Font family, font sizes, card sizes, content, layout, 1080 × 1920 canvas, and eight-chore two-column pagination stay inherited from the base application.
- The phone uses the same steel/ink surfaces and compact two-column list. No mirror-size graphics are transplanted into phone content.

## Motion

In Lively mode, 12 small HTML highlights travel along the straight pill edges, over dim static segmented tracks. This replaces bright SVG trails that had been deliberately frozen to avoid repainting a full-display SVG. The old bright traces are hidden only after replacement geometry is ready; the intentionally hidden internal clock/weather rails stay hidden.

The highlights use transform-only keyframes over small static gradient strips. Their geometry updates through existing resize/style events, with no per-frame JavaScript, polling or DOM mutation. Six existing small flutter accents also remain animated. Broad lighting gradients and reading cards stay still. The phone keeps its separate small title accent rather than receiving mirror-size rails.

The new runners are absent in Subtle and other styles. They pause with motion off, display sleep or an open dialog, and system reduced-motion disables their loops. Decorative elements ignore pointer input. The current mirror treatment is implemented by `public/styles/fui-rails.js` and `public/styles/fui-cinematic-lively.css` alongside the base Cinematic sheet.

Physical WebKit verification found all 12 visible highlights running and changing transform over 1.3 seconds at native 1080 × 1920. Browser fixtures also checked the six existing flutters, lifecycle gates and no duplicate runners after style changes. These checks establish movement and scope, not physical FPS or GPU-layer dimensions.
