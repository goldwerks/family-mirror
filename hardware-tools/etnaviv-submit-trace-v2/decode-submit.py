#!/usr/bin/env python3
"""Decode metadata-only etnaviv submit traces; never opens a GPU or fence fd."""
import argparse
import json
import struct
from pathlib import Path

HEADER = struct.Struct('<8s8I3Q')
PREFIX = struct.Struct('<4Q7iI')
SUBMIT = struct.Struct('<8IiI')
SNAPSHOT = struct.Struct('<32siIIiiIQQ')
COMPONENT = struct.Struct('<32s32siIQ')
TAIL = struct.Struct('<4I')
BASE_RECORD_SIZE = 944
PACKET_PREFIX = struct.Struct('<4Q22I')
RS_DETAIL = struct.Struct('<16I')
MAX_RS_DETAILS = 16
RECORD_SIZE = 2088
MAX_COMPONENTS = 8
MAGIC = b'ETNASV2\0'
PACKET_STATUS = {0: 'not_attempted', 1: 'complete', 2: 'bounds_rejected',
                 3: 'read_failed', 4: 'malformed_or_truncated_packet',
                 5: 'unknown_opcode', 6: 'request_stream_changed'}
FORMAT_NAMES = {0: 'X4R4G4B4', 1: 'A4R4G4B4', 2: 'X1R5G5B5', 3: 'A1R5G5B5',
                4: 'R5G6B5', 5: 'X8R8G8B8', 6: 'A8R8G8B8', 7: 'YUY2',
                16: 'S8', 21: '64BPP_CLEAR', 23: 'D32', 24: 'D16'}
CONFIG_FLAGS = {'source_tiled': 1, 'destination_tiled': 2, 'downsample_x': 4,
                'downsample_y': 8, 'swap_rb': 16, 'flip': 32}
LAYOUT_FLAGS = {'tiling': 1, 'multi': 2, 'super_tiled_new': 4, 'source_ts_mode': 8}
COUNTER_KEYS = ('packet_count', 'load_state_packets', 'load_state_values', 'draw_2d',
                'draw_primitives', 'draw_indexed', 'draw_instanced', 'nop', 'stall',
                'rs_kicker', 'rs_inplace_kicker', 'fixed_point_rs_writes')
QUERY_SKIPPED = {
    0: 'query_attempted',
    1: 'no_successful_output_fence',
    2: 'submit_failed',
    3: 'metadata_unavailable',
    4: 'component_count_exceeds_8',
}
assert (HEADER.size, PREFIX.size, SUBMIT.size, SNAPSHOT.size, COMPONENT.size) == (64, 64, 40, 72, 80)
assert PREFIX.size + 2 * SUBMIT.size + 2 * SNAPSHOT.size + TAIL.size + MAX_COMPONENTS * COMPONENT.size == BASE_RECORD_SIZE
assert PACKET_PREFIX.size + MAX_RS_DETAILS * RS_DETAIL.size == 1144
assert BASE_RECORD_SIZE + 1144 == RECORD_SIZE


def name32(raw):
    """Keep every ABI byte, including bytes following an embedded NUL."""
    if len(raw) != 32:
        raise ValueError('expected exactly32 name bytes')
    stop = raw.find(b'\0')
    visible = raw if stop < 0 else raw[:stop]
    return {
        'text': visible.decode('utf-8', errors='replace'),
        'hex': raw.hex(),
        'nul_terminated': stop >= 0,
        'length': len(visible),
        'potentially_truncated': stop < 0 or stop >= 31,
    }


def duration(begin, end):
    return end - begin if begin and end >= begin else None


def decode_header(raw):
    if len(raw) != HEADER.size:
        raise ValueError('truncated trace header')
    values = HEADER.unpack(raw)
    keys = ('magic', 'version', 'header_size', 'record_size', 'component_size',
            'pid', 'capacity', 'flush_ms', 'submit_abi_size', 'started_ns',
            'reserved0', 'reserved1')
    result = dict(zip(keys, values))
    if result['magic'] != MAGIC:
        raise ValueError('invalid trace magic')
    if (result['version'], result['header_size'], result['record_size'], result['component_size']) != (2, 64, 2088, 80):
        raise ValueError('unsupported trace ABI')
    result['magic_hex'] = result['magic'].hex()
    result['magic'] = result['magic'].split(b'\0', 1)[0].decode('ascii', errors='replace')
    result['dropped_selected_calls'] = result['reserved0']
    result['total_selected_calls_seen'] = result['reserved1']
    result['type'] = 'header'
    return result


def submit_fields(raw, offset, valid):
    keys = ('fence', 'pipe', 'exec_state', 'nr_bos', 'nr_relocs', 'stream_size',
            'flags', 'nr_pmrs', 'fence_fd', 'reserved')
    value = dict(zip(keys, SUBMIT.unpack_from(raw, offset)))
    value['available'] = bool(valid)
    # fence is a userspace fence ID, not a dma_fence seqno or GPU start time.
    value['fence_id_kind'] = 'userspace_fence_id'
    return value


def snapshot_fields(raw, offset):
    keys = ('name', 'status', 'flags', 'num_fences', 'result', 'error',
            'reserved', 'begin_ns', 'end_ns')
    value = dict(zip(keys, SNAPSHOT.unpack_from(raw, offset)))
    value['name32'] = name32(value.pop('name'))
    value['attempted'] = value['result'] != -2
    value['duration_ns'] = duration(value['begin_ns'], value['end_ns']) if value['attempted'] else None
    return value


def flags(value, meanings):
    result = {key: bool(value & bit) for key, bit in meanings.items()}
    result['raw'] = value
    result['unknown_bits'] = value & ~sum(meanings.values())
    return result


def rs_detail_fields(raw, offset):
    keys = ('word_offset', 'known_mask', 'kind', 'event_flags', 'width', 'height',
            'source_format', 'destination_format', 'source_stride', 'destination_stride',
            'clear_mode', 'clear_bits', 'config_flags', 'source_layout_flags',
            'destination_layout_flags', 'reserved')
    detail = dict(zip(keys, RS_DETAIL.unpack_from(raw, offset)))
    mask = detail['known_mask']
    detail['kind_name'] = {1: 'RS_KICKER', 2: 'INPLACE'}.get(detail['kind'], 'UNKNOWN')
    detail['fixed_point_write'] = bool(detail['event_flags'] & 1)
    detail['unknown_event_flags'] = detail['event_flags'] & ~1
    detail['unknown_known_mask_bits'] = mask & ~31
    groups = {1: ('source_format', 'destination_format', 'config_flags'),
              2: ('source_stride', 'source_layout_flags'),
              4: ('destination_stride', 'destination_layout_flags'),
              8: ('width', 'height'), 16: ('clear_mode', 'clear_bits')}
    for bit, fields in groups.items():
        if not mask & bit:
            for key in fields:
                detail[key] = None
    for key in ('source_format', 'destination_format'):
        detail[key + '_name'] = FORMAT_NAMES.get(detail[key], 'UNKNOWN') if detail[key] is not None else None
    detail['config'] = flags(detail['config_flags'], CONFIG_FLAGS) if mask & 1 else None
    detail['source_layout'] = flags(detail['source_layout_flags'], LAYOUT_FLAGS) if mask & 2 else None
    detail['destination_layout'] = flags(detail['destination_layout_flags'], LAYOUT_FLAGS) if mask & 4 else None
    return detail


def packet_fields(raw, offset):
    keys = ('read_begin_ns', 'read_end_ns', 'parse_begin_ns', 'parse_end_ns',
            'status', 'copy_errno', 'stream_bytes', 'copied_bytes', 'words_parsed', 'stop_word',
            'unknown_opcode', 'packet_count', 'load_state_packets', 'load_state_values',
            'draw_2d', 'draw_primitives', 'draw_indexed', 'draw_instanced', 'nop', 'stall',
            'rs_kicker', 'rs_inplace_kicker', 'rs_detail_count', 'rs_detail_dropped',
            'fixed_point_rs_writes', 'reserved')
    value = dict(zip(keys, PACKET_PREFIX.unpack_from(raw, offset)))
    if value['rs_detail_count'] > MAX_RS_DETAILS:
        raise ValueError('RS detail count exceeds record capacity')
    status = value['status']
    value['status_name'] = PACKET_STATUS.get(status, 'UNKNOWN')
    value['counts_scope'] = 'complete_stream' if status == 1 else 'valid_prefix' if status in (4, 5) else 'unavailable'
    value['counts_complete'] = status == 1
    value['counts'] = {key: value[key] for key in COUNTER_KEYS} if status in (1, 4, 5) else None
    value['read_duration_ns'] = duration(value['read_begin_ns'], value['read_end_ns'])
    value['parse_duration_ns'] = duration(value['parse_begin_ns'], value['parse_end_ns'])
    value['details_complete'] = status == 1 and value['rs_detail_dropped'] == 0
    offset += PACKET_PREFIX.size
    value['rs_details'] = [rs_detail_fields(raw, offset + i * RS_DETAIL.size)
                           for i in range(value['rs_detail_count'])]
    value['interpretation'] = 'command_structure_only_not_gpu_timing'
    return value


def decode_record(raw):
    if len(raw) != RECORD_SIZE:
        raise ValueError('truncated submit record')
    keys = ('sequence', 'intercept_ns', 'entry_ns', 'exit_ns', 'pid', 'tid',
            'drm_fd', 'result', 'result_errno', 'input_copy_errno',
            'output_copy_errno', 'valid_flags')
    result = dict(zip(keys, PREFIX.unpack_from(raw)))
    result['type'] = 'submit'
    result['success'] = result['result'] >= 0
    result['syscall_duration_ns'] = duration(result['entry_ns'], result['exit_ns'])
    result['pre_syscall_ns'] = duration(result['intercept_ns'], result['entry_ns'])
    offset = PREFIX.size
    result['input'] = submit_fields(raw, offset, result['valid_flags'] & 1)
    offset += SUBMIT.size
    result['output'] = submit_fields(raw, offset, result['valid_flags'] & 2)
    offset += SUBMIT.size
    result['initial_file'] = snapshot_fields(raw, offset)
    offset += SNAPSHOT.size
    result['component_file'] = snapshot_fields(raw, offset)
    offset += SNAPSHOT.size
    count, skipped, commands, reserved = TAIL.unpack_from(raw, offset)
    offset += TAIL.size
    if count > MAX_COMPONENTS:
        raise ValueError('component count exceeds record capacity')
    result.update(component_count=count, query_skipped=skipped,
                  query_skipped_reason=QUERY_SKIPPED.get(skipped, 'unknown'),
                  command_counts_available=commands, reserved=reserved)
    components = []
    for index in range(count):
        obj, driver, status, flags, timestamp = COMPONENT.unpack_from(raw, offset + index * COMPONENT.size)
        components.append({'index': index, 'obj_name32': name32(obj),
                           'driver_name32': name32(driver), 'status': status,
                           'flags': flags, 'timestamp_ns': timestamp})
    result['components'] = components
    result['packet_metadata'] = packet_fields(raw, BASE_RECORD_SIZE)
    return result


def read(path):
    """Yield header and every submit, including failures and no-OUT successes."""
    with Path(path).open('rb') as stream:
        yield decode_header(stream.read(HEADER.size))
        while True:
            raw = stream.read(RECORD_SIZE)
            if not raw:
                return
            yield decode_record(raw)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('files', nargs='+', type=Path)
    args = parser.parse_args()
    for path in args.files:
        for record in read(path):
            if record['type'] == 'header':
                record['file'] = str(path)
            print(json.dumps(record, separators=(',', ':')))


if __name__ == '__main__':
    main()
