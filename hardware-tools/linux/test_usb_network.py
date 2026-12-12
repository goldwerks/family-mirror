"""Offline USB service checks: no configfs, network interfaces or services used."""
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('mirror_usb', HERE / 'usb_network.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class ConfigPath(type(Path())):
    """Emulate only directories auto-created by the kernel's configfs gadget."""
    links = {}

    def mkdir(self, *args, **kwargs):
        super().mkdir(*args, **kwargs)
        if self.name == 'gadget':
            for child in ('strings', 'configs', 'functions'):
                (self / child).mkdir()
        elif self.name == 'c.1':
            (self / 'strings').mkdir()

    def symlink_to(self, target, target_is_directory=False):
        # Windows does not need administrator symlink rights for these fixtures.
        self.links[str(self)] = str(target)

    def is_symlink(self):
        return str(self) in self.links


class USBTests(unittest.TestCase):
    def setUp(self):
        ConfigPath.links.clear()
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.gadget = ConfigPath(self.root / 'gadget')
        self.udc = self.root / 'ci_hdrc.0'
        self.udc.mkdir()
        (self.udc / 'function').write_text('')
        self.machine = self.root / 'machine-id'
        self.machine.write_text('1234567890abcdef1234567890abcdef')
        self.net = self.root / 'net'
        self.net.mkdir()
        self.commands, self.attributes = [], {}

    def fake_path(self, *parts):
        name = '/'.join(map(str, parts))
        if name == '/etc/machine-id':
            return self.machine
        if name == '/sys/class/net/mirrorusb0':
            return self.net
        raise AssertionError('Unexpected absolute filesystem access: ' + name)

    def run_start(self):
        with patch.object(m, 'GADGET', self.gadget), patch.object(m, 'UDC', self.udc), \
             patch.object(m, 'Path', self.fake_path), \
             patch.object(m, 'put', lambda key, value: self.attributes.update({key: str(value)})), \
             patch.object(m, 'run', lambda *args, **kwargs: self.commands.append(args)), \
             patch.object(m.time, 'sleep', lambda value: None):
            m.start()

    def test_start_changes_only_usb_and_advertises_no_other_interface(self):
        self.run_start()
        self.assertEqual(self.commands, [
            ('/sbin/modprobe', 'libcomposite'),
            ('/usr/bin/nmcli', 'device', 'set', 'mirrorusb0', 'managed', 'no'),
            ('/sbin/ip', 'address', 'replace', '192.168.77.1/24', 'dev', 'mirrorusb0'),
            ('/sbin/ip', 'link', 'set', 'mirrorusb0', 'up'),
        ])
        self.assertEqual(self.attributes['UDC'], 'ci_hdrc.0')
        self.assertEqual(self.attributes['strings/0x409/serialnumber'], 'family-mirror-1234567890ab')
        self.assertEqual(self.attributes['functions/ncm.usb0/ifname'], 'mirrorusb%d')
        self.assertTrue((self.gadget / 'configs/c.1/ncm.usb0').is_symlink())

    def test_other_gadget_ownership_stops_before_config_or_network_changes(self):
        (self.udc / 'function').write_text('another-gadget')
        with self.assertRaisesRegex(RuntimeError, 'Another gadget'):
            self.run_start()
        self.assertFalse(self.gadget.exists())
        self.assertEqual(self.commands, [('/sbin/modprobe', 'libcomposite')])
        self.assertEqual(self.attributes, {})

    def test_missing_controller_is_bounded(self):
        (self.udc / 'function').unlink()
        self.udc.rmdir()
        with self.assertRaisesRegex(RuntimeError, 'unavailable'):
            self.run_start()
        self.assertFalse(self.gadget.exists())
        self.assertEqual(self.attributes, {})

    def test_stop_without_owned_gadget_has_no_effect(self):
        with patch.object(m, 'GADGET', self.gadget), patch.object(m, 'put') as put:
            m.stop()
        put.assert_not_called()

    def test_dhcp_disables_router_dns_and_binds_only_usb(self):
        settings = {line.strip() for line in (HERE / 'usb-dhcp.conf').read_text().splitlines()
                    if line.strip() and not line.lstrip().startswith('#')}
        for required in ('port=0', 'interface=mirrorusb0', 'bind-interfaces',
                         'dhcp-option=option:router', 'dhcp-option=option:dns-server'):
            self.assertIn(required, settings)
        self.assertFalse(any(line.startswith('interface=') and line != 'interface=mirrorusb0'
                             for line in settings))
        self.assertFalse(any(line.startswith(('server=', 'dhcp-option=option:router,',
                                               'dhcp-option=option:dns-server,')) for line in settings))


if __name__ == '__main__':
    unittest.main(verbosity=2)
