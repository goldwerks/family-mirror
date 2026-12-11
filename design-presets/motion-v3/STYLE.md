# Distinct FUI motion, revision 3

December 4, 2026. The user requested more noticeable motion, gradients and flutters, with a different animation language for each style while retaining the GOLOVINOV pills.

- **FUI Cyan:** blue, teal and mint aurora gradients; long paired comets; flowing lower ribbons and vertical streams; fluid counterrotating rings.
- **FUI Cinematic:** indigo and silver-blue depth; diagonal holographic light sheets; segmented light trains with deliberate pauses; mechanically indexed rings with amber details.
- **FUI Amber:** copper and bronze gradients; folding golden ribbons and fluttering embers; staggered edge packets; springy, rocking dial arcs.

The new styles are independent CSS overlays in `public/styles/fui-*-lively.css`, loaded after the shared motion layers. `fui-motion.js` creates an accessible-hidden, noninteractive atmosphere inside each existing module. Its six decorative elements are clipped to the inherited pill radius and layered behind reading content. No canvas, new JavaScript animation loop, sound, or external assets are introduced.

Only Lively uses these overlays. Subtle retains the earlier FUI treatment; Base Style 1 stays unchanged. Off, open dialogs, hidden tabs, and system reduced motion still stop decorative motion. Calendar identity edges, type sizes, the 1080 by 1920 canvas, four all-day cards and two-column chores are preserved.

Verified in the live browser: all three distinct animation sets, smooth cyan travel, rounded clipping and readable content, no document overflow, pause controls, and Base/Subtle isolation. Physical Pi rendering performance remains unmeasured. Earlier preset and motion-v2 snapshots are retained.
