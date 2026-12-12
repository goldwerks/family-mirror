# Camera relay on demand

This device-specific wrapper removes the unused upstream camera relay when
camera wake is disabled. It launches the existing `/usr/local/sbin/camhub.sh`
unchanged, preserving camera configuration, UYVY422 format, 1920×1080 resolution,
30fps and the shared `/dev/video10` device. It never reads or records camera
frames and does not modify the display or presence service.

## Demand and lifecycle

- Camera wake needs the relay when saved `config.display.wakeEnabled` is true
  and saved `brightness` is greater than zero. **Actual backlight sleep is not
  an input.** Automatic screen sleep must retain the camera so motion can wake it.
- Saved brightness zero is explicit manual off. Disabled wake/manual off can
  stop the relay after five seconds without readers, with a ten-second minimum
  relay run. Re-enabling starts promptly, subject to failure backoff.
- Missing/malformed settings retain the last valid complete selection. Before
  the first valid selection, the wrapper defaults to the old always-on behavior.
- Saved settings are checked every second. While saved demand is off, expensive
  `/proc` reader scans are normally ten seconds apart, including while the relay
  is stopped. Disabling wake, changing the owned relay group and an impending
  relay stop force a fresh scan. A cached clear scan can never authorize a stop.
  Readers outside the owned process group keep/start the relay; an idle external
  reader may wait about ten seconds plus normal camera initialization for frames.
  Incomplete scans fail safely on. Device identity uses character-device numbers,
  not path strings. Direct physical-sensor clients are not shared-feed demand.
- Original camhub initialization supplies device discovery/readiness retries.
  The wrapper does not declare frames ready merely because a process is alive.
  Presence's existing frame timeout/retry handles startup. Exited/failed relay
  launches retry after 3, 6, 12, 24, then at most 30 seconds; stable operation
  resets that failure history. The process group is terminated and reaped on
  idle/shutdown, with bounded escalation. The service retains cgroup cleanup.
- A root-owned service override `Environment=CAMHUB_ALWAYS_ON=1` preserves a
  permanent feed for an explicit future camera consumer. Default is zero.
- `/run/family-mirror-camera/status.json` is private, contains only lifecycle
  metadata, and changes only on state transitions. `relay_running` includes
  camera initialization; it is not proof of frame readiness. No health, calendar,
  credentials, frames or device-consumer identities are logged.

The consumer check is conservative, not an atomic V4L2 ownership lease. A new
reader can open between the final scan and stop; continued demand is observed
on the next reader scan and starts the relay again. A relay-group change forces
that check on the next settings tick. The existing presence
consumer's retries remain important. Unknown/inaccessible process state can keep
the camera running and reduce savings; this favors preserving camera consumers.

## Offline checks

From the project root, using the already-installed Python:

```
python hardware-tools/linux/camera-demand-v1/test_camera_demand.py
```

Tests exercise the production classes/main loop with temporary settings and
fake process/proc entries, including saved manual-off versus automatic sleep,
off debounce, readers appearing while off or after a cached clear scan, unknown scans, startup failures,
bounded retry, process-group termination, settings recovery and transition-only
status writes. They work on Windows and never open a camera or change services.
On-device frame delivery and physical wake remain separate required checks.

The first trial stopped the relay and preserved physical wake, but scanning all
process FDs every second still used material CPU. This revision reduces that
idle scan workload; measured savings require the separate on-device comparison.
If a reader is still closing when demand is disabled, the next ordinary scan
must first observe its departure before the five-second idle grace begins.

## Measured result on the original mirror board

On 2026-12-11, separate 30-second service-cgroup samples with camera wake
disabled measured the original relay at 11.786% of one CPU core and the final
demand wrapper at 0.959% (about 92% less idle camera-service CPU). Its cgroup
memory fell from 41.47 MiB to 7.08 MiB. The final sample had no FFmpeg camera
process. These are camera-service measurements, not whole-system or FPS gains.
The user changed video themes between samples, so total CPU and temperature
are not a controlled before/after comparison.

The owner confirmed real automatic sleep followed by motion wake. The relay
remained running during automatic sleep; explicit manual off stopped it, and
re-enabling produced fresh frames. The final scan-cadence revision also passed
an enable/fresh-frame/disable cycle and all 25 focused tests on the mirror.
Original camera/presence scripts and base units retained their hashes, boot
enablement remained enabled, and the installation rollback timer was canceled
after validation. Original wake/timeout settings were restored while preserving
the owner's current theme and calendar view. Private evidence is retained under
`.verification/camera-demand-v1/` and is not a public credential/data export.

## Reviewed deployment boundary

Use a guarded installation with an independent rollback timer. First save the
effective `camhub.service`, any existing drop-ins, its enabled state, the two
original camera scripts, the presence unit/script and current saved display
settings. Verify the captured hashes in `baseline-sha256.json`. Do not overwrite
an unrelated existing drop-in at the selected path.

Install the wrapper as root-owned mode0644 under:

`/usr/local/lib/family-mirror/camera-demand-v1/camhub-demand.py`

Install `camhub-demand.conf` as the single root-owned mode0644 drop-in:

`/etc/systemd/system/camhub.service.d/90-family-mirror-demand.conf`

The drop-in replaces only ExecStart, adds a private runtime directory and sets
bounded shutdown/cgroup cleanup. It keeps the base unit's `Restart=always`, boot
enablement and the presence unit's existing Wants/After relationship. Run
`systemctl daemon-reload` and restart only `camhub.service`. Presence handles the
temporary loss through its existing retry; do not restart the dashboard or
change the selected theme. The wrapper runs with the original root service
identity because it configures the same camera devices and inventories readers.

Before keeping the deployment, verify disabled wake yields an active wrapper
with no relay/consumer, compare 30-second cgroup CPU and memory against baseline,
then enable wake and confirm actual frame delivery without recording frames.
Verify automatic idle sleep still leaves the feed running and real motion wakes
the screen. Disable wake again; check the reader exits and relay shuts down.
Also check explicit saved brightness zero and restore the user's exact original
settings. Require original script/unit hashes and boot enablement unchanged.

Rollback removes **only** the newly installed drop-in, or restores its exact
prior contents if this was an authorized update, then daemon-reloads and
restarts `camhub.service`. This restores the unchanged original always-on camera
startup. Do not disable/mask camhub, remove its base unit or edit the presence
service. Retain the source package/status evidence for review. No desktop OS
changes, packages or driver changes are part of this deployment.
