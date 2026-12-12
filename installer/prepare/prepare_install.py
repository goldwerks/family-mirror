#!/usr/bin/env python3
"""Prepare a private, guarded install plan offline. Never opens a raw device.

Python 3.11+ standard library only; works on Windows or Linux. Inputs are your
three verified backups, the two exact release images, and a private JSON config.
No data from another owner's post-install capture is used.
"""
import argparse
import base64
import binascii
import csv
import hashlib
import io
import json
import lzma
import os
from pathlib import Path, PureWindowsPath
import re
import stat
import struct
import subprocess
import sys
from datetime import datetime, timezone

from mirror_profile import (BOOTCMD, BOOT_CAPACITY, BOOT_HW_BYTES, BOOT_OFFSET, DEFAULTS,
                     DISK_BYTES, ENV_BYTES, ENV_OFFSET, PROFILE, ROOT_CAPACITY,
                     ROOT_OFFSET, STOCK_UBOOT_SHA, Fat16, boot_script, env_image,
                     parse_gpt, read_at, require, sha, stock_defaults)

PINS = {
    'mirror-boot.img': 'cfcb3476851c87da4ac895c9e3a72f1e6f3f95fa7bb28900be80c56fe3a7a1d2',
    'mirror-rootfs.img.xz': 'c81fe11fbf5753c017fc1502b6a950e37212f8b16d49bf551f8fc83031c020c4',
}
RELEASE_URL = 'https://github.com/ikiiftekhar2/lemonademirror/releases/tag/v1.0-kernel-6.18.60'
KEYS = ('WIFI_SSID', 'WIFI_PASSWORD', 'PASSWORD', 'HOSTNAME', 'TIMEZONE', 'SSH_KEY')
BOOT_MARKER, CONFIG_MARKER = b'@@MIRROR_BOOTSCR_SLOT@@', b'@@MIRROR_CONFIG_SLOT@@'


def regular(path):
    path = Path(path).absolute()
    require(not str(path).startswith(('\\\\', '//')) and not str(path).startswith('/dev/'),
            'Use an ordinary local file, not a network share or device')
    if os.name == 'nt':
        require(':' not in str(path)[2:], 'Alternate data streams are not accepted')
    for part in (path, *path.parents):
        info = part.lstat()
        require(not stat.S_ISLNK(info.st_mode) and not getattr(info, 'st_file_attributes', 0) & 0x400,
                'Symlinks, junctions and reparse points are not accepted')
    require(stat.S_ISREG(path.stat().st_mode), 'Expected an ordinary file')
    return path


def digest(path):
    with regular(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest() if hasattr(hashlib, 'file_digest') else stream_digest(stream)


def stream_digest(stream):
    h = hashlib.sha256()
    for data in iter(lambda: stream.read(4*1024*1024), b''):
        h.update(data)
    return h.hexdigest()


def json_read(path):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            require(key not in result, 'Duplicate JSON key')
            result[key] = value
        return result
    return json.loads(regular(path).read_text(encoding='utf-8-sig'), object_pairs_hook=unique)


def validate_settings(values):
    require(isinstance(values, dict) and set(values) == set(KEYS), 'Private settings need exactly the six documented keys')
    require(all(isinstance(values[k], str) and not any(c in values[k] for c in '\r\n\x00') for k in KEYS),
            'Settings contain an invalid value or line character')
    require(0 < len(values['WIFI_SSID'].encode()) <= 32, 'Invalid SSID byte length')
    require(not values['WIFI_PASSWORD'] or 8 <= len(values['WIFI_PASSWORD'].encode()) <= 63, 'Invalid Wi-Fi password byte length')
    # The pinned firstboot writes a NetworkManager keyfile; ambiguous escaping is
    # rejected rather than silently changing a network name or password.
    require(all(not values[k].startswith((' ', '\t')) and not values[k].endswith((' ', '\t'))
                and not any(c in values[k] for c in ';\\') for k in ('WIFI_SSID', 'WIFI_PASSWORD')),
            'The pinned firstboot cannot safely represent this Wi-Fi value')
    require(len(values['PASSWORD']) >= 8, 'Linux password must contain at least eight characters')
    require(re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', values['HOSTNAME']) is not None, 'Invalid hostname')
    require(re.fullmatch(r'(?:[A-Za-z0-9_+-]+/)*[A-Za-z0-9_+-]+', values['TIMEZONE']) is not None,
            'Use an IANA timezone such as America/Los_Angeles')
    fields = values['SSH_KEY'].split()
    require(len(fields) >= 2 and fields[0] == 'ssh-ed25519', 'Provide a dedicated Ed25519 public key')
    try:
        blob = base64.b64decode(fields[1], validate=True)
    except (binascii.Error, ValueError):
        raise ValueError('Invalid SSH public key encoding') from None
    require(len(blob) == 51 and blob[:19] == b'\x00\x00\x00\x0bssh-ed25519\x00\x00\x00\x20', 'Invalid SSH public key structure')
    data = ('# Read once on first boot, then wiped.\n' + '\n'.join(k+'='+values[k] for k in KEYS) + '\n#END\n').encode()
    require(len(data) <= 4096, 'Private settings exceed the release config slot')
    return data


def verified_backup(region, image, receipt, windows_root=None, local_root=None):
    image, receipt = regular(image), regular(receipt)
    size = DISK_BYTES if region == 'UserArea' else BOOT_HW_BYTES
    data = json_read(receipt)
    require(data.get('schema') == 'family-mirror-backup-v1' and data.get('status') == 'verified'
            and data.get('region') == region and data.get('windows_write_protection') is True,
            'Expected a verified write-protected backup receipt for '+region)
    require(data.get('bytes') == size and image.stat().st_size == size, 'Backup size differs from profile')
    recorded_image = data.get('image_path', '')
    if windows_root is not None:
        windows_root = PureWindowsPath(windows_root)
        require(windows_root.is_absolute() and not str(windows_root).startswith('\\\\'), 'Path mapping needs an absolute local Windows root')
        local_root = Path(local_root).absolute()
        recorded = PureWindowsPath(recorded_image)
        try:
            relative = recorded.relative_to(windows_root)
            local_image = local_root.joinpath(*relative.parts)
            receipt_relative = receipt.relative_to(local_root)
        except ValueError:
            raise ValueError('Backup or receipt is outside its explicit path mapping') from None
        require(local_image.resolve() == image.resolve(), 'Mapped receipt belongs to another backup path')
        manifest_image = str(recorded)
        manifest_receipt = str(windows_root.joinpath(*receipt_relative.parts))
    else:
        require(Path(recorded_image).is_absolute(), 'Backup receipt lacks a usable absolute image path; Linux needs the explicit Windows path mapping')
        require(Path(recorded_image).resolve() == image.resolve(), 'Receipt belongs to another backup path')
        manifest_image, manifest_receipt = str(image), str(receipt)
    expected = data.get('stored_image_sha256')
    require(isinstance(expected, str) and re.fullmatch('[a-f0-9]{64}', expected) is not None, 'Invalid backup hash')
    require(data.get('first_source_sha256') == expected == data.get('second_source_sha256'), 'Backup read passes disagree')
    for field in ('ram_manifest_sha256', 'ram_transfer_receipt_sha256'):
        require(isinstance(data.get(field), str) and re.fullmatch('[a-f0-9]{64}', data[field]) is not None,
                'Backup lacks its RAM recovery evidence')
    identity = data.get('identity', {})
    require(isinstance(identity, dict) and identity.get('computer_name') and identity.get('usb_location_paths')
            and identity.get('usb_instance_id') and identity.get('serial'), 'Backup lacks USB identity evidence')
    require(digest(image) == expected, 'Full backup hash verification failed for '+region)
    return dict(path=manifest_image, receipt_path=manifest_receipt, sha256=expected, bytes=size,
                receipt_sha256=digest(receipt)), identity


def private_output(path):
    path = Path(path).absolute()
    require(not path.exists() and not path.is_symlink(), 'Output must be a new directory')
    parent = path.parent
    require(parent.is_dir(), 'Create the output parent directory first')
    for part in (parent, *parent.parents):
        info = part.lstat()
        require(not stat.S_ISLNK(info.st_mode) and not getattr(info, 'st_file_attributes', 0) & 0x400,
                'Output cannot be inside a symlink or junction')
    path.mkdir(mode=0o700)
    if os.name == 'nt':
        # ACL only this newly created artifact directory. No host configuration.
        row = next(csv.reader(io.StringIO(subprocess.check_output(
            ['whoami', '/user', '/fo', 'csv', '/nh'], text=True))))
        sid = row[-1]
        require(re.fullmatch(r'S-1-\d+(?:-\d+)+', sid) is not None, 'Cannot identify current Windows user SID')
        subprocess.run(['icacls', str(path), '/inheritance:r', '/grant:r', '*'+sid+':(OI)(CI)F'],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return path


def write_private(path, data):
    with path.open('xb') as stream:
        stream.write(data); stream.flush(); os.fsync(stream.fileno())
    if os.name != 'nt':
        path.chmod(0o600)
    require(digest(path) == sha(data), 'Output readback failed')


def ordinary_command(root_guid):
    return ('setenv kernel_addr 0x40480000\nsetenv fdt_addr 0x44480000\n'
            f'setenv bootargs "console=ttymxc1,115200 root=PARTUUID={root_guid} rw rootwait fbcon=rotate:3"\n'
            'mmc dev 2\nfatload mmc 2:4 ${kernel_addr} /Image\n'
            'fatload mmc 2:4 ${fdt_addr} /imx8mm-mirror.dtb\nbooti ${kernel_addr} - ${fdt_addr}\n')


def usb_command(root_guid, boot_guid):
    options = (f'console=ttymxc1,115200 root=PARTUUID={root_guid} rw rootwait fbcon=rotate:3 '
               'systemd.run="-/usr/bin/mkdir -p /run/mirror-usb-boot" '
               f'systemd.run="-/usr/bin/mount -t vfat -o ro /dev/disk/by-partuuid/{boot_guid} /run/mirror-usb-boot" '
               'systemd.run="-/usr/bin/timeout --kill-after=5s 90s /bin/sh /run/mirror-usb-boot/USBBOOT.SH" '
               'systemd.run="-/usr/bin/umount /run/mirror-usb-boot" '
               'systemd.run="/usr/bin/systemctl --no-block start multi-user.target" '
               'systemd.run_success_action=none systemd.run_failure_action=none')
    return ordinary_command(root_guid).replace(
        f'"console=ttymxc1,115200 root=PARTUUID={root_guid} rw rootwait fbcon=rotate:3"', "'"+options+"'")


def make_boot(source, config, root_guid, boot_guid, usb_source=None):
    require(len(source) == BOOT_CAPACITY, 'Release FAT image has an unexpected length')
    volume = Fat16(source); before = volume.files()
    names = []
    command = ordinary_command(root_guid) if usb_source is None else usb_command(root_guid, boot_guid)
    for marker, capacity, content in ((BOOT_MARKER,2048,boot_script(command)), (CONFIG_MARKER,4096,config)):
        matches = [name for name,data in before.items() if data.startswith(marker)]
        require(len(matches) == 1, 'Release image slot missing or ambiguous')
        name = matches[0]; names.append(name)
        require(len(before[name]) == capacity and len(content) <= capacity, 'Release slot capacity mismatch')
        volume.replace(name, content.ljust(capacity,b'\n'))
    if usb_source is not None:
        volume.add('USBBOOT SH ', usb_source)
    after = volume.files()
    require(all(after[name] == data for name,data in before.items() if name not in names), 'Unrelated boot file changed')
    require(len(volume.image) == BOOT_CAPACITY, 'Boot image length changed')
    return volume.image


def extract_rootfs(archive, output):
    total, hasher = 0, hashlib.sha256()
    with lzma.open(archive, 'rb') as source, output.open('xb') as target:
        for data in iter(lambda: source.read(4*1024*1024), b''):
            total += len(data)
            require(total <= ROOT_CAPACITY, 'Rootfs exceeds userdata capacity')
            target.write(data); hasher.update(data)
        target.flush(); os.fsync(target.fileno())
    require(total > 2048 and total % 512 == 0, 'Expanded rootfs length invalid')
    with output.open('rb') as stream:
        sb = read_at(stream,1024,1024)
    require(sb[56:58] == b'\x53\xef', 'Rootfs lacks an ext4 superblock')
    blocks, shift = struct.unpack_from('<I',sb,4)[0], struct.unpack_from('<I',sb,24)[0]
    require(shift <= 6 and blocks*(1024 << shift) == total, 'Rootfs filesystem size mismatch')
    require(digest(output) == hasher.hexdigest(), 'Expanded rootfs readback hash mismatch')
    return total


def prepare(args):
    os.umask(0o077)
    settings_path = regular(args.settings)
    if os.name != 'nt':
        require(settings_path.stat().st_mode & 0o077 == 0 and settings_path.stat().st_uid == os.getuid(),
                'Private settings must be owned by the current user with mode 0600')
    config = validate_settings(json_read(settings_path))
    require((args.windows_backup_root is None) == (args.local_backup_root is None), 'Supply both path-mapping roots or neither')
    backups, identities, local_inputs = {}, [], {}
    for region, flag in [('UserArea','userarea'), ('Boot0','boot0'), ('Boot1','boot1')]:
        print('Verifying complete '+region+' backup...', flush=True)
        local_inputs[region] = (regular(getattr(args,flag)), regular(getattr(args,flag+'_receipt')))
        backups[region], identity = verified_backup(region, *local_inputs[region],args.windows_backup_root,args.local_backup_root)
        identities.append(identity)
    require(all(all(x[key] == identities[0][key] for key in
                    ('computer_name','usb_location_paths','serial','usb_instance_id')) for x in identities),
            'Backup receipts do not identify the same host/USB port/unit; review acquisition before preparing')
    with local_inputs['UserArea'][0].open('rb') as disk:
        layout, normalized = parse_gpt(disk)
        original = read_at(disk, ENV_OFFSET, ENV_BYTES)
        require(original == bytes(ENV_BYTES), 'Existing environment is not the supported stock zero window')
        head = read_at(disk,16777216,4096)
        foot = read_at(disk,16777216+67108864-4096,4096)
        geometry = read_at(disk,159383552,12288)
        require(head.startswith(b'ANDROID!') and foot[-64:-60] == b'AVBf', 'Retained Android boot signatures missing')
        require(all(struct.unpack_from('<I',geometry,p)[0] == 0x616c4467 for p in (4096,8192)),
                'Retained Android super geometry signatures missing')
    defaults = stock_defaults(local_inputs['Boot0'][0].read_bytes())
    sources = {}
    for name,pin in PINS.items():
        source = regular(Path(args.release)/name)
        require(digest(source) == pin, 'Pinned release hash mismatch: '+name)
        sources[name] = source
    root_guid, boot_guid = layout['partitions'][8]['guid'], layout['partitions'][3]['guid']
    usb_source = None
    if args.usb_bootstrap:
        template = Path(__file__).resolve().parent.parent/'network'/'usb-bootstrap.sh'
        text = regular(template).read_text(encoding='utf-8')
        usb_source = text.replace('@ROOT_PARTUUID@',root_guid).replace('@BOOT_PARTUUID@',boot_guid).encode()
        require(b'@ROOT_PARTUUID@' not in usb_source and b'@BOOT_PARTUUID@' not in usb_source, 'Unresolved bootstrap identity')
    boot = make_boot(sources['mirror-boot.img'].read_bytes(),config,root_guid,boot_guid,usb_source)
    output = private_output(args.output)
    # The readiness manifest is emitted last. Partial outputs cannot be flashed.
    write_private(output/'env-original.bin',original)
    write_private(output/'env-test.bin',env_image(defaults,'ums 0 mmc 2'))
    write_private(output/'env-final.bin',env_image(defaults,BOOTCMD))
    write_private(output/'boot-ordinary.scr',boot_script(ordinary_command(root_guid)))
    write_private(output/'boot-customized.img',boot)
    total = extract_rootfs(sources['mirror-rootfs.img.xz'],output/'rootfs.img')
    plan = dict(schema='family-mirror-install-plan-v1',status='ready-for-reviewed-write',profile=PROFILE,
                prepared_utc=datetime.now(timezone.utc).isoformat(),source_disk_bytes=DISK_BYTES,
                layout=layout,backups=backups,source_release_url=RELEASE_URL,source_release_sha256=PINS,
                actual_stock_uboot_sha256=STOCK_UBOOT_SHA,
                gpt_normalized_first34_sha256=normalized,usb_bootstrap=bool(args.usb_bootstrap),
                environment=dict(offset=ENV_OFFSET,bytes=ENV_BYTES,original_sha256=sha(original),
                                 test_sha256=digest(output/'env-test.bin'),final_sha256=digest(output/'env-final.bin')),
                artifacts={},anchors=[],guards=[],
                stages=[dict(name='EnvTest',prerequisites=['verified backups','reviewed plan'],artifact='env_test'),
                        dict(name='Rootfs',prerequisites=['EnvTest readback','cold stock boot exposes UMS','independent stock-boot inspection'],artifact='rootfs'),
                        dict(name='Boot',prerequisites=['Rootfs readback'],artifact='boot'),
                        dict(name='EnvFinal',prerequisites=['Rootfs full readback','Boot full readback'],artifact='env_final')])
    for key,name,offset in [('env_original','env-original.bin',ENV_OFFSET),('env_test','env-test.bin',ENV_OFFSET),
                            ('env_final','env-final.bin',ENV_OFFSET),('rootfs','rootfs.img',ROOT_OFFSET),
                            ('boot','boot-customized.img',BOOT_OFFSET)]:
        target=output/name
        plan['artifacts'][key]=dict(path=name,sha256=digest(target),bytes=target.stat().st_size,target_offset=offset)
    with local_inputs['UserArea'][0].open('rb') as disk:
        for role,offset,length in [('gpt-first34',0,17408),('gpt-last33',DISK_BYTES-16896,16896),
                                   ('android-boot-a-head',16777216,4096),('android-boot-a-footer',83886080-4096,4096),
                                   ('android-super-geometry',159383552,12288)]:
            plan['anchors'].append(dict(role=role,offset=offset,bytes=length,sha256=sha(read_at(disk,offset,length))))
        for name,offset,length in [('env',ENV_OFFSET,ENV_BYTES),('rootfs',ROOT_OFFSET,total),('boot',BOOT_OFFSET,BOOT_CAPACITY)]:
            for suffix,start in [('before',offset-512),('after',offset+length)]:
                plan['guards'].append(dict(role=name+'-'+suffix,offset=start,bytes=512,sha256=sha(read_at(disk,start,512))))
    # Confirm source files/receipts stayed unchanged throughout the long prepare.
    for region,item in backups.items():
        require(digest(local_inputs[region][0]) == item['sha256'] and digest(local_inputs[region][1]) == item['receipt_sha256'],
                'Backup inputs changed during preparation')
    write_private(output/'install-plan.json',(json.dumps(plan,indent=2)+'\n').encode())
    print('Offline preparation verified. Private plan: '+str(output/'install-plan.json'))
    print('No device was opened. Review the plan before any separate write stage.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ('userarea','boot0','boot1'):
        parser.add_argument('--'+flag,required=True,type=Path)
        parser.add_argument('--'+flag+'-receipt',required=True,type=Path)
    parser.add_argument('--release',required=True,type=Path,help='Directory containing the two pinned release images')
    parser.add_argument('--settings',required=True,type=Path,help='Private six-key JSON; never commit this file')
    parser.add_argument('--output',required=True,type=Path,help='New private artifact directory')
    parser.add_argument('--usb-bootstrap',action='store_true',help='Include clean runtime USB NCM recovery in boot image')
    parser.add_argument('--windows-backup-root',help='Optional original Windows backup directory for Linux path mapping')
    parser.add_argument('--local-backup-root',type=Path,help='Matching locally readable backup directory; use with --windows-backup-root')
    args=parser.parse_args()
    try:
        prepare(args)
    except (ValueError,OSError,lzma.LZMAError,subprocess.SubprocessError) as exc:
        # Do not echo JSON values or subprocess command lines containing input.
        print('Preparation stopped: '+str(exc),file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
