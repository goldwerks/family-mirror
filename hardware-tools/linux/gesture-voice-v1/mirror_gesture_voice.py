#!/usr/bin/python3
"""Family Mirror local Open-Palm -> Next Calendar View controller.

- 100% on-device (MediaPipe BlazePalm + 21-point HandLandmarks via LiteRT).
- Zero cloud traffic, zero stored video frames, zero microphone access, zero walk-by triggers.
- Low-CPU 384x216 @ 6fps reader (stops completely while mirror backlight is asleep -> 0% CPU).
- Show an open palm facing the mirror -> the calendar switches immediately to the next
  view: Today -> Today + Tomorrow -> Week -> Today.
- 1.8s cooldown prevents accidental double-advances when lowering your hand.
"""

import json
import logging
import os
from pathlib import Path
import signal
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

HAND_SITE = os.environ.get("MIRROR_HAND_SITE", "/usr/local/lib/family-mirror/hand-v1/site")
if Path(HAND_SITE).is_dir() and HAND_SITE not in sys.path:
    sys.path.insert(0, HAND_SITE)

from hand_pose import (
    HandLandmarkEstimator,
    OpenPalmController,
    inspect_hand_pose_detail,
    next_calendar_view,
    palm_to_hand_roi,
)
from palm_detector import PalmDetector

LOG = logging.getLogger("family-mirror-gesture")
STOP = False

LB_NORMAL = (0.0, 42.0, 192.0, 108.0)   # 2x2 box average of 384x216 (2.5-6 ft)
LB_CLOSE = (32.0, 60.0, 128.0, 72.0)    # 3x3 box average of 384x216 (1-2.5 ft close range)

CONFIG = {
    "mirror_url": os.environ.get("MIRROR_URL", "http://127.0.0.1:8792"),
    "camera": os.environ.get("MIRROR_CAMERA", "/dev/video10"),
    "backlight": os.environ.get("MIRROR_BACKLIGHT", "/sys/class/backlight/backlight/brightness"),
    "palm_model": os.environ.get("MIRROR_PALM_MODEL", "/usr/local/lib/family-mirror/hand-v1/hand_detector.tflite"),
    "landmark_model": os.environ.get("MIRROR_LANDMARK_MODEL", "/usr/local/lib/family-mirror/hand-v1/hand_landmarks_detector.tflite"),
    "num_threads": int(os.environ.get("MIRROR_PALM_THREADS", "2")),
    "score_threshold": float(os.environ.get("MIRROR_PALM_SCORE", "0.40")),
    "min_palm_size": float(os.environ.get("MIRROR_PALM_MIN_SIZE", "0.026")),
    "handflag_threshold": float(os.environ.get("MIRROR_HANDFLAG", "0.55")),
    "frame_w": 384,
    "frame_h": 216,
    "sample_fps": 6,
    "motion_gate_hold": 2.5,
    "active_ml_interval": 0.40,      # ~2.5Hz while moving/raising hand
    "idle_palm_peek_interval": 1.60, # ~0.6Hz gentle peek when awake & still
    "wake_grace_seconds": 1.0,
}


def _stop_handler(signum, frame):
    global STOP
    STOP = True


class AsyncMirrorClient:
    """Non-blocking single-command authenticated loopback client."""

    def __init__(self, base_url):
        self.base_url = base_url.rstrip("/")
        self.cookie = None
        self.csrf = None
        self._lock = threading.Lock()
        self._cv = threading.Condition(self._lock)
        self._pending_action = None
        self._action_busy = False
        self._stop = False
        self._current_view = "today"
        self._thread = threading.Thread(target=self._worker, name="mirror-http", daemon=True)
        self._thread.start()

    def _ensure_session(self):
        if self.cookie and self.csrf:
            return
        req = urllib.request.Request(f"{self.base_url}/api/state", headers={"Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=5) as res:
            raw_cookie = res.headers.get("Set-Cookie", "")
            self.cookie = raw_cookie.split(";", 1)[0]
            data = json.loads(res.read().decode("utf-8"))
            self.csrf = data.get("csrfToken")
            view = data.get("config", {}).get("display", {}).get("calendarView")
            if view:
                self._current_view = view

    def _post_sync(self, path, payload, _retried=False):
        self._ensure_session()
        body = json.dumps(payload).encode("utf-8")
        headers = {
            "Accept": "application/json",
            "Content-Type": "application/json",
            "Cookie": self.cookie,
            "Origin": self.base_url,
            "X-CSRF-Token": self.csrf,
        }
        req = urllib.request.Request(f"{self.base_url}{path}", data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=6) as res:
                return json.loads(res.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            if err.code in (401, 403) and not _retried:
                self.cookie = self.csrf = None
                self._ensure_session()
                return self._post_sync(path, payload, _retried=True)
            raise

    def _sync_view(self):
        headers = {"Accept": "application/json"}
        if self.cookie:
            headers["Cookie"] = self.cookie
        req = urllib.request.Request(f"{self.base_url}/api/state", headers=headers)
        with urllib.request.urlopen(req, timeout=4) as res:
            raw_cookie = res.headers.get("Set-Cookie", "")
            if raw_cookie:
                self.cookie = raw_cookie.split(";", 1)[0]
            data = json.loads(res.read().decode("utf-8"))
            if data.get("csrfToken"):
                self.csrf = data["csrfToken"]
            view = data.get("config", {}).get("display", {}).get("calendarView")
            if view:
                self._current_view = view

    def _worker(self):
        while True:
            action = None
            with self._cv:
                while not self._stop and self._pending_action is None:
                    self._cv.wait(timeout=0.5)
                if self._pending_action is not None:
                    action = self._pending_action
                    self._pending_action = None
                    self._action_busy = True
                if self._stop and action is None:
                    return

            try:
                kind = action[0]
                if kind == "sync":
                    self._sync_view()
                elif kind == "advance":
                    try:
                        self._sync_view()
                    except Exception:
                        pass
                    prev_view = self._current_view
                    target = next_calendar_view(prev_view, "next")
                    self._post_sync("/api/display", {"calendarView": target})
                    self._current_view = target
                    LOG.info("Open palm -> calendarView %s -> %s", prev_view, target)
            except Exception as exc:
                LOG.warning("Mirror action failed: %s", exc)
            finally:
                with self._lock:
                    self._action_busy = False

    def is_busy(self):
        with self._lock:
            return self._action_busy or self._pending_action is not None

    def sync_view_async(self):
        with self._cv:
            if not self._action_busy and self._pending_action is None:
                self._pending_action = ("sync",)
                self._cv.notify()

    def advance_async(self):
        with self._cv:
            if self._action_busy or self._pending_action is not None:
                return False
            self._pending_action = ("advance",)
            self._cv.notify()
            return True

    def close(self):
        with self._cv:
            self._stop = True
            self._cv.notify()
        self._thread.join(timeout=2.0)


class CameraStream:
    """Dedicated background reader thread keeping only the single freshest 384x216 RGB frame."""

    def __init__(self, device, w, h, fps):
        self.device = device
        self.w = int(w)
        self.h = int(h)
        self.fps = int(fps)
        self.frame_bytes = self.w * self.h * 3
        self._lock = threading.Lock()
        self._cv = threading.Condition(self._lock)
        self._latest = None
        self._seq = 0
        self._closed = False
        self._dead = False
        self._proc = self._spawn()
        self._thread = threading.Thread(target=self._reader, name="cam-reader", daemon=True)
        self._thread.start()

    def _spawn(self):
        vf = f"fps={self.fps},scale={self.w}:{self.h}:flags=area,format=rgb24"
        cmd = [
            "/usr/bin/ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error",
            "-threads", "1", "-filter_threads", "1",
            "-f", "v4l2", "-input_format", "uyvy422",
            "-video_size", "1920x1080", "-framerate", "30",
            "-i", self.device,
            "-vf", vf,
            "-threads", "1", "-f", "rawvideo", "pipe:1",
        ]
        return subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=0)

    def _reader(self):
        fd = self._proc.stdout.fileno()
        n = self.frame_bytes
        while not self._closed and not STOP:
            buf = bytearray()
            while len(buf) < n and not self._closed and not STOP:
                try:
                    chunk = os.read(fd, n - len(buf))
                except OSError:
                    chunk = b""
                if not chunk:
                    with self._cv:
                        self._dead = True
                        self._cv.notify_all()
                    return
                buf.extend(chunk)
            if len(buf) == n:
                ts = time.monotonic()
                with self._cv:
                    self._seq += 1
                    self._latest = (self._seq, ts, bytes(buf))
                    self._cv.notify_all()

    def get_frame(self, last_seq, timeout=0.5):
        with self._cv:
            if not self._dead and (self._latest is None or self._latest[0] == last_seq):
                self._cv.wait(timeout=timeout)
            if self._dead:
                return None
            if self._latest is None or self._latest[0] == last_seq:
                return False
            return self._latest

    def close(self):
        self._closed = True
        try:
            self._proc.stdout.close()
        except Exception:
            pass
        try:
            self._proc.terminate()
            self._proc.wait(timeout=2)
        except Exception:
            try:
                self._proc.kill()
                self._proc.wait(timeout=2)
            except Exception:
                pass
        with self._cv:
            self._cv.notify_all()
        self._thread.join(timeout=1.5)


def make_letterbox_normal(frame_rgb, buf, np_mod):
    down = frame_rgb.reshape(108, 2, 192, 2, 3).mean(axis=(1, 3)).astype(np_mod.uint8)
    buf[42:150, :, :] = down
    return buf


def make_letterbox_close(frame_rgb, buf, np_mod):
    down = frame_rgb.reshape(72, 3, 128, 3, 3).mean(axis=(1, 3)).astype(np_mod.uint8)
    med = np_mod.median(down[::4, ::4, :], axis=(0, 1)).astype(np_mod.uint8)
    buf[:, :, :] = med
    buf[60:132, 32:160, :] = down
    return buf


def check_motion(prev_grid, frame_rgb, np_mod):
    """Lightweight 24x18 green-channel motion gate (<0.3ms)."""
    grid = frame_rgb[:, :, 1].reshape(18, 12, 24, 16).mean(axis=(1, 3))
    mean_luma = float(grid.mean())
    if prev_grid is None:
        return 0, mean_luma, grid
    shift = float(mean_luma - prev_grid.mean())
    diff = np_mod.abs(grid - prev_grid - shift)
    thresh = max(3.5, min(18.0, mean_luma * 0.14 + 2.8))
    changed = int((diff >= thresh).sum())
    return changed, mean_luma, grid


def backlight_awake(path):
    try:
        return int(Path(path).read_text().strip()) > 0
    except OSError:
        return True


def main():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    signal.signal(signal.SIGTERM, _stop_handler)
    signal.signal(signal.SIGINT, _stop_handler)

    import numpy as np

    client = AsyncMirrorClient(CONFIG["mirror_url"])
    palm_detector = PalmDetector(
        model_path=CONFIG["palm_model"],
        num_threads=CONFIG["num_threads"],
        score_threshold=CONFIG["score_threshold"],
        min_size=CONFIG["min_palm_size"],
    )
    landmark_est = HandLandmarkEstimator(
        model_path=CONFIG["landmark_model"],
        num_threads=CONFIG["num_threads"],
        handflag_threshold=CONFIG["handflag_threshold"],
    )
    controller = OpenPalmController()
    frame_w, frame_h = CONFIG["frame_w"], CONFIG["frame_h"]
    lb_normal = np.zeros((192, 192, 3), dtype=np.uint8)
    lb_close = np.zeros((192, 192, 3), dtype=np.uint8)

    LOG.info("Loaded Open-Palm -> Next View controller (384x216 @ %dfps, threads=%d)",
             CONFIG["sample_fps"], CONFIG["num_threads"])

    cam = None
    last_seq = 0
    prev_grid = None
    tracked_roi = None
    use_close_scale = False
    active_until = 0.0
    still_since = 0.0
    settled_checked = False
    last_awake_check = 0.0
    is_awake = False
    last_ml = 0.0
    last_idle_peek = 0.0
    last_pose_log = 0.0

    try:
        while not STOP:
            now = time.monotonic()
            if now - last_awake_check >= 1.0:
                is_awake = backlight_awake(CONFIG["backlight"]) and Path(CONFIG["camera"]).exists()
                last_awake_check = now

            if not is_awake:
                if cam is not None:
                    LOG.info("Mirror asleep; stopping open-palm reader.")
                    cam.close()
                    cam = None
                    prev_grid = None
                    tracked_roi = None
                    controller.reset()
                time.sleep(0.5)
                continue

            if cam is None:
                LOG.info("Mirror awake; starting open-palm reader (%.1fs wake grace).",
                         CONFIG["wake_grace_seconds"])
                cam = CameraStream(CONFIG["camera"], frame_w, frame_h, CONFIG["sample_fps"])
                last_seq = 0
                prev_grid = None
                tracked_roi = None
                still_since = now
                settled_checked = False
                controller.reset()
                controller.lockout(now, CONFIG["wake_grace_seconds"])
                client.sync_view_async()

            item = cam.get_frame(last_seq, timeout=0.5)
            if item is None:
                LOG.warning("Camera reader exited; retrying shortly.")
                cam.close()
                cam = None
                prev_grid = None
                tracked_roi = None
                time.sleep(1.5)
                continue
            if item is False:
                continue

            last_seq, frame_now, raw = item
            frame_rgb = np.frombuffer(raw, dtype=np.uint8).reshape(frame_h, frame_w, 3)
            changed, mean_luma, prev_grid = check_motion(prev_grid, frame_rgb, np)

            if changed >= 4:
                active_until = frame_now + CONFIG["motion_gate_hold"]
                still_since = 0.0
                settled_checked = False
            elif still_since == 0.0:
                still_since = frame_now

            if frame_now < controller.cooldown_until or client.is_busy():
                tracked_roi = None
                continue

            # Thermally bounded scheduling: fast check when hand settles, ~2.5Hz during motion,
            # gentle 0.6Hz peek when awake & still (0% when asleep).
            should_run = False
            if frame_now <= active_until or tracked_roi is not None:
                settled_trigger = (
                    still_since > 0.0
                    and not settled_checked
                    and (frame_now - still_since) >= 0.14
                )
                if settled_trigger:
                    settled_checked = True
                    should_run = True
                elif (frame_now - last_ml) >= CONFIG["active_ml_interval"]:
                    should_run = True
            elif (frame_now - last_idle_peek) >= CONFIG["idle_palm_peek_interval"]:
                last_idle_peek = frame_now
                should_run = True

            if not should_run:
                continue
            last_ml = frame_now

            pose = None
            pose_flags = ""
            up_count = 0
            handflag = 0.0
            palm_count = 0

            if tracked_roi is not None:
                lm, handflag, next_roi = landmark_est.estimate_from_roi(
                    frame_rgb, *tracked_roi, mean_luma=mean_luma
                )
                if lm is not None:
                    tracked_roi = next_roi
                    pose, pose_flags, up_count = inspect_hand_pose_detail(lm, frame_h=frame_h)
                    active_until = frame_now + CONFIG["motion_gate_hold"]
                else:
                    tracked_roi = None

            if tracked_roi is None:
                if changed >= 24:
                    use_close_scale = True
                if use_close_scale:
                    lb = make_letterbox_close(frame_rgb, lb_close, np)
                    lb_rect = LB_CLOSE
                else:
                    lb = make_letterbox_normal(frame_rgb, lb_normal, np)
                    lb_rect = LB_NORMAL

                palms = palm_detector.detect_with_keypoints(lb, max_palms=4, mean_luma=mean_luma)
                palm_count = len(palms)
                found_hand = False
                for palm in palms:
                    roi = palm_to_hand_roi(palm, frame_w, frame_h, lb_rect=lb_rect)
                    lm, handflag, next_roi = landmark_est.estimate_from_roi(
                        frame_rgb, *roi, mean_luma=mean_luma
                    )
                    if lm is not None:
                        tracked_roi = next_roi
                        pose, pose_flags, up_count = inspect_hand_pose_detail(lm, frame_h=frame_h)
                        active_until = frame_now + CONFIG["motion_gate_hold"]
                        found_hand = True
                        break
                if not found_hand:
                    use_close_scale = not use_close_scale

            if pose_flags and (frame_now - last_pose_log) >= 0.60:
                LOG.info("Hand pose=%s [%s] (flag=%.2f palms=%d luma=%.0f)",
                         pose, pose_flags, handflag, palm_count, mean_luma)
                last_pose_log = frame_now

            action = controller.update(frame_now, pose, handflag=handflag, up_count=up_count)
            if action is not None and action["event"] == "advance":
                tracked_roi = None
                client.advance_async()
    finally:
        if cam is not None:
            cam.close()
        client.close()


if __name__ == "__main__":
    main()
