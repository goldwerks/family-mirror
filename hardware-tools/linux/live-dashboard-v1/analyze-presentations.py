#!/usr/bin/env python3
"""Read-only live-dashboard HW presentation audit. No device/network access."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import statistics
import sys

PREFIX = 'MIRROR_LIVE_DASHBOARD_V1 '
UI_PREFIX = 'MIRROR_LIVE_UI_V1 '
COLUMNS = ['commit_seq', 'native_generation', 'seconds', 'nanoseconds', 'flags']


def quantile(values, fraction):
    ordered = sorted(values)
    if not ordered:
        return None
    index = (len(ordered) - 1) * fraction
    low = math.floor(index)
    high = math.ceil(index)
    return ordered[low] + (ordered[high] - ordered[low]) * (index - low)


def intervals_summary(values_ms, refresh_hz, expected_fps):
    if not values_ms:
        return None
    period = 1000 / refresh_hz
    bins = {}
    residuals = []
    for value in values_ms:
        vblanks = max(1, round(value / period))
        label = str(vblanks) if vblanks < 7 else '7_or_more'
        bins[label] = bins.get(label, 0) + 1
        residuals.append(abs(value - vblanks * period))
    return {
        'count': len(values_ms), 'mean_ms': statistics.mean(values_ms),
        'median_ms': statistics.median(values_ms), 'p95_ms': quantile(values_ms, .95),
        'p99_ms': quantile(values_ms, .99), 'min_ms': min(values_ms), 'max_ms': max(values_ms),
        'standard_deviation_ms': statistics.pstdev(values_ms),
        'nearest_refresh_intervals_histogram': bins,
        'max_residual_from_nearest_refresh_interval_ms': max(residuals),
        'intervals_over_twice_nominal_video_period': sum(x > 2000 / expected_fps for x in values_ms),
    }


def records_from_text(text):
    records = []
    for number, line in enumerate(text.splitlines(), 1):
        prefix = PREFIX if PREFIX in line else UI_PREFIX if UI_PREFIX in line else None
        if prefix is None:
            continue
        payload = line.split(prefix, 1)[1]
        try:
            record = json.loads(payload)
        except json.JSONDecodeError as error:
            raise ValueError(f'Truncated/invalid compositor JSON at line {number}: {error}') from error
        if not isinstance(record, dict):
            raise ValueError(f'Non-object compositor record at line {number}')
        if prefix == UI_PREFIX:
            if record.get('event') != 'failure':
                continue
            record = {**record, 'source': 'live_UI_bridge'}
        records.append(record)
    return records


def stable_segments(start, end, exclusions):
    segments = [(start, end)]
    for left, right in sorted(exclusions):
        if not math.isfinite(left) or not math.isfinite(right) or right <= left:
            raise ValueError('Every exclusion must be finite START:END with END > START')
        result = []
        for begin, finish in segments:
            if right <= begin or left >= finish:
                result.append((begin, finish))
            else:
                if begin < left:
                    result.append((begin, left))
                if right < finish:
                    result.append((right, finish))
        segments = result
    return segments


def analyze(records, start, end, exclusions=(), expected_fps=24.0, controls_verified=False,
            controlled_stop_verified=False, external_stop_elapsed=None, teardown_verified=False):
    if not all(math.isfinite(x) for x in (start, end, expected_fps)) or start < 5 or end <= start or expected_fps <= 0:
        raise ValueError('Require finite END > START >= 5 and positive expected FPS')
    geometry = [r for r in records if r.get('event') == 'geometry_ready']
    dumps = [r for r in records if r.get('event') == 'presentation_samples']
    if len(geometry) != 1 or len(dumps) != 1:
        raise ValueError('Need exactly one geometry_ready and one raw presentation_samples dump; do not combine runs')
    dump = dumps[0]
    if dump.get('columns') != COLUMNS:
        raise ValueError('Unexpected presentation sample columns')
    origin = geometry[0]['monotonic_ns']
    refresh_hz = geometry[0]['refresh_millihz'] / 1000
    if not isinstance(origin, int) or refresh_hz <= 0:
        raise ValueError('Invalid monotonic origin or refresh rate')
    samples = []
    previous = None
    for row in dump['rows']:
        if not isinstance(row, list) or len(row) != 5 or any(type(x) is not int for x in row):
            raise ValueError('Malformed raw presentation row')
        commit, generation, seconds, nanoseconds, flags = row
        if commit < 0 or generation <= 0 or not 0 <= nanoseconds < 1_000_000_000:
            raise ValueError('Invalid presentation row value')
        if flags & 6 != 6:
            raise ValueError('Presentation lacks both HW_CLOCK and HW_COMPLETION')
        stamp = seconds * 1_000_000_000 + nanoseconds
        advancing = False  # A trailing-ring first row has no known predecessor.
        if previous:
            if stamp <= previous['ns'] or commit <= previous['commit'] or generation < previous['generation']:
                raise ValueError('Non-monotonic presentation timestamp/commit/generation')
            advancing = generation > previous['generation']
        sample = {'commit': commit, 'generation': generation, 'ns': stamp,
                  'elapsed': (stamp-origin)/1e9, 'advancing': advancing}
        samples.append(sample)
        previous = sample
    if len(samples) < 3:
        raise ValueError('Insufficient raw samples')
    if samples[0]['elapsed'] >= start or samples[-1]['elapsed'] < end:
        raise ValueError(f'Requested {start}..{end}s not fully covered with predecessor: raw ring covers '
                         f"{samples[0]['elapsed']:.6f}..{samples[-1]['elapsed']:.6f}s")
    failures = [r for r in records if r.get('event') == 'failure']
    verified_teardown = []
    blocking_failures = []
    preceding_progress = None
    teardown_reasons = {'waylandsink_area_surface_disappeared', 'live_UI_unmapped',
                        'selected_video_surface_disappeared'}
    if external_stop_elapsed is not None and (not math.isfinite(external_stop_elapsed) or external_stop_elapsed < end):
        raise ValueError('External stop must be finite and no earlier than requested window end')
    for record in records:
        if record.get('event') in ('progress', 'complete', 'aborted_before_bounded_completion'):
            preceding_progress = record
        if record.get('event') != 'failure':
            continue
        verified = (controlled_stop_verified and teardown_verified and external_stop_elapsed is not None
                    and record.get('reason') in teardown_reasons
                    and preceding_progress is not None
                    and preceding_progress.get('elapsed_s', -1) >= end
                    and preceding_progress.get('kms_verified') is True)
        if verified:
            verified_teardown.append({**record, 'preceding_progress_elapsed_s': preceding_progress['elapsed_s'],
                                      'preceding_progress_kms_verified': True})
        else:
            blocking_failures.append(record)
    complete = [r for r in records if r.get('event') == 'complete']
    stopped = [r for r in records if r.get('event') == 'aborted_before_bounded_completion']
    terminal = complete or stopped
    # fail() marks ended before cleanup during a controlled surface teardown, so
    # this path has no complete/aborted report. Only qualify the earlier window.
    controlled_teardown_end = bool(
        not terminal and verified_teardown and not blocking_failures
        and controlled_stop_verified and teardown_verified and external_stop_elapsed is not None
        and dump.get('termination') == 'ended_before_shutdown')
    termination_ok = (len(complete) == 1 or (controlled_stop_verified and len(stopped) == 1)
                      or controlled_teardown_end)
    kms_ok = controlled_teardown_end or bool(terminal and terminal[0].get('kms_verified'))
    segments = stable_segments(start, end, exclusions)
    output_segments, all_intervals = [], []
    total_interval_count = 0
    total_span_ns = 0
    missed = duplicates = total_unique = 0
    for begin, finish in segments:
        selected = [r for r in samples if begin <= r['elapsed'] <= finish]
        advancing = [r for r in selected if r['advancing']]
        if len(advancing) < 2:
            raise ValueError(f'Fewer than two advancing video presentations in segment {begin}..{finish}s')
        spans = [(b['ns']-a['ns'])/1e6 for a, b in zip(advancing, advancing[1:])]
        skipped = sum(b['generation']-a['generation']-1 for a, b in zip(advancing, advancing[1:]))
        span_ns = advancing[-1]['ns']-advancing[0]['ns']
        count = len(advancing)-1
        duplicate = len(selected)-len(advancing)
        output_segments.append({
            'requested_start_s': begin, 'requested_end_s': finish,
            'first_advancing_elapsed_s': advancing[0]['elapsed'], 'last_advancing_elapsed_s': advancing[-1]['elapsed'],
            'advancing_presentations': len(advancing), 'duplicate_native_generation_presentations': duplicate,
            'all_presentations': len(selected), 'observed_span_s': span_ns/1e9,
            'unique_advancing_video_fps': count*1e9/span_ns,
            'skipped_input_generations_between_advancing_presentations': skipped,
            'generation_first': advancing[0]['generation'], 'generation_last': advancing[-1]['generation'],
            'intervals': intervals_summary(spans, refresh_hz, expected_fps),
        })
        total_interval_count += count
        total_span_ns += span_ns
        missed += skipped
        duplicates += duplicate
        total_unique += len(advancing)
        all_intervals.extend(spans)
    if not output_segments:
        raise ValueError('Exclusions remove the entire requested window')
    return {
        'schema': 'mirror-live-presentation-analysis-v1',
        'qualified': bool(controls_verified and not blocking_failures and termination_ok and kms_ok),
        'qualification_scope': 'selected_stable_measurement_window_only',
        'whole_bounded_run_success': bool(len(complete) == 1 and not failures),
        'controlled_teardown_without_terminal_report': controlled_teardown_end,
        'controls_verified_by_caller': controls_verified,
        'controlled_stop_verified_by_caller': controlled_stop_verified,
        'completed_bounded_run': len(complete) == 1,
        'termination': dump.get('termination', 'original_bounded_completion_only_schema'),
        'external_stop_elapsed_s_supplied_by_caller': external_stop_elapsed,
        'post_window_controlled_teardown_verified_by_caller': teardown_verified,
        'failure_records': failures,
        'measurement_blocking_failures': blocking_failures,
        'verified_post_window_teardown_failures': verified_teardown,
        'raw_coverage_elapsed_s': [samples[0]['elapsed'], samples[-1]['elapsed']],
        'raw_count': len(samples), 'ring_capacity': dump.get('trailing_ring_capacity'),
        'geometry_origin_monotonic_ns': origin, 'refresh_hz': refresh_hz,
        'requested_window_elapsed_s': [start, end], 'explicit_exclusions_elapsed_s': list(exclusions),
        'unique_advancing_video_fps': total_interval_count*1e9/total_span_ns,
        'advancing_presentations': total_unique, 'analyzed_interval_count': total_interval_count,
        'analyzed_span_s_excluding_cross_segment_gaps': total_span_ns/1e9,
        'duplicate_native_generation_presentations_excluded': duplicates,
        'skipped_input_generations_between_advancing_presentations': missed,
        'intervals': intervals_summary(all_intervals, refresh_hz, expected_fps),
        'segments': output_segments,
        'limits': [
            'Counts advancing damaged video-buffer attachment generations, not decoded PTS or pixel identity.',
            'UI-only/repeated native-generation presentations are excluded; gaps across exclusions are never joined.',
            'HW_CLOCK and HW_COMPLETION prove hardware presentation timestamps, not direct scanout or GPU execution duration.',
            '60Hz presentation of24fps video naturally alternates approximately33/50ms; interval variation alone is not a dropped-frame count.',
            'No pause detection is inferred from slow intervals. Caller must exclude known pause/rate/control tests and their settling periods.',
            'Player elapsed_s has a different origin; do not pass it as geometry-relative control time without a verified offset.',
            'Failure records lack individual timestamps; teardown exemptions need caller evidence plus record ordering after a progress report beyond the analyzed window.',
        ],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('log', type=Path)
    parser.add_argument('--start', type=float, default=80)
    parser.add_argument('--end', type=float, default=150)
    parser.add_argument('--exclude', action='append', default=[], metavar='START:END',
                        help='Known control/pause+settling interval, seconds relative to geometry_ready')
    parser.add_argument('--expected-fps', type=float, default=24)
    parser.add_argument('--controls-verified', action='store_true',
                        help='Caller verified no unexcluded pause/rate/style tests in analyzed segments')
    parser.add_argument('--controlled-stop-verified', action='store_true',
                        help='Caller verifies cleanup was intentional; retains aborted status, qualifies only the stable measurement window')
    parser.add_argument('--external-stop-elapsed', type=float,
                        help='Externally evidenced controlled-stop time relative to geometry_ready')
    parser.add_argument('--teardown-verified', action='store_true',
                        help='Caller verifies allowlisted post-window surface teardown was caused by that stop')
    args = parser.parse_args()
    try:
        exclusions = [tuple(map(float, value.split(':'))) for value in args.exclude]
        if any(len(item) != 2 for item in exclusions):
            raise ValueError('Exclusions require START:END')
        raw = args.log.read_bytes()
        result = analyze(records_from_text(raw.decode('utf-8')), args.start, args.end, exclusions,
                         args.expected_fps, args.controls_verified, args.controlled_stop_verified,
                         args.external_stop_elapsed, args.teardown_verified)
        result['source_sha256'] = hashlib.sha256(raw).hexdigest()
        result['source_path'] = str(args.log.resolve())
        print(json.dumps(result, indent=2, allow_nan=False))
        return 0 if result['qualified'] else 2
    except (OSError, UnicodeError, ValueError, KeyError, TypeError) as error:
        print(json.dumps({'qualified': False, 'error': str(error)}))
        return 2


if __name__ == '__main__':
    sys.exit(main())
