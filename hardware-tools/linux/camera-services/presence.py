#!/usr/bin/python3
# Local-only camera motion wake. Frames stay in RAM and are never saved.
import argparse
import json
import logging
import os
from pathlib import Path
import select
import signal
import subprocess
import time

DEFAULTS = {
    "camera": "/dev/video10",
    "input_size": "1920x1080",
    "input_format": "uyvy422",
    "input_fps": 30,
    "sample_width": 160,
    "sample_height": 90,
    "sample_fps": 2,
    "pixel_threshold": 18,
    "changed_fraction": 0.02,
    "warmup_seconds": 5,
    "idle_seconds": 300,
    "frame_timeout_seconds": 10,
    "retry_seconds": 3,
    "awake_brightness": 1,
    "backlight": "/sys/class/backlight/backlight/brightness",
    "status_file": "/run/family-mirror-presence/status.json",
    "settings_file": "/home/mirror/.local/share/FamilyMirror/settings.json",
}
LOG = logging.getLogger("family-mirror-presence")
STOP = False


def stop_handler(signum, frame):
    global STOP
    STOP = True


def load_config(path):
    config = DEFAULTS.copy()
    file = Path(path)
    if file.exists():
        config.update(json.loads(file.read_text()))
    for key in ("sample_width", "sample_height", "sample_fps",
                "input_fps", "awake_brightness"):
        if not isinstance(config[key], int) or config[key] < 1:
            raise ValueError(key + " must be a positive integer")
    if not 0 < config["changed_fraction"] <= 1:
        raise ValueError("changed_fraction must be in (0,1]")
    if not 0 < config["pixel_threshold"] <= 255:
        raise ValueError("pixel_threshold must be in (0,255]")
    for key in ("idle_seconds", "frame_timeout_seconds", "retry_seconds",
                "warmup_seconds"):
        if config[key] <= 0:
            raise ValueError(key + " must be positive")
    return config


class MotionDetector:
    def __init__(self, pixel_threshold, fraction):
        self.threshold = pixel_threshold
        self.fraction = fraction
        self.previous = None

    def update(self, frame):
        previous, self.previous = self.previous, frame
        if previous is None:
            return False, 0.0, 0.0
        # Compensate uniform exposure changes to avoid ordinary lighting flicker.
        shift = (sum(frame) - sum(previous)) / len(frame)
        changed = sum(abs(a - b - shift) >= self.threshold
                      for a, b in zip(frame, previous)) / len(frame)
        return changed >= self.fraction, changed, shift


class IdleTimer:
    def __init__(self, now, idle_seconds, warmup_seconds):
        self.last_motion = now
        self.ready_at = now + warmup_seconds
        self.idle_seconds = idle_seconds

    def update(self, now, motion):
        if now < self.ready_at or motion:
            self.last_motion = now
        return now - self.last_motion < self.idle_seconds


class DisplaySettings:
    def __init__(self, config):
        self.path = Path(config["settings_file"])
        self.values = {"brightness": config["awake_brightness"],
                       "wakeEnabled": True,
                       "wakeTimeoutSeconds": config["idle_seconds"]}
        self.modified = None
        self.next_check = 0
        self.last_warning = 0

    def read(self):
        now = time.monotonic()
        if now < self.next_check:
            return self.values.copy()
        self.next_check = now + 0.5
        try:
            modified = self.path.stat().st_mtime_ns
            if modified == self.modified:
                return self.values.copy()
            document = json.loads(self.path.read_text())
            display = document.get("config", {}).get("display", {})
            updated = self.values.copy()
            brightness = display.get("brightness")
            if type(brightness) is int and 0 <= brightness <= 100:
                updated["brightness"] = brightness
            wake = display.get("wakeEnabled")
            if type(wake) is bool:
                updated["wakeEnabled"] = wake
            timeout = display.get("wakeTimeoutSeconds")
            if type(timeout) is int and 60 <= timeout <= 3600:
                updated["wakeTimeoutSeconds"] = timeout
            self.values, self.modified = updated, modified
        except FileNotFoundError:
            pass
        except (OSError, ValueError, AttributeError) as error:
            if now - self.last_warning > 30:
                LOG.warning("Retaining last valid display settings: %s", error)
                self.last_warning = now
        return self.values.copy()


class Backlight:
    def __init__(self, config):
        self.path = Path(config["backlight"])
        self.awake = config["awake_brightness"]

    def set_visible(self, visible):
        value = self.awake if visible else 0
        if int(self.path.read_text().strip()) != value:
            self.path.write_text(str(value))
            LOG.info("Backlight %s (%s)", "awake" if visible else "off", value)


class Camera:
    def __init__(self, config):
        self.config = config
        self.process = None

    def __enter__(self):
        c = self.config
        filter_text = ("fps={sample_fps},scale={sample_width}:{sample_height}"
                       ":flags=area,format=gray").format(**c)
        command = [
            "/usr/bin/ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error",
            "-threads", "1", "-filter_threads", "1",
            "-f", "v4l2", "-input_format", c["input_format"],
            "-video_size", c["input_size"], "-framerate", str(c["input_fps"]),
            "-i", c["camera"], "-vf", filter_text, "-threads", "1",
            "-f", "rawvideo", "pipe:1",
        ]
        self.process = subprocess.Popen(
            command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=0)
        return self

    def read(self):
        count = self.config["sample_width"] * self.config["sample_height"]
        data = bytearray()
        deadline = time.monotonic() + self.config["frame_timeout_seconds"]
        while len(data) < count:
            if STOP:
                raise InterruptedError("Stopping")
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError("No complete camera frame")
            ready, _, _ = select.select(
                [self.process.stdout], [], [], min(1.0, remaining))
            if not ready:
                if self.process.poll() is not None:
                    raise RuntimeError("Camera reader exited")
                continue
            chunk = os.read(self.process.stdout.fileno(), count - len(data))
            if not chunk:
                raise RuntimeError("Camera feed closed")
            data.extend(chunk)
        return bytes(data)

    def __exit__(self, exc_type, exc_value, traceback):
        if self.process is not None:
            self.process.stdout.close()
            self.process.terminate()
            try:
                self.process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait(timeout=3)


def write_status(config, state, **extra):
    path = Path(config["status_file"])
    payload = {"state": state, "updated_at": time.time(), **extra}
    temp = path.with_suffix(".tmp")
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        temp.write_text(json.dumps(payload) + "\n")
        temp.replace(path)
    except OSError as error:
        LOG.warning("Could not write status: %s", error)


def observe(config, seconds):
    detector = MotionDetector(config["pixel_threshold"], config["changed_fraction"])
    start = time.monotonic()
    frames, motions, maximum = 0, 0, 0.0
    with Camera(config) as camera:
        while not STOP and time.monotonic() - start < seconds:
            frame = camera.read()
            motion, changed, shift = detector.update(frame)
            frames += 1
            motions += int(motion)
            maximum = max(maximum, changed)
    print(json.dumps({"frames": frames, "motion_frames": motions,
                      "maximum_changed_fraction": round(maximum, 4),
                      "elapsed_seconds": round(time.monotonic() - start, 2),
                      "backlight_untouched": True}))


def run(config):
    backlight = Backlight(config)
    settings = DisplaySettings(config)

    def restore_selected():
        selected = settings.read()
        backlight.awake = selected["brightness"]
        backlight.set_visible(True)
        return selected

    try:
        restore_selected()
        LOG.info("Starting local motion wake with live phone display settings")
        next_manual_status = 0
        while not STOP:
            selected = settings.read()
            backlight.awake = selected["brightness"]
            if not selected["wakeEnabled"] or backlight.awake == 0:
                backlight.set_visible(True)
                now = time.monotonic()
                if now >= next_manual_status:
                    write_status(config, "manual_off" if backlight.awake == 0 else "awake",
                                 brightness=backlight.awake,
                                 wake_enabled=selected["wakeEnabled"],
                                 camera_active=False,
                                 idle_seconds=selected["wakeTimeoutSeconds"])
                    next_manual_status = now + 2
                time.sleep(0.25)
                continue
            try:
                detector = MotionDetector(
                    config["pixel_threshold"], config["changed_fraction"])
                timer = IdleTimer(time.monotonic(), selected["wakeTimeoutSeconds"],
                                  config["warmup_seconds"])
                previous_visible, next_status, frames, motions = None, 0, 0, 0
                with Camera(config) as camera:
                    while not STOP:
                        frame = camera.read()
                        now = time.monotonic()
                        updated = settings.read()
                        if not updated["wakeEnabled"] or updated["brightness"] == 0:
                            break
                        if updated["brightness"] != selected["brightness"]:
                            timer.last_motion = now
                        selected = updated
                        backlight.awake = selected["brightness"]
                        timer.idle_seconds = selected["wakeTimeoutSeconds"]
                        motion, changed, shift = detector.update(frame)
                        visible = timer.update(now, motion)
                        frames += 1
                        motions += int(motion)
                        backlight.set_visible(visible)
                        if now >= next_status or visible != previous_visible:
                            write_status(config, "awake" if visible else "asleep",
                                frames=frames, motion_frames=motions,
                                last_motion_seconds_ago=round(now-timer.last_motion, 1),
                                changed_fraction=round(changed, 4),
                                idle_seconds=timer.idle_seconds,
                                wake_enabled=True, camera_active=True,
                                brightness=backlight.awake if visible else 0)
                            next_status = now + 15
                        previous_visible = visible
            except InterruptedError:
                break
            except Exception as error:
                selected = restore_selected()
                LOG.warning("Camera unavailable; restoring selected brightness: %s", error)
                write_status(config, "camera_error", error=str(error),
                             brightness=backlight.awake, camera_active=False,
                             wake_enabled=selected["wakeEnabled"])
                deadline = time.monotonic() + config["retry_seconds"]
                while not STOP and time.monotonic() < deadline:
                    time.sleep(0.2)
    finally:
        selected = restore_selected()
        write_status(config, "stopped", brightness=backlight.awake,
                     wake_enabled=selected["wakeEnabled"], camera_active=False)
        LOG.info("Stopped; selected brightness restored")


def self_test():
    import tempfile
    config = DEFAULTS.copy()
    detector = MotionDetector(18, 0.02)
    flat = bytes([50]) * 1000
    assert detector.update(flat)[0] is False
    assert detector.update(flat)[0] is False
    assert detector.update(bytes([70]) * 1000)[0] is False
    localized = bytes([140]) * 100 + bytes([70]) * 900
    assert detector.update(localized)[0] is True
    assert detector.update(localized)[0] is False
    assert detector.update(bytes([69, 71]) * 500)[0] is True
    detector = MotionDetector(18, 0.02)
    detector.update(flat)
    assert detector.update(bytes([49, 51]) * 500)[0] is False
    timer = IdleTimer(0, 300, 5)
    assert timer.update(4, False) is True
    assert timer.update(303, False) is True
    assert timer.update(304, False) is False
    assert timer.update(305, True) is True
    assert timer.update(604, False) is True
    assert timer.update(605, False) is False
    with tempfile.TemporaryDirectory(prefix="presence-test-") as directory:
        config["backlight"] = str(Path(directory) / "brightness")
        config["status_file"] = str(Path(directory) / "status.json")
        config["settings_file"] = str(Path(directory) / "settings.json")
        Path(config["settings_file"]).write_text(json.dumps(
            {"config": {"display": {"brightness": 0, "wakeEnabled": True,
                                    "wakeTimeoutSeconds": 120}}}))
        settings = DisplaySettings(config)
        assert settings.read() == {"brightness": 0, "wakeEnabled": True,
                                   "wakeTimeoutSeconds": 120}
        Path(config["settings_file"]).write_text("{invalid")
        settings.next_check = 0
        assert settings.read()["brightness"] == 0
        Path(config["backlight"]).write_text("1")
        lamp = Backlight(config)
        lamp.set_visible(False)
        assert Path(config["backlight"]).read_text() == "0"
        lamp.set_visible(True)
        assert Path(config["backlight"]).read_text() == "1"
        write_status(config, "awake", brightness=1)
        assert json.loads(Path(config["status_file"]).read_text())["brightness"] == 1
    print("PASS: still scene, exposure shift, localized motion, sensor noise, "
          "idle expiry, motion reset, backlight transitions, atomic status")
    print("Self-test never touches the physical backlight or camera.")


def main():
    parser = argparse.ArgumentParser(description="Local camera motion wake")
    parser.add_argument("--config", default="/etc/family-mirror/presence.json")
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--observe", type=float, metavar="SECONDS")
    parser.add_argument("--restore", action="store_true")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    if args.self_test:
        self_test()
        return
    config = load_config(args.config)
    signal.signal(signal.SIGTERM, stop_handler)
    signal.signal(signal.SIGINT, stop_handler)
    if args.restore:
        lamp = Backlight(config)
        lamp.awake = DisplaySettings(config).read()["brightness"]
        lamp.set_visible(True)
    elif args.observe:
        observe(config, args.observe)
    else:
        run(config)


if __name__ == "__main__":
    main()
