#!/usr/bin/env python3
"""Inspect or remove this installer's temporary USB bootstrap, on the Mirror.

Default is read-only inspection. --apply is accepted only when the current
boot.scr exactly matches the script this repository generates for these GUIDs.
The running USB connection stays up until explicitly stopped or rebooted.
"""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import uuid

sys.path.insert(0,str(Path(__file__).resolve().parent.parent/'prepare'))
from mirror_profile import BOOT_CAPACITY, boot_script, require, sha
from prepare_install import ordinary_command, usb_command


def run(*args):
    return subprocess.check_output(args,text=True,stderr=subprocess.PIPE).strip()


def expected_scripts(root_guid,boot_guid):
    require(str(uuid.UUID(root_guid))==root_guid and str(uuid.UUID(boot_guid))==boot_guid,
            'Use canonical lowercase GUIDs from the private install plan')
    return (boot_script(usb_command(root_guid,boot_guid)).ljust(2048,b'\n'),
            boot_script(ordinary_command(root_guid)).ljust(2048,b'\n'))


def restore(args):
    require(sys.platform=='linux' and os.geteuid()==0,'Run on the Mirror as root')
    require(os.uname().machine=='aarch64','Expected the original ARM64 board')
    model=Path('/proc/device-tree/model').read_bytes().rstrip(b'\0')
    compatible=Path('/proc/device-tree/compatible').read_bytes().split(b'\0')
    require(model==b'lululemon Mirror V1.1' and b'lululemon,mirror-v1.1' in compatible,'Wrong board')
    old,new=expected_scripts(args.root_partuuid,args.boot_partuuid)
    root_source=run('findmnt','-n','-o','SOURCE','--target','/')
    require(Path(root_source).resolve()==Path('/dev/mmcblk2p9'),'Wrong root partition')
    require(run('blkid','-s','PARTUUID','-o','value',root_source)==args.root_partuuid,'Root GUID differs')
    device='/dev/mmcblk2p4'
    require(run('blkid','-s','PARTUUID','-o','value',device)==args.boot_partuuid,'Boot GUID differs')
    require(run('blkid','-s','TYPE','-o','value',device)=='vfat','Boot filesystem is not FAT')
    require(int(Path('/sys/class/block/mmcblk2p4/size').read_text())*512==BOOT_CAPACITY,'Boot partition size differs')
    mounted=subprocess.run(['findmnt','-rn','-S',device],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    require(mounted.returncode==1,'Boot partition already mounted or mount status could not be checked')
    with tempfile.TemporaryDirectory(prefix='mirror-boot-restore-',dir='/run') as folder:
        subprocess.run(['mount','-t','vfat','-o','ro,nosuid,nodev,noexec',device,folder],check=True)
        try:
            path=Path(folder)/'boot.scr'
            current=path.read_bytes()
            require(current in (old,new),'Current boot.scr is not this installer\'s known script; refusing replacement')
            report=dict(mode='apply' if args.apply else 'inspect',current_sha256=sha(current),
                        ordinary_sha256=sha(new),already_ordinary=current==new)
            if args.apply and current!=new:
                # The old script is reconstructable byte-for-byte from this
                # repository and the two supplied GUIDs; no secret FAT copy.
                subprocess.run(['mount','-o','remount,rw,nosuid,nodev,noexec',folder],check=True)
                require(path.read_bytes()==current,'boot.scr changed after inspection')
                temporary=Path(folder)/'BOOT.NEW'
                require(not temporary.exists(),'BOOT.NEW already exists; inspect it manually')
                with temporary.open('xb') as stream:
                    stream.write(new); stream.flush(); os.fsync(stream.fileno())
                require(temporary.read_bytes()==new,'Temporary boot script readback failed')
                os.replace(temporary,path)
                subprocess.run(['mount','-o','remount,ro,nosuid,nodev,noexec',folder],check=True)
                require(path.read_bytes()==new,'Ordinary boot script readback failed')
                report['verified']=True
            print(json.dumps(report,indent=2))
        finally:
            subprocess.run(['umount',folder],check=True)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root-partuuid',required=True)
    parser.add_argument('--boot-partuuid',required=True)
    parser.add_argument('--apply',action='store_true',help='Replace the verified USB boot script; default only inspects')
    args=parser.parse_args()
    try: restore(args)
    except (ValueError,OSError,subprocess.SubprocessError) as exc:
        print('Boot cleanup stopped: '+str(exc),file=sys.stderr); return 1
    return 0


if __name__=='__main__': raise SystemExit(main())
