#!/usr/bin/env python3
"""Select native Ocean or the established WebKit kiosk; fail back once."""
import json
import os
from pathlib import Path
import re
import signal
import shutil
import subprocess
import time
import uuid
from live_common import NATIVE_BACKGROUNDS

HERE = Path(__file__).resolve().parent
RUNTIME = Path('/run/family-mirror-kiosk')
SETTINGS = Path('/home/mirror/.local/share/FamilyMirror/settings.json')
MESA = '/usr/local/lib/family-mirror/with-mesa-26.1.6.sh'
NORMAL = ['/usr/bin/cage', '-s', '--', MESA,
          '/usr/local/lib/family-mirror/with-gtk-runtime-v1.py',
          '/usr/bin/python3', '-B', '/usr/local/lib/family-mirror/kiosk.py']


def atomic_json(path, data):
    temporary = path.with_name(path.name + '.tmp')
    temporary.write_text(json.dumps(data, separators=(',', ':')) + '\n')
    os.chmod(temporary, 0o600)
    os.replace(temporary, path)


def prune_runs(base, current):
    """Keep the active run and three recent runs, only within our runtime."""
    root = base.resolve(strict=True)
    assert root == Path('/run/family-mirror-kiosk/live')
    old = []
    for entry in root.iterdir():
        if entry == current or entry.is_symlink() or not re.fullmatch(r'run-[a-f0-9]{32}', entry.name):
            continue
        target = entry.resolve(strict=True)
        if target.parent != root or not target.is_dir() or target.stat().st_uid != os.getuid():
            continue
        old.append(target)
    old.sort(key=lambda path: path.stat().st_mtime_ns, reverse=True)
    for target in old[3:]:
        assert target.resolve(strict=True).parent == root
        shutil.rmtree(target)


class Settings:
    def __init__(self):
        self.signature = None
        self.style = None

    def current_style(self):
        try:
            stat = SETTINGS.stat()
            signature = (stat.st_ino, stat.st_mtime_ns, stat.st_size)
            if signature != self.signature:
                data = json.loads(SETTINGS.read_text())
                style = data.get('config', {}).get('display', {}).get('style')
                if not isinstance(style, str):
                    raise ValueError('No display style')
                self.style, self.signature = style, signature
        except (OSError, ValueError, TypeError, AttributeError):
            # Retain the last valid state during an atomic settings replacement.
            pass
        return self.style


def main():
    assert os.getuid() == 1000
    assert os.environ.get('RUNTIME_DIRECTORY') == str(RUNTIME)
    assert Path('/sys/firmware/devicetree/base/model').read_bytes().rstrip(b'\0') == b'lululemon Mirror V1.1'
    base = RUNTIME / 'live'
    base.mkdir(mode=0o700, exist_ok=True)
    assert base.stat().st_uid == os.getuid() and base.stat().st_mode & 0o077 == 0
    settings = Settings()
    stopping = False
    process = None
    stream = None
    mode = None
    failed_ocean = False
    last_style = None
    rendered_style = None
    result = 0
    log_path = None

    def signal_stop(signum, frame):
        nonlocal stopping
        stopping = True

    for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(sig, signal_stop)

    def end_child():
        nonlocal process, stream
        if process is not None:
            # Each renderer gets its own process group, retaining the PAM/TTY
            # session. Clear the whole family before another owns Wayland/API.
            try:
                os.killpg(process.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                try:
                    os.killpg(process.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                process.wait(timeout=3)
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        process = None
        if stream is not None:
            stream.close()
            stream = None

    def begin(requested):
        nonlocal process, stream, mode, log_path, rendered_style
        mode = requested
        rendered_style = style if requested == 'native-ocean' else None
        env = os.environ.copy()
        # Native-only switches must never leak into the known working fallback.
        for key in list(env):
            if key.startswith(('MIRROR_LIVE_', 'MIRROR_OVERLAY_', 'MIRROR_DIRECT_')) or key == 'WLR_DRM_FORCE_LIBLIFTOFF':
                env.pop(key)
        if requested == 'native-ocean':
            run = base / ('run-' + uuid.uuid4().hex)
            run.mkdir(mode=0o700)
            prune_runs(base, run)
            env.update({'MIRROR_LIVE_DASHBOARD': '1', 'MIRROR_LIVE_PRODUCTION': '1',
                'MIRROR_LIVE_BACKGROUND_STYLE': rendered_style,
                'MIRROR_LIVE_MAX_SECONDS': '0', 'MIRROR_LIVE_RUN_DIR': str(run),
                'MIRROR_LIVE_MXSFB_OVERLAY_PREFIX_BYTES': '64',
                'MIRROR_OVERLAY_TEST': 'overlay', 'MIRROR_OVERLAY_ALPHA': 'straight',
                'MIRROR_DIRECT_DECODER_SINK': 'waylandsink', 'WLR_DRM_FORCE_LIBLIFTOFF': '1'})
            command = [MESA, str(HERE / 'build/cage-live-dashboard-v1'), '-s', '--',
                       '/usr/bin/python3', '-B', str(HERE / 'launch-native.py')]
            log_path = run / 'compositor.log'
            stream = log_path.open('a')
        else:
            run = None
            command = NORMAL
            stream = None
            log_path = None
        process = subprocess.Popen(command, env=env, stdout=stream,
            stderr=subprocess.STDOUT if stream else None, process_group=0)
        atomic_json(base / 'status.json', {'mode': mode, 'pid': process.pid,
            'background_style': rendered_style,
            'run': str(run) if run else None, 'native_failed': failed_ocean, 'started_at': time.time()})

    try:
        while not stopping:
            style = settings.current_style()
            if last_style in NATIVE_BACKGROUNDS and style is not None and style != last_style:
                failed_ocean = False
            last_style = style
            # Keep the historical transport mode name for diagnostic compatibility.
            desired = 'native-ocean' if style in NATIVE_BACKGROUNDS and not failed_ocean else 'normal-webkit'
            if process is not None and process.poll() is not None:
                code = process.returncode
                end_child()
                if mode == 'native-ocean':
                    # A concurrent switch away from Ocean is an intentional
                    # teardown, not a failure that should block the next visit.
                    failed_ocean = style == rendered_style
                    desired = 'normal-webkit'
                    print(json.dumps({'event': 'native_fallback', 'returncode': code}), flush=True)
                else:
                    result = code or 1
                    break  # systemd owns normal-kiosk restart/backoff.
            if process is None or desired != mode or (desired == 'native-ocean' and style != rendered_style):
                end_child()
                if stopping:
                    break
                begin(desired)
            if log_path and log_path.stat().st_size > 4 * 1024 * 1024:
                # Child inherits O_APPEND, so truncation cannot leave sparse
                # holes or move it back to an obsolete file after rotation.
                shutil.copyfile(log_path, log_path.with_suffix('.previous.log'))
                os.truncate(log_path, 0)
            time.sleep(0.5)
    finally:
        end_child()
        atomic_json(base / 'status.json', {'mode': 'stopped', 'native_failed': failed_ocean, 'stopped_at': time.time()})
    return result


if __name__ == '__main__':
    raise SystemExit(main())
