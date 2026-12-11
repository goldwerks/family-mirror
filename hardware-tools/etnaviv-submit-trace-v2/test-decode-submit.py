#!/usr/bin/env python3
"""Synthetic ABI/decoder checks only; no graphics or device access."""
import importlib.util
import json
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('submit_decode', ROOT / 'decode-submit.py')
decode = importlib.util.module_from_spec(spec)
spec.loader.exec_module(decode)


def name(value):
    return value.ljust(32, b'\0')[:32]


def snapshot(value=b'', status=0, count=0, result=-2, error=0, begin=0, end=0):
    return decode.SNAPSHOT.pack(name(value), status, 0, count, result, error, 0, begin, end)


def packet_fixture(*, status=1, details=None, dropped=0, **overrides):
    details = [] if details is None else details
    values = dict(read_begin_ns=200, read_end_ns=220, parse_begin_ns=230, parse_end_ns=260,
        status=status, copy_errno=0, stream_bytes=64, copied_bytes=64, words_parsed=16, stop_word=16,
        unknown_opcode=0, packet_count=4, load_state_packets=2, load_state_values=8,
        draw_2d=1, draw_primitives=1, draw_indexed=0, draw_instanced=0, nop=0, stall=0,
        rs_kicker=1, rs_inplace_kicker=0, rs_detail_count=len(details), rs_detail_dropped=dropped,
        fixed_point_rs_writes=0, reserved=0)
    values.update(overrides)
    return decode.PACKET_PREFIX.pack(*values.values()) + b''.join(details).ljust(16 * 64, b'\0')


def detail_fixture(**overrides):
    values = dict(word_offset=12, known_mask=31, kind=1, event_flags=0,
        width=1080, height=1920, source_format=5, destination_format=6,
        source_stride=4352, destination_stride=4352, clear_mode=0, clear_bits=0,
        config_flags=3, source_layout_flags=5, destination_layout_flags=5, reserved=0)
    values.update(overrides)
    return decode.RS_DETAIL.pack(*values.values())


def fixture(*, result=0, error=0, valid=3, skipped=0, count=1,
            first=None, second=None, components=None, packet=None):
    prefix = decode.PREFIX.pack(17, 100, 110, 170, 123, 124, 7, result, error, 0, 0, valid)
    before = decode.SUBMIT.pack(5, 1, 2, 8, 3, 256, 0x100, 0, -1, 0)
    after = decode.SUBMIT.pack(99, 1, 2, 8, 3, 256, 0x100, 0, 12, 0)
    first = first if first is not None else snapshot(b'drm_sched-gpu42-99', 0, 1, 0, 0, 180, 190)
    second = second if second is not None else snapshot(b'generic-signaled', 1, 1, 0, 0, 195, 205)
    tail = decode.TAIL.pack(count, skipped, 0, 0)
    if components is None:
        components = [decode.COMPONENT.pack(name(b'gpu-timeline'), name(b'drm_sched'), 1, 0, 193)]
    rows = b''.join(components).ljust(8 * decode.COMPONENT.size, b'\0')
    raw = prefix + before + after + first + second + tail + rows
    assert len(raw) == 944
    raw += packet if packet is not None else packet_fixture()
    assert len(raw) == 2088
    return raw


def header():
    return decode.HEADER.pack(decode.MAGIC, 2, 64, 2088, 80, 123, 1024, 5000, 72, 50, 3, 99)


class DecoderTests(unittest.TestCase):
    def test_exact_abi_and_before_after_fields(self):
        h = decode.decode_header(header())
        self.assertEqual((h['record_size'], h['component_size']), (2088, 80))
        self.assertEqual((h['dropped_selected_calls'], h['total_selected_calls_seen']), (3, 99))
        item = decode.decode_record(fixture())
        self.assertEqual(item['syscall_duration_ns'], 60)
        self.assertEqual(item['pre_syscall_ns'], 10)
        self.assertEqual((item['input']['fence'], item['output']['fence']), (5, 99))
        self.assertEqual((item['input']['fence_fd'], item['output']['fence_fd']), (-1, 12))
        self.assertEqual(item['input']['fence_id_kind'], 'userspace_fence_id')
        self.assertEqual(item['command_counts_available'], 0)

    def test_signal_race_preserves_both_snapshots(self):
        item = decode.decode_record(fixture())
        self.assertEqual(item['initial_file']['name32']['text'], 'drm_sched-gpu42-99')
        self.assertEqual(item['initial_file']['status'], 0)
        self.assertEqual(item['component_file']['name32']['text'], 'generic-signaled')
        self.assertEqual(item['component_file']['status'], 1)
        self.assertEqual(item['initial_file']['duration_ns'], 10)
        self.assertEqual(item['components'][0]['timestamp_ns'], 193)

    def test_exact_name32_and_truncation(self):
        full = b'0123456789abcdefghijklmnopqrstuv'
        a = decode.name32(full)
        self.assertEqual(a['hex'], full.hex())
        self.assertEqual(a['length'], 32)
        self.assertFalse(a['nul_terminated'])
        self.assertTrue(a['potentially_truncated'])
        self.assertTrue(decode.name32(b'x' * 31 + b'\0')['potentially_truncated'])
        weird = b'a\0\xff' + b'z' * 29
        b = decode.name32(weird)
        self.assertEqual(b['text'], 'a')
        self.assertEqual(b['hex'], weird.hex())
        self.assertFalse(b['potentially_truncated'])
        self.assertIn('\ufffd', decode.name32(b'\xff' + b'\0' * 31)['text'])

    def test_failures_no_out_success_and_skipped_queries(self):
        no_out = fixture(skipped=1, count=0, first=snapshot(), second=snapshot(), components=[])
        success = decode.decode_record(no_out)
        self.assertTrue(success['success'])
        self.assertEqual(success['query_skipped_reason'], 'no_successful_output_fence')
        self.assertFalse(success['initial_file']['attempted'])
        self.assertIsNone(success['initial_file']['duration_ns'])
        failure = decode.decode_record(fixture(result=-1, error=12, valid=1, skipped=2,
                                               count=0, first=snapshot(), second=snapshot(), components=[]))
        self.assertFalse(failure['success'])
        self.assertEqual(failure['result_errno'], 12)
        self.assertTrue(failure['input']['available'])
        self.assertFalse(failure['output']['available'])
        oversized = decode.decode_record(fixture(skipped=4, count=0,
            first=snapshot(b'active-nine', 0, 9, 0, 0, 180, 190), second=snapshot(), components=[]))
        self.assertEqual(oversized['initial_file']['num_fences'], 9)
        self.assertEqual(oversized['initial_file']['name32']['text'], 'active-nine')
        failed_query = decode.decode_record(fixture(count=0,
            first=snapshot(result=-1, error=9, begin=180, end=190), second=snapshot(), components=[]))
        self.assertEqual(failed_query['initial_file']['error'], 9)
        self.assertTrue(failed_query['initial_file']['attempted'])

    def test_all_eight_component_statuses_retained(self):
        rows = [decode.COMPONENT.pack(name(str(i).encode()), name(b'driver'),
                                      0 if i == 0 else -5 if i == 1 else 1, i, i * 100)
                for i in range(8)]
        item = decode.decode_record(fixture(count=8, components=rows))
        self.assertEqual(len(item['components']), 8)
        self.assertEqual([v['status'] for v in item['components']], [0, -5, 1, 1, 1, 1, 1, 1])
        self.assertEqual(item['components'][7]['timestamp_ns'], 700)

    def test_header_magic_bounds_and_truncation_rejected(self):
        with self.assertRaises(ValueError):
            decode.decode_header(b'WRONG123' + header()[8:])
        with self.assertRaises(ValueError):
            decode.decode_header(header()[:-1])
        with self.assertRaises(ValueError):
            decode.decode_record(fixture()[:-1])
        bad = bytearray(fixture())
        struct.pack_into('<I', bad, 64 + 80 + 144, 9)
        with self.assertRaises(ValueError):
            decode.decode_record(bad)

    def test_cli_retains_every_record(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'synthetic.bin'
            path.write_bytes(header() + fixture() + fixture(skipped=1, count=0,
                first=snapshot(), second=snapshot(), components=[]) + fixture(result=-1, error=12, skipped=2))
            completed = subprocess.run([sys.executable, str(ROOT / 'decode-submit.py'), str(path)],
                                       capture_output=True, text=True, check=True)
            rows = [json.loads(line) for line in completed.stdout.splitlines()]
            self.assertEqual([v['type'] for v in rows], ['header', 'submit', 'submit', 'submit'])
            self.assertEqual([v['success'] for v in rows[1:]], [True, True, False])

    def test_complete_packet_counts_and_separate_costs(self):
        item = decode.decode_record(fixture(packet=packet_fixture(details=[detail_fixture()])))['packet_metadata']
        self.assertEqual(item['counts_scope'], 'complete_stream')
        self.assertTrue(item['counts_complete'])
        self.assertTrue(item['details_complete'])
        self.assertEqual(item['counts']['packet_count'], 4)
        self.assertEqual((item['read_duration_ns'], item['parse_duration_ns']), (20, 30))
        self.assertEqual(item['interpretation'], 'command_structure_only_not_gpu_timing')
        detail = item['rs_details'][0]
        self.assertEqual((detail['width'], detail['height']), (1080, 1920))
        self.assertEqual((detail['source_format'], detail['source_format_name']), (5, 'X8R8G8B8'))
        self.assertTrue(detail['config']['source_tiled'])
        self.assertTrue(detail['config']['destination_tiled'])
        self.assertTrue(detail['source_layout']['super_tiled_new'])
        self.assertFalse(detail['source_layout']['multi'])

    def test_missing_groups_are_null_but_known_zero_is_zero(self):
        unknown = detail_fixture(known_mask=0, width=0, source_format=0, source_stride=0, clear_mode=0)
        zero = detail_fixture(known_mask=31, width=0, height=0, source_format=0, destination_format=0,
                              source_stride=0, destination_stride=0, clear_mode=0, clear_bits=0,
                              config_flags=0, source_layout_flags=0, destination_layout_flags=0)
        details = decode.decode_record(fixture(packet=packet_fixture(details=[unknown, zero])))['packet_metadata']['rs_details']
        for key in ('width', 'height', 'source_format', 'source_format_name', 'destination_format',
                    'source_stride', 'destination_stride', 'clear_mode', 'clear_bits',
                    'config_flags', 'source_layout_flags', 'destination_layout_flags', 'config',
                    'source_layout', 'destination_layout'):
            self.assertIsNone(details[0][key], key)
        for key in ('width', 'height', 'source_format', 'destination_format', 'source_stride',
                    'destination_stride', 'clear_mode', 'clear_bits', 'config_flags'):
            self.assertEqual(details[1][key], 0, key)
        self.assertEqual(details[1]['source_format_name'], 'X4R4G4B4')
        self.assertFalse(details[1]['config']['source_tiled'])

    def test_known_groups_are_independent_and_unknown_enums_preserved(self):
        raw = detail_fixture(known_mask=1 | 8, source_format=99, destination_format=24,
                             kind=2, event_flags=5, config_flags=4 | 8 | 16 | 32 | 64)
        detail = decode.decode_record(fixture(packet=packet_fixture(details=[raw])))['packet_metadata']['rs_details'][0]
        self.assertEqual((detail['source_format'], detail['source_format_name']), (99, 'UNKNOWN'))
        self.assertEqual(detail['destination_format_name'], 'D16')
        self.assertEqual(detail['kind_name'], 'INPLACE')
        self.assertTrue(detail['fixed_point_write'])
        self.assertEqual(detail['unknown_event_flags'], 4)
        self.assertEqual(detail['config']['unknown_bits'], 64)
        self.assertTrue(all(detail['config'][key] for key in ('downsample_x', 'downsample_y', 'swap_rb', 'flip')))
        self.assertIsNone(detail['source_stride'])
        self.assertIsNone(detail['destination_layout'])
        self.assertIsNone(detail['clear_mode'])
        self.assertEqual(detail['width'], 1080)

    def test_partial_parse_counts_are_prefix_only(self):
        for status in (4, 5):
            item = decode.decode_record(fixture(packet=packet_fixture(status=status, stop_word=11,
                words_parsed=11, unknown_opcode=31, packet_count=2)))['packet_metadata']
            self.assertEqual(item['counts_scope'], 'valid_prefix')
            self.assertFalse(item['counts_complete'])
            self.assertFalse(item['details_complete'])
            self.assertEqual(item['counts']['packet_count'], 2)
            self.assertEqual(item['stop_word'], 11)
            self.assertEqual(item['unknown_opcode'], 31)

    def test_unavailable_counts_do_not_claim_measured_zero(self):
        for status in (0, 2, 3, 6, 99):
            item = decode.decode_record(fixture(packet=packet_fixture(status=status,
                read_begin_ns=0, read_end_ns=0, parse_begin_ns=0, parse_end_ns=0)))['packet_metadata']
            self.assertEqual(item['counts_scope'], 'unavailable')
            self.assertIsNone(item['counts'])
            self.assertFalse(item['counts_complete'])
            self.assertIsNone(item['read_duration_ns'])
            self.assertIsNone(item['parse_duration_ns'])
        self.assertEqual(item['status_name'], 'UNKNOWN')

    def test_dropped_details_and_capacity_guard(self):
        packet = packet_fixture(details=[detail_fixture(word_offset=i) for i in range(16)], dropped=7)
        item = decode.decode_record(fixture(packet=packet))['packet_metadata']
        self.assertEqual((item['rs_detail_count'], item['rs_detail_dropped']), (16, 7))
        self.assertEqual(len(item['rs_details']), 16)
        self.assertTrue(item['counts_complete'])
        self.assertFalse(item['details_complete'])
        bad = bytearray(fixture())
        struct.pack_into('<I', bad, 944 + 32 + 18 * 4, 17)
        with self.assertRaises(ValueError):
            decode.decode_record(bad)


if __name__ == '__main__':
    unittest.main(verbosity=2)
