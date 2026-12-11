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
RECORD_SIZE = 944
MAX_COMPONENTS = 8
MAGIC = b'ETNASV1\0'
QUERY_SKIPPED = {
    0: 'query_attempted',
    1: 'no_successful_output_fence',
    2: 'submit_failed',
    3: 'metadata_unavailable',
    4: 'component_count_exceeds_8',
}
assert (HEADER.size, PREFIX.size, SUBMIT.size, SNAPSHOT.size, COMPONENT.size) == (64, 64, 40, 72, 80)
assert PREFIX.size + 2 * SUBMIT.size + 2 * SNAPSHOT.size + TAIL.size + MAX_COMPONENTS * COMPONENT.size == RECORD_SIZE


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
    if (result['version'], result['header_size'], result['record_size'], result['component_size']) != (1, 64, 944, 80):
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
