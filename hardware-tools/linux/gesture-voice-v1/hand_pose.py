#!/usr/bin/python3
"""On-device MediaPipe 21-point Open-Palm -> Next Calendar View controller.

Simple, rock-solid touchless interaction (zero swiping, zero motion blur, zero walk-bys):
- Hold an open palm facing the mirror -> the calendar switches immediately to the next
  view: Today -> Today + Tomorrow -> Week -> Today.
- 1.8s cooldown ensures lowering your hand never double-advances, while holding or
  raising your palm again steps to the next view cleanly.
"""

import math


CALENDAR_VIEWS = ("today", "today-tomorrow", "upcoming")


def next_calendar_view(current_view, direction="next"):
    """Step forward ('next') or backward ('prev') through Today / Today+Tomorrow / Week."""
    try:
        idx = CALENDAR_VIEWS.index(current_view)
    except ValueError:
        idx = 0
    step = 1 if direction == "next" else -1
    return CALENDAR_VIEWS[(idx + step) % len(CALENDAR_VIEWS)]


def _dist2(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def inspect_hand_pose_detail(lm, frame_h=None):
    """Classify 21 image-space (x, y) hand landmarks into ('palm' | None, flags_str, up_count).

    Camera sits at the top bezel looking slightly downward, so an extended open palm often
    projects with knuckles near wrist level in 2D image Y. Uses palm-axis finger extension
    plus a bottom-edge height guard (ignoring hands hanging down at your side).
    """
    if lm is None or len(lm) < 21:
        return None, "none", 0

    wrist = lm[0]
    middle_mcp = lm[9]
    idx_mcp = lm[5]
    pnk_mcp = lm[17]

    palm_len = _dist2(wrist, middle_mcp)
    knuckle_w = _dist2(idx_mcp, pnk_mcp)
    palm_ref = max(palm_len, knuckle_w * 1.15)
    if palm_ref < 1e-3:
        return None, "tiny", 0

    # Ignore hands hanging at the very bottom edge of the camera frame
    raised = True if frame_h is None else (middle_mcp[1] < float(frame_h) * 0.84)

    if palm_len > 1e-3:
        ux = (middle_mcp[0] - wrist[0]) / palm_len
        uy = (middle_mcp[1] - wrist[1]) / palm_len
    else:
        ux, uy = 0.0, -1.0

    def finger_up(mcp_i, pip_i, tip_i):
        mcp = lm[mcp_i]
        pip = lm[pip_i]
        tip = lm[tip_i]
        proj = (tip[0] - pip[0]) * ux + (tip[1] - pip[1]) * uy
        return (
            _dist2(tip, wrist) > _dist2(pip, wrist) * 1.12
            and _dist2(tip, mcp) > 0.60 * palm_ref
            and (proj > 0.0 or tip[1] < pip[1])
        )

    def finger_curled(mcp_i, pip_i, tip_i):
        mcp = lm[mcp_i]
        pip = lm[pip_i]
        tip = lm[tip_i]
        not_ext = _dist2(tip, wrist) <= _dist2(pip, wrist) * 1.14
        near_palm = _dist2(tip, mcp) <= 1.05 * palm_ref or _dist2(tip, wrist) <= 1.38 * palm_ref
        return not_ext and near_palm

    idx_up = finger_up(5, 6, 8)
    mid_up = finger_up(9, 10, 12)
    rng_up = finger_up(13, 14, 16)
    pnk_up = finger_up(17, 18, 20)
    up_count = int(idx_up) + int(mid_up) + int(rng_up) + int(pnk_up)

    idx_c = finger_curled(5, 6, 8)
    mid_c = finger_curled(9, 10, 12)
    rng_c = finger_curled(13, 14, 16)
    pnk_c = finger_curled(17, 18, 20)
    curled_count = int(idx_c) + int(mid_c) + int(rng_c) + int(pnk_c)

    thumb_tip, thumb_ip = lm[4], lm[3]
    thumb_up = (
        _dist2(thumb_tip, pnk_mcp) > _dist2(thumb_ip, pnk_mcp) * 1.10
        and _dist2(thumb_tip, idx_mcp) > 0.42 * palm_ref
    )
    ori = "R" if raised else "L"
    flags = f"{ori} T{int(thumb_up)} I{int(idx_up)} M{int(mid_up)} R{int(rng_up)} P{int(pnk_up)} C{int(idx_c)}{int(mid_c)}{int(rng_c)}{int(pnk_c)}"

    # Open palm: raised into frame, 3+ fingers clearly extended, 0 curled
    if raised and up_count >= 3 and curled_count == 0:
        return "palm", flags, up_count

    return None, flags, up_count


def classify_hand_pose(lm, frame_h=None):
    """Classify 21 image-space (x, y) hand landmarks into 'palm' or None."""
    return inspect_hand_pose_detail(lm, frame_h=frame_h)[0]


def palm_to_hand_roi(palm, img_w=384.0, img_h=216.0, lb_rect=(0.0, 42.0, 192.0, 108.0)):
    """Map a 192x192 letterboxed palm into a rotated hand ROI (cx, cy, side, rot_rad)."""
    lb_x0, lb_y0, lb_w, lb_h = lb_rect
    sx = img_w / lb_w
    sy = img_h / lb_h

    px, py, pw, ph = palm[0], palm[1], palm[2], palm[3]
    cx_palm = ((px * 192.0) - lb_x0) * sx
    cy_palm = ((py * 192.0) - lb_y0) * sy
    palm_px = max(pw * 192.0 * sx, ph * 192.0 * sy)

    rot_rad = 0.0
    ux, uy = 0.0, -1.0
    if len(palm) >= 9:
        wx = ((palm[5] * 192.0) - lb_x0) * sx
        wy = ((palm[6] * 192.0) - lb_y0) * sy
        mx = ((palm[7] * 192.0) - lb_x0) * sx
        my = ((palm[8] * 192.0) - lb_y0) * sy
        vx, vy = mx - wx, my - wy
        vlen = math.hypot(vx, vy)
        if vlen > 4.0:
            raw_rot = math.atan2(vy, vx) + (math.pi * 0.5)
            raw_rot = math.atan2(math.sin(raw_rot), math.cos(raw_rot))
            if abs(raw_rot) <= 1.05:
                rot_rad = raw_rot
                ux, uy = vx / vlen, vy / vlen

    cx = cx_palm + 0.50 * palm_px * ux
    cy = cy_palm + 0.50 * palm_px * uy
    side = max(88.0, min(280.0, palm_px * 2.65))
    return (cx, cy, side, rot_rad)


class HandLandmarkEstimator:
    """LiteRT wrapper for MediaPipe's 224x224 hand_landmarks_detector.tflite with rotated ROIs."""

    def __init__(self, model_path, num_threads=2, handflag_threshold=0.55):
        import numpy as np
        from ai_edge_litert.interpreter import Interpreter

        self._np = np
        self.handflag_threshold = float(handflag_threshold)
        self.interp = Interpreter(model_path=model_path, num_threads=int(num_threads))
        self.interp.allocate_tensors()
        self.inp = self.interp.get_input_details()[0]
        outs = self.interp.get_output_details()
        self.lm_idx = next(o["index"] for o in outs if o["name"] == "Identity")
        self.flag_idx = next(o["index"] for o in outs if o["name"] == "Identity_1")
        ramp = np.arange(256, dtype=np.float32) / 255.0
        self._lut_dark = ramp ** 0.72
        self._lut_bright = ramp ** 0.95
        self._u = np.linspace(-0.5, 0.5, 224, dtype=np.float32)

    def estimate_from_roi(self, frame_rgb, cx, cy, side, rot_rad=0.0, mean_luma=60.0):
        """Sample rotated square ROI (cx, cy, side, rot_rad) -> 224x224, run landmarks."""
        np = self._np
        h, w, _ = frame_rgb.shape
        side = max(84.0, min(280.0, float(side)))
        u = self._u * side

        if abs(rot_rad) < 0.08:
            cos_r, sin_r = 1.0, 0.0
            xs = np.rint(cx + u).astype(np.int32)[None, :]
            ys = np.rint(cy + u).astype(np.int32)[:, None]
            valid = (xs >= 0) & (xs < w) & (ys >= 0) & (ys < h)
            crop = frame_rgb[np.clip(ys, 0, h - 1), np.clip(xs, 0, w - 1)]
        else:
            cos_r = math.cos(rot_rad)
            sin_r = math.sin(rot_rad)
            gx = u[None, :]
            gy = u[:, None]
            xs = np.rint(cx + cos_r * gx - sin_r * gy).astype(np.int32)
            ys = np.rint(cy + sin_r * gx + cos_r * gy).astype(np.int32)
            valid = (xs >= 0) & (xs < w) & (ys >= 0) & (ys < h)
            crop = frame_rgb[np.clip(ys, 0, h - 1), np.clip(xs, 0, w - 1)]

        if not valid.all():
            crop = np.where(valid[:, :, None], crop, 0)

        luma = float(mean_luma)
        if luma < 14.0:
            p99 = float(np.percentile(crop[::4, ::4, :], 99))
            denom = max(36.0, min(255.0, p99 * 1.15))
            inp_tensor = (np.clip((crop.astype(np.float32) - 2.0) / denom, 0.0, 1.0) ** 0.78)[None, :, :, :]
        else:
            lut = self._lut_dark if luma < 130.0 else self._lut_bright
            inp_tensor = lut[crop][None, :, :, :]

        self.interp.set_tensor(self.inp["index"], inp_tensor)
        self.interp.invoke()

        handflag = float(self.interp.get_tensor(self.flag_idx).reshape(-1)[0])
        if handflag < self.handflag_threshold:
            return None, handflag, None

        raw_lm = self.interp.get_tensor(self.lm_idx).reshape(21, 3)
        rx = (raw_lm[:, 0] / 224.0 - 0.5) * side
        ry = (raw_lm[:, 1] / 224.0 - 0.5) * side
        img_xs = cx + cos_r * rx - sin_r * ry
        img_ys = cy + sin_r * rx + cos_r * ry
        lm_img = [(float(img_xs[i]), float(img_ys[i])) for i in range(21)]

        min_x, max_x = float(img_xs.min()), float(img_xs.max())
        min_y, max_y = float(img_ys.min()), float(img_ys.max())
        next_cx = (min_x + max_x) * 0.5
        next_cy = (min_y + max_y) * 0.5
        next_side = max(96.0, min(280.0, max(max_x - min_x, max_y - min_y) * 2.10))

        vx = lm_img[9][0] - lm_img[0][0]
        vy = lm_img[9][1] - lm_img[0][1]
        if math.hypot(vx, vy) > 4.0:
            cand_rot = math.atan2(vy, vx) + (math.pi * 0.5)
            cand_rot = math.atan2(math.sin(cand_rot), math.cos(cand_rot))
            next_rot = cand_rot if abs(cand_rot) <= 1.05 else 0.0
        else:
            next_rot = 0.0

        return lm_img, handflag, (next_cx, next_cy, next_side, next_rot)


class OpenPalmController:
    """One-gesture controller: Open Palm -> Next calendar view."""

    def __init__(
        self,
        min_hits=2,
        hit_window=1.2,
        instant_flag=0.84,
        cooldown=1.8,
    ):
        self.min_hits = int(min_hits)
        self.hit_window = float(hit_window)
        self.instant_flag = float(instant_flag)
        self.cooldown = float(cooldown)

        self.cooldown_until = 0.0
        self.palm_times = []

    def reset(self):
        self.palm_times.clear()

    def lockout(self, now, seconds):
        self.reset()
        self.cooldown_until = max(self.cooldown_until, now + float(seconds))

    def update(self, now, pose, handflag=0.0, up_count=4):
        """Feed classified pose ('palm' or None). Returns {'event': 'advance'} or None."""
        if now < self.cooldown_until:
            self.palm_times.clear()
            return None

        if pose != "palm":
            return None

        self.palm_times = [t for t in self.palm_times if (now - t) <= self.hit_window]
        self.palm_times.append(now)

        instant_ok = (up_count >= 3 and handflag >= self.instant_flag)
        if instant_ok or len(self.palm_times) >= self.min_hits:
            self.palm_times.clear()
            self.cooldown_until = now + self.cooldown
            return {"event": "advance"}

        return None
