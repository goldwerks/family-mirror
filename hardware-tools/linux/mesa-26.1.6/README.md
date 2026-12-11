# Isolated Mesa 26.1.6 for the original mirror board

This folder records the official Debian ARM64 Mesa libraries prepared for the
i.MX8M Mini / Vivante GC600 mirror on 2026-12-09. The four installed Mesa packages
remain `25.0.7-2+deb13u1`; the newer libraries are selected per process.

The original full-resolution native video benchmark reached 24 FPS with no
dropped frames using NV12 hardware decoding and an external-OES texture. Browser
integration is a separate validation step; this artifact does not assert that
the browser integration is complete. Keep the original 1080×1920 video and the
panel's native mode throughout verification.

## Recorded files

| File | Purpose |
| --- | --- |
| `manifest.json` | Original staging snapshot: exact package versions, official URLs, package/library SHA256 values, and verification results. Its original paths and “not activated” field describe that snapshot, not the current service state. |
| `with-mesa-26.1.6.sh` | Exact copy of the staged process wrapper at `/usr/local/lib/family-mirror/with-mesa-26.1.6.sh`. |
| `egl-vendor.json` | Exact copy of the relocated private EGL vendor descriptor. |
| `isolated-apt.conf`, `sources.list` | Original isolated apt configuration used to authenticate and download the package set. Paths refer to the original preparation directory. |
| `inrelease-signature.txt` | Signing fingerprints returned by successful `sqv` verification against Debian's archive keyring. |
| `copied-files.json` | Source paths and SHA256 values for these exact text copies. |

This folder contains no ELF libraries or Debian package binaries.

## Package set and verification

All four packages are `26.1.6-1~bpo13+1`, architecture `arm64`, from the official
`https://deb.debian.org/debian` archive, suite `trixie-backports`:

- `libegl-mesa0`
- `libgbm1`
- `libgl1-mesa-dri`
- `mesa-libgallium`

The original preparation used private apt lists, cache, and source files under
`/home/mirror/family-mirror-browser-test/mesa-backport/`. Authentication remained
enabled. The InRelease signature was independently verified with `sqv` and
`/usr/share/keyrings/debian-archive-keyring.gpg`; every package SHA256 matched the
authenticated package metadata. Packages were extracted with `dpkg-deb -x`.

All 40 package dependency expressions and all five extracted ELF `ldd` checks
passed. No additional runtime package was required on this mirror. Relevant
installed versions at verification were:

| Runtime | Installed version |
| --- | --- |
| libc6 | `2.41-12+deb13u6` |
| libdrm2 / libdrm-amdgpu1 | `2.4.124-2` |
| libllvm19 | `1:19.1.7-3+b1` |
| libwayland-client0 | `1.23.1-3` |

The packages total 11,101,748 bytes; the extracted prefix totals 51,436,058 bytes.
The original before/after installed-package snapshots were identical. Detailed
preparation logs and dependency checks remain in the mirror's staging directory.

## Reproduce the extracted package set

Run this on a Debian ARM64 Linux system with `dpkg-deb`, from this documentation
folder. It downloads only the exact manifest URLs, verifies the recorded hashes,
and extracts into a new directory. It does not install packages or activate a
renderer. If a recorded archive URL is unavailable, stop and locate that exact
version rather than silently substituting another release.

```sh
python3 - <<'PY'
from pathlib import Path
import hashlib, json, subprocess, urllib.request

manifest = json.loads(Path('manifest.json').read_text())
target = Path.home() / 'family-mirror-browser-test/mesa-26.1.6-reproduced'
target.mkdir(parents=True, exist_ok=False)
(target / 'debs').mkdir()
(target / 'prefix').mkdir()
for package in manifest['packages']:
    filename = Path(package['Filename']).name
    archive = target / 'debs' / filename
    with urllib.request.urlopen(package['downloadURL']) as response:
        data = response.read()
    digest = hashlib.sha256(data).hexdigest()
    if digest != package['verifiedSHA256']:
        raise RuntimeError(f'SHA256 mismatch: {filename}')
    archive.write_bytes(data)
    subprocess.run(['dpkg-deb', '-x', str(archive), str(target / 'prefix')], check=True)
print(target)
PY
```

Recheck the manifest's dependency requirements against the target system before
launching anything. Use the extracted library directory in `LD_LIBRARY_PATH`
when checking each ELF with `ldd`; resolve any `not found` result first. The
recorded successful checks apply to this mirror's runtime versions above.

## Staged location and process-local activation

The mirror's sandbox-visible library prefix is:

```text
/usr/local/lib/family-mirror/mesa-26.1.6/usr/lib/aarch64-linux-gnu
```

The wrapper exports these variables only to its child process:

```text
LD_LIBRARY_PATH=<prefix>
LIBGL_DRIVERS_PATH=<prefix>/dri
GBM_BACKENDS_PATH=<prefix>/gbm
__EGL_VENDOR_LIBRARY_FILENAMES=/usr/local/lib/family-mirror/mesa-26.1.6/egl-vendor.json
```

`egl-vendor.json` points to the matching prefix's `libEGL_mesa.so.0`. If the
prefix is relocated again, update both the wrapper and this absolute JSON path.
The `/usr/local/lib` location makes the files available within WebKit's existing
sandbox; keep the sandbox enabled.

For an already prepared native test, wrap only the GStreamer child:

```sh
/usr/local/lib/family-mirror/with-mesa-26.1.6.sh <existing-command-and-arguments>
```

For browser integration, wrap the kiosk/browser process while keeping Cage on
the installed driver. Verify the actual playback-owning `WebKitWebProcess`, not
only its Python/GTK parent: `/proc/<pid>/maps` must contain the private prefix's
`libEGL_mesa.so.0.0.0`, `libgbm.so.1.0.0`, and
`libgallium-26.1.6-1~bpo13+1.so`. The same process must not simultaneously use the
installed Gallium 25.0.7 library.

The proven native path retains `GLMemory / RGBA / external-oes` through the sink.
For WebKit, inspect the negotiated final appsink caps and any allocation errors;
an uploader-attempt log alone is insufficient. Browser flags or small compatibility
helpers belong in the separately reviewed kiosk configuration, not this generic
Mesa wrapper.

## Rollback and final checks

End the test process and launch its original command without the Mesa wrapper or
its four environment overrides. For a service-integrated trial, restore the
saved original command/environment. The installed Mesa package set and kernel
remain available because this setup did not replace them. Keep the extracted
files for comparison; deletion is unnecessary for rollback.

Before finalizing integration, verify physical motion and UI responsiveness over
multiple complete video loops, preserved native resolution, and stable memory
use. Monitor the mirror's existing CMA pool during a longer run; another board's
recommended CMA boot value is not a reason to alter this board's boot setup.
Remove verbose diagnostics after verification. rAF/rVFC counts alone do not prove
that frames reached the display.

## Upstream references

- [Mesa 25.1 release notes](https://docs.mesa3d.org/relnotes/25.1.0.html): etnaviv multi-planar YUV support.
- [NV12 implementation commit](https://github.com/chaotic-cx/mesa-mirror/commit/042138093f6e48134f073199b3d800161f258baf): native NV12/YUV-tiler path absent from Mesa 25.0.7.
- [Official Debian ARM64 package](https://packages.debian.org/trixie-backports/arm64/mesa-libgallium): backport package and dependency information; use the archived manifest for exact versions.
