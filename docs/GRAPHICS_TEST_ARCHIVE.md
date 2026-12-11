# Graphics test archive and release preservation index

This index separates reusable source and conclusions from private test evidence. It does not publish the archive, install a release, or authorize deletion of a listed directory. The [graphics investigation](GRAPHICS_INVESTIGATION.md) remains the detailed experiment history; the [native runtime README](../hardware-tools/linux/live-dashboard-v1/README.md) records current integration and its qualification limits.

The desktop archive is outside the project at `%USERPROFILE%\Documents\MagicMirror-Archives\2026-12-11-graphics-tests`. Its date is the archive directory identifier, not a new benchmark date. Preserve original relative paths and file hashes when moving device evidence into it.

## Archive status

| Item | Status |
| --- | --- |
| Exact mirror source inventory and exclusions | Complete: `mirror-manifest.json`; installed runtime excluded; GTK rollback and small diagnostic helpers retained |
| Desktop archive manifest and SHA-256 verification | Every file verified; archive SHA-256 `8ac4c67cd338afdc79170e14ecd4075dad87f174befa9ca4ca216457a48e9662` |
| Archived file count and bytes | 8,985 files; 1,821,128,492 logical bytes; 747,948,275-byte compressed archive |
| Mirror bytes reclaimed | 1,830,952,960 bytes reclaimed; 2,080,378,880 bytes free immediately after cleanup |
| Final active-runtime and service checks | All four services active; all 13 installed-manifest files match; Cyberpunk approximately 23.98 advancing video buffers/s with zero skipped; clock, calendar and chores present |

Cleanup completed after full archive verification, a second unchanged source inventory, and live dependency checks. The private archive contains transfer, verification, cleanup and health receipts. About 3.3 MB of rollback/diagnostic files remains in the old test location. Installed application, media, drivers, service configuration and private account data were not cleanup targets.

## Preserve as the source/release foundation

Keep these sources, tests, build instructions, provenance and notices together. They are candidates for a curated GitHub release, not proof that every file has already passed publication review.

| Material | Canonical location | Why it matters |
| --- | --- | --- |
| Findings and measurement definitions | [Graphics investigation](GRAPHICS_INVESTIGATION.md) | Records retained fixes, rejected paths, withdrawn claims and the distinction between callbacks, GTK updates and hardware presentations. |
| Normal renderer and service boundaries | [Linux startup reference](../hardware-tools/linux/README.md) | Preserves the working fallback, wrappers, service configuration and dependency manifests. |
| Native video with live transparent UI | [Runtime package](../hardware-tools/linux/live-dashboard-v1/README.md), [Cage source](../hardware-tools/linux/live-dashboard-v1/cage-source/README.md), [Cage license](../hardware-tools/linux/live-dashboard-v1/cage-source/LICENSE) | Keep the compositor, player, host, supervisor, bridge, geometry checks, offline tests, presentation analyzer and exact build/deployment records. |
| Exact-build WebKit repaint correction | [Reproduction and source evidence](../hardware-tools/linux/live-dashboard-v1/webkit-software-fix/README.md), [Private-copy patch script](../hardware-tools/linux/live-dashboard-v1/webkit-software-fix/patch-private-webkit.py), [patch receipt](../hardware-tools/linux/live-dashboard-v1/webkit-software-fix/patch-receipt.json) | Preserve the original/patched hashes and one-callsite scope. Supplemental source/disassembly reviews are identified below; the historical script is not a portable installer. |
| Private driver preparation | [Mesa 26.1.6](../hardware-tools/linux/mesa-26.1.6/README.md), [older Mesa comparison](../hardware-tools/linux/mesa-25.1.7/README.md) | Pinned package URLs/hashes, authentication evidence and process-local selection are more useful than an unexplained extracted library tree. |
| Decoder compatibility | [VideoMeta helper and H.264 flush backport](../hardware-tools/linux/video-compat/README.md) | Retain narrow patches, tests, source manifests and recorded device hashes. These are compatibility fixes, not independent FPS guarantees. |
| Normal GTK optimization | [Guarded runtime helper](../hardware-tools/gtk-opaque-page-runtime-v1/README.md) | Preserve the exact provider/opacity proof, scope restrictions, build and tests; it is disabled for the native transparent UI host. |
| Timing and route diagnostics | [GTK timeline](../hardware-tools/gtk-frame-timeline-v4/README.md), [submission trace](../hardware-tools/etnaviv-submit-trace-v2/README.md), [completion trace](../hardware-tools/etnaviv-completion-trace-v1/README.md), [GPU idle sampler](../hardware-tools/gpu-idle-sampler-v1/README.md), [GL metadata](../hardware-tools/webkit-gl-metadata-v1/README.md), [actual sample audit](../hardware-tools/video-sample-audit-v1/README.md) | Preserve reproducible bounded instruments, fixtures, decoders and limitations. They are diagnostic tools, not normal startup dependencies. |
| Background preparation and provenance | [Ocean preparation](../hardware-tools/ocean-video-preparation/README.md), [preset index](../design-presets/README.md), [Deep Sea provenance](../design-presets/deep-sea/PROVENANCE.md) | Keep original procedural generators, grading/encoding recipes, source hashes, media checks and licenses. Distinguish full-resolution UI from the smaller background video. |

The installed private WebKit, Mesa, GStreamer plugins, compositor and active background files are runtime dependencies. Archive their build provenance, but preserve their installed targets and the normal fallback. The startup/deployment manifests and actual active process paths must decide exclusions from device cleanup.

## Important source still in the private verification tree

The ignored `.verification/` tree must not disappear before these small artifacts are preserved. The paths below are local evidence locations, not promised public-release paths. Promote reviewed, sanitized source into a release directory separately; do not publish the whole tree.

| Local material | Preserve |
| --- | --- |
| `.verification/live-dashboard-v1/visual-fix/` | Source, minimal patch, symbol/disassembly evidence and historical reviews now have canonical copies in [webkit-software-fix](../hardware-tools/linux/live-dashboard-v1/webkit-software-fix/README.md), verified by its text-artifact manifest. Preserve private witness analysis and failed host-clear trials separately as historical diagnostics. |
| `.verification/native-path-v1/` | Observer patch, exact upstream/candidate hashes, analyzers, independent recomputation, matched backend/completion receipts and restoration proof. Preserve excluded-run labels. |
| `.verification/direct-decoder-v1/` | Direct-route experiment/patch, capability probes, source hashes, raw presentation rows and independent audit. The frozen-UI benchmark and later appearance preview are distinct. |
| `.verification/live-dashboard-v1/` | Activation/restore harnesses, actual-buffer verification tools, functional checks, corrected-activation receipts and raw timing coverage. Canonical runtime source now lives under `hardware-tools/linux/live-dashboard-v1/`; preserve provenance rather than treating every old copy as current. |
| `.verification/video-path-ab-v1/direct-receipts/` | All three A/B/A arms, sample-memory receipts, independent review and final restoration proof. The later visual withdrawal must accompany the initially favorable timing result. |
| `.verification/video-styles-v2/live-receipts/` | New-background progress logs, sanitized summary counters, protected hashes, guarded keep receipt and references to private UI captures. `app-live.json` contains household labels and must not be published unchanged. |
| `.verification/completion-capture-v1/`, `.verification/gpu-submit-capture-v1/`, `.verification/gpu-submit-capture-v2/`, `.verification/gpu-idle-capture-v1/`, `.verification/gl-metadata-capture-v1/` | Original bounded traces, decoded summaries, matched controls and interpretation notes. Retain metadata needed to recompute results instead of just a screenshot of a number. |

The WebKit correction is especially important: it removes one early whole-target clear while preserving damage-local clears and invalid-buffer repaint. The source ELF SHA-256 is `683b51f8a5edae2a8e0d27c1584e4e161826c49f3c76fffd06a480dda4b9e5e4`; the corrected private ELF is `d3375b29e994a20a4b240c9480c8b706f7d0bdf4b4fc6e0e8cc0167d03041b06`. The original build ID, disassembly, exact four-byte callsite replacement and complete-UI add/delete evidence belong together. The existing script is tied to one build and a private experiment path; it is not a portable installer. Keep the system library unchanged and retain the relevant upstream source/license material before preparing any binary distribution.

## Outcomes the archive must preserve

| Experiment | Conclusion to carry into release notes |
| --- | --- |
| Chromium/GLES2 and hardware decoding | Chromium 150 could use this GPU and decoder but remained choppy. Forcing GLES2 was not a general fix; there was no established universal 12-FPS browser cap. [Details](GRAPHICS_INVESTIGATION.md#browser-and-presentation-paths) |
| Larger tiles, forced linear buffers and older TextureMapper | No useful improvement, or slower results; reverted. Keep controls and negative results to avoid repeating the same guesses. [Details](GRAPHICS_INVESTIGATION.md#driver-buffers-and-composition-experiments) |
| Browser composition/GTK work | Localized rails, baked background treatment and the guarded GTK fix were useful scoped changes. Rates belong to their individual scene/driver versions. [Details](GRAPHICS_INVESTIGATION.md#permanent-guarded-gtk-background-optimization) |
| WebKit direct DMA-BUF A/B/A | Actual memory-route change improved GTK updates by 20.24% in that comparison, but later lost visible Ocean and was withdrawn. It is not the retained native-video route. [Details](GRAPHICS_INVESTIGATION.md#direct-dma-buf-input-matched-aba-comparison) |
| Native GL player near 18 presentations/s | Backend/no-blend switches did not solve it. Completion timing localized much of the delay before GPU completion; it did not measure pure shader time. [Details](GRAPHICS_INVESTIGATION.md#native-video-locating-the-18-fps-limit-2026-12-10) |
| Direct decoder to Wayland with cached UI | Two matched direct runs reached about 23.98 advancing hardware presentations/s versus 17.31 for the GL-player control. UI was frozen for this benchmark. Cage still converts/rotates into RGB; this is not NV12 KMS scanout. [Details](GRAPHICS_INVESTIGATION.md#direct-decoded-nv12-with-cached-transparent-ui-2026-12-10) |
| First live UI activation | Withdrawn: complete browser snapshots hid clock-only actual buffers. Its near-24 rate remains video-only evidence. Host-clear moves/removal also failed. [Details](GRAPHICS_INVESTIGATION.md#withdrawal-and-software-repaint-investigation) |
| Corrected live UI | Exact-build WebKit correction retained actual complete translucent UI and passed chore deletion/repaint checks; service-restart activation was retained. This did not establish reboot or long-term reliability. [Details](../hardware-tools/linux/live-dashboard-v1/README.md#missing-pixel-investigation) |
| Latest background checks | Digital Rise 23.981 advancing buffers/s at 120 seconds; Deep Sea 23.9821/s at 60 seconds; new black Cyberpunk terrain 23.9857/s at 60 seconds, zero skipped each. Keep the actual-UI evidence and explicit absence of new raw-cadence or owner-visual-approval claims. [Details](../hardware-tools/linux/live-dashboard-v1/README.md#rendering-and-control) |

Do not replace an earlier failed or withdrawn receipt with a later successful one. Preserve warm-up/window definitions, rate type, resolution, source-video hash, relevant process-library hashes, instrumentation, restoration outcome and any excluded samples with each result.

## Keep private; publish only reviewed extracts

- Actual UI screenshots, SHM/KMS pixel dumps, DOM/API captures, browser snapshots and capture archives can contain calendar titles, locations, household labels or chores. Use synthetic demonstrations for public illustrations; retain originals only in the private desktop archive.
- Browser profiles, cookies, OAuth/client JSON, token stores, paired-phone records, private settings, environment dumps, SSH material and connection logs are not release artifacts. Raw logs may contain authorization URLs, network identifiers or personal paths even when their filenames look technical.
- The project ignores `.verification/`, logs, runtime folders and several credential filename patterns. This is not a complete privacy filter: `.dat` stores, arbitrary JSON, images, archives and renamed credentials need explicit review. Use an explicit release-file allowlist rather than adding the entire workspace.
- Keep original private evidence immutable. Create separate sanitized extracts with a record of omissions; do not claim that the hash of an edited extract authenticates the original bytes. Numeric summary tables should retain their original metric definitions and qualification limits.
- Download caches, debug-symbol packages, duplicate source checkouts, failed build outputs and redundant media encodes are archival/reclamation candidates after verified copying and dependency exclusion. Prefer official package URLs, exact hashes, build recipes and required notices in GitHub. Do not automatically redistribute copied system binaries or raw stock footage with the source release.

## Completion record for the archive operator

Before marking cleanup complete, attach the exact selected-path inventory, preserved-runtime exclusions, desktop archive/file manifest, size totals and verified hashes. Record what was removed only after its archive copy has been verified. Finish with mirror service/runtime checks and a readable dashboard check. If a file cannot be safely classified, retain it and mark the remaining work; do not infer success from a completed copy command alone.

Publication and a portable installer remain separate tasks. This index preserves enough source and qualified evidence to prepare them without keeping every graphics experiment on the mirror.
