# Original-board video compatibility fixes

Source-only record of two fixes tested on the BOE Family Mirror's original
i.MX8MM board. No compiled binaries, credentials, or package archives are stored
here. Nothing in this directory installs packages or activates a service.

## Verified status — 2026-12-09

- The narrowly scoped VideoMeta helper lets the hardware decoder negotiate
  DMA-BUF video with WebKit's GL sink.
- The H264 backport preserves normal flush results during seeking/looping.
  The controlled device test passed its first loop and continued playing with
  `readyState=4`, no media error, and native **1080 × 1920** video.
- **Overall graphics performance remains unresolved.** A separate full-page
  measurement was about 7.5 GTK frame-clock ticks per second. The loop fix is
  not a claim that the full interface renders smoothly.

These results used WebKitGTK 2.54.3, GStreamer 1.26.2 and the separately prepared
Mesa 26 driver. They do not require forcing RGBA 2D or external-OES caps: normal
negotiation selected RGBA external-OES once VideoMeta support was declared.

| Component | Scope | Recorded device artifact SHA256 |
| --- | --- | --- |
| [VideoMeta helper](meta-probe-v1/README.md) | One decoder's allocation query | `28003752eda31809d7f718aad744994163430f1be9caa33a6da06d2e06e86a15` |
| [H264 flush backport](h264-flush-v1/README.md) | H264 return-value propagation in v4l2codecs | `392eaac3fb3b5b215c6f0abe3a8c4a114398e1a4895c3ac16468b133521ad05f` |

The hashes identify tested device builds. Rebuilding in another directory or
with another compiler can change ELF/debug metadata and the resulting hash.
[manifest.json](manifest.json) pins the source files and download inputs.
`SOURCE-SHA256SUMS` covers the complete local source bundle. Each component's
`DEVICE-SHA256SUMS` preserves the original build manifest, including artifacts
that are intentionally absent from this repository.

## Reproduce on Linux ARM64

Copy this directory to a private build directory on the mirror or another
compatible Linux ARM64 machine. Do not run the preparation/build steps on the
Windows desktop. Existing prerequisites are Python 3.12+, `cc`, `pkg-config`,
`dpkg-deb`, GLib development headers and the matching GStreamer runtime libraries.

```sh
python3 prepare.py meta-probe-v1
cd meta-probe-v1
sh build.sh
LD_PRELOAD="$PWD/libmirror-meta-probe-v1.so" ./test_meta_probe_v1
cd ..

python3 prepare.py h264-flush-v1
cd h264-flush-v1
sh build.sh
python3 test_flow.py
```

Preparation verifies pinned downloads and extracts development headers/tools
inside the component directory. It neither installs them nor alters system
library paths. It refuses to overwrite an existing H264 source tree. If a
pinned Debian URL has moved, locate that exact package in Debian's archive;
do not substitute an unverified newer package.

Activation is intentionally separate. Consult the component notes and the
project's device documentation before choosing a browser-only plugin path.
