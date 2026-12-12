#!/usr/bin/env python3
"""Check a newly built shim's unsigned i.MX8M layout, without device access.

Formulas follow iMX8M/mkimage_imx8.c at NXP commit
1b577853ae1afe1f26cdef27548da52fb424af48, default SD/sector-size parameters.
This verifies structure and payload identity, not target compatibility.
"""
import hashlib
import json
import struct
import sys
from pathlib import Path


def verify(image_path, payload_path):
    image = Path(image_path).read_bytes()
    payload = Path(payload_path).read_bytes()
    if not payload or len(image) < 64 + len(payload):
        raise ValueError("Empty payload or truncated image")
    header, entry, reserved1, dcd, boot_ptr, self_ptr, csf, reserved2 = struct.unpack_from("<8I", image)
    start, size, plugin = struct.unpack_from("<3I", image, 32)
    # Packer includes the missing 0x400-byte media prefix when sizing boot data.
    aligned_size = (len(payload) + 64 + 0x400 + 0x1ff) & ~0x1ff
    expected_start = 0x40000000 - 0x400
    expected_csf = expected_start + aligned_size
    expected_image_size = aligned_size - 0x400 + 0x2000
    if (header, entry, reserved1, dcd, boot_ptr, self_ptr, reserved2) != (
        0x412000D1, 0x40000040, 0, 0, 0x40000020, 0x40000000, 0
    ):
        raise ValueError("Unexpected IVT fields")
    if (start, size, plugin, csf) != (
        expected_start, aligned_size + 0x2000 + 0x60, 0, expected_csf
    ):
        raise ValueError("Unexpected boot-data fields or CSF pointer")
    if len(image) != expected_image_size:
        raise ValueError(f"Unexpected packaged size: {len(image):#x}, expected {expected_image_size:#x}")
    if any(image[44:64]):
        raise ValueError("Unexpected reserved header bytes")
    if image[64:64 + len(payload)] != payload or any(image[64 + len(payload):]):
        raise ValueError("Payload mismatch or nonzero padding/CSF")
    return {
        "payload_size": len(payload), "image_size": len(image),
        "payload_sha256": hashlib.sha256(payload).hexdigest(),
        "image_sha256": hashlib.sha256(image).hexdigest(),
        "entry": hex(entry), "self": hex(self_ptr),
        "boot_start": hex(start), "boot_size": hex(size), "csf": hex(csf),
        "validation": "structure only; unsigned; hardware compatibility unverified",
    }


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: verify-linux-shim.py IMAGE.imx RAW.bin")
    print(json.dumps(verify(sys.argv[1], sys.argv[2]), indent=2))
