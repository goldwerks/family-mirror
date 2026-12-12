# Verify your completed installation

Use this checklist on **your own mirror** after [Linux installation](STOCK_TO_LINUX.md), [app setup](APP_SETUP.md), the [display runtime](NATIVE_RUNTIME_SETUP.md), and any optional [device services](DEVICE_SERVICES.md). It is an acceptance procedure for a new installation, not a claim that a second unit or fresh stock-to-dashboard conversion has already passed it.

Keep your original storage backups and working recovery route until all relevant checks pass. Record the checked-out Git commit (`git rev-parse HEAD`), board/panel revision, kernel version, package versions, local build hashes and results in a private installation log. Do not put account stores, Wi-Fi passwords, SSH keys, health/calendar screenshots or raw device dumps in a public issue.

## 1. Linux and the local app

The included read-only checker reports the fixed reference profile, service health, time synchronization and optional native-video/device checks. From the repository on the mirror:

```sh
python3 installer/verify_runtime.py
```

After installing a video theme and optional camera/USB services, select **Lively**, keep the screen awake and wait for two progress reports (approximately two minutes), then use:

```sh
python3 installer/verify_runtime.py --video --camera --usb --output /tmp/mirror-validation.json
```

Omit flags for features you did not install. The report contains no account data or unique device identifiers, and an output file must not already exist. A nonzero exit means at least one requested automatic check failed. An automatic pass still lists the physical and connection checks required below; it cannot verify how the picture looks or whether a person triggers wake.

Run these on the mirror through your authenticated SSH connection:

```sh
uname -m
uname -r
timedatectl status
df -h /
systemctl is-active family-mirror.service
curl --fail http://127.0.0.1:8792/health
```

- Architecture and kernel match the prerequisites, root storage has free space, and the clock is correct and synchronized.
- The app is active, and health returns `{"ok":true,"app":"FamilyMirror"}`.
- Through the [desktop tunnel](APP_SETUP.md#administer-a-headless-mirror-from-another-computer), Settings opens on the same mirror instance. A known calendar event appears on the correct local day and at the correct time.
- If using Oura, each authorized person's name and available metrics appear without an authorization error. Missing data for an unsynced ring is not a display-driver failure; check the Oura phone app/cloud sync first.

The local health endpoint proves HTTP service availability only. It does not prove display output, saved-account access or phone reachability.

## 2. Picture, layout and data changes

Select **Base Style 1** first. Verify the entire physical screen, not only a remote browser preview:

- The portrait picture is upright, full size and readable. Calendar, chores and configured Oura cards are present; the minute changes when seconds roll over.
- The panel is lit at the saved nonzero brightness. A healthy kiosk with brightness `0` remains invisible; check the [base image's screen-off unit](NATIVE_RUNTIME_SETUP.md#remove-the-base-images-deliberate-screen-off-behavior).
- Create a clearly labeled temporary chore from the paired phone, observe it on the mirror, complete it, then remove the test item. An unchanged old calendar/chores image is not a successful update check.
- Change between Today, Today/Tomorrow and three-day views, then restore your desired view. Confirm that all columns fit the physical screen.

Base and FUI themes use the normal browser renderer by design. A `normal` runtime mode for those themes is not an acceleration failure.

## 3. Native background, only if installed

Install a compatible [full-resolution background](MEDIA.md), select that video theme, enable motion and use **Lively** for measurement. Close settings dialogs and keep the mirror awake. Check:

```sh
systemctl is-active family-mirror-kiosk.service
cat /run/family-mirror-kiosk/live/status.json
```

Require `mode: "native-ocean"` (the historical name for every native video style), the selected `background_style`, and `native_failed: false`. Follow the [runtime status checks](NATIVE_RUNTIME_SETUP.md#8-activate-only-after-the-application-and-fallback-work) in that status file's current run directory.

- After warm-up, measure at least 60 seconds: `post_5s_advancing_buffers_per_s` should be near 24 and `skipped_buffer_generations` should remain zero. Do not substitute JavaScript animation-frame or GTK update counts for video presentation counts.
- Observe the whole dashboard over moving video: translucent pills and static calendar/chores pixels remain visible, deletion removes old pixels, and the black edge has no top-to-bottom wrap.
- Watch through at least one complete loop join of the selected clip. Check for a restart gap, wrong colors or a frozen image.
- Reload the physical kiosk from the mirror's SSH shell with the command below. Verify that the chosen video theme stays in native mode and the full UI is still present. Then perform a controlled kiosk restart and check again. See [reload recovery](RELOAD_RECOVERY_FIX.md) if it stays in normal fallback.

```sh
curl --fail -H 'Content-Type: application/json' \
  --data '{"url":"http://127.0.0.1:8792/?display=1"}' \
  http://127.0.0.1:9222/navigate
```

This uses the installed kiosk's local control listener. Refreshing a separate desktop administration tab does not reload the physical display.

The counters establish frame progress, not perfectly even frame timing. Both timing and visible correctness are needed. Native source, private libraries and matching media must all be installed; a successful `git pull` alone does not deploy them.

## 4. Phone controls and optional device services

- Open the saved phone shortcut on home Wi-Fi after closing the desktop tunnel. Chores and settings still work; the phone is talking to the mirror's LAN listener, not the desktop.
- If camera wake is installed, choose a short idle timeout, leave its view until the display sleeps, then walk into view and verify wake. Disable wake and confirm the demand relay stops after its debounce when no other camera client is reading. Re-enable it and retest, then restore your preferred timeout.
- If USB networking is installed, verify SSH over USB and over Wi-Fi separately. Unplug only the USB cable: the app, screen and phone continue working over Wi-Fi. Reconnect it: the computer gets its USB address and USB SSH works again. USB is a management connection, not the mirror's power supply or an internet-sharing requirement.

## 5. Startup independent of the desktop

Check enabled startup units on the mirror:

```sh
systemctl is-enabled family-mirror.service family-mirror-kiosk.service
```

If installed, also check `camhub.service`, `family-mirror-presence.service` and `family-mirror-usb.service`. Each chosen service must have passed its functional checks before enabling it. Leave uninstalled optional features out of this check.

With physical power/recovery access available, perform an ordinary OS reboot. Once it has returned, repeat the health, picture, current renderer, phone and optional wake/USB checks. Then test a clean shutdown and subsequent cold start according to your hardware's normal power procedure. Do not treat a service restart as proof of a successful cold boot.

Finally close the desktop's SSH sessions/tunnel and leave USB disconnected. The mirror must continue displaying its local app and accepting paired phones over Wi-Fi. Confirm saved configuration persists and observe it long enough to include the selected video's loop and an ordinary data update.

If a checkpoint fails, retain the last verified working setup and diagnose that layer before calling the installation complete. Existing reference-device receipts document prior work; they cannot substitute for these checks on a new owner’s board.
