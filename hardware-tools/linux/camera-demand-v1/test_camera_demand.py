"""Offline tests of production classes; no cameras, services or backlight used."""
import importlib.util
import contextlib
import io
import json
from pathlib import Path
import stat
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('camera_demand', HERE/'camhub-demand.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class FakeProcess:
    def __init__(self, pid=200, waits=None):
        self.pid, self.code, self.waits, self.wait_calls = pid, None, list(waits or []), []
    def poll(self):
        return self.code
    def wait(self, timeout):
        self.wait_calls.append(timeout)
        if self.waits:
            value = self.waits.pop(0)
            if value == 'timeout':
                raise subprocess.TimeoutExpired('fake', timeout)
        self.code = 0
        return self.code


class Rig:
    def __init__(self, force=False):
        self.created, self.kills, self.commands = [], [], []
        self.fail_spawn = False
        self.relay = m.Relay(popen=self.spawn, killpg=lambda pid,sig:self.kills.append((pid,sig)))
        self.control = m.Controller(self.relay, force)
    def spawn(self, command, **kwargs):
        self.commands.append((command,kwargs))
        if self.fail_spawn:
            raise OSError('Synthetic launch failure')
        process = FakeProcess(200+len(self.created))
        self.created.append(process)
        return process


class DemandTests(unittest.TestCase):
    def test_initial_disabled_never_spawns(self):
        r=Rig()
        for now in (0,1,10,100):
            self.assertFalse(r.control.step(now,False)['relay_running'])
        self.assertEqual(r.commands,[])

    def test_enabled_launch_and_asleep_is_not_an_input(self):
        r=Rig();self.assertTrue(r.control.step(0,True)['relay_running'])
        for now in (1,10,100):r.control.step(now,True)
        self.assertEqual(len(r.created),1)
        self.assertEqual(r.commands[0],(m.COMMAND,{'stdin':subprocess.DEVNULL,'start_new_session':True}))
        source=(HERE/'camhub-demand.py').read_text()
        self.assertNotIn('/sys/class/backlight',source)
        self.assertNotIn('actual_brightness',source)

    def test_off_debounce_minimum_run_and_fast_reenable(self):
        r=Rig();r.control.step(0,True)
        r.control.step(1,False);r.control.step(6,False)
        self.assertIsNotNone(r.relay.pid)  # Minimum ten-second run.
        r.control.step(7,True);r.control.step(8,False);r.control.step(12,False)
        self.assertIsNotNone(r.relay.pid)  # Enabling reset the off timer.
        r.control.step(13,False);self.assertIsNone(r.relay.pid)
        r.control.step(14,True);self.assertEqual(len(r.created),2)

    def test_external_consumer_prevents_stop_and_restarts_idle(self):
        r=Rig();r.control.step(0,True);r.control.step(1,False)
        value=r.control.step(12,False,busy=True)
        self.assertTrue(value['relay_running']);self.assertEqual(value['reason'],'other_consumer')
        r.control.step(13,False);r.control.step(17,False)
        self.assertIsNotNone(r.relay.pid)
        r.control.step(18,False);self.assertIsNone(r.relay.pid)
        r.control.step(19,False,busy=True);self.assertEqual(len(r.created),2)

    def test_uncertain_scan_and_manual_override_fail_open(self):
        r=Rig();self.assertTrue(r.control.step(0,False,complete=False)['relay_running'])
        r.control.step(11,False);r.control.step(16,False);self.assertIsNone(r.relay.pid)
        forced=Rig(True);self.assertTrue(forced.control.step(0,False)['relay_running'])
        self.assertEqual(forced.control.step(100,False)['reason'],'manual_override')

    def test_crash_backoff_and_no_duplicate_initialization(self):
        r=Rig();r.control.step(0,True);r.created[-1].code=1
        r.control.step(1,True);self.assertIsNone(r.relay.pid)
        r.control.step(3,True);self.assertEqual(len(r.created),1)
        r.control.step(4,True);self.assertEqual(len(r.created),2)
        r.created[-1].code=1;r.control.step(5,True)
        r.control.step(10,True);self.assertEqual(len(r.created),2)
        r.control.step(11,True);self.assertEqual(len(r.created),3)
        r.control.step(72,True);self.assertEqual(r.control.failures,0)

    def test_spawn_errors_are_bounded_and_disable_cancels_retry(self):
        r=Rig();r.fail_spawn=True
        for now in range(100):r.control.step(now,True)
        self.assertLess(len(r.commands),10)
        self.assertLessEqual(r.control.retry_at-99,30)
        r.control.step(100,False);self.assertEqual(r.control.retry_at,0)
        r.fail_spawn=False;r.control.step(101,True);self.assertIsNotNone(r.relay.pid)

    def test_group_shutdown_reaps_and_escalates(self):
        r=Rig();r.control.step(0,True);process=r.created[-1];process.waits=['timeout',0]
        r.control.close()
        self.assertEqual(process.wait_calls,[3,3])
        self.assertEqual([s for _,s in r.kills],[m.signal.SIGTERM,getattr(m.signal,'SIGKILL',9),getattr(m.signal,'SIGKILL',9)])
        self.assertIsNone(r.relay.pid)
        r.control.close();self.assertEqual(len(r.kills),3)


class SettingsTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.path=Path(self.tmp.name)/'settings.json';self.settings=m.Settings(self.path)
    def tearDown(self):self.tmp.cleanup()
    def save(self,display):
        temp=self.path.with_suffix('.tmp');temp.write_text(json.dumps({'config':{'display':display}}));temp.replace(self.path)
    def test_missing_corrupt_start_defaults_on(self):
        self.assertTrue(self.settings.read());self.assertFalse(self.settings.valid)
        self.path.write_text('broken');self.assertTrue(self.settings.read())
        self.assertFalse(self.settings.fresh)
    def test_saved_settings_and_manual_zero(self):
        for wake,brightness,demand in ((False,1,False),(True,0,False),(True,1,True),(True,100,True),(False,100,False)):
            self.save({'wakeEnabled':wake,'brightness':brightness})
            self.assertEqual(self.settings.read(),demand)
            self.assertTrue(self.settings.valid);self.assertTrue(self.settings.fresh)
    def test_invalid_or_missing_retains_last_known_and_recovers(self):
        self.save({'wakeEnabled':False,'brightness':1});self.assertFalse(self.settings.read())
        for data in ('broken','[]','null','{"config":null}','{"config":{"display":{"wakeEnabled":"false","brightness":1}}}', 'x'*1_048_577):
            self.path.write_text(data);self.assertFalse(self.settings.read());self.assertFalse(self.settings.fresh)
        self.path.unlink();self.assertFalse(self.settings.read())
        self.save({'wakeEnabled':True,'brightness':1});self.assertTrue(self.settings.read())
    def test_bool_is_not_brightness_and_no_partial_field_update(self):
        self.save({'wakeEnabled':True,'brightness':1});self.settings.read()
        for value in ({'wakeEnabled':False},{'brightness':0},{'wakeEnabled':False,'brightness':True},{'wakeEnabled':False,'brightness':101}):
            self.save(value);self.assertTrue(self.settings.read())
    def test_unchanged_valid_file_does_not_parse_json_again(self):
        self.save({'wakeEnabled':False,'brightness':1});self.settings.read()
        with patch.object(m.json,'loads',side_effect=AssertionError('Unchanged file parsed')):
            self.assertFalse(self.settings.read())
    def test_transient_read_failure_recovers_fresh_without_file_change(self):
        self.save({'wakeEnabled':False,'brightness':1});self.settings.read()
        with patch.object(m.os,'open',side_effect=PermissionError('Synthetic')):
            self.assertFalse(self.settings.read());self.assertFalse(self.settings.fresh)
        self.assertFalse(self.settings.read());self.assertTrue(self.settings.fresh)


class ConsumerTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.proc=Path(self.tmp.name)/'proc';self.proc.mkdir()
        self.device=Path(self.tmp.name)/'video10';self.device.touch()
        self.groups={10:10,11:10,20:20};self.fd_devices={}
        for pid in self.groups:
            fd=self.proc/str(pid)/'fd';fd.mkdir(parents=True);(fd/'3').touch()
        self.original_stat=Path.stat
    def tearDown(self):self.tmp.cleanup()
    def fake_stat(self,path,*args,**kwargs):
        if path==self.device:return SimpleNamespace(st_mode=stat.S_IFCHR|0o660,st_rdev=81)
        if path in self.fd_devices:return SimpleNamespace(st_mode=stat.S_IFCHR|0o660,st_rdev=self.fd_devices[path])
        return self.original_stat(path,*args,**kwargs)
    def scan(self,excluded=None):
        scanner=m.Consumers(self.proc,self.device,getpgid=lambda pid:self.groups[pid])
        with patch.object(Path,'stat',lambda path,*args,**kwargs:self.fake_stat(path,*args,**kwargs)):return scanner.scan(excluded)
    def test_excludes_only_owned_group_and_keeps_unrelated_readers(self):
        self.fd_devices[self.proc/'10'/'fd'/'3']=81;self.fd_devices[self.proc/'11'/'fd'/'3']=81
        self.assertEqual(self.scan(10),(False,True))
        self.fd_devices[self.proc/'20'/'fd'/'3']=81;self.assertEqual(self.scan(10),(True,True))
    def test_idle_relay_scan_detects_existing_reader_and_device_alias(self):
        self.fd_devices[self.proc/'20'/'fd'/'3']=81;self.assertEqual(self.scan(),(True,True))
        self.fd_devices[self.proc/'20'/'fd'/'3']=99;self.assertEqual(self.scan(),(False,True))
    def test_permission_failure_is_not_a_clear_scan(self):
        original=Path.iterdir
        def listing(path):
            if path==self.proc/'20'/'fd':raise PermissionError('Synthetic inaccessible process')
            return original(path)
        with patch.object(Path,'iterdir',listing):self.assertEqual(self.scan(10),(False,False))
    def test_missing_or_noncharacter_device_is_unknown(self):
        scanner=m.Consumers(self.proc,self.device,getpgid=lambda pid:self.groups[pid])
        self.assertEqual(scanner.scan(),(False,False))
        self.device.unlink();self.assertEqual(scanner.scan(),(False,False))


class MainTests(unittest.TestCase):
    def test_idle_main_checks_consumers_and_writes_only_transitions(self):
        r=Rig();calls=[];statuses=[]
        settings=SimpleNamespace(read=lambda:False,valid=True,fresh=True,wake=False,brightness=1)
        scanner=SimpleNamespace(scan=lambda pid:(calls.append(pid) or (False,True)))
        class Stop:
            ticks=0
            def is_set(self):return self.ticks>=3
            def set(self):self.ticks=3
            def wait(self,seconds):self.ticks+=1
        with patch.object(m.os,'name','posix'),patch.object(m.os,'geteuid',lambda:0,create=True),patch.dict(m.os.environ,{'CAMHUB_ALWAYS_ON':'0'}),patch.object(m,'Settings',lambda:settings),patch.object(m,'Relay',lambda:r.relay),patch.object(m,'Consumers',lambda:scanner),patch.object(m.threading,'Event',Stop),patch.object(m.signal,'signal'),patch.object(m.signal,'SIGHUP',1,create=True),patch.object(m,'write_status',lambda value:statuses.append(value.copy())),contextlib.redirect_stdout(io.StringIO()):
            m.main()
        self.assertEqual(calls,[None]);self.assertEqual(r.created,[])
        self.assertEqual(len(statuses),2)  # Initial state and service stop only.
        self.assertEqual(statuses[-1]['reason'],'service_stopped')


class ScanCadenceTests(unittest.TestCase):
    def make(self):
        rig=Rig();calls=[];result=[False,True]
        scanner=SimpleNamespace(scan=lambda group:(calls.append(group) or tuple(result)))
        return rig,m.DemandLoop(rig.control,scanner),calls,result

    def test_idle_scans_at_ten_seconds_not_each_settings_tick(self):
        r,loop,calls,result=self.make()
        for now in range(30):loop.step(now,False)
        self.assertEqual(calls,[None,None,None]);self.assertEqual(r.created,[])

    def test_saved_wake_starts_immediately_without_waiting_for_scan(self):
        r,loop,calls,result=self.make();loop.step(0,False)
        loop.step(1,True);self.assertEqual(len(r.created),1);self.assertEqual(len(calls),1)
        loop.step(2,True);self.assertEqual(len(calls),1)
        loop.step(3,False);self.assertEqual(len(calls),2)  # Fresh on off transition.

    def test_stop_does_fresh_scan_and_new_reader_prevents_kill(self):
        r,loop,calls,result=self.make();loop.step(0,True);loop.step(20,False)
        result[0]=True  # Reader opens after cached clear result, before stop.
        for now in range(21,25):loop.step(now,False)
        self.assertEqual(len(calls),1)
        value,_,_=loop.step(25,False)
        self.assertEqual(len(calls),2);self.assertTrue(value['relay_running'])
        self.assertEqual(r.kills,[])

    def test_cached_clear_result_cannot_directly_stop_controller(self):
        r=Rig();r.control.step(0,True);r.control.step(20,False)
        r.control.step(25,False,scan_fresh=False);self.assertIsNotNone(r.relay.pid)
        r.control.step(26,False,scan_fresh=True);self.assertIsNone(r.relay.pid)

    def test_idle_external_reader_starts_within_ten_seconds(self):
        r,loop,calls,result=self.make();loop.step(0,False);result[0]=True
        for now in range(1,10):loop.step(now,False)
        self.assertEqual(r.created,[])
        loop.step(10,False);self.assertEqual(len(r.created),1)
        loop.step(11,False);self.assertEqual(len(calls),3)  # New owned group invalidates cache.

    def test_unknown_scan_blocks_stop_and_process_exit_invalidates_cache(self):
        r,loop,calls,result=self.make();loop.step(0,True);loop.step(20,False)
        result[:]=[False,False];loop.step(25,False)
        self.assertIsNotNone(r.relay.pid);self.assertEqual(r.kills,[])
        r.created[-1].code=1;loop.step(26,False)
        self.assertIsNone(r.relay.pid)
        result[:]=[False,True];loop.step(27,False)
        self.assertEqual(calls[-1],None);self.assertEqual(len(calls),3)


if __name__=='__main__':unittest.main(verbosity=2)
