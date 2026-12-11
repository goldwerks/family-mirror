#!/usr/bin/env python3
"""Validate synthetic output from test-caps, not a real device."""
import json
import sys

rows = [json.loads(line) for line in sys.stdin if line.strip()]
assert len(rows) == 9
assert rows[0]['summary']['present_pipes'] == 1
assert rows[0]['summary']['signals'] == 3
assert rows[0]['summary']['signal_name_matches'] == {'CYCLE': 2, 'IDLE': 1, 'STALL': 1}
assert rows[0]['pipes'][0]['domains'][0]['name'] == 'HI"test\\'
assert rows[1]['pipes'][0]['domains'][0]['signal_error']['errno'] != 0
assert rows[2]['pipes'][0]['domain_error']['errno'] != 0
assert rows[3]['pipes'][0]['domains'][0]['signal_error']['context'] == 'PM_QUERY_SIG'
assert rows[4]['pipes'][0]['domain_error']['errno'] != 0
assert 'fatal_error' in rows[5] and 'fatal_error' in rows[6]
assert rows[7]['summary']['signals'] == 3
assert rows[8]['pipes'][0]['domains'][0]['signals'][0]['name'] == 'X' * 64
assert rows[8]['pipes'][0]['domains'][0]['signals'][0]['name_nul_terminated'] is False
print('PASS: nine synthetic JSON/error/iterator cases; no device access')
