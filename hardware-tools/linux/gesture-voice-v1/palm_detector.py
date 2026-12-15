#!/usr/bin/python3
"""On-device MediaPipe BlazePalm (LiteRT) detector with dual brightness LUT & keypoints.

- Decodes full 18-value BlazePalm boxes including wrist (box[4:6]) and middle MCP (box[8:10])
  so downstream 21-point hand landmarks receive properly oriented, centered ROIs.
- Dual highlight-preserving gamma LUT: lifts shadows behind two-way glass in dim lighting
  (gamma=0.72) while preserving skin/finger-crease contrast at close range in bright light
  (gamma=0.95).
"""

from collections import deque
import math


def build_palm_anchors(size=192):
    """Build MediaPipe's 2016 SSD anchors for 192x192 BlazePalm (stride 8x2 + 16x6)."""
    anchors = []
    for stride, count in ((8, 2), (16, 6)):
        grid = size // stride
        for row in range(grid):
            cy = (row + 0.5) / grid
            for col in range(grid):
                cx = (col + 0.5) / grid
                for _ in range(count):
                    anchors.append((cx, cy))
    return anchors


class PalmDetector:
    """Thin LiteRT wrapper around MediaPipe's 192x192 hand_detector.tflite (full)."""

    def __init__(self, model_path, num_threads=3, score_threshold=0.28, min_size=0.024):
        import numpy as np
        from ai_edge_litert.interpreter import Interpreter

        self._np = np
        self.score_threshold = float(score_threshold)
        self.min_size = float(min_size)
        self.interp = Interpreter(model_path=model_path, num_threads=int(num_threads))
        self.interp.allocate_tensors()
        self.inp = self.interp.get_input_details()[0]
        outs = self.interp.get_output_details()
        self.box_idx = next(o["index"] for o in outs if o["shape"][-1] == 18)
        self.score_idx = next(o["index"] for o in outs if o["shape"][-1] == 1)
        self.anchors = np.asarray(build_palm_anchors(192), dtype=np.float32)  # [2016, 2]
        ramp = np.arange(256, dtype=np.float32) / 255.0
        self._lut_dark = ramp ** 0.72
        self._lut_bright = ramp ** 0.95
        self.last_raw = None

    def detect_with_keypoints(self, rgb_u8_192, max_palms=2, nms_dist=0.11, mean_luma=60.0):
        """Run BlazePalm on 192x192x3 uint8 array (or bytes).

        Returns list of (px, py, pw, ph, score, wx, wy, mx, my) tuples sorted by score desc,
        where (wx, wy) is wrist and (mx, my) is middle-finger MCP in 0..1 letterbox coords.
        """
        np = self._np
        if isinstance(rgb_u8_192, (bytes, bytearray)):
            raw_u8 = np.frombuffer(rgb_u8_192, dtype=np.uint8).reshape(1, 192, 192, 3)
        else:
            raw_u8 = rgb_u8_192.reshape(1, 192, 192, 3)

        luma = float(mean_luma)
        if luma < 14.0:
            # Dim room behind two-way glass: subtract dark noise floor (2) and stretch cleanly
            # without turning 0..2 black background into gray fog.
            p99 = float(np.percentile(raw_u8[0, 42:150:4, ::4, :], 99))
            denom = max(36.0, min(255.0, p99 * 1.15))
            img = np.clip((raw_u8.astype(np.float32) - 2.0) / denom, 0.0, 1.0) ** 0.78
        else:
            # Keep gamma=0.72 up to luma=130 so backlit morning hands stay crisp in bright rooms.
            lut = self._lut_dark if luma < 130.0 else self._lut_bright
            img = lut[raw_u8]

        self.interp.set_tensor(self.inp["index"], img)
        self.interp.invoke()

        logits = self.interp.get_tensor(self.score_idx).reshape(-1)
        boxes = self.interp.get_tensor(self.box_idx)[0]

        best_i = int(np.argmax(logits))
        best_logit = float(logits[best_i])
        best_score = 1.0 / (1.0 + math.exp(-max(-40.0, min(40.0, best_logit))))
        b0 = boxes[best_i]
        ax0 = float(self.anchors[best_i, 0])
        ay0 = float(self.anchors[best_i, 1])
        self.last_raw = (
            ax0 + float(b0[0]) / 192.0,
            ay0 + float(b0[1]) / 192.0,
            max(abs(float(b0[2])), abs(float(b0[3]))) / 192.0,
            best_score,
        )

        p = max(1e-5, min(1.0 - 1e-5, self.score_threshold))
        logit_thresh = math.log(p / (1.0 - p))
        cand_idxs = np.where(logits >= logit_thresh)[0]
        if cand_idxs.size == 0:
            return []

        order = cand_idxs[np.argsort(logits[cand_idxs])[::-1]]
        selected = []
        for i in order:
            idx = int(i)
            score = 1.0 / (1.0 + math.exp(-max(-40.0, min(40.0, float(logits[idx])))))
            box = boxes[idx]
            ax = float(self.anchors[idx, 0])
            ay = float(self.anchors[idx, 1])
            px = ax + float(box[0]) / 192.0
            py = ay + float(box[1]) / 192.0
            pw = abs(float(box[2])) / 192.0
            ph = abs(float(box[3])) / 192.0
            if max(pw, ph) < self.min_size:
                continue
            if py < 0.06 or py > 0.94:
                continue
            if any(math.hypot(px - sx, py - sy) < nms_dist for sx, sy, *_ in selected):
                continue
            # Keypoint 0 = wrist (box[4:6]), Keypoint 2 = middle MCP (box[8:10])
            wx = ax + float(box[4]) / 192.0
            wy = ay + float(box[5]) / 192.0
            mx = ax + float(box[8]) / 192.0
            my = ay + float(box[9]) / 192.0
            selected.append((px, py, pw, ph, score, wx, wy, mx, my))
            if len(selected) >= max_palms:
                break
        return selected

    def detect_all(self, rgb_bytes, max_palms=4, nms_dist=0.12, mean_luma=60.0):
        """Backward-compatible 5-tuple detector returning (px, py, pw, ph, score)."""
        full = self.detect_with_keypoints(rgb_bytes, max_palms=max_palms, nms_dist=nms_dist, mean_luma=mean_luma)
        return [(p[0], p[1], p[2], p[3], p[4]) for p in full]

    def detect(self, rgb_bytes):
        palms = self.detect_all(rgb_bytes, max_palms=1)
        return palms[0] if palms else None


class PalmSwipeTracker:
    """Legacy multi-hand palm tracker kept for compatibility."""

    def __init__(self, invert_horizontal=False, min_dx=0.070, min_speed=0.12,
                 max_duration=0.90, min_duration=0.06, command_cooldown=1.40,
                 max_gap_seconds=0.50, max_match_dist=0.28):
        self.invert_horizontal = invert_horizontal
        self.min_dx = float(min_dx)
        self.min_speed = float(min_speed)
        self.max_duration = float(max_duration)
        self.min_duration = float(min_duration)
        self.command_cooldown = float(command_cooldown)
        self.max_gap_seconds = float(max_gap_seconds)
        self.max_match_dist = float(max_match_dist)
        self.tracks = []
        self.cooldown_until = 0.0
        self.last_telemetry = None

    def reset(self):
        self.tracks.clear()

    def lockout(self, now, seconds):
        self.tracks.clear()
        self.cooldown_until = max(self.cooldown_until, now + float(seconds))
