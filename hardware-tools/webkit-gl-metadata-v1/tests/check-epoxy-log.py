#!/usr/bin/env python3
"""Validate the isolated fake-provider probe's recorded metadata; no GPU access."""
import json
import pathlib
import sys

directory = pathlib.Path(sys.argv[1])
files = list(directory.glob('mirror-webkit-gl-metadata-v1-*.jsonl'))
assert files, 'test-enabled helper did not write metadata'
path = max(files, key=lambda item: item.stat().st_mtime_ns)
records = [json.loads(line) for line in path.read_text().splitlines()]
draws = [record for record in records if record.get('type') == 'draw']
assert len(draws) == 5, f'expected five intercepted draws, got {len(draws)}'
assert [r['call'] for r in draws] == ['glDrawArrays', 'glDrawArrays', 'glDrawElements', 'glDrawArrays', 'glDrawArrays']
a, b = draws[0]['context'], draws[2]['context']
assert a and b and a != b
assert [r['context'] for r in draws] == [a, a, b, a, a], 'failed binding or switching lost context identity'
assert [r['viewport'] for r in draws] == [[4, 7, 1080, 1920], [4, 7, 1080, 1920], [0, 0, 640, 480], [4, 7, 1080, 1920], [5, 6, 1080, 1920]]
assert [r['program'] for r in draws] == [77, 77, 0, 77, 77], 'new context inherited another context program'
assert [r['fbo'] for r in draws] == [23, 23, 0, 23, 23]
assert [r['external_oes_units'] for r in draws] == [2, 2, 0, 2, 2]
assert [r['scissor_enabled'] for r in draws] == [True, True, False, True, True]
assert [r['count'] for r in draws] == [6, 9, 6, 3, 12]
for r in draws:
    assert r['known'] & 1, 'viewport setter was not tracked'
    assert r['target_known'] == 0, 'unobserved attachment allocation must remain unknown'
    if 'entry_ns' in r:
        assert 0 < r['entry_ns'] <= r['exit_ns'] <= r['ns']
summary = [r for r in records if r.get('type') == 'summary'][-1]
for key in ['dropped', 'unknown_context_draws', 'table_drops', 'source_failures', 'io_error']:
    assert summary[key] == 0, (key, summary[key])
assert summary['draws'] == 5
print(json.dumps({'metadata_coverage': 'passed', 'file': str(path), 'draws': len(draws), 'contexts': [a, b], 'context_switch_and_failed_bind': 'passed'}))
