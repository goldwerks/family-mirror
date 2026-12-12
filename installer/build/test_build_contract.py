"""Offline file fixtures only: these are not firmware or hardware tests."""
import copy
import importlib.util
import json
from pathlib import Path
import struct
import tempfile
import unittest

from build_contract import (INPUTS, MKIMAGE_REV, REFERENCE_REV, UBOOT_REV, VARIANTS,
                            contained_file, sha, validate_build)


def make_fixture(root, variant):
    """Create synthetic build output for contract tests, never usable firmware."""
    root.mkdir(parents=True, exist_ok=True)
    region, writable, command = VARIANTS[variant]
    files = {
        'uboot/.config': ('\n'.join([
            'CONFIG_ENV_IS_NOWHERE=y', '# CONFIG_ENV_IS_IN_MMC is not set',
            '# CONFIG_CMD_SAVEENV is not set', 'CONFIG_USE_BOOTCOMMAND=y',
            'CONFIG_BOOTDELAY=0', f'CONFIG_BOOTCOMMAND="{command}"',
            'CONFIG_FASTBOOT_UUU_SUPPORT=y', 'CONFIG_SYS_TEXT_BASE=0x40200000',
            'CONFIG_FASTBOOT_BUF_ADDR=0x42800000', 'CONFIG_FASTBOOT_BUF_SIZE=0x800000']) + '\n').encode(),
        'uboot/u-boot': b'SYNTHETIC TEST FIXTURE - NOT AN ELF OR FIRMWARE',
        'uboot/u-boot.bin': b'NOT FIRMWARE\0' * 8192,
        'shim/shim.bin': b'NOT EXECUTABLE - OFFLINE TEST ONLY',
    }
    payload = files['shim/shim.bin']
    aligned = (len(payload) + 64 + 0x400 + 0x1ff) & ~0x1ff
    image = bytearray(aligned - 0x400 + 0x2000)
    struct.pack_into('<8I', image, 0, 0x412000D1, 0x40000040, 0, 0, 0x40000020,
                     0x40000000, 0x3ffffc00 + aligned, 0)
    struct.pack_into('<3I', image, 32, 0x3ffffc00, aligned + 0x2000 + 0x60, 0)
    image[64:64 + len(payload)] = payload
    files['shim/shim.imx'] = image
    for name, data in files.items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    spec = importlib.util.spec_from_file_location('fixture_verifier', Path(__file__).parent / 'scripts/verify-linux-shim.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    manifest = {
        'status': 'built-and-statically-checked-not-device-tested',
        'reference_commit': REFERENCE_REV, 'uboot_commit': UBOOT_REV,
        'imx_mkimage_commit': MKIMAGE_REV, 'region': region, 'boot_command': command,
        'inputs': dict(INPUTS),
        'applied_patches': {'uboot-backup-ums-readonly.patch': INPUTS['patches/uboot-backup-ums-readonly.patch']},
        'outputs': {name: {'sha256': sha(root / name), 'bytes': len(data)} for name, data in files.items()},
        'shim_layout': module.verify(root / 'shim/shim.imx', root / 'shim/shim.bin'),
    }
    if writable:
        manifest.update(profile='InstallUserAreaWritable', writable=True,
                        storage_implementation='pinned-upstream-writable-verified-byte-identical')
    (root / 'manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
    return manifest


class BuildContractTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='family-mirror-contract-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.variant = 'readonly-Boot0'
        self.manifest = make_fixture(self.root, self.variant)

    def save(self):
        (self.root / 'manifest.json').write_text(json.dumps(self.manifest), encoding='utf-8')

    def test_all_four_profiles(self):
        for variant in VARIANTS:
            with self.subTest(variant=variant):
                make_fixture(self.root, variant)
                self.assertEqual(validate_build(self.root, variant)['region'], VARIANTS[variant][0])

    def test_retained_sources_are_byte_identical(self):
        for name, digest in INPUTS.items():
            self.assertEqual(sha(Path(__file__).parent / name), digest)

    def test_changed_output_rejected(self):
        (self.root / 'uboot/u-boot.bin').write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError, 'Build output changed'):
            validate_build(self.root, self.variant)

    def test_wrong_region_rejected(self):
        with self.assertRaisesRegex(ValueError, 'Wrong UMS region'):
            validate_build(self.root, 'readonly-Boot1')

    def test_changed_manifest_guards_rejected(self):
        original = copy.deepcopy(self.manifest)
        mutations = [
            ('status', 'failed'), ('uboot_commit', '0' * 40), ('writable', True),
            ('inputs', {}), ('applied_patches', {}), ('outputs', {}), ('shim_layout', {}),
        ]
        for field, value in mutations:
            with self.subTest(field=field):
                self.manifest = copy.deepcopy(original)
                self.manifest[field] = value
                self.save()
                with self.assertRaises(ValueError):
                    validate_build(self.root, self.variant)

    def test_configuration_checked_independent_of_hash(self):
        path = self.root / 'uboot/.config'
        path.write_text('CONFIG_CMD_SAVEENV=y\n', encoding='utf-8')
        self.manifest['outputs']['uboot/.config'] = {'sha256': sha(path), 'bytes': path.stat().st_size}
        self.save()
        with self.assertRaisesRegex(ValueError, 'Unexpected build configuration'):
            validate_build(self.root, self.variant)

    def test_shim_structure_checked_independent_of_hash(self):
        path = self.root / 'shim/shim.imx'
        data = bytearray(path.read_bytes())
        data[4] ^= 1
        path.write_bytes(data)
        self.manifest['outputs']['shim/shim.imx'] = {'sha256': sha(path), 'bytes': path.stat().st_size}
        self.save()
        with self.assertRaisesRegex(ValueError, 'Unexpected IVT'):
            validate_build(self.root, self.variant)

    def test_path_traversal_rejected(self):
        for name in ('../outside', '/tmp/outside', 'C:/outside', 'uboot\\u-boot.bin'):
            with self.subTest(name=name), self.assertRaises(ValueError):
                contained_file(self.root, name)


if __name__ == '__main__':
    unittest.main()
