# FUI motion, revision 2

December 4, 2026: the user asked for more animated, playful FUI details inside the mirror, retaining the GOLOVINOV direction across Cyan, Cinematic, and Amber.

Lively motion extends the three existing FUI presets. Subtle keeps their first-pass edge accents. Base Style 1 remains static. The original snapshots in the four named preset folders are unchanged.

- Live seconds dial with segmented rings, counterrotating arcs, and orbiting details, fitted beside the clock.
- Weather glyph motion chosen from the actual weather condition.
- Traveling lights confined to rounded module edges and the outer mirror margin.
- Small breathing beacon beside the current appointment.
- Brief ring-and-spark celebration after a chore becomes complete, including changes received from a phone. No celebration for already completed chores on initial load. The Settings preview makes no data changes.

Typography, matte pill surfaces, calendar source colors, fixed 1080 by 1920 canvas, four all-day cards, compact appointments, and two-column chores remain the established base. Accent colors follow the selected theme. Decoration is hidden from assistive technology and ignores pointer input.

Settings > Appearance contains Animated details and Subtle/Lively controls. Respect system reduced motion; stop loops while hidden or behind a dialog. Use CSS/SVG animation and a gated one-second clock update rather than a continuous JavaScript render loop. No sound, external animation library, video, or full-screen filter is needed. Pi hardware performance is not yet measured.
