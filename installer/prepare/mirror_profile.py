"""Offline parsers for the single BOE Mirror 1.1 / A08 install profile.

Only byte buffers and ordinary file objects are accepted here. No device writes,
mounts, external commands, or arbitrary firmware execution are performed.
"""
import binascii
import hashlib
import struct
import uuid

DISK_BYTES = 15758000128
BOOT_HW_BYTES = 4194304
ENV_OFFSET, ENV_BYTES = 4194304, 4096
BOOT_OFFSET, BOOT_CAPACITY = 83886080, 67108864
ROOT_OFFSET, ROOT_CAPACITY = 7675576320, 6274678784
STOCK_UBOOT_SHA = '8785ac9f07f603e31468bd2345f8c68170ca3b55beb3e507752e3c7fe813d04d'
PROFILE = 'boe-m1.1-a08'
LAYOUT = [
    ('dtbo_a', 8388608, 4194304), ('dtbo_b', 12582912, 4194304),
    ('boot_a', 16777216, 67108864), ('boot_b', BOOT_OFFSET, BOOT_CAPACITY),
    ('misc', 150994944, 4194304), ('metadata', 155189248, 2097152),
    ('presistdata', 157286400, 1048576), ('super', 159383552, 7516192768),
    ('userdata', ROOT_OFFSET, ROOT_CAPACITY), ('fbmisc', 13950255104, 1048576),
    ('vbmeta_a', 13952352256, 1048576), ('vbmeta_b', 13954449408, 1048576),
]
DEFAULTS = [b'bootdelay=2', b'baudrate=115200', b'ethprime=FEC',
            b'loadaddr=0x40480000', b'splashpos=m,m', b'splashimage=0x50000000',
            b'fdt_high=0xffffffffffffffff', b'initrd_high=0xffffffffffffffff']
BOOTCMD = 'mmc dev 2; fatload mmc 2:4 0x40800000 /boot.scr; source 0x40800000'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def read_at(stream, offset, length):
    require(offset >= 0 and length >= 0, 'Invalid read range')
    stream.seek(offset)
    data = stream.read(length)
    require(len(data) == length, 'Truncated input image')
    return data


def parse_gpt(stream, disk_bytes=DISK_BYTES):
    require(disk_bytes == DISK_BYTES, 'Unsupported eMMC capacity')
    last = disk_bytes // 512 - 1
    first34 = read_at(stream, 0, 34 * 512)
    mbr = first34[:512]
    require(mbr[510:] == b'\x55\xaa', 'Invalid protective MBR signature')
    mbr_entries = [mbr[446+i*16:462+i*16] for i in range(4)]
    require(mbr_entries[0][4] == 0xee and all(not any(e) for e in mbr_entries[1:]),
            'Expected a protective MBR, not hybrid MBR')
    require(struct.unpack_from('<I', mbr_entries[0], 8)[0] == 1, 'Invalid protective MBR start')

    def header(lba, table_lba):
        raw = read_at(stream, lba * 512, 512)
        fields = struct.unpack_from('<8sIIIIQQQQ16sQIII', raw)
        sig, rev, size, crc, reserved, current, alt, first, end, guid, tlba, count, stride, tcrc = fields
        require(sig == b'EFI PART' and rev == 0x10000 and size == 92 and reserved == 0,
                'Unsupported GPT header')
        check = bytearray(raw[:size]); check[16:20] = bytes(4)
        require(binascii.crc32(check) == crc, 'GPT header checksum mismatch')
        require(not any(raw[size:]), 'Unexpected GPT reserved-sector data')
        require(current == lba and tlba == table_lba and count == 128 and stride == 128,
                'Unsupported GPT entry geometry')
        require(first >= 34 and first <= LAYOUT[0][1] // 512 and guid != bytes(16),
                'Invalid GPT first usable LBA or disk GUID')
        table = read_at(stream, tlba * 512, count * stride)
        require(binascii.crc32(table) == tcrc, 'GPT entry checksum mismatch')
        return dict(raw=raw, alt=alt, first=first, end=end, guid=guid, table=table)

    primary = header(1, 2)
    secondary = header(last, last - 32)
    require(secondary['alt'] == 1 and secondary['end'] == last - 33,
            'Unsupported physical-end secondary GPT')
    require(primary['table'] == secondary['table'] and primary['guid'] == secondary['guid']
            and primary['first'] == secondary['first'], 'GPT copies disagree')
    require((primary['alt'], primary['end']) in [(27262975, 27262942), (last, last - 33)],
            'Unsupported primary GPT bounds')
    parts = []
    for i in range(128):
        entry = primary['table'][i*128:(i+1)*128]
        if entry[:16] == bytes(16):
            require(not any(entry), 'Unused GPT entry contains data')
            continue
        start, end, attrs = struct.unpack_from('<QQQ', entry, 32)
        name = entry[56:128].decode('utf-16-le').split('\0')[0]
        require(i < len(LAYOUT), 'Unexpected extra GPT partition')
        expected = LAYOUT[i]
        require((name, start*512, (end-start+1)*512) == expected,
                'GPT partition differs from exact BOE Mirror 1.1 profile')
        require(primary['first'] <= start <= end <= min(primary['end'], secondary['end']),
                'GPT partition outside usable bounds')
        require(entry[16:32] != bytes(16), 'Missing partition GUID')
        parts.append(dict(number=i+1, name=name, guid=str(uuid.UUID(bytes_le=entry[16:32])),
                          type_guid=str(uuid.UUID(bytes_le=entry[:16])), attributes=attrs,
                          offset=start*512, bytes=(end-start+1)*512))
    require(len(parts) == 12 and len({p['guid'] for p in parts}) == 12, 'Missing or duplicate GPT partition')
    normalized = None
    if primary['alt'] == 27262975:
        raw = bytearray(first34)
        struct.pack_into('<Q', raw, 512+32, last)
        struct.pack_into('<Q', raw, 512+48, last-33)
        raw[512+16:512+20] = bytes(4)
        struct.pack_into('<I', raw, 512+16, binascii.crc32(raw[512:512+92]))
        normalized = sha(raw)
    return dict(sector_bytes=512, disk_guid=str(uuid.UUID(bytes_le=primary['guid'])),
                partitions=parts), normalized


def stock_defaults(boot0):
    """Find a FIT's external uboot@1 payload, then pin the entire actual firmware.

    The external offsets are relative to the FIT base in this specific firmware.
    The expected payload hash prevents another FIT interpretation being accepted.
    """
    require(len(boot0) == BOOT_HW_BYTES, 'Unsupported boot0 size')
    candidates = []
    pos = 0
    while True:
        base = boot0.find(b'\xd0\x0d\xfe\xed', pos)
        if base < 0:
            break
        pos = base + 4
        try:
            _, total, so, st, _, ver, compat, _, ss, size = struct.unpack_from('>10I', boot0, base)
            require(ver == 17 and compat <= 17 and total >= 40 and base+total <= len(boot0), 'FDT bounds')
            require(so >= 40 and st >= 40 and so+size <= total and st+ss <= total, 'FDT blocks')
            cursor, end, stack, nodes = base+so, base+so+size, [], {}
            while cursor < end:
                token = struct.unpack_from('>I', boot0, cursor)[0]; cursor += 4
                if token == 1:
                    stop = boot0.index(0, cursor, end)
                    stack.append(boot0[cursor:stop].decode('ascii')); cursor = (stop+4) & ~3
                elif token == 2:
                    require(bool(stack), 'FDT stack'); stack.pop()
                elif token == 3:
                    length, off = struct.unpack_from('>II', boot0, cursor); cursor += 8
                    require(off < ss and cursor+length <= end, 'FDT property')
                    start = base+st+off; stop = boot0.index(0, start, base+st+ss)
                    name = boot0[start:stop].decode('ascii')
                    nodes.setdefault('/'.join(stack), {})[name] = boot0[cursor:cursor+length]
                    cursor = (cursor+length+3) & ~3
                elif token == 4:
                    pass
                elif token == 9:
                    break
                else:
                    raise ValueError('FDT token')
            props = nodes['/images/uboot@1']
            offset = struct.unpack('>I', props['data-position'])[0]
            length = struct.unpack('>I', props['data-size'])[0]
            require(length == 885144 and base+offset+length <= len(boot0), 'Stock payload size')
            payload = boot0[base+offset:base+offset+length]
            if sha(payload) == STOCK_UBOOT_SHA:
                candidates.append(payload)
        except (ValueError, UnicodeError, struct.error, KeyError, IndexError):
            continue
    require(len(candidates) == 1, 'Stock U-Boot does not match the supported 2021 firmware profile')
    payload = candidates[0]
    start = payload.index(b'bootdelay=2\0'); end = payload.index(b'\0\0', start)
    require(payload[start:end].split(b'\0') == DEFAULTS, 'Stock default environment differs')
    return DEFAULTS.copy()


def env_image(defaults, command):
    require(defaults == DEFAULTS and command in ('ums 0 mmc 2', BOOTCMD), 'Unsupported environment')
    payload = (b'\0'.join(defaults + [('bootcmd='+command).encode()]) + b'\0\0').ljust(4092, b'\xff')
    require(len(payload) == 4092, 'Environment overflow')
    return struct.pack('<I', binascii.crc32(payload)) + payload


def boot_script(command):
    data = command.encode('ascii')
    data = struct.pack('>II', len(data), 0) + data
    def header(crc):
        return struct.pack('>7I4B32s', 0x27051956, crc, 1796853600, len(data),
                           0x40800000, 0x40800000, binascii.crc32(data),
                           5, 22, 6, 0, b'Family Mirror boot')
    result = header(binascii.crc32(header(0))) + data
    verify_script(result, command)
    return result


def verify_script(image, command):
    require(len(image) >= 72, 'Short boot script')
    magic, crc, _, size, load, entry, dcrc, osid, arch, typ, comp, _ = struct.unpack('>7I4B32s', image[:64])
    header = bytearray(image[:64]); header[4:8] = bytes(4)
    require(magic == 0x27051956 and crc == binascii.crc32(header), 'Boot script header CRC')
    require((load, entry, osid, arch, typ, comp) == (0x40800000, 0x40800000, 5, 22, 6, 0), 'Boot script target')
    require(size == len(image)-64 and dcrc == binascii.crc32(image[64:]), 'Boot script data CRC')
    require(struct.unpack('>II', image[64:72]) == (len(image)-72, 0)
            and image[72:] == command.encode('ascii'), 'Boot script text or size table')


class Fat16:
    """Bounded FAT16 root-file editor. Rejects corrupt chains and cross-links."""
    def __init__(self, image):
        self.image = bytearray(image)
        require(len(image) >= 512 and image[510:512] == b'\x55\xaa', 'Invalid FAT boot sector')
        bps, spc, reserved, fats, entries, small, media, fatsectors = struct.unpack_from('<HBHBHHBH', image, 11)
        total = small or struct.unpack_from('<I', image, 32)[0]
        require(bps == 512 and spc in (1,2,4,8,16,32,64,128) and reserved > 0
                and fats == 2 and entries > 0 and fatsectors > 0 and total*512 == len(image), 'Unsupported FAT16 geometry')
        self.fat_start, self.fat_bytes = reserved*512, fatsectors*512
        self.root_start = (reserved+fats*fatsectors)*512
        self.root_entries = entries
        self.data_start = self.root_start + ((entries*32+511)//512)*512
        self.cluster_bytes = spc*512
        self.count = (len(image)-self.data_start)//self.cluster_bytes
        require(4085 <= self.count < 65525 and (self.count+2)*2 <= self.fat_bytes, 'Not a supported FAT16 volume')
        require(image[self.fat_start:self.fat_start+self.fat_bytes] == image[self.fat_start+self.fat_bytes:self.fat_start+2*self.fat_bytes], 'FAT copies differ')
        require(image[self.fat_start] == media, 'Invalid FAT reserved entry')
        self.files()  # Validate every live root-file chain before mutation.

    def chain(self, first, size):
        if size == 0:
            require(first == 0, 'Unexpected allocated empty file'); return []
        result, seen = [], set()
        current = first
        while current < 0xfff8:
            require(2 <= current < self.count+2 and current not in seen, 'Invalid or cyclic FAT chain')
            seen.add(current); result.append(current)
            current = struct.unpack_from('<H', self.image, self.fat_start+2*current)[0]
        require(len(result) == (size+self.cluster_bytes-1)//self.cluster_bytes, 'FAT length mismatch')
        return result

    def entries(self):
        for i in range(self.root_entries):
            offset = self.root_start+i*32
            entry = self.image[offset:offset+32]
            if entry[0] == 0:
                break
            if entry[0] == 0xe5 or entry[11] == 0x0f or entry[11] & 8:
                continue
            require(not entry[11] & 0x10, 'Subdirectories are unsupported in this boot profile')
            name = bytes(entry[:11]).decode('ascii')
            first, size = struct.unpack_from('<H', entry, 26)[0], struct.unpack_from('<I', entry, 28)[0]
            yield name, offset, size, self.chain(first, size)

    def files(self):
        result, used = {}, set()
        for name, _, size, chain in self.entries():
            require(name not in result and not used.intersection(chain), 'Duplicate FAT name or cross-linked file')
            used.update(chain)
            result[name] = b''.join(bytes(self.image[self.data_start+(c-2)*self.cluster_bytes:self.data_start+(c-1)*self.cluster_bytes]) for c in chain)[:size]
        return result

    def replace(self, name, data):
        entries = [e for e in self.entries() if e[0] == name]
        require(len(entries) == 1, 'FAT replacement file missing')
        _, _, size, chain = entries[0]
        require(len(data) == size, 'FAT replacement must preserve file size')
        for i, cluster in enumerate(chain):
            start = self.data_start+(cluster-2)*self.cluster_bytes
            chunk = data[i*self.cluster_bytes:(i+1)*self.cluster_bytes]
            self.image[start:start+len(chunk)] = chunk
        require(self.files()[name] == data, 'FAT replacement readback failed')

    def add(self, name, data):
        require(len(name) == 11 and name.isascii() and name not in self.files(), 'New FAT short name invalid')
        available = [c for c in range(2,self.count+2) if struct.unpack_from('<H', self.image,self.fat_start+c*2)[0] == 0]
        needed = (len(data)+self.cluster_bytes-1)//self.cluster_bytes
        require(0 < needed <= len(available), 'Insufficient free FAT clusters')
        slot = next((self.root_start+i*32 for i in range(self.root_entries)
                     if self.image[self.root_start+i*32] in (0,0xe5)), None)
        require(slot is not None, 'FAT root directory full')
        chain = available[:needed]
        for i, cluster in enumerate(chain):
            for copy in (0,1):
                struct.pack_into('<H',self.image,self.fat_start+copy*self.fat_bytes+cluster*2, chain[i+1] if i+1 < needed else 0xffff)
            start = self.data_start+(cluster-2)*self.cluster_bytes
            self.image[start:start+self.cluster_bytes] = data[i*self.cluster_bytes:(i+1)*self.cluster_bytes].ljust(self.cluster_bytes,b'\0')
        entry = bytearray(32); entry[:11] = name.encode(); entry[11] = 0x20
        struct.pack_into('<H',entry,26,chain[0]); struct.pack_into('<I',entry,28,len(data))
        self.image[slot:slot+32] = entry
        require(self.files()[name] == data, 'FAT addition readback failed')
