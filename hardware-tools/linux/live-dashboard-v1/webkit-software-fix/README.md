# Exact-build WebKit software repaint correction

This folder preserves the text source, source-equivalent patch and exact-build evidence for the mirror's private WebKitGTK correction. It contains no WebKit binary, debug-table binary, household data, browser state or display capture. The original system library was not replaced.

The transparent software UI initially retained only the clock after partial repaints. A synchronized diagnostic found the static pixels had already disappeared in the incoming SHM image; the compositor cache and selected overlay faithfully copied that loss. Changing or removing the GTK host clear did not fix it. WebKit's `NonCompositedFrameRenderer::updateRendering()` cleared the whole transparent target before subsequently painting only its damaged rectangles.

The narrow correction removes that early `m_surface->clear({ })` call. Damage-local Src clears, real deletion/update painting, target damage tracking, and first-frame/full-target painting remain. It does not ignore transparent pixels or add continuous full-page redraws.

## Source and binary identities

Pinned source is WebKit's [`webkitgtk-2.54.3` tag](https://github.com/WebKit/WebKit/tree/webkitgtk-2.54.3). `upstream/source-download.json` records the two exact source URLs, lengths and SHA256 values. Both complete source files retain their upstream copyright and license headers.

| Item | Identity |
| --- | --- |
| Debian build | `libwebkit2gtk-4.1-0` / matching debug symbols `2.54.3-1~deb13u1`, ARM64 |
| Original system library | `/usr/lib/aarch64-linux-gnu/libwebkit2gtk-4.1.so.0.24.6` |
| Original length | 97,836,848 bytes |
| Original SHA256 | `683b51f8a5edae2a8e0d27c1584e4e161826c49f3c76fffd06a480dda4b9e5e4` |
| Original build ID | `b24ab3a4e0df82c8a89095d63627ce82cb8b4fa6` |
| Patched private SHA256 | `d3375b29e994a20a4b240c9480c8b706f7d0bdf4b4fc6e0e8cc0167d03041b06` |
| Exact callsite / file offset | `0x146b410` |
| Original / replacement bytes | `43eeff97` / `1f2003d5` (AArch64 BL → NOP) |

The ELF build-ID note remains unchanged by this four-byte private edit. **Use the full patched SHA256 to distinguish the copy**; the retained build ID alone does not identify modified bytes. `evidence/matched-symbols.json` records official Debian debuginfod URLs and hashes for the exact-build symbol/string sections; the large binary sections are excluded. Disassembly labels in the stripped ELF are approximate exported-symbol labels: use the matched local symbols and caller-call receipt for actual function names.

## Reproduction

`retain-undamaged-software-pixels.patch` expresses the same change against the pinned upstream source. It is source documentation, not a prebuilt generic replacement library. In a complete checkout of the exact tag, review and dry-run it with `git apply --check /path/to/retain-undamaged-software-pixels.patch`; building/validating a whole replacement WebKit is a separate task.

The preserved `patch-private-webkit.py` is the historical exact-build diagnostic used on the mirror. It validates original whole-file hash/length, AArch64 ELF metadata, executable-segment mapping, build-ID bytes, surrounding instructions and the unique callsite before writing a new private copy. It leaves the installed system library unchanged. Its fixed output contract is deliberately retained:

```text
/home/mirror/family-mirror-browser-test/live-dashboard-v1/visual-fix/candidate/private-webkit
```

The parent `candidate` directory must exist and the `private-webkit` output must not. Archiving old test directories does not affect the installed runtime, but using this historical tool later requires deliberately recreating that workspace or separately reviewing a path-only adaptation. Do not run it against a different WebKit build or treat offsets as portable.

The deployed UI launcher loads the separately installed copy under `/usr/local/lib/family-mirror/live-dashboard-v1/private-webkit/` only for the native transparent UI and its WebKit children. The normal fallback and original system library remain separate. This folder is an archival/reproduction package; creating it did not patch, install or restart anything.

## Evidence and status

The two notes under `review/` preserve the pre-test semantic review and therefore contain historical “pending”/diagnostic language. Likewise `patch-receipt.json` keeps its original `unverified private diagnostic` status: it describes artifact creation, not final acceptance. Do not rewrite historical evidence as if it already contained later results.

Later actual incoming-SHM and plane-35 checks retained clock, calendar and chores across updates, preserved fractional alpha, and removed an added chore without stale pixels. The corrected private WebKit process mapping and service restart were verified before retention. Current acceptance and limitations are recorded in the parent [deployment record](../deployment.json) and [runtime README](../README.md), not inferred from the old receipt. No board-reboot or universal portability claim is made here.

Run `python -B verify-source.py` for a read-only check of source provenance, exact patch contents, binary-identity metadata, evidence hashes and the preserved patch-script syntax. It neither needs nor opens the actual WebKit library. `text-artifact-manifest.json` records the included text artifacts; original private screenshots and logs remain outside the public-source folder.
