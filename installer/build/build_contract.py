"""Shared offline build contract. No USB, raw disks, installs or network calls."""
import hashlib
import importlib.util
import json
import stat
from pathlib import Path

REFERENCE_REV = '2f48c62a6576f27bc0da5f26ce1f54d8a69ddde5'
UBOOT_REV = 'd26632454196662187c2562e404655fa88eea4cb'
MKIMAGE_REV = '1b577853ae1afe1f26cdef27548da52fb424af48'
VARIANTS = {
    'readonly-UserArea': ('UserArea', False, 'ums 0 mmc 2'),
    'readonly-Boot0': ('Boot0', False, 'ums 0 mmc 2.1:0'),
    'readonly-Boot1': ('Boot1', False, 'ums 0 mmc 2.2:0'),
    'writable-UserArea': ('UserArea', True, 'ums 0 mmc 2.0:0'),
}
INPUTS = {
    'scripts/build-linux-backup.py': 'a8311976066e0d38df6b1ca129f3b07567db0c0d88f5b44416013d35bd0e70be',
    'scripts/build-linux-install-userarea.py': '344b0bfb1f8105d6a364a4b04284a93df609d42b7494b4fe0f9638d6ff8a116d',
    'scripts/verify-linux-shim.py': '804ff918071b910b49995997919f9d44d7f2f6802e3d0783d68451d5568cb014',
    'patches/uboot-backup-ums-readonly.patch': 'f46f1bb4413273b5ff1751bc9e1ebf8e34b85fdc14fab2f741bd6d9b26044d47',
}
REFERENCES = {
    'spl_0-60k.img': (393216, '2b46eb4059d59bfd60df1d8f159a27de84fbe6ca91c140b26ffe6dad7368daad'),
    'mmcblk2boot0.img': (4194384, '5d02ce60d2ea095fafb87bcb0b893cc81785bff738ef147220350de0deaae83e'),
    'atf.bin': (45552, '4c881c3e6c8936c883ba0c60a40f1c2bf3136a483e026f414da3eee1f26fc2b4'),
    'tee.bin': (1420560, 'ae58ee74c5ab118fa2034c263bc925172232175a907c407789b546ba9eef1c1d'),
    'fdt.dtb': (35632, 'd6f8dc9aac1dcbf8fe7733f8d8b9c5fd8e7cbae56718f862c641ce2609b5e619'),
}
ADDRESSES = {'atf.bin': '0x00920000', 'tee.bin': '0xbe000000',
             'u-boot.bin': '0x40200000', 'fdt.dtb': '0x43000000', 'shim.imx': '0x40000000'}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def regular(path):
    path = Path(path)
    require(not path.is_symlink() and stat.S_ISREG(path.stat().st_mode), f'Not a regular non-symlink file: {path}')
    return path


def contained_file(root, relative):
    require(isinstance(relative, str) and relative and '\\' not in relative and ':' not in relative,
            'Invalid relative path')
    parts = Path(relative).parts
    require(not relative.startswith('/') and not Path(relative).is_absolute() and '..' not in parts, 'Path escapes build directory')
    root = Path(root).resolve(strict=True)
    path = root.joinpath(*parts)
    require(root in path.resolve(strict=True).parents, 'Path escapes build directory')
    for parent in [path, *path.parents]:
        if parent == root:
            break
        require(not parent.is_symlink(), 'Symlinked build path')
    return regular(path)


def sha(path):
    with regular(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def verify_input(path, name):
    length, digest = REFERENCES[name]
    require(regular(path).stat().st_size == length and sha(path) == digest, f'Reference mismatch: {name}')


def validate_build(build, variant):
    """Validate original builder output, not arbitrary user-selected firmware."""
    root = Path(build).resolve(strict=True)
    manifest = json.loads(regular(root / 'manifest.json').read_text(encoding='utf-8'))
    region, writable, command = VARIANTS[variant]
    require(manifest.get('status') == 'built-and-statically-checked-not-device-tested', 'Build did not pass checks')
    require(manifest.get('reference_commit') == REFERENCE_REV and manifest.get('uboot_commit') == UBOOT_REV
            and manifest.get('imx_mkimage_commit') == MKIMAGE_REV, 'Wrong source revisions')
    require(manifest.get('region') == region and manifest.get('boot_command') == command, 'Wrong UMS region')
    if writable:
        require(manifest.get('profile') == 'InstallUserAreaWritable' and manifest.get('writable') is True
                and manifest.get('storage_implementation') == 'pinned-upstream-writable-verified-byte-identical',
                'Wrong writable profile')
    else:
        require(manifest.get('writable', False) is False and not manifest.get('profile'), 'Writable backup build rejected')
    builder = 'scripts/build-linux-install-userarea.py' if writable else 'scripts/build-linux-backup.py'
    for name in (builder, 'scripts/verify-linux-shim.py'):
        require(manifest.get('inputs', {}).get(name) == INPUTS[name], f'Unreviewed builder: {name}')
    if not writable:
        require(manifest.get('applied_patches', {}).get('uboot-backup-ums-readonly.patch') == INPUTS['patches/uboot-backup-ums-readonly.patch'],
                'Read-only UMS patch not verified')
    outputs = manifest.get('outputs', {})
    require(isinstance(outputs, dict) and {'uboot/.config', 'uboot/u-boot', 'uboot/u-boot.bin', 'shim/shim.bin', 'shim/shim.imx'} <= outputs.keys(),
            'Incomplete build outputs')
    for name, record in outputs.items():
        path = contained_file(root, name)
        require(path.stat().st_size == record['bytes'] and sha(path) == record['sha256'], f'Build output changed: {name}')
    config = contained_file(root, 'uboot/.config').read_text().splitlines()
    for line in ('CONFIG_ENV_IS_NOWHERE=y', '# CONFIG_ENV_IS_IN_MMC is not set', '# CONFIG_CMD_SAVEENV is not set',
                 'CONFIG_USE_BOOTCOMMAND=y', 'CONFIG_BOOTDELAY=0', f'CONFIG_BOOTCOMMAND="{command}"',
                 'CONFIG_FASTBOOT_UUU_SUPPORT=y', 'CONFIG_SYS_TEXT_BASE=0x40200000',
                 'CONFIG_FASTBOOT_BUF_ADDR=0x42800000', 'CONFIG_FASTBOOT_BUF_SIZE=0x800000'):
        require(line in config, f'Unexpected build configuration: {line}')
    verifier = Path(__file__).resolve().parent / 'scripts/verify-linux-shim.py'
    require(sha(verifier) == INPUTS['scripts/verify-linux-shim.py'], 'Shim verifier source changed')
    spec = importlib.util.spec_from_file_location('family_mirror_shim_verifier', verifier)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    layout = module.verify(contained_file(root, 'shim/shim.imx'), contained_file(root, 'shim/shim.bin'))
    require(manifest.get('shim_layout') == layout, 'Shim layout verification mismatch')
    return manifest
