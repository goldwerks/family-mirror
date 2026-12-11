# Isolated Mesa 25.1.7 candidate for the original Mirror board

This is the source and verification record for a bounded Cog/WPE compatibility
test. It does not install system packages or change the display resolution.
The agent that prepared this bundle did not launch or activate it.

## Why this version

The mirror's installed Mesa 25.0.7 lacks the etnaviv native NV12 import support
added in Mesa 25.1. With the separately prepared Mesa 26.1.6, a native GStreamer
pipeline using the original 1080 x 1920 Ocean clip achieved 24 FPS without dropped
frames when it retained an external-OES texture. That result does not establish
browser performance.

Cog/WPE's older FDO backend then failed to initialize with the newer driver.
[Cog issue 774](https://github.com/Igalia/cog/issues/774) reports this regression
between Mesa 25.1.9 and 25.2, associated with the legacy Wayland display-binding
path. Debian's archived ARM64 Mesa 25.1.7 is a pre-25.2 candidate that also contains
NV12 import support. It is a compatibility experiment, not a proven browser fix.

References:

- [Mesa 25.1 release notes](https://docs.mesa3d.org/relnotes/25.1.0.html)
- [Mesa 25.2 release notes](https://docs.mesa3d.org/relnotes/25.2.0.html)
- [NV12 import change](https://github.com/chaotic-cx/mesa-mirror/commit/042138093f6e48134f073199b3d800161f258baf)

## Exact package source and trust chain

All eight packages came from the same official Debian experimental snapshot:

`https://snapshot.debian.org/archive/debian/20250805T000000Z/`

| Packages | Version |
| --- | --- |
| libegl-mesa0, libgbm1, libgl1-mesa-dri, mesa-libgallium | 25.1.7-1 |
| libllvm20 | 1:20.1.6-1~exp1 |
| libdrm2, libdrm-amdgpu1, libdrm-common | 2.4.125-1 |

The package files total **33,635,528 bytes**. Their declared extracted size totals
171,770 KiB, about 167.7 MiB. The libdrm-common package is architecture-independent;
the other packages are ARM64.

`prepare.py` verified this chain on the mirror:

1. Verify the archived `dists/experimental/InRelease` using installed `sqv` and
   `/usr/share/keyrings/debian-archive-keyring.gpg`.
2. Verify `main/binary-arm64/Packages.xz` against the authenticated Release SHA256
   and size.
3. Select the eight exact versions and verify each package SHA256 and size before
   extracting it with `dpkg-deb -x` into a private directory.

This deliberately uses historical metadata. Signature authenticity is verified;
current Release freshness is not asserted. No APT source or global package state
was changed. The successful signer fingerprints are recorded in
`inrelease-signature.txt`.

`manifest.json` contains every package URL, SHA256, size and dependency expression.
Its SHA256 is:

`c34f896ba0f64e6c57ac2009343a50a281f8b84383c4ff34024f29dd1498d700`

## Prepared paths on the mirror

- Preparation and retained package files:
  `/home/mirror/family-mirror-browser-test/mesa-25.1.7/`
- Private, root-owned runtime:
  `/usr/local/lib/family-mirror/mesa-25.1.7/`
- Opt-in launch wrapper:
  `/usr/local/lib/family-mirror/with-mesa-25.1.7.sh`
- Private GLVND vendor description:
  `/usr/local/lib/family-mirror/mesa-25.1.7/egl-vendor.json`

The runtime under `/usr/local` is visible inside WebKit's sandbox. It does not
replace libraries under `/usr/lib`. The installed Mesa 25.0.7 packages remain in
place, as does the independently prepared Mesa 26.1.6 directory.

The wrapper sets only process-local `LD_LIBRARY_PATH`, `LIBGL_DRIVERS_PATH`,
`GBM_BACKENDS_PATH`, and `__EGL_VENDOR_LIBRARY_FILENAMES`, then executes its
arguments. It does not start a browser by itself.

## Verification at preparation time

- All **54** dependency expressions were satisfied by either the private bundle
  or the mirror's installed packages.
- LLVM20's runtime dependency requirements matched the installed LLVM19
  requirements; no libc, compiler, kernel or system package update was needed.
- `ldd` resolved every dependency for private EGL, GBM, Gallium, LLVM20, libdrm2
  and libdrm-amdgpu1, both before and after copying to `/usr/local`.
- All **42 regular files** in the extracted runtime matched their staged copies
  by SHA256.
- The installed-package inventory before and after preparation was identical.
- No browser, compositor, display mode, service, or running environment was
  changed by this preparation task.

The full dependency record is in `dependency-checks.json`. Mirror-side `logs/`
contains package inventories, service snapshots and six `ldd` reports for each
location. Those diagnostic logs are not required to run the candidate.

## Reproduce without installing packages

Run the supplied `prepare.py` on the ARM64 mirror, not on the Windows desktop.
It uses the fixed preparation directory above and needs Python3, sqv,
debian-archive-keyring, dpkg-query, dpkg-deb and ldd already installed.

```sh
mkdir -p /home/mirror/family-mirror-browser-test/mesa-25.1.7
# Copy prepare.py into that directory first.
nice -n 19 python3 /home/mirror/family-mirror-browser-test/mesa-25.1.7/prepare.py
```

It leaves the verified libraries under `prefix/usr/`, writes the manifest and
dependency checks, and prepares the wrapper and vendor JSON. It does not copy
anything to `/usr/local` or activate it. Re-running it rechecks signatures and
dependencies, reuses package files only when their SHA256 matches, and refreshes
the before/after diagnostic records.

For a fresh staging destination, copy `prefix/usr/` to the private runtime root,
then copy the prepared vendor JSON and manifest there. Place the wrapper at the
separate wrapper path listed above and make it executable. Preserve symlinks.
The runtime and wrapper should be root-owned. Do not replace an existing staged
directory without reviewing its provenance first.

## Controlled activation and rollback

The owner of the live display test can prefix the existing browser command with
the wrapper, preserving the existing sandbox, Cage setup, native output mode and
browser arguments. Both the browser UI process and WebProcess must inherit the
private graphics environment. Cage can continue using installed Mesa.

Before attributing a result to this driver, inspect `/proc/<pid>/maps` for both
browser processes. Private EGL, GBM, Gallium, LLVM20 and libdrm must resolve under
`/usr/local/lib/family-mirror/mesa-25.1.7/`; installed GLVND dispatch libraries may
still appear under `/usr/lib`. Confirm that the WebProcess has a render device
open and does not log `EGL_NOT_INITIALIZED` or fall back to software rendering.

Use the original 1080 x 1920 video and unchanged native panel mode. Measure actual
presentation and video output, not JavaScript requestAnimationFrame alone.
Whether this resolves the separate WebKit/GStreamer VideoMeta negotiation issue
still requires a browser test.

Rollback is to relaunch the browser with its previously recorded command and
environment. Omitting this wrapper returns to the previous library selection;
if the previous test used the 26.1.6 wrapper, restore that wrapper explicitly.
No package downgrade, deletion, reboot, or Windows change is required.

## Local source-only copy

This folder contains no shared-library binaries. `copied-files.json` records the
mirror source paths and SHA256 values of the six copied source/evidence files.
The preparation script and manifest are sufficient to retrieve and verify the
same official package artifacts again.
