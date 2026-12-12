#!/usr/bin/env python3
"""Test staged app files with an existing exact dependency; install/copy nothing."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys

sys.stdout.reconfigure(encoding='utf-8', errors='replace')

root = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--dependencies', type=Path, required=True, help='Existing node_modules directory')
args = parser.parse_args()
package = args.dependencies.resolve(strict=True) / 'google-auth-library'
metadata = json.loads((package / 'package.json').read_text(encoding='utf-8'))
locked = json.loads((root / 'package-lock.json').read_text(encoding='utf-8'))['packages']['node_modules/google-auth-library']['version']
assert metadata['version'] == locked
entry = (package / metadata['main']).resolve(strict=True)
env = os.environ.copy()
env['MIRROR_RELEASE_TEST_GOOGLE_ENTRY'] = entry.as_uri()
env['NODE_OPTIONS'] = '--import=' + (root / 'release-tools/bootstrap-staged.mjs').as_uri()
tests = [str(p.relative_to(root)) for p in sorted((root / 'test').glob('*.test.mjs'))]
result = subprocess.run(['node', '--test', '--test-reporter=tap', *tests], cwd=root, env=env, text=True, encoding='utf-8', capture_output=True)
summary = {}
for field in ('tests', 'suites', 'pass', 'fail', 'cancelled', 'skipped', 'todo'):
    match = re.search(r'^# ' + field + r' (\d+)$', result.stdout, re.M)
    if match:
        summary[field] = int(match.group(1))
report = {'command': 'node --test', 'dependency_version': locked, 'dependencies_installed_or_copied': False, 'source_under_test': 'staged release', 'exit_code': result.returncode, 'summary': summary}
(root / 'release-tools/test-report.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8', newline='\n')
print(json.dumps(report))
if result.returncode:
    # Only failed-test excerpts are printed; no environment or account store is read.
    print('\n'.join(re.findall(r'not ok .*?(?=\n# Subtest:|\n1\.\.|\Z)', result.stdout, re.S))[-12000:])
    print(result.stderr[-4000:])
raise SystemExit(result.returncode)
