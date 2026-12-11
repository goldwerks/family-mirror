# Isolated H264 flush backport v1

Source archive of the isolated build. The device controller subsequently tested
this candidate in WebKit: the first loop passed and playback continued without
a media error. Full-page graphics performance remains unresolved; see the
[current verification summary](../README.md).

Paths and checks below describe the original private device build. No ELF
binaries or downloaded archives are included in this repository. To reproduce
them, first run `python3 ../prepare.py h264-flush-v1` from this directory.

## Purpose and source

Backport only the H264 portion of upstream commit:
https://github.com/GStreamer/gstreamer/commit/ac07f625c320a5b3ab38b0bdd098ed69104247dc

The patch preserves GstFlowReturn from output-pool acquisition through bitstream
submission and decode_slice/end_picture. GST_FLOW_FLUSHING must reach the base
class, instead of becoming fatal GST_FLOW_ERROR during a loop/seek. It does not
change buffer counts, formats, driver calls, allocation sizes, or texture paths.
The upstream patch also changes H265/MPEG2; those parts are deliberately excluded.

Installed baseline: gstreamer1.0-plugins-bad and bad runtime libraries
1.26.2-3+deb13u3. System plugin reports 1.26.2. Baseline plugin SHA256:
607ea40f4692eb25a6fee0ccdd815957b4fac4728562b478ba4efbed4103ced4
It remains unchanged after the build/checks.

Source is Debian's original gst-plugins-bad1.0_1.26.2.orig.tar.xz, verified against
its .dsc SHA256, plus the exact H264-only upstream diff (zero fuzz; line offsets).
Debian's matching patch series was reviewed: none touches sys/v4l2codecs. The
existing codec-parser/runtime libraries retain all installed Debian security
patches; no library is rebuilt or replaced. Original archives, .dsc, Debian
patches, and complete upstream diff are in downloads/source for audit.

## Artifact and selection

output/libgstv4l2codecs.so is the only rebuilt runtime artifact.
SHA256: 392eaac3fb3b5b215c6f0abe3a8c4a114398e1a4895c3ac16468b133521ad05f

pluginset/ contains the same real library plus symlinks to the existing system
plugins, excluding the original libgstv4l2codecs.so. This is intentional: with
both private and default paths, a fresh asynchronous registry scan selected the
system duplicate afterward. The private pluginset eliminates that duplicate.

A deployment controller may copy pluginset/ preserving symlinks into a sandbox-
visible /usr/local directory, then select it for ONLY the browser process using:

    GST_PLUGIN_PATH_1_0=
    GST_PLUGIN_PATH=
    GST_PLUGIN_SYSTEM_PATH_1_0=<absolute copied pluginset directory>
    GST_REGISTRY=<private writable registry filename>

Do not globally set these variables. Do not use GST_REGISTRY_FORK=no: the default
system scan hit an Illegal instruction in that experimental check. The standard
separate scanner remains enabled in the successful test; no change for that
unrelated scan issue is included here. A relocated deployment needs a fresh
private registry, since registry entries contain absolute paths.

Successful factory check with the staged pluginset reports:
  Filename: .../v4l2-h264-flush-v1/pluginset/libgstv4l2codecs.so
  Binary package: Family Mirror isolated H264 flush backport ac07f625

The original build checks below did not establish playback performance. The
subsequent device test is recorded in the current verification summary above.
Keep the separately staged VideoMeta negotiation helper when conducting the
controlled browser test. This plugin does not replace that helper.

## Build and dependencies

build.sh compiles only the 13 files listed by the upstream v4l2codecs Meson target,
using GCC14 with -O2, -g, -fPIC and the same Linux source headers. build/config.h
records Linux makedev availability and plugin identification. No NEON/SVE/CPU-
specific optimization is forced. -z defs rejects unresolved link symbols.

Required installed tools: cc, shell, pkg-config, Python3, dpkg-deb, GLib headers.
GStreamer core/base/bad, GUdev, udev development headers and the patch executable
were downloaded as .deb files and extracted privately; no package was installed.
The unstable GstCodecs headers come from the exact 1.26.2 source tree matching the
installed libgstcodecs 1.26.2 runtime.

Runtime dependencies resolve to existing /lib/aarch64-linux-gnu libraries:
GStreamer core, base, video, pbutils, allocators, codecs, codecparsers, GUdev,
GLib/GObject and their existing dependencies. See build/ldd.txt. No RPATH or
alternate library tree is required. Compiler output is in build/build.log;
remaining signedness warnings are in unchanged upstream code.

To rebuild the already-prepared audited tree:

    sh build.sh
    python3 test_flow.py

To reproduce source preparation in a new directory, copy downloads/, build.sh,
build/config.h, h264-flushing.patch, and test_flow.py. Verify downloads against
DOWNLOAD-SHA256SUMS, extract the two .tar.xz files under source/ with Python
TarFile.extractall(filter='data'), then extract every .deb under headers/ using
`dpkg-deb -x`. Apply:

    headers/usr/bin/patch --batch --forward --fuzz=0 -p3 \
      -d source/gst-plugins-bad-1.26.2 < h264-flushing.patch
    sh build.sh
    python3 test_flow.py

## Verification

- Exact upstream H264 diff applied with zero fuzz.
- All other files in the v4l2codecs subtree match the original archive.
- All caller conversions reviewed; GST_FLOW_OK is 0, so old boolean tests and
  FALSE returns were checked absent in the converted flow-return functions.
- test_flow.py extracts the actual ensure_output_buffer/end_picture function
  bodies into a small C harness with controlled acquisition/submission results.
  OK, FLUSHING, EOS and ERROR are preserved; existing-buffer fast path and field
  flags are preserved. This isolates return semantics; it is not hardware decode.
- Shared object builds and all dynamic dependencies resolve.
- Direct plugin load succeeds with LD_BIND_NOW=1.
- A fresh private registry selects the candidate from pluginset/ and registers
  the real v4l2slh264dec factory; default hardware-discovery behavior is retained.
- Original installed plugin hash remains unchanged.

The plugin still contains unchanged H265, MPEG2, VP8/9 and AV1 registration code;
only H264 behavior is patched. Licensing remains upstream LGPL with notices in
source; no source headers were removed.
