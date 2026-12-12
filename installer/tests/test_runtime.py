import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('runtime_checks', Path(__file__).parents[1] / 'verify_runtime.py')
runtime = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runtime)


def working():
    return {'model': runtime.MODEL, 'architecture': 'aarch64', 'kernel': '6.18.60-dirty',
            'drm': True, 'backlight': True, 'brightness': 1, 'clock_synchronized': True,
            'app_healthy': True, 'packages': dict(runtime.PACKAGES),
            'services': dict.fromkeys(('family-mirror', 'family-mirror-kiosk', 'camhub', 'family-mirror-presence', 'family-mirror-usb'), True),
            'camera_sensor': True, 'camera_relay': True,
            'kiosk_mode': 'native-ocean', 'native_failed': False, 'progress_age_s': 5,
            'native_process_alive': True, 'video_control_active': True,
            'progress': {'elapsed_s': 120, 'kms_verified': True, 'post_5s_advancing_buffers_per_s': 24,
                         'recent_advancing_buffers_per_s': 24, 'skipped_buffer_generations': 0,
                         'mode': 'overlay', 'ui_generation': 3, 'accepted_commits': 2880,
                         'advancing_buffer_presented': 2880}}


class RuntimeTests(unittest.TestCase):
    def test_complete_reference_still_requires_physical_checks(self):
        report = runtime.assess(working(), True, True, True)
        self.assertTrue(report['automatic_checks_passed'])
        self.assertGreater(len(report['manual_checks_required']), 3)

    def test_healthy_http_does_not_hide_wrong_board(self):
        state = working(); state['model'] = 'other board'
        self.assertFalse(runtime.assess(state)['automatic_checks_passed'])

    def test_stale_or_fast_ui_counter_cannot_pass_video(self):
        for change in ({'progress_age_s': 200}, {'progress': {'frame_callbacks': 9000}},
                       {'native_failed': True}, {'kiosk_mode': 'normal-webkit'}):
            state = working(); state.update(change)
            self.assertFalse(runtime.assess(state, video=True)['automatic_checks_passed'])

    def test_nan_and_missing_video_values_fail(self):
        for value in (float('nan'), float('inf'), True, '24', 12, None):
            state = working(); state['progress']['post_5s_advancing_buffers_per_s'] = value
            self.assertFalse(runtime.assess(state, video=True)['automatic_checks_passed'])

    def test_bad_package_only_blocks_requested_exact_video_stack(self):
        state = working(); state['packages'] = {}
        self.assertTrue(runtime.assess(state)['automatic_checks_passed'])
        self.assertFalse(runtime.assess(state, video=True)['automatic_checks_passed'])

    def test_camera_and_usb_must_be_explicit(self):
        state = working(); state['services']['camhub'] = False; state['services']['family-mirror-usb'] = False
        self.assertTrue(runtime.assess(state)['automatic_checks_passed'])
        self.assertFalse(runtime.assess(state, camera=True)['automatic_checks_passed'])
        self.assertFalse(runtime.assess(state, usb=True)['automatic_checks_passed'])

    def test_progress_parser_discards_unrelated_private_fields(self):
        import json
        row = {**working()['progress'], 'event': 'progress', 'email': 'not exported'}
        text = 'noise\nPREFIX ' + json.dumps(row) + '\n'
        self.assertEqual(set(runtime.progress_from_tail(text)), set(runtime.PROGRESS_KEYS))
        self.assertIsNone(runtime.progress_from_tail('malformed {\n'))

    def test_paused_video_cannot_reuse_old_lifetime_fps(self):
        import json
        row = {**working()['progress'], 'event': 'progress'}
        previous = {**row, 'elapsed_s': 60}
        result = runtime.progress_from_tail(json.dumps(previous) + '\n' + json.dumps(row))
        self.assertEqual(result['post_5s_advancing_buffers_per_s'], 24)
        self.assertEqual(result['recent_advancing_buffers_per_s'], 0)
        state = working(); state['progress'] = result
        self.assertFalse(runtime.assess(state, video=True)['automatic_checks_passed'])
        for key in ('video_control_active', 'native_process_alive'):
            state = working(); state[key] = False
            self.assertFalse(runtime.assess(state, video=True)['automatic_checks_passed'])

    def test_recent_rate_uses_advancing_frames_not_ui_commits(self):
        import json
        row = {**working()['progress'], 'event': 'progress'}
        previous = {**row, 'elapsed_s': 60, 'advancing_buffer_presented': 1440}
        parsed = runtime.progress_from_tail(json.dumps(previous) + '\n' + json.dumps(row))
        self.assertEqual(parsed['recent_advancing_buffers_per_s'], 24)
        state = working(); state['progress'] = parsed
        self.assertTrue(runtime.assess(state, video=True)['automatic_checks_passed'])

    def test_controls_require_same_run_and_active_full_speed_video(self):
        control = {'version': 1, 'owner': 'a'*32, 'style': 'aquarium', 'motionEnabled': True,
                   'awake': True, 'visible': True, 'active': True, 'reduced': False,
                   'dialogOpen': False, 'motionLevel': 'lively', 'rate': 1, 'sequence': 1}
        self.assertTrue(runtime.active_video_control(control, 'a'*32, 'aquarium'))
        for key, value in [('owner','b'*32), ('style','ocean'), ('awake',False), ('dialogOpen',True),
                           ('active',False), ('motionLevel','subtle'), ('rate',0.7)]:
            self.assertFalse(runtime.active_video_control({**control, key: value}, 'a'*32, 'aquarium'))


if __name__ == '__main__':
    unittest.main()
