#!/usr/bin/python3
"""Offline unit tests for Open-Palm -> Next Calendar View controller."""

import unittest

from hand_pose import (
    OpenPalmController,
    classify_hand_pose,
    inspect_hand_pose_detail,
    next_calendar_view,
    palm_to_hand_roi,
)
from palm_detector import build_palm_anchors


def make_hand_landmarks(thumb=False, index=False, middle=False, ring=False, pinky=False,
                        upright=True, foreshorten=1.0, wy=150.0):
    """Synthesize 21 image-space hand landmarks."""
    lm = [(112.0, wy)] * 21
    s = 1.0 if upright else -1.0
    lm[0] = (112.0, wy)

    lm[1] = (92.0, wy - 14.0 * s * foreshorten)
    lm[2] = (78.0, wy - 28.0 * s * foreshorten)
    lm[3] = (68.0, wy - 38.0 * s * foreshorten) if thumb else (92.0, wy - 34.0 * s * foreshorten)
    lm[4] = (46.0, wy - 48.0 * s * foreshorten) if thumb else (106.0, wy - 36.0 * s * foreshorten)

    specs = [
        (92.0, 5, 6, 7, 8, index),
        (110.0, 9, 10, 11, 12, middle),
        (128.0, 13, 14, 15, 16, ring),
        (144.0, 17, 18, 19, 20, pinky),
    ]
    for fx, m, p, d, t, up in specs:
        lm[m] = (fx, wy - 40.0 * s * foreshorten)
        lm[p] = (fx, wy - 62.0 * s * foreshorten)
        if up:
            lm[d] = (fx, wy - 80.0 * s * foreshorten)
            lm[t] = (fx, wy - 98.0 * s * foreshorten)
        else:
            lm[d] = (fx, wy - 50.0 * s * foreshorten)
            lm[t] = (fx, wy - 38.0 * s * foreshorten)
    return lm


class OpenPalmNextViewTests(unittest.TestCase):
    def test_blazepalm_anchors_and_roi_mapping(self):
        self.assertEqual(len(build_palm_anchors(192)), 2016)
        cx, cy, side, rot = palm_to_hand_roi(
            (0.5, 0.5, 0.12, 0.12, 0.85, 0.5, 0.55, 0.5, 0.45),
            img_w=384.0, img_h=216.0, lb_rect=(0.0, 42.0, 192.0, 108.0),
        )
        self.assertAlmostEqual(cx, 192.0, places=1)
        self.assertLess(cy, 108.0)
        self.assertAlmostEqual(rot, 0.0, places=2)
        self.assertGreaterEqual(side, 88.0)

        # Inverted keypoints clamp rot_rad to 0.0
        _, _, _, rot_inv = palm_to_hand_roi(
            (0.5, 0.5, 0.12, 0.12, 0.85, 0.5, 0.45, 0.5, 0.55),
            img_w=384.0, img_h=216.0, lb_rect=(0.0, 42.0, 192.0, 108.0),
        )
        self.assertAlmostEqual(rot_inv, 0.0, places=2)

    def test_open_palm_classification_and_bottom_edge_guard(self):
        self.assertEqual(classify_hand_pose(make_hand_landmarks(thumb=True, index=True, middle=True, ring=True, pinky=True)), "palm")
        self.assertEqual(classify_hand_pose(make_hand_landmarks(index=True, middle=True, ring=True, pinky=True, upright=False, wy=80.0)), "palm")
        # Fist / partial fingers / bottom-edge hanging hand MUST NOT trigger!
        self.assertIsNone(classify_hand_pose(make_hand_landmarks()))
        self.assertIsNone(classify_hand_pose(make_hand_landmarks(index=True)))
        self.assertIsNone(classify_hand_pose(make_hand_landmarks(index=True, middle=True)))
        pose_low, _, _ = inspect_hand_pose_detail(
            make_hand_landmarks(index=True, middle=True, ring=True, pinky=True, upright=False, wy=170.0),
            frame_h=216,
        )
        self.assertIsNone(pose_low)

    def test_open_palm_advances_once_with_cooldown_and_sliding_window(self):
        c = OpenPalmController(min_hits=2, hit_window=1.2, instant_flag=0.84, cooldown=1.8)

        # Wake grace lockout blocks triggering
        c.lockout(1.0, 1.0)
        self.assertIsNone(c.update(1.5, "palm", handflag=0.98, up_count=4))

        # High-confidence open palm advances immediately
        ev = c.update(2.2, "palm", handflag=0.95, up_count=4)
        self.assertEqual(ev, {"event": "advance"})

        # During 1.8s cooldown (while 1.0s fade finishes), open palms are ignored
        self.assertIsNone(c.update(2.6, "palm", handflag=0.99, up_count=4))
        self.assertIsNone(c.update(3.8, "palm", handflag=0.99, up_count=4))

        # Medium-confidence open palm needs 2 hits within 1.2s (tolerates None glitch between)
        self.assertIsNone(c.update(4.6, "palm", handflag=0.72, up_count=4))
        self.assertIsNone(c.update(4.9, None, handflag=0.0, up_count=0))
        ev2 = c.update(5.2, "palm", handflag=0.75, up_count=4)
        self.assertEqual(ev2, {"event": "advance"})

    def test_calendar_cycle_order(self):
        self.assertEqual(next_calendar_view("today"), "today-tomorrow")
        self.assertEqual(next_calendar_view("today-tomorrow"), "upcoming")
        self.assertEqual(next_calendar_view("upcoming"), "today")


if __name__ == "__main__":
    unittest.main()
