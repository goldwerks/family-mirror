#!/usr/bin/env python3
"""Optional integration check against the public pinned FAT boot image.

Uses synthetic settings only. Checks both ordinary and USB-bootstrap paths in
memory; never writes or mounts a boot image. Outputs no configuration values.
"""
import argparse
from pathlib import Path
import uuid
import mirror_profile as p
import prepare_install as prep
from test_prepare import settings


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('image',type=Path)
    args=parser.parse_args()
    p.require(prep.digest(args.image)==prep.PINS['mirror-boot.img'],'Pinned image hash differs')
    source=args.image.read_bytes(); before=p.Fat16(source).files()
    root,boot=str(uuid.UUID(int=1)),str(uuid.UUID(int=2))
    template=(Path(__file__).parent.parent/'network'/'usb-bootstrap.sh').read_text()
    usb=template.replace('@ROOT_PARTUUID@',root).replace('@BOOT_PARTUUID@',boot).encode()
    for mode,script in [('ordinary',None),('usb-bootstrap',usb)]:
        result=prep.make_boot(source,prep.validate_settings(settings()),root,boot,script)
        after=p.Fat16(result).files()
        for name,data in before.items():
            if data.startswith((prep.BOOT_MARKER,prep.CONFIG_MARKER)): continue
            p.require(after[name]==data,'Unrelated file changed')
        print(mode+': PASS; exact 64 MiB; kernel/DTB unchanged; slots verified'+('; USBBOOT.SH verified' if script else ''))


if __name__=='__main__': main()
