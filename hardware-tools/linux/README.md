# Original-board Linux startup reference

For a new installation, follow [Start here](../../docs/START_HERE.md) and the ordered [runtime setup guide](../../docs/NATIVE_RUNTIME_SETUP.md). This document preserves the deployment history and dependency rationale; its historical test sequence is not the installation order.

This directory records the Family Mirror startup configuration for the original
lululemon Mirror V1.1 board. The December 10, 2026 baseline reconciliation was an
offline source/configuration comparison. The optional GTK runtime described
below is now installed through the permanent `/etc` service drop-in. A normal
kiosk restart and a 185-second live check passed with the final runtime. No board
reboot was tested. This remains a source reference, not a complete installer or
boot image. The separate [native video/live UI integration](live-dashboard-v1/README.md)
is now retained after an exact-build WebKit correction and verified service
restart. Two actual-pixel captures retained the full UI, the clock rollover had
zero mismatches, post-start video progress was **23.975/s**, and the owner
confirmed the layout. That retained activation selected native rendering for
Ocean; Cinematic was restored as the selected style and uses the normal renderer. The initial activation was
withdrawn after clock-only pixels, so its historical **23.9863/s** remains
video-only evidence. Native geometry and the existing 540 × 960 video are
unchanged. No board reboot is claimed.

Later checks covered eight Ocean loop joins at **23.9802 advancing presentations/s**
with no skipped generations. A Cyberpunk Retro candidate passed actual UI
add/delete integrity and reported **23.9795/s** at 120.17 seconds with the same
native UI geometry and translucent pills. Its later permanent activation passed
a fresh service restart, progress checks through 120 seconds, two complete
actual SHM/overlay captures six seconds apart and unchanged protected hashes.
Ocean and Cyberpunk are now retained native options; the final 10–100-second
raw window measured **23.97983 advancing presentations/s** with zero skipped
video generations. No board reboot was tested. Cinematic now has 12 moving highlights; Amber has six small
interior gradient waves and no decorative moving rails. Both were checked in
physical WebKit, without claiming a new browser FPS result. See the
[latest checks](live-dashboard-v1/README.md#latest-style-and-loop-checks).

The current source also registers Digital Rise (upward cyan particles) and Deep
Sea (dark Pexels jellyfish), and replaces Cyberpunk's artwork with black
wireframe terrain. Both phone style selectors include the new choices. Separate
device counters reported **23.981 advancing buffers/s** for Digital Rise at
120 seconds, **23.9821/s** for Deep Sea at 60 seconds, and **23.9857/s** for the
new Cyberpunk terrain at 60 seconds, each with zero skipped generations. The
guarded four-background runtime update was retained with protected runtime
files unchanged. Actual complete translucent UI captures passed for Digital
Rise and Deep Sea. These are counter/UI checks, not new owner visual approval,
raw frame-cadence analysis or reboot qualification; the earlier Cyberpunk
figures above describe the previous asset. See the
[current style and chore behavior](../../README.md#what-it-does).

A private, exact-build WebKit correction passed actual SHM and overlay-plane
checks: calendar/chores persist and deletion restores the chore region exactly.
The 180-second bounded trial completed; its 120-second aggregate progress was
23.9848/s, but raw-ring rows were not captured. See the
[correction and qualification limits](live-dashboard-v1/README.md#missing-pixel-investigation).

The earlier **WebKit appsink** direct NV12 DMA-BUF promotion was withdrawn after the owner reported a live
dashboard with no visible Ocean, despite advancing media counters. Switching
back to the GLMemory route restored visible video, confirmed by the owner.
The earlier 15.77 GTK updates/second result is not an accepted usable optimization.
The permanent GTK fix, native dashboard and translucent pills remain intact.
The newer experiment uses a separate GStreamer/Wayland video client and ARGB
hardware UI overlay; it does not re-enable that withdrawn WebKit flag. Its
missing-UI failure was separately corrected. The established GLMemory browser
configuration remains the renderer for other styles and normal fallback.

## Canonical files

| Source | Installed location / purpose |
| --- | --- |
| [kiosk.py](kiosk.py) | `/usr/local/lib/family-mirror/kiosk.py`; GTK3/WebKitGTK kiosk |
| [family-mirror-kiosk.service](family-mirror-kiosk.service) | `/etc/systemd/system/family-mirror-kiosk.service`; consolidated startup reference |
| [Mesa wrapper](mesa-26.1.6/with-mesa-26.1.6.sh) | `/usr/local/lib/family-mirror/with-mesa-26.1.6.sh`; private browser Mesa selection |
| [GTK runtime wrapper](with-gtk-runtime-v1.py) | `/usr/local/lib/family-mirror/with-gtk-runtime-v1.py`; validates optional runtime pins and scopes its preload to the Python UI |
| [GTK runtime drop-in](zz-gtk-opaque-runtime-v1.conf) | `/etc/systemd/system/family-mirror-kiosk.service.d/zz-gtk-opaque-runtime-v1.conf`; applies the wrapper after the existing Mesa/video setup |
| [Video route drop-in](zz-video-direct-buffer-v1.conf) | `/etc/systemd/system/family-mirror-kiosk.service.d/zz-video-direct-buffer-v1.conf`; historical filename retained, now restores the visually confirmed GLMemory route |
| [Captured GTK runtime pins](gtk-opaque-runtime-v1.json) | `/usr/local/lib/family-mirror/gtk-opaque-runtime-v1.json`; deployed runtime binary and GDK hash manifest |
| [startup-manifest.json](startup-manifest.json) | Source hashes, captured configuration provenance, and runtime dependency hashes |
| [Native video integration and correction](live-dashboard-v1/README.md) | Versioned package at `/usr/local/lib/family-mirror/live-dashboard-v1/`; corrected activation retained after actual-pixel and service-restart verification |

The launcher requires the existing `mirror` account with UID 1000, the exact
`lululemon Mirror V1.1` device-tree model, and the systemd-created private runtime
directory. It keeps the display at scale 1 with the existing 90-degree LVDS
rotation, loads the local application at `http://127.0.0.1:8792/?display=1`, and
preserves the existing ephemeral browser session and recovery behavior. These
device assumptions need explicit review before porting this reference elsewhere.

The previous repository launcher still forced `WEBKIT_GST_DISABLE_GL_SINK=1`.
It now clears that obsolete workaround, matching the deployed launcher. Its
`/state` response also includes the deployed GTK `frame_counter` and `frame_time`
diagnostics. These describe the GTK frame clock, not independently measured
physical display FPS.

## Service consolidation and dependency boundaries

The consolidated unit below records the established normal-renderer fallback.
The live integration uses one late supervisor override while preserving
that base unit and its existing drop-ins. Removing that activation restores the
normal command below. The supervisor starts directly
with Python. Its source allowlists Ocean, Cyberpunk Retro, Digital Rise, Deep
Sea and Aquarium with fixed local media paths; private Mesa is applied before Cage only for
those native children. This source allowlist is separate from each asset's
deployment and device qualification. The current normal renderer retains the boundary below.

The canonical service consolidates the captured base unit, `mesa-test.conf` and
`video-debug.conf`, and adds the GTK runtime and video-route overrides. Restart behavior,
TTY handling, runtime permissions and the `multi-user.target` install target are
preserved. Consolidation is not an instruction to enable or restart the service.
The separate GTK drop-in is for the existing deployed base/drop-in arrangement;
its command is already included in the consolidated source unit. Review existing
drop-ins before installation: systemd still applies them and they can override
the consolidated file.

The existing `family-mirror.service` application, Cage, `wlr-randr`, Python GI,
GTK3, WebKit2 4.1, GStreamer, and the device's display/kernel stack are separate
prerequisites. The service preserves these graphics dependencies and scopes:

- Cage starts with the system Mesa stack. The [Mesa 26.1.6 wrapper](mesa-26.1.6/README.md)
  selects private Mesa only for the Python/GTK/WebKit child and its descendants.
- `WEBKIT_GST_DMABUF_SINK_DISABLED=1` restores the visible GLMemory route at
  WebKit's appsink. Decoder/page DMA-BUF use and hardware decoding remain;
  this is not a software-decoding switch. The [VideoMeta helper](video-compat/meta-probe-v1/README.md)
  retains its deployed service-wide `LD_PRELOAD` scope,
  including Cage; it has not been moved to the child-only wrapper.
- `GST_PLUGIN_PATH_1_0` is empty and `GST_PLUGIN_SYSTEM_PATH_1_0` selects
  `/usr/local/lib/family-mirror/gst-h264-flush-v1`. That directory is the complete
  private pluginset described in the [H264 flush backport](video-compat/h264-flush-v1/README.md):
  the patched decoder plus symlinks to the other system plugins, excluding the
  duplicate stock decoder. Copying only the patched `.so` there is insufficient.
- The standard separate GStreamer plugin scanner remains enabled. Do not add
  global plugin environment settings or `GST_REGISTRY_FORK=no`. A relocated
  pluginset requires a fresh private registry because cached paths are absolute.

The four `GST_DEBUG*` settings are retained diagnostics, not requirements for
hardware acceleration. They write a level-2 log and possible pipeline graphs
under `/run/family-mirror-kiosk`. The original `video-debug.conf` mixed these
settings with the helper and decoder selection; removing that entire drop-in
would also remove those functional settings. Measure any logging change
separately before changing the recorded baseline.

No bounded audit helper, temporary profiler preload or benchmark startup is
included. The permanent-capable GTK runtime has its own controls and safeguards
below. See [video compatibility sources](video-compat/README.md) for the separate
helper/decoder builds and [the graphics investigation](../../docs/GRAPHICS_INVESTIGATION.md)
for measured results.

## Optional GTK runtime and transparent pills

The [runtime source and fixtures](../gtk-opaque-page-runtime-v1/README.md) remove
GTK's redundant background work only when an already opaque final WebKit page
covers the native 1080 × 1920 window. The translucent pills and Ocean are already
composed inside that page; their transparency remains intact. This does not make
the pills opaque, lower the display resolution or change the video source.

The launch chain is Cage, the existing private Mesa wrapper, the new GTK wrapper,
then `/usr/bin/python3 -B /usr/local/lib/family-mirror/kiosk.py`. Only the final
Python UI process receives `libmirror-gtk-opaque-page-runtime-v1.so`. Before GI
loads, `kiosk.py` removes just this library from inherited `LD_PRELOAD`, so WebKit
subprocesses retain the original graphics environment. The existing VideoMeta
preload and its Cage scope are preserved.

Deployment installs the runtime library and its root-owned hash manifest at:

```
/usr/local/lib/family-mirror/libmirror-gtk-opaque-page-runtime-v1.so
/usr/local/lib/family-mirror/gtk-opaque-runtime-v1.json
```

The manifest pins the runtime binary and GDK provider; it is distinct from this
repository's `startup-manifest.json`. The wrapper checks the manifest, hashes,
exact kiosk command, requested mode and private runtime directory before adding
the preload. If validation fails, it launches the original kiosk command without
this optimization. `MIRROR_GTK_OPAQUE_RUNTIME_DISABLE=1` selects that fallback
explicitly. `MIRROR_GTK_OPAQUE_RUNTIME_MODE=observe` retains tracking and counters
but never changes drawing results.

The included manifest captures one deployed build. Rebuilding the library
requires replacing its manifest hash with the actual rebuilt binary's hash.
Changing the manifest cannot authorize a different GDK implementation: the
library independently pins the reviewed provider hash and exact callsites.

The library independently verifies the real loaded GDK provider's hash against
its executable mapping's device and inode. It also requires the reviewed GDK
symbol and callsites, native geometry, a contained clip and complete opaque
texture provenance. Unknown or unsupported drawing paths retain GTK's original
behavior. Table exhaustion, an identity mismatch or status I/O failure disables
treatment; the runtime never resets failed provenance to make it qualify again.

Tracking starts with the first EGL calls and has no 90-second deadline or audit
log cap. Diagnostics are fixed-size counters written every five monotonic seconds to
`/run/family-mirror-kiosk/gtk-opaque-runtime-v1-PID.json`, using atomic replacement.
There is no per-frame event log. Treatment waits for the first successful status
publication. The service's private 0700 runtime directory is cleared between
instances by `RuntimeDirectoryPreserve=no`, so old PID files do not accumulate.
Check the current UI PID and fresh timestamps; a stale file does not prove the
process is still running.

## Narrow disable and rollback

Disable only this optimization with a service override. For a temporary rollback
until the next boot, create the following file on the mirror:

`/run/systemd/system/family-mirror-kiosk.service.d/zzzz-disable-gtk-runtime-v1.conf`

```ini
[Service]
Environment=MIRROR_GTK_OPAQUE_RUNTIME_DISABLE=1
```

Then apply it and restart only the kiosk:

```sh
sudo systemctl daemon-reload
sudo systemctl restart family-mirror-kiosk.service
```

To retain that disable across boots, place the same override under
`/etc/systemd/system/family-mirror-kiosk.service.d/` instead. To restore the
optimization, remove only the disable override you created, then reload and
restart the kiosk again. This works with either the consolidated service or the
older base unit plus GTK drop-in. It leaves the application server, private Mesa,
VideoMeta helper, decoder pluginset, transparent styling and display mode intact.
Do not remove `video-debug.conf` as a GTK rollback: it also carries functional
video settings. A mirror reboot is unnecessary.

## Verification and limits

The earlier baseline reconciliation verified captured hashes, compiled the
canonical Python source without executing it, compared its parsed AST with the
captured launcher, and compared normalized service directives after applying the
two original persistent drop-ins. The Mesa wrapper remained byte-identical.
The GTK integration additionally changes the child preload handling and startup
command; the manifest records source and captured runtime identities separately.

The production runtime build and tracker, Cairo forwarding, actual libepoxy
dispatch and runtime guard fixtures passed on the mirror. The runtime fixtures
include simulated uptime beyond 90 seconds and old audit-cap independence;
separate live checks established continued operation on the physical device.

The final runtime, including the monotonic status wait, passed a normal kiosk
restart followed by a 185-second check in new UI PID 35850. Actual skipped-region
and page-draw counters continued advancing beyond 90 seconds, with zero background
map/upload calls and no identity, provenance or status errors. The GTK helper was
loaded only into the Python UI process; the translucent pill layout and native
1080 × 1920 display remained intact. The recovery timer was stopped after
verification and the kiosk service remained active. No board reboot was tested.

Across the final observation interval, the page-update proxy averaged 13.382
updates/second, or 74.73 ms per update, compared with 10.050 updates/second and
99.50 ms in the earlier observe-only baseline. The final steady intervals were
13.59–13.65 updates/second. These are measured update-counter rates, not an
independent measurement of physical display FPS, and they do not establish
24 FPS playback.

An eight-step lifecycle check also passed: Base style and application sleep
paused video activity, while wake/reload returned Ocean to valid operation in
the same UI process. That check used the preceding binary with identical drawing
guards; the final binary changed only the status wait to a monotonic clock and
was then rebuilt and checked through the restart/185-second run above.

No ELF binaries are bundled in this directory. The captured deployment hash
manifest is included, but installing these reference files alone does not install
the private graphics dependencies or build a matching runtime. Default-shell
`gst-inspect` output does not prove which plugin the service uses: factory checks
must use its effective plugin environment.
