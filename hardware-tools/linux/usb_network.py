#!/usr/bin/python3
"""Direct NCM USB management for the Mirror; never changes its Wi-Fi profile."""
from pathlib import Path
import subprocess
import sys
import time

GADGET = Path('/sys/kernel/config/usb_gadget/family_mirror_usb')
UDC = Path('/sys/class/udc/ci_hdrc.0')
INTERFACE = 'mirrorusb0'


def run(*args, check=True):
    return subprocess.run(args, check=check, capture_output=True, text=True)


def put(name, value):
    (GADGET / name).write_text(str(value) + '\n')


def stop():
    if not GADGET.exists():
        return
    if (GADGET / 'UDC').read_text().strip():
        put('UDC', '')
    link = GADGET / 'configs/c.1/ncm.usb0'
    if link.is_symlink():
        link.unlink()
    # Configfs attributes disappear with their owning directory; do not unlink them.
    for name in ('configs/c.1/strings/0x409', 'configs/c.1',
                 'functions/ncm.usb0', 'strings/0x409'):
        directory = GADGET / name
        if directory.exists():
            directory.rmdir()
    GADGET.rmdir()


def start():
    run('/sbin/modprobe', 'libcomposite')
    for _ in range(100):
        if UDC.exists():
            break
        time.sleep(.1)
    if not UDC.exists():
        raise RuntimeError('Mirror USB device controller is unavailable')
    if GADGET.exists():
        stop()
    if (UDC / 'function').read_text().strip():
        raise RuntimeError('Another gadget already owns the USB controller')
    GADGET.mkdir()
    try:
        for name, value in {
            'idVendor': '0x1d6b', 'idProduct': '0x0104',
            'bcdUSB': '0x0200', 'bcdDevice': '0x0100',
            'bDeviceClass': '0xEF', 'bDeviceSubClass': '0x02',
            'bDeviceProtocol': '0x01',
        }.items():
            put(name, value)
        (GADGET / 'strings/0x409').mkdir()
        serial = Path('/etc/machine-id').read_text().strip()[:12]
        put('strings/0x409/serialnumber', 'family-mirror-' + serial)
        put('strings/0x409/manufacturer', 'Family Mirror')
        put('strings/0x409/product', 'Family Mirror USB Network')
        (GADGET / 'configs/c.1').mkdir()
        (GADGET / 'configs/c.1/strings/0x409').mkdir()
        put('configs/c.1/strings/0x409/configuration', 'Direct mirror connection')
        put('configs/c.1/bmAttributes', '0xc0')  # The Mirror has its own power.
        put('configs/c.1/MaxPower', '2')
        (GADGET / 'functions/ncm.usb0').mkdir()
        put('functions/ncm.usb0/dev_addr', '02:77:00:00:00:01')
        put('functions/ncm.usb0/host_addr', '02:77:00:00:00:02')
        put('functions/ncm.usb0/ifname', 'mirrorusb%d')
        (GADGET / 'configs/c.1/ncm.usb0').symlink_to(GADGET / 'functions/ncm.usb0')
        put('UDC', UDC.name)
        for _ in range(50):
            if Path('/sys/class/net', INTERFACE).exists():
                break
            time.sleep(.1)
        # This changes only the USB interface, not NetworkManager's Wi-Fi profile.
        run('/usr/bin/nmcli', 'device', 'set', INTERFACE, 'managed', 'no')
        run('/sbin/ip', 'address', 'replace', '192.168.77.1/24', 'dev', INTERFACE)
        run('/sbin/ip', 'link', 'set', INTERFACE, 'up')
        print('USB management ready at 192.168.77.1', flush=True)
    except Exception:
        stop()
        raise


if __name__ == '__main__':
    if len(sys.argv) != 2 or sys.argv[1] not in ('start', 'stop'):
        raise SystemExit('Usage: usb_network.py start|stop')
    start() if sys.argv[1] == 'start' else stop()
