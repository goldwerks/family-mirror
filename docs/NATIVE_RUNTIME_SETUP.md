# Build and install the original-board graphics runtime

This guide starts **after a compatible original mirror board boots Linux, displays an image, and accepts SSH**. For the complete route and the missing stock-firmware conversion prerequisites, start with [Start here](START_HERE.md). Installing the Node.js dashboard does not install this graphics stack.

Use these commands **on the mirror's Debian ARM64 system**, logged in as `mirror`; do not paste them into Windows PowerShell. The reference assumes `/home/mirror/family-mirror` contains this repository and the application already works at `http://127.0.0.1:8792/`. Build in a separate directory, then install root-owned runtime files. Keep SSH open while checking the screen.

The preparation commands below are derived from the included sources. They organize the existing reproduction pieces into an installation sequence; this entire clean-machine sequence has not yet been executed on a second mirror. Stop at a failed prerequisite instead of disabling a guard or substituting a different binary version.

## 1. Check the board and Linux prerequisites

The retained installation uses the following combination. A different board, kernel, library build or output name needs porting and fresh validation.

| Requirement | Reference / check |
| --- | --- |
| Board | BOE lululemon Mirror V1.1; original NXP i.MX8M Mini, Vivante GC600; device-tree model exactly `lululemon Mirror V1.1` |
| OS | Debian ARM64; working LVDS, backlight, etnaviv and Hantro support; tested kernel based on Linux 6.18.60 |
| User | `mirror`, UID 1000; home `/home/mirror` |
| Display | Output `LVDS-1`; 1920 x 1080 physical mode, rotated 90 degrees to 1080 x 1920, scale 1 |
| KMS assignment | `mxsfb-drm`, primary plane **33**, ARGB overlay plane **35**, CRTC **37**; currently pinned in `cached-overlay.c` |
| Desktop runtime | system Cage, `wlr-randr`, wlroots 0.18.2, GTK3, Python GI/Pycairo, WebKit2 4.1 API |
| WebKit binary | Debian ARM64 `libwebkit2gtk-4.1-0` **2.54.3-1~deb13u1**, exact hash below |
| Video runtime | GStreamer **1.26.2**, bad-plugin baseline **1.26.2-3+deb13u3**; hardware `v4l2slh264dec` and `waylandsink` |
| Private Mesa | Four ARM64 packages **26.1.6-1~bpo13+1**, extracted separately from system Mesa |
| Build tools | Python 3.12+, C compiler, `pkg-config`, `dpkg-deb`, `wayland-scanner`, Wayland protocols and development headers for GLib, Wayland server, xkbcommon and pixman; matching wlroots/libdrm headers |
| Application | Node.js 22+, application service running as `mirror`, using the default `/home/mirror/.local/share/FamilyMirror` data location |

### Install the missing user-space tools on Debian

The base Linux image is not a complete graphical desktop. In particular, do not assume it already includes Cage, the Python GI bindings or the WebKit introspection package. On the **mirror**, inspect available versions first:

```sh
sudo apt-get update
apt-cache policy libwlroots-0.18 libwebkit2gtk-4.1-0 gir1.2-webkit2-4.1 gstreamer1.0-plugins-bad
```

The exact-build native correction below requires WebKit `2.54.3-1~deb13u1`; both its library and introspection package must resolve together. Debian's [WebKit introspection package](https://packages.debian.org/trixie/gir1.2-webkit2-4.1) supplies the `WebKit2` API used by Python, and its dependencies select the matching library. The following simulation requests the missing runtime/build tools without applying package changes:

```sh
mirror_packages='cage wlr-randr python3-gi python3-cairo python3-gi-cairo gir1.2-gtk-3.0 gstreamer1.0-tools gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-gl dbus-user-session libpam-systemd kbd build-essential pkg-config libglib2.0-dev libwayland-dev wayland-protocols libxkbcommon-dev libpixman-1-dev ca-certificates curl'
sudo apt-get --simulate install --no-install-recommends $mirror_packages \
  libwlroots-0.18=0.18.2-3 \
  libwebkit2gtk-4.1-0=2.54.3-1~deb13u1 \
  gir1.2-webkit2-4.1=2.54.3-1~deb13u1 \
  gstreamer1.0-plugins-bad=1.26.2-3+deb13u3
```

For a fresh matching image, review the proposed package actions, then repeat that command without `--simulate` to install them. If the exact packages are unavailable, or resolution would remove/downgrade unrelated installed software, stop and resolve the version mismatch first. This is not a command to reinstall the kernel or change the desktop computer. These packages do not install the private Mesa, patched decoder or WebKit correction; those steps follow separately. Record the resolved package versions with your build.

Read-only checks after the tools are present:

```sh
uname -m
uname -r
id
tr -d '\000' < /sys/firmware/devicetree/base/model
printf '\n'
dpkg-query -W libwebkit2gtk-4.1-0 libwlroots-0.18 gstreamer1.0-plugins-bad
command -v cage wlr-randr python3 cc pkg-config dpkg-deb wayland-scanner chvt gst-inspect-1.0
pkg-config --modversion gobject-2.0 wayland-server xkbcommon pixman-1
ls -l /dev/dri /sys/class/backlight
curl --fail http://127.0.0.1:8792/ -o /dev/null
python3 - <<'PY'
import gi, cairo
gi.require_version('Gtk', '3.0')
gi.require_version('WebKit2', '4.1')
from gi.repository import Gtk, WebKit2
print('GTK:', Gtk.get_major_version(), Gtk.get_minor_version())
print('WebKit:', WebKit2.get_major_version(), WebKit2.get_minor_version(), WebKit2.get_micro_version())
PY
```

The fixed DRM object IDs are not universal hardware identifiers; a different enumeration requires reviewing the compositor checks, not forcing the existing IDs onto another device. If the libdrm `modetest` utility is available, inspect the connector, CRTC and plane list without changing display modes:

```sh
modetest -M mxsfb-drm -c -p
```

The current source requires primary plane 33, overlay plane 35 and CRTC 37, with linear XRGB8888 primary and ARGB8888 overlay framebuffers at 1920 x 1080. The runtime also checks the effective framebuffer offsets, geometry and plane assignment. A different result is a porting gate; the driver name alone does not qualify the hardware.

There is no kernel, device tree, bootloader, OS image or prebuilt graphics library in this repository. A stock mirror, missing display driver, or missing hardware decoder is a **blocking prerequisite**, not something these service files repair. Obtain matching Debian packages through authenticated repositories; if an exact recorded version is unavailable, locate that version or stop for porting. Do not downgrade unrelated system libraries simply to make a hash check pass.

Run the following setup blocks in the same shell so `repo`, `work` and `runtime` remain defined. `set -eu` stops the shell on a failed command or unset variable; if a prerequisite fails, investigate it before reconnecting and resuming. Make a private build copy once, from a fresh checkout:

```sh
set -eu
repo=/home/mirror/family-mirror
work=/home/mirror/family-mirror-native-build
test ! -e "$work"
mkdir -m 700 "$work"
cp -a "$repo/hardware-tools" "$work/"
```

Save the current service definitions before changing an existing installation. `systemctl cat family-mirror-kiosk.service` includes drop-ins; inspect those as well as the main unit. Keep the working SSH/network setup and application service independent of the kiosk. The new-install examples below deliberately stop when their destination already exists.

## 2. Prepare private Mesa

Follow [Mesa reproduction](../hardware-tools/linux/mesa-26.1.6/README.md#reproduce-the-extracted-package-set) from the copied `mesa-26.1.6` directory. The included Python example downloads four exact manifest URLs, verifies their SHA256 values and extracts them without replacing system packages. Its output is `/home/mirror/family-mirror-browser-test/mesa-26.1.6-reproduced/prefix`.

Check every recorded dependency and resolve any `ldd` entry reported as `not found`. The wrapper and EGL descriptor have fixed installation paths; copying the libraries into an arbitrary folder without updating both does not activate this stack.

For a new installation:

```sh
runtime=/usr/local/lib/family-mirror
mesa_stage=/home/mirror/family-mirror-browser-test/mesa-26.1.6-reproduced/prefix
test -d "$mesa_stage/usr/lib/aarch64-linux-gnu"
test ! -e "$runtime/mesa-26.1.6"
sudo install -d -m 755 "$runtime/mesa-26.1.6"
sudo cp -a "$mesa_stage/." "$runtime/mesa-26.1.6/"
sudo chown -R root:root "$runtime/mesa-26.1.6"
sudo install -m 644 "$work/hardware-tools/linux/mesa-26.1.6/egl-vendor.json" "$runtime/mesa-26.1.6/egl-vendor.json"
sudo install -m 755 "$work/hardware-tools/linux/mesa-26.1.6/with-mesa-26.1.6.sh" "$runtime/with-mesa-26.1.6.sh"
```

Keep the system Mesa packages. In normal browser mode, system Cage starts first and private Mesa applies to the GTK/WebKit child. In native-video mode, the supervisor applies private Mesa **before the private Cage process** so it can import NV12. Do not wrap the supervisor itself or export Mesa variables globally.

## 3. Build the two video compatibility components

Use the [VideoMeta and H.264 instructions](../hardware-tools/linux/video-compat/README.md#reproduce-on-linux-arm64) in the build copy. The preparation tool verifies pinned sources and privately extracts headers; it requires the matching installed runtime libraries.

```sh
cd "$work/hardware-tools/linux/video-compat"
python3 prepare.py meta-probe-v1
(cd meta-probe-v1 && sh build.sh && LD_PRELOAD="$PWD/libmirror-meta-probe-v1.so" ./test_meta_probe_v1)
python3 prepare.py h264-flush-v1
(cd h264-flush-v1 && sh build.sh && python3 test_flow.py)
```

The H.264 build produces `output/libgstv4l2codecs.so`; **the public preparation/build scripts do not assemble the deployment pluginset**. Create it explicitly. It must include the patched plugin plus symlinks to all other system plugins, excluding the duplicate stock decoder:

```sh
pluginset="$work/gst-h264-flush-v1"
test ! -e "$pluginset"
mkdir "$pluginset"
for plugin in /usr/lib/aarch64-linux-gnu/gstreamer-1.0/*.so; do
    test -e "$plugin" || exit 1
    name=$(basename "$plugin")
    test "$name" = libgstv4l2codecs.so && continue
    ln -s "$plugin" "$pluginset/$name"
done
cp "$work/hardware-tools/linux/video-compat/h264-flush-v1/output/libgstv4l2codecs.so" "$pluginset/"
ldd "$pluginset/libgstv4l2codecs.so"
```

Stop if dependencies are missing. Install without flattening the symlinks:

```sh
test ! -e "$runtime/gst-h264-flush-v1"
sudo install -m 644 "$work/hardware-tools/linux/video-compat/meta-probe-v1/libmirror-meta-probe-v1.so" "$runtime/libmirror-meta-probe-v1.so"
sudo cp -a "$pluginset" "$runtime/gst-h264-flush-v1"
sudo chown -hR root:root "$runtime/gst-h264-flush-v1"
sudo chmod 755 "$runtime/gst-h264-flush-v1"
sudo chmod 644 "$runtime/gst-h264-flush-v1/libgstv4l2codecs.so"
GST_PLUGIN_PATH_1_0= GST_PLUGIN_PATH= \
GST_PLUGIN_SYSTEM_PATH_1_0="$runtime/gst-h264-flush-v1" \
GST_REGISTRY="$work/gst-installed-check.bin" \
LD_PRELOAD="$runtime/libmirror-meta-probe-v1.so" \
gst-inspect-1.0 v4l2slh264dec
```

The reported plugin filename must be under the installed private pluginset, and the factory must exist on this hardware. Repeat the inspection for `waylandsink`, `qtdemux` and `h264parse` with the same environment. A shell inspection using the default plugin paths does not verify the service's selection. Keep the standard separate plugin scanner enabled; do not set `GST_REGISTRY_FORK=no`. Use a new private registry when relocating a pluginset because cached paths are absolute.

The source records these original device binary hashes, not hashes guaranteed for every rebuild:

- VideoMeta helper: `28003752eda31809d7f718aad744994163430f1be9caa33a6da06d2e06e86a15`.
- Patched decoder: `392eaac3fb3b5b215c6f0abe3a8c4a114398e1a4895c3ac16468b133521ad05f`.

Record your actual build hashes and compiler/dependency versions.

## 4. Establish the normal browser fallback first

### Remove the base image's deliberate screen-off behavior

The pinned LemonadeMirror image contains [`screen-off.service`](https://github.com/ikiiftekhar2/lemonademirror/blob/900b4ca4c0f7152be96108bb7f4a2d15bd10c1bb/rootfs/overlay/etc/systemd/system/screen-off.service), a one-shot unit that writes brightness `0` at boot. It can leave a healthy kiosk invisible. Inspect the installed unit first:

```sh
systemctl cat screen-off.service || true
cat /sys/class/backlight/backlight/brightness
cat /sys/class/backlight/backlight/max_brightness
```

If it is the documented stock screen-off unit, disable that unit before enabling the dashboard. For the reference backlight, set the lowest nonzero level for the initial picture check:

```sh
sudo systemctl disable --now screen-off.service
test "$(cat /sys/class/backlight/backlight/max_brightness)" -ge 1
printf '1\n' | sudo tee /sys/class/backlight/backlight/brightness >/dev/null
```

Skip the disable command if the unit is absent; do not disable an unrelated power-management service under an assumed name. The one-time sysfs write proves the panel is visible now, not that brightness will persist through a reboot. The optional [presence service](DEVICE_SERVICES.md) applies the dashboard's saved brightness and camera-wake settings after installation. With that service installed, saved brightness `0` is intentional manual off; raise it in Settings for a visible startup.

Only one compositor should own this display. If the Linux installation already runs a desktop/display manager, stop that configured graphical session before starting this kiosk, retaining SSH access. An occupied display is not evidence that the panel or Node app failed.

Install the kiosk and GTK wrapper as executable files. The repository does not give every script an executable Git mode; `install -m 755` here is intentional.

```sh
sudo install -m 755 "$work/hardware-tools/linux/kiosk.py" "$runtime/kiosk.py"
sudo install -m 755 "$work/hardware-tools/linux/with-gtk-runtime-v1.py" "$runtime/with-gtk-runtime-v1.py"
```

The optional [GTK opaque-page optimization](../hardware-tools/gtk-opaque-page-runtime-v1/README.md) is useful for normal browser mode, but is disabled for the native transparent UI. It is not required to bring up the fallback: when its private library/manifest is absent or invalid, the wrapper runs the original kiosk without that optimization. Do not mistake that diagnostic for a missing WebKit installation.

To add the optional optimization later, follow its build/fixture instructions. Install the library and a manifest containing your actual rebuilt library hash. Its independently pinned GDK hash must still be `4e6c156bd76bf00ad727cdf5f9760e75da00b4c7f6798aeac97330f171c31be0`; changing the manifest cannot authorize a different GDK implementation.

For a **new** kiosk service, install the consolidated reference unit:

```sh
test ! -e /etc/systemd/system/family-mirror-kiosk.service
sudo install -m 644 "$work/hardware-tools/linux/family-mirror-kiosk.service" /etc/systemd/system/family-mirror-kiosk.service
sudo systemctl daemon-reload
sudo systemctl start family-mirror-kiosk.service
systemctl is-active family-mirror-kiosk.service
journalctl -u family-mirror-kiosk.service -n 80 --no-pager
```

An existing installation should retain its working unit and reviewed drop-ins instead of overwriting them. The consolidated unit already includes the normal Mesa, video and GTK-wrapper settings; do not blindly install duplicate historical drop-ins. It expects a local login/PAM session on tty7 with logind, and switches to that terminal after launch.

Select Base Style 1 in the application and confirm the entire dashboard is visible, correctly rotated, and responds to calendar/chores changes. A successful Node server or an active systemd unit alone is insufficient. Keep this known-working fallback before continuing. Slow browser video is expected here; it is the reason for the optional native route.

If Base/FUI styles meet your needs, you can stop here with a working mirror. After the fallback passes those checks, enable its kiosk service for startup:

```sh
sudo systemctl enable family-mirror-kiosk.service
```

Enable the application service independently as described in the application guide. The native sections below are optional; do not install their supervisor override when stopping at the normal browser. Validate your own cold boot with local power/recovery access.

## 5. Build the private Cage compositor

The build script needs matching **wlroots 0.18.2 and libdrm development headers** in an extracted tree. These headers are not bundled. Its default points to an old private `hardware-overlay-v1/deps` directory that is also not bundled; explicitly set `MIRROR_DIRECT_DEPS`.

Obtain the development packages matching the installed runtime packages through Debian's authenticated package tools, then extract those `.deb` files into `$work/cage-deps`. This avoids installing the development package's broader optional build environment. Debian supplies the headers as [`libwlroots-0.18-dev`](https://packages.debian.org/trixie/libwlroots-0.18-dev); do not substitute `libwlroots-dev` from another distribution or a newer ABI.

Run in the shell where `work` is defined. These commands download and extract packages; they do not install or replace runtime libraries:

```sh
wlroots_version=$(dpkg-query -W -f='${Version}' libwlroots-0.18)
drm_version=$(dpkg-query -W -f='${Version}' libdrm2)
test ! -e "$work/cage-debs"
test ! -e "$work/cage-deps"
mkdir "$work/cage-debs" "$work/cage-deps"
(
    cd "$work/cage-debs"
    apt-get download "libwlroots-0.18-dev:arm64=$wlroots_version" "libdrm-dev:arm64=$drm_version"
    sha256sum ./*.deb > SHA256SUMS
    for deb in ./*.deb; do
        dpkg-deb -f "$deb" Package Version Architecture
        dpkg-deb -x "$deb" "$work/cage-deps"
    done
)
```

An unavailable exact version is a stop, not permission to remove the version argument. Keep `SHA256SUMS` and the package metadata with your build. The required extracted files include:

```text
$work/cage-deps/usr/include/wlroots-0.18/wlr/types/wlr_output_layer.h
$work/cage-deps/usr/include/libdrm/drm.h
```

**Gate:** if you cannot obtain headers matching the installed wlroots ABI, stop here. Do not point the script at whichever wlroots headers happen to be newest. The system also needs `wayland-scanner`, `/usr/share/wayland-protocols/stable/xdg-shell/xdg-shell.xml`, and the GLib/Wayland/xkbcommon/pixman development dependencies listed above.

```sh
cd "$work/hardware-tools/linux/live-dashboard-v1"
MIRROR_DIRECT_DEPS="$work/cage-deps" sh build-private-cage.sh
python3 -B tests/verify-supervisor-lifecycle.py
sh tests/run-offline-tests.sh
```

The build must finish with no unresolved libraries in `ldd`. This script builds the modified sources including `live-ui.c` and `cached-overlay.c`; using Cage's ordinary upstream Meson recipe is not an equivalent build of this integration. Keep its compiler output and SHA256 with your installed binary.

The retained device's wrapping-corrected binary was `11385be94fc0fea1131786b2dd1f9f313a8fc103bc6b077882a34ddbef633b2d`. The corresponding `live-ui.c` source is `b4deac08a6a89db54d1dc3c74b09759b6194ab658810185afb9b5165d7b19805`, and supervisor source is `27f40faae8a871b7ea7ed2f7323bcf235a5c96c6e24fd552ba69970d28dbfb03`. Locally rebuilt executable hashes can differ because of compiler/debug metadata.

## 6. Create the exact-build private WebKit correction

Without this correction the transparent software UI can lose static calendar/chores pixels while the clock continues updating. Read the [WebKit correction guide](../hardware-tools/linux/live-dashboard-v1/webkit-software-fix/README.md) before proceeding.

```sh
sha256sum /usr/lib/aarch64-linux-gnu/libwebkit2gtk-4.1.so.0.24.6
```

It **must** match `683b51f8a5edae2a8e0d27c1584e4e161826c49f3c76fffd06a480dda4b9e5e4`. Version text alone is insufficient. A mismatch is a blocking compatibility gate: leave the normal browser running and do not apply these instruction offsets to another ELF. The source-equivalent patch is supplied for a separately reviewed rebuild/port; no generic rebuilt WebKit package is bundled.

The historical patch tool deliberately has one allowed output path:

```sh
candidate=/home/mirror/family-mirror-browser-test/live-dashboard-v1/visual-fix/candidate
mkdir -p "$candidate"
test ! -e "$candidate/private-webkit"
python3 -B "$work/hardware-tools/linux/live-dashboard-v1/webkit-software-fix/patch-private-webkit.py" "$candidate/private-webkit"
sha256sum "$candidate/private-webkit/libwebkit2gtk-4.1.so.0"
```

The output hash must be `d3375b29e994a20a4b240c9480c8b706f7d0bdf4b4fc6e0e8cc0167d03041b06`. Keep its generated `patch-receipt.json` alongside the library. The system library stays untouched. A future system WebKit update can intentionally invalidate this match and send the native runtime back to the normal browser; revalidate rather than bypassing the launcher checks.

## 7. Install the native package and media

For a new native installation, while the normal browser remains available:

```sh
native="$runtime/live-dashboard-v1"
test ! -e "$native"
sudo install -d -m 755 "$native"
sudo cp -a "$work/hardware-tools/linux/live-dashboard-v1/." "$native/"
sudo cp -a "$candidate/private-webkit" "$native/"
sudo chown -R root:root "$native"
sudo chmod -R a+rX "$native"
sudo chmod 755 "$native/build/cage-live-dashboard-v1"
```

The Python helpers are called through `/usr/bin/python3`; the Cage binary and two top-level wrappers must be executable. Root owns installed code; `mirror` needs read/execute access. The explicit permission adjustment is for this code-only package, including the private WebKit receipt, and avoids inheriting an unreadable build-directory umask. Never apply it to account data or OAuth stores. Writable run directories belong under systemd's private `/run/family-mirror-kiosk`, not inside this package.

Prepare at least one background using [Media preparation](MEDIA.md). Clips and posters are not included, and licensing is separate from the MIT code license. The native player accepts only fixed paths under `/home/mirror/family-mirror/public/media/fullres-v1/`:

| Style | Native video filename |
| --- | --- |
| Ocean | `ocean-loop.mp4` |
| Cyberpunk Retro | `cyberpunk-retro-loop.mp4` |
| Digital Rise | `digital-rise-loop.mp4` |
| Deep Sea | `deep-sea-loop.mp4` |
| Aquarium | `aquarium-loop.mp4` |

Current MP4/H.264 recipes target 1080 x 1920 at 24 FPS with the black edge baked offline. The compositor retains valid 540/544 x 960 decoder support, but the current app and native player use the fullres-v1 filenames above. Follow the media guide to prepare compatible files; switching themes does not download them. Preserve the 12px inset, 80px corners and 4px inward fade, since native UI CSS now suppresses the redundant browser mask. A missing or incompatible file causes fallback.

## 8. Activate only after the application and fallback work

Keep the base unit and working environment. Add only the final supervisor override:

```sh
sudo install -d -m 755 /etc/systemd/system/family-mirror-kiosk.service.d
test ! -e /etc/systemd/system/family-mirror-kiosk.service.d/zzzzzz-live-dashboard-v1.conf
sudo install -m 644 "$work/hardware-tools/linux/zzzzzz-live-dashboard-v1.conf" /etc/systemd/system/family-mirror-kiosk.service.d/zzzzzz-live-dashboard-v1.conf
sudo systemctl daemon-reload
curl --fail http://127.0.0.1:8792/ -o /dev/null
sudo systemctl restart family-mirror-kiosk.service
```

The override starts the supervisor directly with Python. The supervisor injects the 64-byte overlay-prefix setting only for native children; an inherited service variable cannot override that filtered configuration. Do not apply the prefix to incoming UI SHM, source video or DRM framebuffer offsets. See [the wrapping correction](DISPLAY_WRAP_FIX.md).

Select an installed video style through the app or paired phone, enable motion, choose **Lively**, and keep the display awake for measurement. Subtle mode deliberately runs at 0.7 speed; a paused/hidden/dialog-open/reduced-motion state is not an FPS failure.

Read the current status and run path as `mirror`:

```sh
cat /run/family-mirror-kiosk/live/status.json
journalctl -u family-mirror-kiosk.service -n 80 --no-pager
```

Require `mode: "native-ocean"` (historical name for every native style), the chosen `background_style`, and `native_failed: false`. In the `run` directory from that status:

- `geometry.json`: correct output/rotation/scale; `capabilities.json`: NV12 DMA-BUF accepted, ordinary NV12 fallback rejected.
- `compositor.log`: three `overlay_slot` entries with `prefix_bytes: 64`; current progress has `kms_verified: true`, advancing video and no failure record.
- `player-state.json` and `player.jsonl`: playback advances and loops; `ui.log` has no host failure.
- After warm-up and at least 60 seconds of lively playback, inspect **`post_5s_advancing_buffers_per_s`**, not general GTK/rAF or UI-update counts. The retained setup measured about 24, with zero `skipped_buffer_generations`. Counters do not guarantee evenly spaced frames.

Finally inspect the physical mirror: whole calendar and chores remain visible after an update, transparent pills are intact, time advances, the 12px mask aligns without top-to-bottom wrapping, and video continues through a complete loop. These checks are essential because an earlier missing-UI implementation still reported good video counters.

Only after successful checks should a new owner enable startup:

```sh
sudo systemctl enable family-mirror-kiosk.service
```

The application service must also be enabled independently. This project has service-restart evidence; it does not claim a validated universal cold-boot sequence. Schedule your first reboot when local power access and a recovery route are available, then complete the [installation acceptance checklist](INSTALL_ACCEPTANCE.md) on your own unit.

## Recovery and maintenance

Current source includes [bounded reload recovery](RELOAD_RECOVERY_FIX.md). Pulling the repository does not replace an already installed binary: rebuild and deploy the compositor plus supervisor as described in that guide. The exact WebKit hashes above remain unchanged; historical Cage build hashes are not hashes of this new build.

To disable only this native integration and return to the working browser:

```sh
sudo rm -- /etc/systemd/system/family-mirror-kiosk.service.d/zzzzzz-live-dashboard-v1.conf
sudo systemctl daemon-reload
sudo systemctl restart family-mirror-kiosk.service
```

Do not remove the video compatibility libraries or normal-renderer environment as part of this rollback. An updating installation should restore its own saved files when replacing an existing package; the new-install commands above intentionally do not overwrite one.

| Symptom | First check |
| --- | --- |
| No picture / kiosk will not start | App URL, tty/logind session, UID/model assertions, executable wrappers, effective `systemctl cat` and journal |
| Style visible but slow | Supervisor status: normal fallback can show the same theme; inspect the run's error before retrying |
| Only clock persists | Exact private WebKit library and receipt, hash checks, actual child-process library mapping |
| Video absent | Installed local filename, private GStreamer factory selection, Hantro support, NV12 capability gate |
| Wrapped edge | Prefix slot records and tested driver version; do not compensate by moving CSS/video |
| Native failure remains in fallback | Current supervisor retries after 5, 15, then 300 seconds; inspect `native_retry_at` and the private failure receipt. Old installations still latch until restart/theme change. See [reload recovery](RELOAD_RECOVERY_FIX.md). |
| Failure after HTML/CSS/JS update | Current compositor holds transient invalid frames during reload. Wait for app readiness, then check the native PID/status. Persistent invalid alpha still fails after five seconds. Older binaries require a kiosk restart. |

After system library, kernel or display-driver updates, repeat the compatibility checks. Retain previous working binaries and hashes. Do not publish real calendar screenshots, OAuth stores or raw household diagnostics in support reports.

Camera wake, backlight automation and USB networking now have included source and a separate [device-service guide](DEVICE_SERVICES.md). This graphics guide does not install them. The kiosk reads backlight state to pause video; the presence service supplies motion and power control. Original-speaker support still depends on the Linux audio drivers and configuration. A working dashboard does not require these optional integrations.
