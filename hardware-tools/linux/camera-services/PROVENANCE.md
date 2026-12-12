# Camera service provenance

The following three files are unchanged LemonadeMirror helper sources. The copies retrieved from the running reference mirror match the pinned upstream bytes:

| File | SHA-256 |
| --- | --- |
| `camhub.sh` | `0e5b492ebc670aadd186056ddbbe3c4637cda0471d15d2535b1200f224bd23dd` |
| `camset.sh` | `b346f61c962ea749e20a208ea15b9ca09deb75b8e162251d534622b9388818c3` |
| `camhub.service` | `44b219aff5dc41383a79df6caa6595f6b663ffdeea0915a83bb9bf35cb97a715` |

Source: [ikiiftekhar2/lemonademirror at 900b4ca](https://github.com/ikiiftekhar2/lemonademirror/tree/900b4ca4c0f7152be96108bb7f4a2d15bd10c1bb/rootfs/overlay). [Upstream license](https://github.com/ikiiftekhar2/lemonademirror/blob/900b4ca4c0f7152be96108bb7f4a2d15bd10c1bb/LICENSE), retained verbatim as [LEMONADEMIRROR-LICENSE](LEMONADEMIRROR-LICENSE), applies MIT to the helper scripts, units and configuration. This does not relicense upstream kernel or v4l2loopback patches, which remain separately licensed.

`presence.py` and `family-mirror-presence.service` are FamilyMirror source retrieved from the running reference installation. Their hashes matched the preserved baseline used for the camera-demand optimization. `modules-load.conf` and `modprobe.conf` reproduce the reference device's small module configuration without serial numbers, account information or network credentials.

The kernel, device tree, sensor driver and matching v4l2loopback module are prerequisites, not files supplied by this folder. These scripts assume the reference board's OV5640 media graph and `/dev/video0` → `/dev/video10` route. They must not be presented as a universal driver for other mirror sensors.
