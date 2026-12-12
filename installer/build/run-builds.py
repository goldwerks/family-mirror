#!/usr/bin/env python3
"""Run the original four offline build variants and verify their output records."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
from build_contract import INPUTS, VARIANTS, require, sha, validate_build, REFERENCE_REV, UBOOT_REV, MKIMAGE_REV


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--workspace', type=Path, required=True)
    parser.add_argument('--toolchain-bin', type=Path, required=True)
    parser.add_argument('--jobs', type=int, default=4)
    parser.add_argument('--variant', choices=['all', *VARIANTS], default='all')
    args = parser.parse_args()
    require(1 <= args.jobs <= 32, 'Jobs must be between 1 and 32')
    workspace = args.workspace.resolve(strict=True)
    for name, digest in INPUTS.items():
        require(sha(workspace / name) == digest, f'Workspace overlay differs: {name}')
    for relative, revision in [('.', REFERENCE_REV), ('vendor/uboot-imx-android-10', UBOOT_REV), ('vendor/nxp-imx-mkimage', MKIMAGE_REV)]:
        actual = subprocess.check_output(['git', '-C', str(workspace / relative), 'rev-parse', 'HEAD'], text=True).strip()
        require(actual == revision, f'Unexpected checkout revision: {relative}')
        subprocess.run(['git', '-C', str(workspace / relative), 'diff', '--exit-code', revision, '--'], check=True)
    variants = list(VARIANTS) if args.variant == 'all' else [args.variant]
    results = []
    for variant in variants:
        region, writable, _ = VARIANTS[variant]
        existing = set((workspace / 'build').glob('linux-*/manifest.json'))
        builder = 'build-linux-install-userarea.py' if writable else 'build-linux-backup.py'
        command = [sys.executable, '-B', str(workspace / 'scripts' / builder), '--toolchain-bin', str(args.toolchain_bin.resolve(strict=True)), '--jobs', str(args.jobs)]
        if not writable:
            command += ['--region', region]
        subprocess.run(command, check=True)
        created = set((workspace / 'build').glob('linux-*/manifest.json')) - existing
        require(len(created) == 1, 'Expected exactly one new build manifest')
        path = created.pop()
        validate_build(path.parent, variant)
        results.append({'variant': variant, 'build_directory': str(path.parent), 'build_manifest_sha256': sha(path)})
    # Never replace a prior record; individual build directories remain independent.
    import uuid
    receipt = workspace / 'build' / f'family-mirror-builds-{uuid.uuid4().hex}.json'
    receipt.write_text(json.dumps({'schema': 'family-mirror-build-set-v1', 'results': results,
                                  'device_tested': False}, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'receipt': str(receipt), 'results': results}, indent=2))


if __name__ == '__main__':
    main()
