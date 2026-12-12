#!/usr/bin/env python3
"""Create a fresh pinned Linux build workspace; does not install tools or contact hardware."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
from build_contract import INPUTS, REFERENCE_REV, UBOOT_REV, MKIMAGE_REV, require, sha


def checkout(source, revision, destination):
    destination.mkdir(parents=True, exist_ok=False)
    subprocess.run(['git', 'init', '--quiet', str(destination)], check=True)
    subprocess.run(['git', '-C', str(destination), 'remote', 'add', 'origin', str(source)], check=True)
    subprocess.run(['git', '-C', str(destination), 'fetch', '--depth', '1', 'origin', revision], check=True)
    subprocess.run(['git', '-C', str(destination), '-c', 'core.autocrlf=false', 'checkout', '--detach', 'FETCH_HEAD'], check=True)
    actual = subprocess.check_output(['git', '-C', str(destination), 'rev-parse', 'HEAD'], text=True).strip()
    require(actual == revision, f'Wrong checked-out revision: {destination}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--research', default='https://github.com/jmurzy/mirror1.1.git', help='Pinned upstream URL or existing local Git repository')
    parser.add_argument('--uboot', default='https://github.com/nxp-imx/uboot-imx.git')
    parser.add_argument('--mkimage', default='https://github.com/nxp-imx/imx-mkimage.git')
    args = parser.parse_args()
    output = args.output.resolve()
    require(not output.exists(), 'Use a fresh output directory; existing work is not overwritten')
    here = Path(__file__).resolve().parent
    for name, digest in INPUTS.items():
        require(sha(here / name) == digest, f'Original build source changed: {name}')
    checkout(args.research, REFERENCE_REV, output)
    checkout(args.uboot, UBOOT_REV, output / 'vendor/uboot-imx-android-10')
    checkout(args.mkimage, MKIMAGE_REV, output / 'vendor/nxp-imx-mkimage')
    for name in INPUTS:
        target = output / name
        require(not target.exists(), f'Unexpected upstream collision: {name}')
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(here / name, target)
    receipt = {'schema': 'family-mirror-build-workspace-v1', 'reference_commit': REFERENCE_REV,
               'uboot_commit': UBOOT_REV, 'imx_mkimage_commit': MKIMAGE_REV, 'local_overlay': INPUTS,
               'tools_installed': False, 'hardware_contacted': False}
    (output / 'family-mirror-workspace.json').write_text(json.dumps(receipt, indent=2) + '\n', encoding='utf-8')
    print(f'Prepared pinned workspace: {output}')
    print('Compile in Linux x86_64 with the documented preinstalled toolchain; no hardware was accessed.')


if __name__ == '__main__':
    main()
