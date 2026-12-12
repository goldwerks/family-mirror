#!/usr/bin/env python3
"""Review-only supervisor fixtures. No real process, signal, service or mirror IO."""
import contextlib
import importlib.util
import io
import json
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace

SOURCE = Path(__file__).resolve().parents[1] / 'supervisor.py'
sys.path.insert(0, str(SOURCE.parent))
from live_common import NATIVE_BACKGROUNDS


class FakePath:
    def __init__(self, text): self.text = str(text)
    def __str__(self): return self.text
    def __truediv__(self, child): return FakePath(self.text + '/' + str(child))
    def mkdir(self, **kwargs): pass
    def stat(self): return SimpleNamespace(st_uid=1000, st_mode=0o40700, st_size=0)
    def read_bytes(self): return b'lululemon Mirror V1.1\0'
    def open(self, *args, **kwargs): return io.StringIO()


def run_case(styles, fail_native_at=None, fail_normal_at=None, stop_step=None, native_failures=None):
    spec = importlib.util.spec_from_file_location('review_supervisor', SOURCE)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    state = SimpleNamespace(step=0, handlers={}, starts=[], events=[], writes=[], failed=False, receipts=[], native_failure_index=0)
    failures = list(native_failures if native_failures is not None else ([] if fail_native_at is None else [fail_native_at]))
    real_settings = mod.Settings

    class Settings:
        def current_style(self): return styles[min(state.step, len(styles)-1)]

    class Process:
        def __init__(self, command, **kwargs):
            self.pid = 100 + len(state.starts)
            self.returncode = None
            self.native = any('cage-live-dashboard' in str(arg) for arg in command)
            state.starts.append((command, kwargs, self))
            state.events.append(('start', self.pid, self.native))
            self.started_step = state.step
        def poll(self):
            if self.returncode is not None:
                return self.returncode
            if self.native and state.native_failure_index < len(failures) and state.step >= failures[state.native_failure_index]:
                state.native_failure_index += 1
                self.returncode = 79
            elif not self.native and fail_normal_at is not None and state.step >= fail_normal_at and not state.failed:
                state.failed = True
                self.returncode = 9
            return self.returncode
        def wait(self, timeout):
            state.events.append(('wait', self.pid, timeout))
            if self.returncode is None: self.returncode = 0
            return self.returncode

    def sleep(seconds):
        state.step += 1
        if state.step > max(len(styles), stop_step or 0) + 1: raise AssertionError('fixture exceeded bounded steps')
        if state.step >= (stop_step if stop_step is not None else len(styles)):
            state.handlers[15](15, None)

    mod.Path = FakePath
    mod.RUNTIME = FakePath('/run/family-mirror-kiosk')
    mod.Settings = Settings
    mod.os = SimpleNamespace(
        getuid=lambda:1000,
        environ={'RUNTIME_DIRECTORY':str(mod.RUNTIME), 'MIRROR_LIVE_BAD':'1',
                 'MIRROR_OVERLAY_BAD':'1', 'MIRROR_DIRECT_BAD':'1',
                 'MIRROR_LIVE_MXSFB_OVERLAY_PREFIX_BYTES':'inherited-invalid',
                 'WLR_DRM_FORCE_LIBLIFTOFF':'1', 'SAFE_VALUE':'keep'},
        killpg=lambda pid, sig:state.events.append(('killpg', pid, sig)))
    mod.signal = SimpleNamespace(SIGTERM=15, SIGKILL=9, SIGINT=2, SIGHUP=1,
        signal=lambda sig, handler:state.handlers.__setitem__(sig, handler))
    mod.subprocess = SimpleNamespace(Popen=Process, STDOUT=-2, TimeoutExpired=TimeoutError)
    mod.time = SimpleNamespace(sleep=sleep, time=lambda:state.step*.5, monotonic=lambda:state.step*.5)
    mod.atomic_json = lambda path, data:state.writes.append(data)
    # Filesystem retention is reviewed separately; this fixture owns no files.
    if hasattr(mod, 'prune_runs'): mod.prune_runs = lambda *args: None
    mod.remember_failure = lambda *args: state.receipts.append(args)
    with contextlib.redirect_stdout(io.StringIO()):
        code = mod.main()
    state.code = code
    state.real_settings = real_settings
    state.module = mod
    return state


def modes(state): return [item[2].native for item in state.starts]


def main():
    count = 0
    s = run_case(['base', 'ocean', 'base', 'ocean'])
    assert modes(s) == [False, True, False, True]
    count += 1
    assert all(item[1]['process_group'] == 0 and 'start_new_session' not in item[1] for item in s.starts)
    count += 1
    for _, kw, proc in s.starts:
        assert kw['env']['SAFE_VALUE'] == 'keep'
        if not proc.native:
            assert not any(k.startswith(('MIRROR_LIVE_', 'MIRROR_OVERLAY_', 'MIRROR_DIRECT_')) for k in kw['env'])
            assert 'WLR_DRM_FORCE_LIBLIFTOFF' not in kw['env']
    count += 1
    # The explicit native prefix must replace an inherited invalid value;
    # switching back to the normal renderer must remove it entirely.
    assert [kw['env'].get('MIRROR_LIVE_MXSFB_OVERLAY_PREFIX_BYTES') for _,kw,_ in s.starts] == [None,'64',None,'64']
    count += 1
    for i, (_, _, process) in enumerate(s.starts):
        start = s.events.index(('start', process.pid, process.native))
        term = s.events.index(('killpg', process.pid, 15))
        kill = s.events.index(('killpg', process.pid, 9))
        assert start < term < kill
        if i+1 < len(s.starts):
            next_proc = s.starts[i+1][2]
            assert kill < s.events.index(('start', next_proc.pid, next_proc.native))
    count += 1
    assert s.code == 0 and s.writes[-1]['mode'] == 'stopped'
    count += 1
    s = run_case(['ocean']*5, fail_native_at=1)
    assert modes(s) == [True, False] and s.writes[-1]['native_failed'] is True
    count += 1
    # One failure does not permanently latch fallback: the normal renderer is
    # visible during a five-second cooldown, then the same native style returns.
    recovered = run_case(['ocean']*145, fail_native_at=1)
    assert modes(recovered) == [True, False, True]
    assert [item[2].started_step for item in recovered.starts] == [0, 1, 11]
    assert recovered.writes[-2]['native_failed'] is False
    assert recovered.writes[-2]['native_failures'] == 0
    assert recovered.writes[1]['native_retry_at'] == 5.5
    assert len(recovered.receipts) == 1 and recovered.receipts[0][-2:] == (1, 5)
    count += 1
    # Consecutive quick failures get one short second retry, then a five-minute
    # cooldown. A still-broken native path stays at that long cadence.
    repeated = run_case(['ocean']*1248, native_failures=[1, 12, 43, 644])
    assert modes(repeated) == [True, False, True, False, True, False, True, False, True]
    assert [item[2].started_step for item in repeated.starts] == [0, 1, 11, 12, 42, 43, 643, 644, 1244]
    assert [receipt[-1] for receipt in repeated.receipts] == [5, 15, 300, 300]
    count += 1
    # Sixty seconds alive restores the short retry allowance on a later fault.
    stable = run_case(['ocean']*146, native_failures=[1, 133])
    assert [receipt[-1] for receipt in stable.receipts] == [5, 5]
    assert [item[2].started_step for item in stable.starts] == [0, 1, 11, 133, 143]
    count += 1
    # Native recovery is interruptible, and normal fallback failures are still
    # systemd's responsibility rather than an unbounded in-process loop.
    stopped = run_case(['ocean']*30, fail_native_at=1, stop_step=5)
    assert modes(stopped) == [True, False]
    fallback_failed = run_case(['ocean']*30, fail_native_at=1, fail_normal_at=2)
    assert modes(fallback_failed) == [True, False] and fallback_failed.code == 9
    count += 1
    # Every retry tears down the complete prior family before starting another.
    for state in (recovered, repeated, stable):
        for current, following in zip(state.starts, state.starts[1:]):
            old, new = current[2], following[2]
            assert state.events.index(('killpg', old.pid, 9)) < state.events.index(('start', new.pid, new.native))
    count += 1
    assert s.starts[0][1]['env']['MIRROR_LIVE_MXSFB_OVERLAY_PREFIX_BYTES'] == '64'
    assert 'MIRROR_LIVE_MXSFB_OVERLAY_PREFIX_BYTES' not in s.starts[1][1]['env']
    count += 1
    s = run_case(['ocean', 'ocean', 'ocean', 'base', 'ocean'], fail_native_at=1)
    assert modes(s) == [True, False, True] and s.writes[-1]['native_failed'] is False
    count += 1
    # A native exit and the user's leave-Ocean change can share one poll.
    # That already completed leave must reset the latch before returning.
    s = run_case(['ocean', 'base', 'ocean'], fail_native_at=1)
    assert modes(s) == [True, False, True] and s.writes[-1]['native_failed'] is False
    count += 1
    s = run_case(['base']*5, fail_normal_at=1)
    assert modes(s) == [False] and s.code == 9
    count += 1
    s = run_case(['ocean', 'base'], stop_step=1)
    assert modes(s) == [True] and s.code == 0
    count += 1

    # The legacy mode label stays stable, but switching native backgrounds must
    # replace the process group and carry the new fixed media selector.
    s = run_case(['ocean', 'cyberpunk-retro', 'cyberpunk-retro', 'ocean', 'base'])
    assert modes(s) == [True, True, True, False]
    assert [kw['env'].get('MIRROR_LIVE_BACKGROUND_STYLE') for _,kw,_ in s.starts] == ['ocean','cyberpunk-retro','ocean',None]
    assert [entry.get('background_style') for entry in s.writes[:-1]] == ['ocean','cyberpunk-retro','ocean',None]
    assert [entry['mode'] for entry in s.writes[:-1]] == ['native-ocean','native-ocean','native-ocean','normal-webkit']
    for index, (_,_,process) in enumerate(s.starts[:-1]):
        next_process = s.starts[index+1][2]
        assert s.events.index(('killpg',process.pid,9)) < s.events.index(('start',next_process.pid,next_process.native))
    count += 1
    native_styles = list(NATIVE_BACKGROUNDS)
    cycle = native_styles + [native_styles[0]]
    s = run_case(cycle + ['base'])
    assert modes(s) == [True]*len(cycle) + [False]
    assert [kw['env'].get('MIRROR_LIVE_BACKGROUND_STYLE') for _,kw,_ in s.starts] == cycle + [None]
    assert [entry.get('background_style') for entry in s.writes[:-1]] == cycle + [None]
    assert [kw['env'].get('MIRROR_LIVE_MXSFB_OVERLAY_PREFIX_BYTES') for _,kw,_ in s.starts] == ['64']*len(cycle) + [None]
    count += 1
    for index, (_,_,process) in enumerate(s.starts[:-1]):
        next_process = s.starts[index+1][2]
        assert s.events.index(('killpg',process.pid,9)) < s.events.index(('start',next_process.pid,next_process.native))
    count += 1
    for native_style in native_styles:
        s = run_case([native_style]*5, fail_native_at=1)
        assert modes(s) == [True,False] and s.writes[-1]['native_failed'] is True
        count += 1
    for first,second in [(first,second) for first in native_styles for second in native_styles if first != second]:
        s = run_case([first,first,first,second,second], fail_native_at=1)
        assert modes(s) == [True,False,True] and s.writes[-1]['native_failed'] is False
        assert s.starts[-1][1]['env']['MIRROR_LIVE_BACKGROUND_STYLE'] == second
        count += 1
        # A child exit racing the style switch cannot latch the new style off.
        s = run_case([first,second,second], fail_native_at=1)
        assert modes(s) == [True,False,True] and s.writes[-1]['native_failed'] is False
        assert s.starts[-1][1]['env']['MIRROR_LIVE_BACKGROUND_STYLE'] == second
        count += 1
    for native_style in native_styles:
        s = run_case([native_style,'base',native_style])
        assert modes(s) == [True,False,True]
        count += 1
        s = run_case([native_style,'base',native_style], fail_native_at=1)
        assert modes(s) == [True,False,True] and s.writes[-1]['native_failed'] is False
        count += 1
    s = run_case(['https://example.test/video.mp4','ocean ! fakesink','../cyberpunk-retro','cyberpunk-retro;echo test','../digital-rise','digital-rise ! fakesink','../deep-sea','deep-sea ! fakesink','../aquarium','aquarium ! fakesink'])
    assert modes(s) == [False]
    assert not any('MIRROR_LIVE_BACKGROUND_STYLE' in kw['env'] for _,kw,_ in s.starts)
    count += 1

    # Exercise the actual cache reader without filesystem operations.
    class SettingsFile:
        def __init__(self): self.reads=0; self.stamp=1; self.text='{"config":{"display":{"style":"ocean"}}}'
        def stat(self): return SimpleNamespace(st_ino=1, st_mtime_ns=self.stamp, st_size=len(self.text))
        def read_text(self): self.reads+=1; return self.text
    file = SettingsFile()
    s.module.SETTINGS = file
    settings = s.real_settings()
    assert settings.current_style() == 'ocean' and settings.current_style() == 'ocean' and file.reads == 1
    count += 1
    file.stamp+=1; file.text='{"broken"'
    assert settings.current_style() == 'ocean'
    count += 1
    for malformed in ('[]', '{"config":[]}', '{"config":{"display":[]}}'):
        file.stamp+=1; file.text=malformed
        assert settings.current_style() == 'ocean'
    count += 1
    file.stamp+=1; file.text='{"config":{"display":{"style":"base"}}}'
    assert settings.current_style() == 'base'
    count += 1
    for native_style in ['digital-rise','deep-sea','aquarium']:
        file.stamp+=1; file.text='{"config":{"display":{"style":"'+native_style+'"}}}'
        assert settings.current_style() == native_style
        reads = file.reads
        assert settings.current_style() == native_style and file.reads == reads
        count += 1
    # The actual diagnostic archive survives runtime-directory cleanup and
    # retains only small, validated reason codes, not arbitrary page/log text.
    spec = importlib.util.spec_from_file_location('receipt_supervisor', SOURCE)
    archive_mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(archive_mod)
    with tempfile.TemporaryDirectory() as temporary:
        folder = Path(temporary)
        archive_mod.DIAGNOSTICS = folder / 'durable'
        log = folder / 'compositor.log'
        log.write_text('private calendar content\n' +
            'MIRROR_LIVE_UI_V1 {"event":"failure","reason":"UI_first_physical_row_not_transparent"}\n' +
            'MIRROR_LIVE_DASHBOARD_V1 {"event":"failure","reason":"UI_first_physical_row_not_transparent"}\n' +
            '{"event":"failure","reason":"private@example.com and calendar title"}\n')
        archive_mod.remember_failure(log, 'ocean', 79, 1, 5)
        receipt = json.loads((archive_mod.DIAGNOSTICS / 'last-native-failure.json').read_text())
        assert receipt['reasons'] == ['UI_first_physical_row_not_transparent']
        assert receipt['returncode'] == 79 and receipt['retry_in_seconds'] == 5
        assert 'private' not in json.dumps(receipt)
        log.unlink()
        assert (archive_mod.DIAGNOSTICS / 'last-native-failure.json').exists()
        archive_mod.remember_failure(None, 'aquarium', 1, 3, 300)
        receipt = json.loads((archive_mod.DIAGNOSTICS / 'last-native-failure.json').read_text())
        assert receipt['style'] == 'aquarium' and receipt['reasons'] == []
        assert len(list(archive_mod.DIAGNOSTICS.iterdir())) == 1
    count += 1
    print(f'PASS {count} supervisor lifecycle/cache checks (all process/signal/IO effects mocked)')


if __name__ == '__main__': main()
