#!/usr/bin/env python3
"""Package the four checked builds from run-builds.py; no device access."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
from build_contract import VARIANTS, require, sha


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--workspace', type=Path, required=True)
    parser.add_argument('--build-set', type=Path, required=True)
    parser.add_argument('--spl', type=Path, required=True)
    parser.add_argument('--reference-boot0', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    record = json.loads(args.build_set.read_text(encoding='utf-8'))
    require(record.get('schema') == 'family-mirror-build-set-v1', 'Wrong build-set schema')
    records = record.get('results', [])
    require(len(records) == 4 and {item.get('variant') for item in records} == set(VARIANTS),
            'Expected exactly one checked build for each of the four variants')
    require(not args.output.exists(), 'Use a fresh bundle output directory')
    workspace = args.workspace.resolve(strict=True)
    for item in records:
        directory = Path(item['build_directory']).resolve(strict=True)
        require(workspace / 'build' in directory.parents, 'Build directory is not inside this workspace/build')
        require(sha(directory / 'manifest.json') == item['build_manifest_sha256'], 'Build-set manifest hash mismatch')
    args.output.mkdir(parents=True)
    for item in records:
        subprocess.run([sys.executable, '-B', str(Path(__file__).with_name('make-ram-bundle.py')),
                        '--workspace', str(workspace), '--build-directory', item['build_directory'],
                        '--variant', item['variant'], '--spl', str(args.spl.resolve(strict=True)),
                        '--reference-boot0', str(args.reference_boot0.resolve(strict=True)),
                        '--output', str(args.output / item['variant'])], check=True)


if __name__ == '__main__':
    main()
