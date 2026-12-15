# Local Open-Palm Calendar Gesture (`gesture-voice-v1`)

On-device, offline hand-pose daemon for the BOE lululemon Mirror V1.1 (`family-mirror-gesture.service`). Holding an open palm facing the mirror immediately advances the calendar view (`Today → Today + Tomorrow → Week → Today`), using the existing top-bezel camera without cloud calls, microphone capture, or walk-by false triggers.

## Architecture

- **Camera sharing (`camhub`):** Reads `384 × 216` RGB (`rgb24`) frames at `6 fps` from `camhub` only while the mirror backlight is awake (`mirror_gesture_voice.py`). Immediately pauses when the display sleeps so idle camera/CPU load returns to zero.
- **Two-stage on-device MediaPipe LiteRT inference (2 CPU threads):**
  1. `palm_detector.py` — Dual-scale BlazePalm SSD (`hand_detector.tflite`, `192 × 108` normal + `128 × 72` close-range fallback) with adaptive bright/dim-room gamma lookup tables so hands remain detectable behind two-way mirror glass across indoor and sunlit rooms.
  2. `hand_pose.py` — Keypoint-aligned rotated 21-point hand landmark estimator (`hand_landmarks_detector.tflite`) plus `OpenPalmController`, requiring a raised open palm (`>= 3` fingers extended, `0` curled, above the bottom-edge guard) and a `1.8 s` cooldown after each advance.
- **Mirror integration:** Posts only `calendarView` updates to the local loopback server (`http://127.0.0.1:8792/api/display`) using the local CSRF token. No camera frames are saved to disk or transmitted off-device.

## Runtime dependencies (installed separately on the mirror)

Model binaries and Python wheels are not shipped in this source repository. On Debian ARM64:

1. Install `numpy` and `ai-edge-litert` into `/usr/local/lib/family-mirror/hand-v1/site` (loaded by `mirror_gesture_voice.py` via `MIRROR_HAND_SITE`, using system `/usr/bin/python3`):

```sh
sudo mkdir -p /usr/local/lib/family-mirror/hand-v1/site
sudo python3 -m pip install --target /usr/local/lib/family-mirror/hand-v1/site numpy ai-edge-litert
```
2. Place the official MediaPipe `hand_detector.tflite` and `hand_landmarks_detector.tflite` models under `/usr/local/lib/family-mirror/hand-v1/`.
3. Install the scripts to `/usr/local/lib/family-mirror/gesture-voice-v1/` (mode `0755`) and install `family-mirror-gesture.service` to `/etc/systemd/system/`.
4. Enable and start the unit:

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now family-mirror-gesture.service
```

## Offline unit tests

No camera, TFLite runtime, or mirror hardware is required to run the controller and geometry tests:

```sh
python3 hardware-tools/linux/gesture-voice-v1/test_gesture_voice.py
```
