#!/usr/bin/env python3
"""Decode bounded etnaviv completion observations; never infer GPU start times."""
import argparse
import json
import pathlib
import struct

HEADER_STRUCT = struct.Struct('<8s8I20Q')
RECORD_STRUCT = struct.Struct('<20Q3i5I6i2I')
HEADER_FIELDS = '''magic version header_size record_size pid capacity pending_limit poll_us duration_ms
started_ns deadline_ns updated_ns seen record_drops pending_drops dup_failures query_errors completed bounded
ready_first deadline_canceled stop_canceled invalid_metadata submit_failed io_error peak_pending dup_opened dup_closed written'''.split()
RECORD_FIELDS = '''sequence intercept_ns entry_ns exit_ns enqueue_ns dup_begin_ns dup_end_ns first_poll_begin_ns
first_poll_end_ns last_busy_begin_ns last_busy_end_ns ready_begin_ns ready_end_ns final_ns poll_count busy_count
poll_total_ns max_poll_ns max_poll_gap_ns previous_poll_end_ns pid tid drm_fd fence pipe flags stream_size nr_bos
submit_result submit_errno copy_errno dup_errno query_result query_errno status reserved'''.split()
STATUS = {1: 'bounded_completion_or_retirement', 2: 'ready_on_first_query', 3: 'query_error',
          4: 'dup_failed', 5: 'invalid_metadata', 6: 'submit_failed', 7: 'deadline_canceled', 8: 'stop_canceled'}


def require(value, message):
    if not value:
        raise ValueError(message)


def decode(path, allow_incomplete_tail=False):
    path = pathlib.Path(path)
    data = path.read_bytes()
    require(len(data) >= HEADER_STRUCT.size, 'truncated header')
    h = dict(zip(HEADER_FIELDS, HEADER_STRUCT.unpack_from(data)))
    require(h['magic'] == b'ETNACV1\0', 'wrong magic')
    require(h['version'] == 1 and h['header_size'] == 200 and h['record_size'] == 224, 'unsupported ABI')
    tail_bytes = (len(data)-HEADER_STRUCT.size) % RECORD_STRUCT.size
    require(not tail_bytes or allow_incomplete_tail, 'partial trailing record')
    if tail_bytes:
        data = data[:-tail_bytes]
    require(1 <= h['capacity'] <= 16384 and 1 <= h['pending_limit'] <= 256, 'invalid limits')
    require(1000 <= h['poll_us'] <= 20000 and 1000 <= h['duration_ms'] <= 120000, 'invalid polling/time limits')
    require(h['started_ns'] < h['deadline_ns'] and h['updated_ns'] >= h['started_ns'], 'invalid header time')
    h['magic'] = 'ETNACV1'
    records, sequences = [], set()
    for offset in range(HEADER_STRUCT.size, len(data), RECORD_STRUCT.size):
        r = dict(zip(RECORD_FIELDS, RECORD_STRUCT.unpack_from(data, offset)))
        prefix = f"sequence {r['sequence']}: "
        require(r['sequence'] not in sequences and r['sequence'] < h['capacity'], prefix+'duplicate/out-of-range sequence')
        sequences.add(r['sequence'])
        require(r['pid'] == h['pid'] and r['reserved'] == 0, prefix+'bad process/reserved field')
        require(r['status'] in STATUS, prefix+'unknown status')
        require(0 < r['intercept_ns'] <= r['entry_ns'] <= r['exit_ns'] <= r['enqueue_ns'] <= r['final_ns'], prefix+'bad submit times')
        require(r['busy_count'] <= r['poll_count'], prefix+'bad poll counts')
        require(r['max_poll_ns'] <= r['poll_total_ns'], prefix+'bad poll cost')
        r['status_name'] = STATUS[r['status']]
        r['completion_lower_ns'] = None
        r['completion_upper_ns'] = None
        r['completion_bracket_width_ns'] = None
        if r['status'] in (1, 2):
            require(r['submit_result'] == 0 and r['query_result'] == 0, prefix+'completion after failed call')
            require(r['pipe'] < 4 and r['poll_count'] > 0, prefix+'bad completion metadata')
            require(0 < r['dup_begin_ns'] <= r['dup_end_ns'] <= r['enqueue_ns'] <= r['first_poll_begin_ns'] <= r['first_poll_end_ns'], prefix+'bad dup/query times')
            require(r['ready_begin_ns'] <= r['ready_end_ns'] <= r['final_ns'], prefix+'bad ready bracket')
            require(r['previous_poll_end_ns'] == r['ready_end_ns'], prefix+'last query mismatch')
            r['completion_upper_ns'] = r['ready_end_ns']
            if r['status'] == 1:
                require(r['busy_count'] > 0 and r['poll_count'] == r['busy_count']+1, prefix+'missing busy observation')
                require(r['first_poll_begin_ns'] <= r['last_busy_begin_ns'] <= r['last_busy_end_ns'] < r['ready_begin_ns'], prefix+'bad busy/ready order')
                # The test occurs somewhere within each syscall bracket. A fence
                # may signal before the busy ioctl returns: busy EXIT is unsafe.
                r['completion_lower_ns'] = r['last_busy_begin_ns']
                r['completion_bracket_width_ns'] = r['ready_end_ns']-r['last_busy_begin_ns']
            else:
                require(r['busy_count'] == 0 and r['poll_count'] == 1 and not r['last_busy_begin_ns'] and not r['last_busy_end_ns'], prefix+'invalid first-ready state')
        r['join_key'] = [r['pid'], r['pipe'], r['fence']]
        r['submit_call_ns'] = r['exit_ns']-r['entry_ns']
        r['pre_submit_helper_ns'] = r['entry_ns']-r['intercept_ns']
        r['post_submit_to_enqueue_ns'] = r['enqueue_ns']-r['exit_ns']
        records.append(r)
    require(len(records) <= h['capacity'] and h['written'] <= len(records)+(1 if tail_bytes else 0), 'record count mismatch or truncated snapshot')
    require(h['dup_closed'] <= h['dup_opened'], 'invalid FD accounting')
    warnings = []
    if tail_bytes:
        warnings.append(f'ignored incomplete live-copy tail: {tail_bytes} bytes; steady-window coverage must be checked against submit trace')
    for key in ('record_drops', 'pending_drops', 'dup_failures', 'query_errors', 'invalid_metadata', 'submit_failed', 'io_error'):
        if h[key]:
            warnings.append(f"{key}={h[key]}")
    if h['written'] != len(records):
        warnings.append('live snapshot: header precedes final complete records')
    if h['dup_opened'] != h['dup_closed']:
        warnings.append('snapshot contains outstanding duplicate FDs; final cleanup not established by this file')
    return {'file': str(path), 'header': h, 'records': records, 'warnings': warnings, 'ignored_tail_bytes': tail_bytes,
            'interpretation': 'Busy-to-ready bounds completion/retirement of a known successful submission. First-ready is upper-bound only. Zero may include an error-finished or already-retired fence. No GPU-start or pure-execution measurement.'}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('files', nargs='+')
    parser.add_argument('--output')
    parser.add_argument('--allow-incomplete-tail', action='store_true')
    args = parser.parse_args()
    result = {'traces': [decode(path, args.allow_incomplete_tail) for path in args.files]}
    text = json.dumps(result, indent=2)
    if args.output:
        pathlib.Path(args.output).write_text(text+'\n', encoding='utf-8')
    else:
        print(text)
