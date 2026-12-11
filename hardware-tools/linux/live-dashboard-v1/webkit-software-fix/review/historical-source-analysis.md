# WebKit software partial-repaint investigation

The parent investigator reports full content transiently in the incoming GTK SHM, followed by clock-only SHM and KMS UI-plane pixels. Moving the host SOURCE clear into WebView (A) and removing it (B) both failed. All 20 captured parent/WebView clips in A covered the full window. This moves the useful investigation upstream of GTK callbacks and the compositor copy. These are parent-reported device findings; this reviewer made no live calls.

## Exact-source explanation

[WebKitGTK 2.54.3 NonCompositedFrameRenderer.cpp](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebKit/WebProcess/WebPage/CoordinatedGraphics/NonCompositedFrameRenderer.cpp#L196-L247) calls `m_surface->clear({})` before saving the canvas, then renders only the target's damaged rectangles when damage tracking is active. The later block already clears each damaged rectangle using Src. Its comment explains why untouched pixels must survive. The early clear contradicts that requirement for a transparent target.

[AcceleratedSurface.cpp](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebKit/WebProcess/WebPage/CoordinatedGraphics/AcceleratedSurface.cpp#L1105-L1123) chooses transparent clear color for a nonopaque WebView and executes `canvas->clear()` on the Skia path. Its software swap chain uses SHM. Thus this is a concrete source-level cause matching the observations, pending verification against the actual installed binary and a controlled fix.

The chosen [NEVER policy explicitly disables accelerated compositing](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebKit/UIProcess/API/glib/WebKitSettings.cpp#L3701-L3709). [DrawingArea renderer selection](https://github.com/WebKit/WebKit/blob/webkitgtk-2.54.3/Source/WebKit/WebProcess/WebPage/CoordinatedGraphics/DrawingAreaCoordinatedGraphicsGLib.cpp#L139-L145) then selects NonCompositedFrameRenderer. This is not the earlier GPU Skia/TextureMapper comparison. CPU noncomposited damage is unconditional in `resetFrameDamage`; toggling damage propagation alone does not remove this path.

## Candidate and evidence gate

The narrow source fix is to remove only the early `m_surface->clear({})` call. Keep the subsequent damage-local Src clears, full-target first-paint case, damage tracking, original resolution, alpha and animation scheduling. Do not replace this with a full-page repaint timer.

A private binary diagnostic is only reasonable after proving the actual library SHA/build ID, exact caller and callee from symbols/disassembly, a unique matching callsite and unchanged surrounding instructions. If the function is hidden or calls resolve internally, a generic LD_PRELOAD symbol wrapper will not work. A private-copy callsite patch would need a strict expected-byte/hash gate and an independent review. No binary has been patched by this reviewer.

Acceptance: real incoming SHM and selected plane-35 buffer retain clock, calendar and chores after at least five clock changes; correct translucent pixels remain; no digit trails; ordinary chore deletion removes its old pixels; video throughput is then remeasured separately. A WebKit API snapshot alone is insufficient.

## Related evidence and limits

[Cap issue 2624](https://github.com/CapSoftware/Cap/issues/2624) independently reports transparent WebKitGTK 2.54 windows displaying only repainted regions when the software route is forced. Its hardware workaround is corroboration, not a directly applicable fix for this renderer-free UI socket.

[Upstream commit 0c80072](https://github.com/WebKit/WebKit/commit/0c8007223d9f538f908a4b5603f6780806cb8645) removes the `AcceleratedSurface::clear` call but replaces it with a direct global canvas clear. It is **not** a proven fix for this partial-repaint defect and must not be cited as such.

No supported environment-only bypass has been verified for the existing NEVER/GDK_GL=disable configuration. The installed GTK semantic version should be read from its runtime API or package metadata rather than inferred from the library filename. This source-level defect is in WebKit and does not depend on that GTK filename inference.


## Exact installed-build symbol and instruction proof

The parent reported the installed arm64 Debian WebKit `2.54.3-1~deb13u1` library SHA256 `683b51f8a5edae2a8e0d27c1584e4e161826c49f3c76fffd06a480dda4b9e5e4`, build ID `b24ab3a4e0df82c8a89095d63627ce82cb8b4fa6`. Official Debian debuginfod returned `.symtab` and `.strtab` for this exact build ID; headers identify the matching arm64 dbgsym package. These two sections total 40,188,512 bytes; no whole debug package or system installation was needed. Receipts, hashes and symbols are in `symbols/matched-symbols.json`; pinned upstream source copies and hashes are in `symbols/source-download.json`.

Exact symbol names identify `NonCompositedFrameRenderer::updateRendering` at `0x146b238`, size 2168; `AcceleratedSurface::clear` at `0x1466d1c`, size 632. Both are local symbols. The parent supplied disassembly of its installed library. In that disassembly, the unique call `0x146b410: 97ffee43` branches to `clear`; `0x146b418` calls `SkCanvas::save`. `clear`'s Skia branch calls `SkCanvas::drawColor` with Src. No canvas clip operation is inserted between obtaining the target canvas and this early clear.

The compiled damage path is positively identified: `0x146b59c` calls `SwapChainDamageTracker::recordFrameDamage`, `0x146b5a4` resets frame damage, and `0x146b5ac` obtains target damage. The per-rectangle path gets clear color at `0x146b5d8`, sets Src via `SkPaint::setBlendMode` at `0x146b5f8`, iterates Damage, clears the rectangle at `0x146b924`, and repaints it via `WebPage::drawRect` at `0x146b96c`. The no-target-damage fallback still clears the full canvas at `0x146b668`. `symbols/caller-calls.json` records the symbol association for every direct BL in the caller.

The source swap-chain tracker accumulates each frame's damage into every target; a new/invalid target has no damage history and therefore takes the full-clear/full-paint fallback. `willRenderFrame` chooses the target without establishing a damage clip. This supports removing only the redundant early clear while preserving initialization, stale-buffer repair and real deletions. The proposal remains a controlled private-library diagnostic until actual SHM/KMS retention and deletion tests pass.
