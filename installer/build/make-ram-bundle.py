#!/usr/bin/env python3
"""Package a checked local UMS build and verified reference inputs for one RAM-only boot."""
import argparse
import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
from build_contract import ADDRESSES, REFERENCES, REFERENCE_REV, VARIANTS, require, sha, verify_input, validate_build


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--workspace', type=Path, required=True)
    parser.add_argument('--build-directory', type=Path, required=True)
    parser.add_argument('--variant', choices=VARIANTS, required=True)
    parser.add_argument('--spl', type=Path, required=True)
    parser.add_argument('--reference-boot0', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    workspace = args.workspace.resolve(strict=True)
    output = args.output.resolve()
    require(not output.exists(), 'Use a fresh bundle directory')
    verify_input(args.spl, 'spl_0-60k.img')
    verify_input(args.reference_boot0, 'mmcblk2boot0.img')
    manifest = validate_build(args.build_directory, args.variant)
    extractor = workspace / 'scripts/extract-boot-components.py'
    committed = subprocess.check_output(['git', '-C', str(workspace), 'show', f'{REFERENCE_REV}:scripts/extract-boot-components.py'])
    require(extractor.read_bytes() == committed, 'Reference FIT extractor differs from pinned source')
    spec = importlib.util.spec_from_file_location('pinned_fit_extractor', extractor)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    base, components = module.read_fit_components(args.reference_boot0.read_bytes())
    require(base == 0x60000, 'Unexpected reference FIT offset')
    output.mkdir(parents=True)
    shutil.copyfile(args.spl, output / 'spl_0-60k.img')
    for name in ('atf.bin', 'tee.bin', 'fdt.dtb'):
        (output / name).write_bytes(components[name][1])
        verify_input(output / name, name)
    for source, name in [('uboot/u-boot.bin', 'u-boot.bin'), ('shim/shim.imx', 'shim.imx'), ('manifest.json', 'build-evidence.json')]:
        shutil.copyfile(args.build_directory / source, output / name)
        if source in manifest['outputs']:
            require(sha(output / name) == manifest['outputs'][source]['sha256'], f'Build changed while copying: {source}')
    require(json.loads((output / 'build-evidence.json').read_text(encoding='utf-8')) == manifest, 'Build manifest changed while copying')
    verify_input(output / 'spl_0-60k.img', 'spl_0-60k.img')
    region, writable, bootcmd = VARIANTS[args.variant]
    names = ['spl_0-60k.img', *ADDRESSES]
    record = {'schema': 'family-mirror-ram-bundle-v1', 'model': 'lululemon Mirror V1.1',
              'variant': args.variant, 'region': region, 'writable': writable, 'boot_command': bootcmd,
              'payloads': {name: {'bytes': (output / name).stat().st_size, 'sha256': sha(output / name),
                                  'ram_address': ADDRESSES.get(name)} for name in names},
              'build_evidence': {'path': 'build-evidence.json', 'sha256': sha(output / 'build-evidence.json')},
              'reference_commit': manifest['reference_commit'], 'uboot_commit': manifest['uboot_commit'],
              'imx_mkimage_commit': manifest['imx_mkimage_commit'], 'hardware_tested': False,
              'expected_next_check': 'Independently identify UMS disk, capacity, region and write-protection before backup or installation.'}
    target = output / 'ram-manifest.json'
    target.write_text(json.dumps(record, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'manifest': str(target), 'sha256': sha(target), 'variant': args.variant,
                      'hardware_contacted': False}, indent=2))


if __name__ == '__main__':
    main()
