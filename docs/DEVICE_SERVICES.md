# Camera wake, display power and direct USB networking

These optional Linux services match the source used on the reference BOE Mirror V1.1. The dashboard runs without them, but its saved brightness/wake controls need the presence service to affect the physical display. USB networking provides a second local management connection while the mirror continues using Wi-Fi on its own.

Complete [the stock-to-Linux prerequisites](STOCK_TO_LINUX.md) and [application setup](APP_SETUP.md) first. Commands below run **on the mirror as user `mirror`**, not on Windows. The reference uses UID 1000, `/home/mirror/family-mirror`, the tested camera-capable kernel/device tree, and systemd. No firmware flashing is performed here.

## Camera and power dependencies

The camera route is:

```text
OV5640 sensor → /dev/video0 → camhub FFmpeg copy → v4l2loopback /dev/video10
                                                          ↓
                                     presence FFmpeg grayscale sample
                                                          ↓
                                      idle/motion decision → backlight
```

The camera hub configures the media graph at 1920 × 1080, UYVY422, 30 FPS. The presence service samples 160 × 90 grayscale frames at 2 FPS in memory. Frames are neither saved nor uploaded. This detects motion, not identity or reliable continued occupancy; somebody sitting still can eventually let the display sleep.

Required tools are Python 3, FFmpeg with V4L2 input/output, `media-ctl` and `v4l2-ctl` from `v4l-utils`, and `modprobe`. The matching kernel must already support the sensor/media graph and the `v4l2loopback` module. Installing these scripts cannot add a missing sensor driver. The reference image's kernel/module patches are separate upstream components; preserve their licenses and version compatibility.

On the supported Debian image, missing user-space tools can be installed **on the mirror** with `sudo apt-get install --no-install-recommends python3 ffmpeg v4l-utils kmod`. Review the proposed package changes before accepting them. Do not substitute a generic `v4l2loopback-dkms` package for the image's matching kernel module without separately validating that kernel build.

Check the reference assumptions before copying files:

```sh
for tool in python3 ffmpeg media-ctl v4l2-ctl modprobe; do command -v "$tool"; done
media-ctl -d /dev/media0 -p
modinfo v4l2loopback
ls -l /sys/class/backlight/backlight/brightness
readlink -f /sys/class/backlight/backlight/brightness
```

The graph must contain `ov5640 2-003c`, `csis-32e30000.mipi-csi` and `csi`. The presence unit permits writes to `/sys/devices/platform/backlight/backlight/backlight`; a different resolved sysfs path needs a corresponding reviewed unit change. The exact sensor graph matters: do not run the OV5640 setup against another sensor merely because it has a similar product label.

## Install the camera services

The supplied [camera sources and provenance](../hardware-tools/linux/camera-services/PROVENANCE.md) include the original hub, sensor setup, base unit and the actual presence implementation. The [demand wrapper](../hardware-tools/linux/camera-demand-v1/README.md) is the later optimization around that working hub.

On an existing LemonadeMirror installation, the base camera scripts, unit and module configuration may already be present. Compare them with the supplied sources and preserve any differing local files before updating. Keep an SSH connection through a known-working route. The commands below are for a fresh matching setup; they deliberately do not install kernel modules or replace a device tree.

```sh
work=/home/mirror/family-mirror
camera="$work/hardware-tools/linux/camera-services"
sudo install -d -m 755 /usr/local/lib/family-mirror/camera-demand-v1
sudo install -d -m 755 /etc/systemd/system/camhub.service.d
sudo install -m 755 "$camera/camhub.sh" /usr/local/sbin/camhub.sh
sudo install -m 755 "$camera/camset.sh" /usr/local/sbin/camset.sh
sudo install -m 644 "$camera/camhub.service" /etc/systemd/system/camhub.service
sudo install -m 644 "$camera/presence.py" /usr/local/lib/family-mirror/presence.py
sudo install -m 644 "$camera/family-mirror-presence.service" /etc/systemd/system/family-mirror-presence.service
sudo install -m 644 "$camera/modules-load.conf" /etc/modules-load.d/mirror-camera.conf
sudo install -m 644 "$camera/modprobe.conf" /etc/modprobe.d/mirror-camera.conf
sudo install -m 644 "$work/hardware-tools/linux/camera-demand-v1/camhub-demand.py" /usr/local/lib/family-mirror/camera-demand-v1/camhub-demand.py
sudo install -m 644 "$work/hardware-tools/linux/camera-demand-v1/camhub-demand.conf" /etc/systemd/system/camhub.service.d/90-family-mirror-demand.conf
sudo modprobe v4l2loopback
sudo systemctl daemon-reload
sudo systemctl start camhub.service family-mirror-presence.service
```

If v4l2loopback was already loaded with different parameters, copying a configuration file does not change the running module. Check that `/dev/video10` actually represents `Mirror-Camera` before continuing. Avoid unloading a module with active camera consumers; use the existing setup's maintenance procedure instead.

No `presence.json` is needed for the reference defaults. An optional `/etc/family-mirror/presence.json` can override the source's documented `DEFAULTS` for a separately validated installation. The normal UI settings in `/home/mirror/.local/share/FamilyMirror/settings.json` control `brightness`, `wakeEnabled` and `wakeTimeoutSeconds`; do not publish that private settings file.

## Verify sleep, wake and manual off

Use the desktop or paired phone's mirror settings. Start with visible brightness and camera wake enabled:

```sh
systemctl is-active camhub.service family-mirror-presence.service
sudo cat /run/family-mirror-camera/status.json
cat /run/family-mirror-presence/status.json
journalctl -u camhub.service -u family-mirror-presence.service -n 50 --no-pager
```

1. Confirm camera data arrives and presence reports `camera_active: true`; a running service alone is insufficient.
2. Choose a one-minute idle timeout, leave the camera view, and wait for sleep. Return into view and confirm the screen wakes.
3. Check that the camera relay remains running during **automatic sleep**. It must stay available to detect wake motion.
4. Disable camera wake. After the debounce period and any readers close, the demand status should show no relay. Re-enable wake and confirm fresh frames and wake behavior return.
5. Saved brightness **0** is explicit manual off. Motion does not override it. Raise brightness again through the phone/desktop controls to restore the display.

Once these checks pass, enable startup:

```sh
sudo systemctl enable camhub.service family-mirror-presence.service
```

The wrapper checks saved settings each second but scans other shared-camera readers at most every ten seconds, with a fresh scan before stopping the relay. Other readers or uncertain process state keep it running. It has a five-second off debounce, ten-second minimum run, bounded failure retry and process-group cleanup. `CAMHUB_ALWAYS_ON=1` is an optional root-managed override for a permanent shared-camera consumer.

Camera failure restores the selected brightness rather than leaving the screen asleep. To undo only the demand optimization, remove its `90-family-mirror-demand.conf` drop-in, daemon-reload, and restart `camhub.service`; the original hub runs continuously again. To disable presence automation, stop and disable `family-mirror-presence.service`; its stop action restores the selected brightness, which remains off if the user selected zero. Do not remove unrelated graphics or camera drop-ins.

## Install direct USB management

The included [USB gadget source](../hardware-tools/linux/usb_network.py) creates one NCM network function through the reference `ci_hdrc.0` USB device controller. The [service](../hardware-tools/linux/family-mirror-usb.service) supplies a dedicated dnsmasq instance. It does not bridge, share internet access, change the saved Wi-Fi connection, or advertise a default route/DNS server.

Prerequisites are Python 3, `libcomposite`/NCM gadget support in the running kernel, configfs mounted at `/sys/kernel/config`, `ip`, NetworkManager's `nmcli`, and `/usr/sbin/dnsmasq`. A different gadget must not already own the controller. Verify with:

```sh
ls /sys/class/udc
cat /sys/class/udc/ci_hdrc.0/function
findmnt /sys/kernel/config
for tool in python3 modprobe ip nmcli dnsmasq; do command -v "$tool"; done
```

On Debian, `iproute2` supplies `ip`, and `dnsmasq-base` supplies the `dnsmasq` executable without introducing a second general-purpose DHCP service. If they are absent, install those tools on the mirror with `sudo apt-get install --no-install-recommends iproute2 dnsmasq-base`. The reference already uses NetworkManager for Wi-Fi; replacing another network manager is not part of this guide. The dedicated `family-mirror-usb.service` below owns the USB DHCP process. Do not enable a separate system-wide dnsmasq service for this setup.

The reference transport uses `192.168.77.1/24` on the mirror, normally leases `192.168.77.2` to the computer, and uses locally administered virtual MACs `02:77:00:00:00:01`/`02:77:00:00:00:02`. These are generic defaults, not identifiers copied from a household device. If your LAN already uses that subnet or you connect multiple mirrors to one computer, choose nonconflicting USB addresses/MACs consistently in the Python source and DHCP configuration before installation.

```sh
work=/home/mirror/family-mirror
sudo install -d -m 755 /usr/local/lib/family-mirror /etc/family-mirror
sudo install -m 644 "$work/hardware-tools/linux/usb_network.py" /usr/local/lib/family-mirror/usb_network.py
sudo install -m 644 "$work/hardware-tools/linux/usb-dhcp.conf" /etc/family-mirror/usb-dhcp.conf
sudo install -m 644 "$work/hardware-tools/linux/family-mirror-usb.service" /etc/systemd/system/family-mirror-usb.service
sudo systemctl daemon-reload
sudo systemctl start family-mirror-usb.service
ip address show mirrorusb0
systemctl is-active family-mirror-usb.service
```

Connect a **data-capable** cable to the mirror's USB device connection. Keep the mirror on its normal wall power. The computer must recognize the NCM adapter and use automatic address assignment. This source does not install or change desktop drivers, firewall settings or disk partitions. If no adapter appears, check cable/controller mode and host NCM support before changing network settings.

From a terminal **on the computer**, using your own configured SSH password/key:

```sh
ssh mirror@192.168.77.1
```

For desktop access to the mirror's local setup pages, run the tunnel in a separate computer terminal and leave it open:

```sh
ssh -N -L 127.0.0.1:8792:127.0.0.1:8792 -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 mirror@192.168.77.1
```

Open `http://localhost:8792/` in that computer's browser. Start and finish OAuth on the same loopback hostname; Oura's registered callback uses literal `localhost`. If that port is already occupied by a local mirror app or tunnel, stop the correct local process before starting another tunnel. The phone still uses the mirror's Wi-Fi address and paired-control port; a USB cable alone does not put the phone on this link.

After proving USB SSH and independent Wi-Fi operation, enable startup:

```sh
sudo systemctl enable family-mirror-usb.service
```

Disconnecting USB only removes that management route; the mirror's local app/display and Wi-Fi continue independently. Confirm that behavior and reconnect the cable using the [installation acceptance checklist](INSTALL_ACCEPTANCE.md). To remove the USB gadget, stop/disable `family-mirror-usb.service` from a Wi-Fi SSH session or local console, since doing it through USB cuts that session. Its stop hook unbinds and removes only its named configfs gadget. Do not enable internet sharing or bridging for this setup.

## Optional open-palm calendar gesture (`family-mirror-gesture.service`)

An optional on-device MediaPipe LiteRT service shares `camhub`'s `/dev/video10` stream only while the display backlight is awake so holding an open palm cycles calendar views (`Today → Today + Tomorrow → Week → Today`). See [hardware-tools/linux/gesture-voice-v1/README.md](../hardware-tools/linux/gesture-voice-v1/README.md) for dependencies, model placement, systemd installation, and offline unit tests.

## Offline validation and evidence limits

```sh
python3 -B hardware-tools/linux/camera-demand-v1/test_camera_demand.py
python3 -B hardware-tools/linux/camera-services/presence.py --self-test
python3 -B hardware-tools/linux/test_usb_network.py
python3 -B hardware-tools/linux/gesture-voice-v1/test_gesture_voice.py
```

These tests use synthetic frames, temporary files and mocked process/network effects. They do not read a real camera, touch the real backlight or change networking. The reference owner confirmed physical automatic sleep and walk-up wake, and current installed script hashes were checked when preparing this package. The demand wrapper's measured disabled-camera service CPU reduction is recorded in its README. Public packaging checks are not a fresh camera test, a cold-boot guarantee or evidence that another sensor/kernel will work unchanged.
