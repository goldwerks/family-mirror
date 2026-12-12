#!/usr/bin/env python3
"""Read-only checks of an installed reference BOE Mirror 1.1.

Never reads account stores or camera frames, changes services, or sets brightness.
An automatic pass is not a physical picture, wake, cold-boot or restore test.
"""
import argparse
from datetime import datetime, timezone
import http.client
import json
import math
import os
from pathlib import Path
import platform
import re
import subprocess
import time

MODEL = 'lululemon Mirror V1.1'
VIDEO_STYLES = frozenset(('ocean', 'cyberpunk-retro', 'digital-rise', 'deep-sea', 'aquarium'))
PACKAGES = {
    'libwebkit2gtk-4.1-0': '2.54.3-1~deb13u1',
    'libwlroots-0.18': '0.18.2-3',
    'gstreamer1.0-plugins-bad': '1.26.2-3+deb13u3',
}
BASE = Path('/run/family-mirror-kiosk/live')
PROGRESS_KEYS = ('elapsed_s', 'kms_verified', 'post_5s_advancing_buffers_per_s',
                 'skipped_buffer_generations', 'mode', 'accepted_commits',
                 'advancing_buffer_presented', 'ui_generation')


def command(*args):
    try:
        result = subprocess.run(args, capture_output=True, text=True, timeout=8,
                                env={**os.environ, 'LC_ALL': 'C'})
        return result.stdout.strip()[:512] if result.returncode == 0 else None
    except (OSError, subprocess.SubprocessError, UnicodeError):
        return None


def read_text(path, limit=16384):
    with Path(path).open('r', encoding='utf-8') as stream:
        value = stream.read(limit + 1)
    if len(value) > limit:
        raise ValueError('Oversized status')
    return value


def read_json(path):
    value = json.loads(read_text(path))
    if not isinstance(value, dict):
        raise ValueError('Status is not an object')
    return value


def progress_from_tail(text):
    records = []
    for line in text.splitlines():
        start = line.find('{')
        if start < 0:
            continue
        try:
            row = json.loads(line[start:])
            if row.get('event') == 'progress' and all(k in row for k in PROGRESS_KEYS):
                records.append({k: row[k] for k in PROGRESS_KEYS})
        except (ValueError, AttributeError):
            continue
    if not records:
        return None
    last = records[-1]
    # The lifetime rate retains its last value while paused. Use wall-time
    # deltas between production's consecutive 60-second reports as well.
    if len(records) >= 2:
        previous = records[-2]
        values = (last['elapsed_s'], previous['elapsed_s'],
                  last['advancing_buffer_presented'], previous['advancing_buffer_presented'])
        if all(type(v) in (int, float) and math.isfinite(v) for v in values):
            elapsed = values[0] - values[1]
            advanced = values[2] - values[3]
            if 30 <= elapsed <= 90 and advanced >= 0:
                last['recent_advancing_buffers_per_s'] = advanced / elapsed
    return last


def active_video_control(control, owner, style):
    """Only retain a boolean; never copy account or other local state to reports."""
    return (type(control.get('version')) is int and control['version'] == 1
            and style in VIDEO_STYLES and control.get('owner') == owner
            and control.get('style') == style
            and all(control.get(k) is True for k in ('motionEnabled', 'awake', 'visible', 'active'))
            and all(control.get(k) is False for k in ('reduced', 'dialogOpen'))
            and control.get('motionLevel') == 'lively'
            and type(control.get('rate')) in (int, float) and control['rate'] == 1
            and type(control.get('sequence')) is int and control['sequence'] > 0)


def collect():
    state = {'architecture': platform.machine(), 'kernel': platform.release(),
             'packages': {}, 'services': {}, 'app_healthy': False}
    try:
        state['model'] = read_text('/sys/firmware/devicetree/base/model').strip('\0\n')
    except (OSError, ValueError):
        state['model'] = None
    for name in PACKAGES:
        state['packages'][name] = command('dpkg-query', '-W', '-f=${Version}', name)
    services = ('family-mirror', 'family-mirror-kiosk', 'camhub',
                'family-mirror-presence', 'family-mirror-usb')
    for name in services:
        state['services'][name] = command('systemctl', 'is-active', name + '.service') == 'active'
    state['clock_synchronized'] = command('timedatectl', 'show', '-p', 'NTPSynchronized', '--value') == 'yes'
    for key, path in {'camera_sensor': '/dev/video0', 'camera_relay': '/dev/video10',
                      'drm': '/dev/dri', 'backlight': '/sys/class/backlight/backlight'}.items():
        state[key] = Path(path).exists()
    try:
        state['brightness'] = int(read_text('/sys/class/backlight/backlight/brightness'))
    except (OSError, ValueError):
        state['brightness'] = None
    try:
        connection = http.client.HTTPConnection('127.0.0.1', 8792, timeout=3)
        try:
            connection.request('GET', '/health')
            response = connection.getresponse()
            value = json.loads(response.read(2048))
            state['app_healthy'] = response.status == 200 and value.get('ok') is True and value.get('app') == 'FamilyMirror'
        finally:
            connection.close()
    except (OSError, ValueError, AttributeError, http.client.HTTPException):
        pass
    try:
        kiosk = read_json(BASE / 'status.json')
        state['kiosk_mode'] = kiosk.get('mode')
        state['native_failed'] = kiosk.get('native_failed')
        # Do not follow arbitrary paths from a local status record.
        run = Path(str(kiosk.get('run', '')))
        if run.parent != BASE or not re.fullmatch(r'run-[a-f0-9]{32}', run.name):
            raise ValueError('Non-production run path')
        if run.is_symlink() or run.resolve() != run:
            raise ValueError('Run path redirected')
        pid = kiosk.get('pid')
        state['native_process_alive'] = (type(pid) is int and pid > 1
            and Path(os.readlink(Path('/proc') / str(pid) / 'exe')).name == 'cage-live-dashboard-v1')
        control_path = run / 'ui-control.json'
        active_path = run / 'video-active'
        if control_path.is_symlink() or active_path.is_symlink():
            raise ValueError('Control path redirected')
        state['video_control_active'] = (active_video_control(read_json(control_path), run.name[4:],
                                             kiosk.get('background_style'))
                                         and read_text(active_path, 16).strip() == '1')
        log = run / 'compositor.log'
        if log.is_symlink():
            raise ValueError('Log path redirected')
        with log.open('rb') as stream:
            stream.seek(max(0, log.stat().st_size - 262144))
            tail = stream.read(262144).decode('utf-8', errors='replace')
        state['progress'] = progress_from_tail(tail)
        elapsed = (state['progress'] or {}).get('elapsed_s')
        started = kiosk.get('started_at')
        if type(elapsed) in (int, float) and type(started) in (int, float):
            state['progress_age_s'] = max(time.time() - log.stat().st_mtime,
                                          time.time() - started - elapsed)
    except (OSError, ValueError, TypeError):
        pass
    return state


def assess(state, video=False, camera=False, usb=False):
    checks = []

    def add(name, passed, detail, required=True):
        checks.append({'check': name, 'result': 'pass' if passed else ('fail' if required else 'note'),
                       'detail': detail})

    add('board', state.get('model') == MODEL, 'Expected device-tree model: ' + MODEL)
    add('architecture', state.get('architecture') == 'aarch64', 'Expected ARM64 architecture')
    add('kernel', re.fullmatch(r'6\.18\.60(?:[-+].*)?', str(state.get('kernel', ''))) is not None,
        'Reference kernel family: 6.18.60')
    add('display_devices', state.get('drm') and state.get('backlight'), 'DRM and reference backlight devices exist')
    add('clock', state.get('clock_synchronized'), 'Network time synchronization is active')
    add('application', state.get('app_healthy'), 'Local /health identifies a healthy FamilyMirror server')
    for name in ('family-mirror', 'family-mirror-kiosk'):
        add(name, state.get('services', {}).get(name), 'Service is active')
    brightness = state.get('brightness')
    add('visible_backlight', isinstance(brightness, int) and brightness > 0,
        'Wake the screen for the picture test; zero may be intentional sleep/manual off', required=video)
    for name, expected in PACKAGES.items():
        add(name, state.get('packages', {}).get(name) == expected, 'Reference package version: ' + expected, required=video)
    if video:
        add('native_renderer', state.get('kiosk_mode') == 'native-ocean' and state.get('native_failed') is False,
            'A video theme uses native rendering without the failure latch')
        add('native_process', state.get('native_process_alive') is True, 'The current native compositor process exists')
        add('active_video', state.get('video_control_active') is True,
            'Current run has active video, Lively motion, awake display and no dialog')
        progress = state.get('progress') or {}

        def finite(key):
            value = progress.get(key)
            return type(value) in (int, float) and math.isfinite(value)

        age = state.get('progress_age_s')
        add('recent_progress', type(age) in (int, float) and 0 <= age <= 90,
            'A production progress log was updated within 90 seconds')
        add('warmup', finite('elapsed_s') and progress['elapsed_s'] >= 120,
            'Measure after two production progress reports (about two minutes)')
        add('kms', progress.get('kms_verified') is True, 'Runtime verified its KMS assignment')
        add('transparent_ui', progress.get('mode') == 'overlay'
            and type(progress.get('ui_generation')) is int and progress['ui_generation'] > 0
            and type(progress.get('accepted_commits')) is int and progress['accepted_commits'] > 0,
            'Live UI has a committed generation and an accepted overlay')
        add('video_rate', finite('post_5s_advancing_buffers_per_s') and 23 <= progress['post_5s_advancing_buffers_per_s'] <= 25,
            'Target 24 advancing video buffers/s with motion enabled, Lively, awake and no dialog')
        add('recent_video_rate', finite('recent_advancing_buffers_per_s')
            and 23 <= progress['recent_advancing_buffers_per_s'] <= 25,
            'The most recent complete report interval also averaged 24 advancing buffers/s')
        add('video_generations', type(progress.get('skipped_buffer_generations')) is int and progress['skipped_buffer_generations'] == 0,
            'No skipped decoded-buffer generations in this run')
    if camera:
        add('camera_devices', state.get('camera_sensor') and state.get('camera_relay'), 'Sensor and shared-feed devices exist')
        for name in ('camhub', 'family-mirror-presence'):
            add(name, state.get('services', {}).get(name), 'Camera service is active; test actual sleep/wake separately')
    if usb:
        add('usb_service', state.get('services', {}).get('family-mirror-usb'), 'USB service is active; test SSH and cable reconnection separately')
    return {'schema': 'family-mirror-runtime-validation-v1',
            'checked_at': datetime.now(timezone.utc).isoformat(),
            'profile': 'BOE Mirror V1.1 / DV430FHM-NN6',
            'automatic_checks_passed': all(c['result'] != 'fail' for c in checks),
            'checks': checks,
            'manual_checks_required': ['Physical picture, orientation and complete UI',
                'Phone edits appear and persist', 'Reboot and cold start without desktop',
                *(['Full video loop and edge alignment'] if video else []),
                *(['Sleep followed by motion wake'] if camera else []),
                *(['USB SSH, reconnect and independent Wi-Fi operation'] if usb else [])],
            'scope': 'Read-only software checks, not full hardware certification. No credentials, account data, camera frames or unique device identifiers collected.'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--video', action='store_true')
    parser.add_argument('--camera', action='store_true')
    parser.add_argument('--usb', action='store_true')
    parser.add_argument('--output', type=Path, help='New JSON report file; never overwrites an existing report')
    args = parser.parse_args()
    if platform.system() != 'Linux':
        parser.error('Run this check on the installed mirror, not the Windows host')
    result = assess(collect(), args.video, args.camera, args.usb)
    text = json.dumps(result, indent=2) + '\n'
    if args.output:
        with args.output.open('x', encoding='utf-8') as output:
            output.write(text)
    print(text, end='')
    return 0 if result['automatic_checks_passed'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
