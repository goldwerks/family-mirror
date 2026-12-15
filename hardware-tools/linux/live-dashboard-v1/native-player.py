#!/usr/bin/env python3
"""Native Ocean lifecycle prototype. Same decoder/strict NV12 Wayland route."""
import ctypes as C
import json, os, signal, threading, time
from gst_api import Gst
from live_common import run_directory, duration, atomic_write, read_control, owner_token, NATIVE_BACKGROUNDS

def pipeline_for(style):
    # Fixed local allowlist: settings can select a style, never an arbitrary URI.
    return ('filesrc location=' + NATIVE_BACKGROUNDS[style] + ' '
            '! qtdemux ! h264parse ! v4l2slh264dec '
            '! video/x-raw(memory:DMABuf),format=DMA_DRM,drm-format=NV12 '
            '! waylandsink name=direct_sink fullscreen=true sync=true')
NULL, PAUSED, PLAYING, TIME, FLUSH_KEY_UNIT = 1, 3, 4, 3, 5


class Player:
    def __init__(self, gst, pipeline, publish):
        self.gst, self.pipeline, self.publish = gst, pipeline, publish
        self.rate, self.active, self.loops = 1.0, False, 0
        self.last_eos = None

    def seek(self, position):
        # Positive rate; SET=1, NONE=0, stop=-1. Preserve rate across EOS.
        if not self.gst.seek_full(self.pipeline, self.rate, TIME, FLUSH_KEY_UNIT, 1, position, 0, -1):
            raise RuntimeError('Native rate/loop seek rejected')

    def apply(self, control):
        if control['rate'] != self.rate:
            position = C.c_int64()
            if not self.gst.position(self.pipeline, TIME, C.byref(position)):
                raise RuntimeError('Cannot query position for rate change')
            self.rate = control['rate']
            self.seek(max(0, position.value))
        wanted = control['active']
        if wanted != self.active:
            if self.gst.state(self.pipeline, PLAYING if wanted else PAUSED) == 0:
                raise RuntimeError('Native playback state change rejected')
            self.active = wanted
        self.publish({'event':'control_applied','active':self.active,'rate':self.rate,'loops':self.loops})

    def eos(self, now):
        if self.last_eos is not None and now-self.last_eos < 1:
            raise RuntimeError('Repeated immediate EOS rejected')
        self.seek(0)
        self.last_eos = now
        self.loops += 1
        self.publish({'event':'loop','active':self.active,'rate':self.rate,'loops':self.loops})


def main():
    run, limit = run_directory(), duration()
    owner = owner_token(run)
    capabilities = json.loads((run/'capabilities.json').read_text())
    if not (capabilities.get('drm_device_is_null') is True and capabilities.get('nv12_dmabuf') is True and capabilities.get('nv12_shm') is False):
        raise RuntimeError('Direct NV12 capability preflight missing or invalid')
    if os.environ.get('WAYLAND_DISPLAY') == 'mirror-live-ui-v1':
        raise RuntimeError('Player must use main video compositor socket')
    stop = [False]
    for signum in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(signum, lambda number, frame: stop.__setitem__(0, True))
    watchdog = None
    if limit:
        watchdog = threading.Timer(limit+10, lambda: os._exit(124))
        watchdog.daemon = True
        watchdog.start()
    started, changed, sequence, host_pid = time.monotonic(), None, 0, None
    gst = pipeline = bus = None
    records = 0
    atomic_write(run/'video-active', '0\n')
    descriptor = os.open(run/'player.jsonl', os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, 'w', encoding='utf-8') as log:
        def publish(value):
            nonlocal records
            value = {**value,'owner':owner,'elapsed_s':time.monotonic()-started}
            atomic_write(run/'player-state.json', value)
            atomic_write(run/'video-active', '1\n' if value.get('active') else '0\n')
            # Detailed log is bounded, current status remains atomically updated.
            if records < 1024:
                log.write(json.dumps(value,separators=(',',':'))+'\n'); log.flush()
                records += 1
        try:
            control_path = run/'ui-control.json'
            until = started+25
            while not control_path.exists():
                if stop[0] or time.monotonic() > until: raise RuntimeError('Native UI control missing after25seconds')
                time.sleep(.1)
            desired = read_control(control_path)
            if desired['owner'] != owner: raise RuntimeError('UI owner differs from run')
            host_pid = desired['host_pid']
            gst = Gst()
            gst.position = gst.bind('gst_element_query_position',[C.c_void_p,C.c_int,C.POINTER(C.c_int64)],C.c_int)
            gst.seek_full = gst.bind('gst_element_seek',[C.c_void_p,C.c_double,C.c_int,C.c_int,C.c_int,C.c_int64,C.c_int,C.c_int64],C.c_int)
            gst.get_state = gst.bind('gst_element_get_state',[C.c_void_p,C.POINTER(C.c_int),C.POINTER(C.c_int),C.c_uint64],C.c_int)
            error = C.c_void_p()
            selected_style = os.environ.get('MIRROR_LIVE_PLAYER_STYLE') or os.environ.get('MIRROR_LIVE_BACKGROUND_STYLE', 'ocean')
            pipeline = gst.parse(pipeline_for(selected_style).encode(),C.byref(error))
            if error.value:
                gst.error_free(error)
                raise RuntimeError('Native pipeline parse failed')
            if not pipeline: raise RuntimeError('No native pipeline')
            bus = gst.get_bus(pipeline)
            if not bus: raise RuntimeError('Native pipeline has no bus')
            if gst.state(pipeline,PAUSED) == 0: raise RuntimeError('Native preroll state rejected')
            current, pending = C.c_int(), C.c_int()
            if gst.get_state(pipeline,C.byref(current),C.byref(pending),15_000_000_000) == 0 or current.value != PAUSED:
                raise RuntimeError('Native preroll did not finish within15seconds')
            player = Player(gst,pipeline,publish)
            next_health, last_progress, last_position = time.monotonic()+5, time.monotonic(), None
            while not stop[0] and (not limit or time.monotonic()-started < limit):
                info = control_path.stat()
                stamp = (info.st_mtime_ns,info.st_ino)
                if stamp != changed:
                    control = read_control(control_path)
                    if control['owner'] != owner or control['host_pid'] != host_pid or control['sequence'] <= sequence:
                        raise RuntimeError('UI state owner/sequence changed unexpectedly')
                    sequence = control['sequence']
                    player.apply(control)
                    changed = stamp
                    last_progress, last_position = time.monotonic(), None
                message = gst.pop(bus,250_000_000,3)
                if message:
                    try:
                        if gst.classify(message) == 'error':
                            raise RuntimeError(gst.describe_error(message))
                        player.eos(time.monotonic())
                        last_progress, last_position = time.monotonic(), None
                    finally:
                        gst.message_unref(message)
                now = time.monotonic()
                if now >= next_health:
                    os.kill(host_pid,0)
                    if player.active:
                        position = C.c_int64()
                        if not gst.position(pipeline,TIME,C.byref(position)):
                            raise RuntimeError('Active video position unavailable')
                        if last_position is None or abs(position.value-last_position) >= 40_000_000:
                            last_progress = now
                        elif now-last_progress >= 15:
                            raise RuntimeError('Active native video stalled for15seconds')
                        last_position = position.value
                    next_health = now+5
            publish({'event':'stopped','active':False,'rate':player.rate,'loops':player.loops})
            return 0
        except Exception as error:
            publish({'event':'error','active':False,'error':str(error)[:2048]})
            return 1
        finally:
            atomic_write(run/'video-active','0\n')
            if gst is not None and pipeline: gst.state(pipeline,NULL)
            if gst is not None and bus: gst.object_unref(bus)
            if gst is not None and pipeline: gst.object_unref(pipeline)
            if watchdog: watchdog.cancel()


if __name__ == '__main__':
    raise SystemExit(main())
