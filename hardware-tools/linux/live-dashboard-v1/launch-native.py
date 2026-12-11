#!/usr/bin/env python3
"""Run the live UI and native player inside the private Cage session."""
import json
import hashlib
import os
from pathlib import Path
import signal
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent


def atomic_json(path, value):
    temporary = path.with_name(path.name + '.tmp')
    temporary.write_text(json.dumps(value, separators=(',', ':')) + '\n')
    os.chmod(temporary, 0o600)
    os.replace(temporary, path)


def main():
    run = Path(os.environ['MIRROR_LIVE_RUN_DIR']).resolve(strict=True)
    assert run.is_dir() and run.stat().st_uid == os.getuid() == 1000
    assert run.stat().st_mode & 0o077 == 0
    maximum = int(os.environ.get('MIRROR_LIVE_MAX_SECONDS', '180'))
    assert 30 <= maximum <= 600 or (maximum == 0 and os.environ.get('MIRROR_LIVE_PRODUCTION') == '1')
    children = []
    logs = []
    stopping = False

    def stop(signum, frame):
        nonlocal stopping
        stopping = True

    for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(sig, stop)
    started = time.monotonic()
    result = {'kind': 'live-dashboard-launcher', 'completed': False}
    try:
        geometry = subprocess.run(
            ['wlr-randr', '--output', 'LVDS-1', '--transform', '90', '--scale', '1', '--pos', '0,0'],
            capture_output=True, text=True, timeout=10)
        atomic_json(run / 'geometry.json', {'returncode': geometry.returncode,
            'stderr': geometry.stderr,
            'after': subprocess.check_output(['wlr-randr'], text=True, timeout=10)})
        if geometry.returncode:
            raise RuntimeError('Native portrait setup failed')
        capability = subprocess.run([sys.executable, str(HERE / 'capability-probe.py'),
            str(run / 'capabilities.json'), '--require-nv12'], capture_output=True, text=True, timeout=15)
        (run / 'capability-stderr.txt').write_text(capability.stderr)
        if capability.returncode:
            raise RuntimeError('Direct NV12 import is unavailable')
        ui_env = os.environ.copy()
        ui_env['WAYLAND_DISPLAY'] = 'mirror-live-ui-v1'
        ui_env['GDK_GL'] = 'disable'
        ui_env['MIRROR_GTK_OPAQUE_RUNTIME_MODE'] = 'disabled'
        # The software damage fix is private to this UI process and its WebKit
        # children. The native video player and normal fallback keep stock WebKit.
        private_webkit = HERE / 'private-webkit'
        receipt = json.loads((private_webkit / 'patch-receipt.json').read_text())
        system_webkit = Path('/usr/lib/aarch64-linux-gnu/libwebkit2gtk-4.1.so.0.24.6')
        fixed_webkit = private_webkit / 'libwebkit2gtk-4.1.so.0'
        for library, expected in ((system_webkit, receipt['original_sha256']),
                                  (fixed_webkit, receipt['patched_sha256'])):
            if hashlib.sha256(library.read_bytes()).hexdigest() != expected:
                raise RuntimeError('WebKit software damage fix no longer matches this system')
        ui_env['LD_LIBRARY_PATH'] = str(private_webkit) + (':' + ui_env['LD_LIBRARY_PATH'] if ui_env.get('LD_LIBRARY_PATH') else '')
        video_env = os.environ.copy()
        video_env['GST_DEBUG'] = '1'
        video_env.pop('GST_DEBUG_FILE', None)
        video_env.pop('GST_DEBUG_DUMP_DOT_DIR', None)
        for label, script, env in (
            ('ui', 'kiosk-live.py', ui_env),
            ('video', 'native-player.py', video_env),
        ):
            output = (run / (label + '.log')).open('w')
            logs.append(output)
            process = subprocess.Popen([sys.executable, '-B', str(HERE / script)],
                env=env, stdout=output, stderr=subprocess.STDOUT)
            children.append((label, process))
        atomic_json(run / 'children.json', {label: process.pid for label, process in children})
        while not stopping:
            for label, process in children:
                if process.poll() is not None:
                    raise RuntimeError(label + ' exited with status ' + str(process.returncode))
                if (run / (label + '.log')).stat().st_size > 4 * 1024 * 1024:
                    raise RuntimeError(label + ' diagnostic log exceeded its bounded limit')
            if maximum and time.monotonic() - started >= maximum:
                result['bounded_deadline'] = True
                break
            time.sleep(0.2)
        result['completed'] = True
        return 0
    except Exception as error:
        result['error'] = str(error)
        return 1
    finally:
        for _, process in children:
            if process.poll() is None:
                process.terminate()
        for _, process in children:
            try:
                process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=3)
        for output in logs:
            output.close()
        result['elapsed_s'] = time.monotonic() - started
        atomic_json(run / 'launcher-result.json', result)


if __name__ == '__main__':
    raise SystemExit(main())
