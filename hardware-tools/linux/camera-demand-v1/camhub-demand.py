#!/usr/bin/env python3
"""Demand supervisor for the existing camera relay; no frame access or changes."""
import json
import os
from pathlib import Path
import signal
import stat
import subprocess
import threading
import time

SETTINGS = Path('/home/mirror/.local/share/FamilyMirror/settings.json')
STATUS = Path('/run/family-mirror-camera/status.json')
COMMAND = ['/usr/local/sbin/camhub.sh']
OFF_GRACE = 5.0
MIN_RUN = 10.0
CONSUMER_SCAN_INTERVAL = 10.0


class Settings:
    """Retain last valid complete selection, defaulting to the existing on mode."""
    def __init__(self, path=SETTINGS):
        self.path = Path(path)
        self.signature = None
        self.wake, self.brightness = True, 1
        self.valid = False
        self.fresh = False

    def read(self):
        try:
            descriptor = os.open(self.path, os.O_RDONLY | getattr(os, 'O_CLOEXEC', 0) | getattr(os, 'O_NOFOLLOW', 0))
            with os.fdopen(descriptor, 'rb') as source:
                before = os.fstat(source.fileno())
                signature = (before.st_ino, before.st_mtime_ns, before.st_size)
                if not stat.S_ISREG(before.st_mode) or before.st_size > 1_048_576:
                    raise ValueError('Invalid settings file')
                if signature == self.signature:
                    self.fresh = True
                    return self.wake and self.brightness > 0
                raw = source.read(1_048_577)
                after = os.fstat(source.fileno())
                if signature != (after.st_ino, after.st_mtime_ns, after.st_size) or len(raw) > 1_048_576:
                    raise ValueError('Settings changed while reading')
            document = json.loads(raw)
            display = document['config']['display']
            wake, brightness = display['wakeEnabled'], display['brightness']
            if type(wake) is not bool or type(brightness) is not int or not 0 <= brightness <= 100:
                raise ValueError('Invalid saved display selection')
            self.wake, self.brightness = wake, brightness
            self.signature, self.valid, self.fresh = signature, True, True
        except (OSError, ValueError, TypeError, KeyError):
            self.fresh = False
            # Do not cache a failed read: atomic replacement/startup can recover.
        return self.wake and self.brightness > 0


class Consumers:
    """Conservative /proc scan of the shared camera, including while relay is off."""
    def __init__(self, proc='/proc', device='/dev/video10', getpgid=None):
        self.proc, self.device = Path(proc), Path(device)
        self.getpgid = getpgid if getpgid is not None else os.getpgid

    def scan(self, excluded_group=None):
        try:
            target = self.device.stat()
            if not stat.S_ISCHR(target.st_mode):
                return False, False
            processes = list(self.proc.iterdir())
        except OSError:
            return False, False
        busy, complete = False, True
        for process in processes:
            if not process.name.isdecimal():
                continue
            try:
                if excluded_group is not None and self.getpgid(int(process.name)) == excluded_group:
                    continue
                descriptors = list((process / 'fd').iterdir())
            except (FileNotFoundError, ProcessLookupError):
                continue  # Process exited during observation.
            except OSError:
                complete = False
                continue
            for descriptor in descriptors:
                try:
                    opened = descriptor.stat()
                    if stat.S_ISCHR(opened.st_mode) and opened.st_rdev == target.st_rdev:
                        busy = True
                except FileNotFoundError:
                    continue  # Descriptor closed between listing and stat.
                except OSError:
                    complete = False
        return busy, complete


class Relay:
    """One owned process group, including camera initialization subprocesses."""
    def __init__(self, popen=None, killpg=None):
        self.popen = popen if popen is not None else subprocess.Popen
        self.killpg = killpg if killpg is not None else os.killpg
        self.process = None

    @property
    def pid(self):
        return self.process.pid if self.process is not None else None

    def start(self):
        if self.process is not None:
            raise RuntimeError('Relay already owned')
        self.process = self.popen(COMMAND, stdin=subprocess.DEVNULL, start_new_session=True)

    def poll(self):
        return self.process.poll() if self.process is not None else None

    def stop(self):
        process = self.process
        if process is None:
            return
        try:
            try:
                self.killpg(process.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            try:
                process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                self.killpg(process.pid, getattr(signal, 'SIGKILL', 9))
                process.wait(timeout=3)
            # The shell may have exited before an initialization child. Clean
            # the owned group even after the direct child has been reaped.
            try:
                self.killpg(process.pid, getattr(signal, 'SIGKILL', 9))
            except ProcessLookupError:
                pass
        finally:
            self.process = None


class Controller:
    def __init__(self, relay, force=False):
        self.relay, self.force = relay, force
        self.started = None
        self.off_since = None
        self.retry_at = 0.0
        self.failures = 0
        self.reason = 'startup'

    def failed(self, now):
        self.failures = min(5, self.failures + 1)
        self.retry_at = now + min(30, 3 * (2 ** (self.failures - 1)))

    def stop_due(self, now, requested, busy=False, complete=True):
        return (not (requested or self.force or busy or not complete) and
                self.relay.pid is not None and self.off_since is not None and
                self.started is not None and now - self.off_since >= OFF_GRACE and
                now - self.started >= MIN_RUN)

    def step(self, now, requested, busy=False, complete=True, scan_fresh=True):
        if self.relay.pid is not None and self.relay.poll() is not None:
            self.relay.stop()
            self.started = None
            self.failed(now)
        effective = requested or self.force or busy or not complete
        self.reason = 'manual_override' if self.force else 'camera_wake' if requested else 'other_consumer' if busy else 'consumer_scan_unknown' if not complete else 'disabled'
        if effective:
            self.off_since = None
            if self.relay.pid is None and now >= self.retry_at:
                try:
                    self.relay.start()
                    self.started = now
                except OSError:
                    self.failed(now)
            elif self.started is not None and now - self.started >= 60:
                self.failures = 0
        else:
            if self.off_since is None:
                self.off_since = now
            if scan_fresh and self.stop_due(now, requested, busy, complete):
                # A cached no-consumer result can never authorize a stop.
                self.relay.stop()
                self.started = None
            if self.relay.pid is None:
                self.retry_at, self.failures = 0.0, 0
        return {'requested':requested, 'reason':self.reason, 'relay_running':self.relay.pid is not None,
                'relay_pid':self.relay.pid, 'retry_at_monotonic':self.retry_at if effective and self.relay.pid is None else None}

    def close(self):
        self.relay.stop()


class ConsumerPoll:
    """Cache expensive FD inventories, never the final permission to stop."""
    def __init__(self, consumers):
        self.consumers = consumers
        self.group = object()
        self.next_scan = 0.0
        self.value = (False, False)

    def read(self, now, group, force=False):
        fresh = force or group != self.group or now >= self.next_scan
        if fresh:
            self.value = self.consumers.scan(group)
            self.group, self.next_scan = group, now + CONSUMER_SCAN_INTERVAL
        return (*self.value, fresh)


class DemandLoop:
    def __init__(self, controller, consumers):
        self.controller = controller
        self.poll = ConsumerPoll(consumers)
        self.previous_requested = None

    def step(self, now, requested):
        controller = self.controller
        if requested or controller.force:
            busy, complete, fresh = False, True, False
        else:
            busy, complete, fresh = self.poll.read(now, controller.relay.pid,
                                                  force=self.previous_requested is not False)
            if not fresh and controller.stop_due(now, requested, busy, complete):
                busy, complete, fresh = self.poll.read(now, controller.relay.pid, force=True)
        self.previous_requested = requested
        value = controller.step(now, requested, busy, complete, scan_fresh=fresh)
        return value, busy, complete


def write_status(value, path=STATUS):
    path = Path(path)
    directory = path.parent.stat()
    if not stat.S_ISDIR(directory.st_mode) or directory.st_uid != os.geteuid() or directory.st_mode & 0o077:
        raise RuntimeError('Status directory must be private and owned by service user')
    temporary = path.with_name('.status-' + str(os.getpid()) + '.tmp')
    descriptor = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(descriptor, 'w', encoding='utf-8') as output:
            json.dump({**value, 'updated_at':time.time()}, output, separators=(',', ':'))
            output.write('\n')
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def main():
    if os.name != 'posix' or os.geteuid() != 0:
        raise RuntimeError('Camera relay supervisor requires the existing root Linux service')
    override = os.environ.get('CAMHUB_ALWAYS_ON', '0')
    if override not in ('0', '1'):
        raise RuntimeError('CAMHUB_ALWAYS_ON must be 0 or 1')
    stopping = threading.Event()
    for signum in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(signum, lambda number, frame: stopping.set())
    settings, relay, consumers = Settings(), Relay(), Consumers()
    controller = Controller(relay, force=override == '1')
    loop = DemandLoop(controller, consumers)
    last = None
    try:
        while not stopping.is_set():
            requested = settings.read()
            value, busy, complete = loop.step(time.monotonic(), requested)
            value.update({'settings_valid':settings.valid, 'settings_fresh':settings.fresh,
                          'saved_wake_enabled':settings.wake, 'saved_brightness':settings.brightness,
                          'consumer_scan_complete':complete, 'other_consumer':busy})
            if value != last:
                write_status(value)
                print(json.dumps({'event':'camera_demand', **value}, separators=(',', ':')), flush=True)
                last = value
            stopping.wait(1.0)
    finally:
        controller.close()
        write_status({'reason':'service_stopped', 'relay_running':False, 'relay_pid':None})


if __name__ == '__main__':
    main()
