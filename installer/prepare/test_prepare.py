"""Synthetic, offline regression tests: python -m unittest discover -s installer/prepare.

No USB device, network request, mount, administrator action, or firmware write.
"""
import base64
import binascii
import copy
import io
import json
import lzma
import os
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch
import uuid

import mirror_profile as p
import prepare_install as prep


class SparseImage:
    def __init__(self, chunks, length=p.DISK_BYTES):
        self.chunks, self.length, self.pos = chunks, length, 0

    def seek(self, offset):
        self.pos = offset

    def read(self, size):
        size = min(size, max(0,self.length-self.pos))
        out = bytearray(size)
        for start,data in self.chunks.items():
            left,right = max(self.pos,start), min(self.pos+size,start+len(data))
            if right > left:
                out[left-self.pos:right-self.pos] = data[left-start:right-start]
        self.pos += size
        return bytes(out)


def gpt_fixture(old=True):
    table = bytearray(128*128)
    for i,(name,offset,size) in enumerate(p.LAYOUT):
        item = bytearray(128)
        item[:16] = uuid.UUID('0fc63daf-8483-4772-8e79-3d69d8477de4').bytes_le
        item[16:32] = uuid.UUID(int=i+1).bytes_le
        struct.pack_into('<QQQ',item,32,offset//512,(offset+size)//512-1,0)
        encoded = name.encode('utf-16-le'); item[56:56+len(encoded)] = encoded
        table[i*128:(i+1)*128] = item
    last = p.DISK_BYTES//512-1
    def header(current,other,end,entries):
        h = bytearray(512)
        struct.pack_into('<8sIIIIQQQQ16sQIII',h,0,b'EFI PART',0x10000,92,0,0,current,other,34,end,
                         uuid.UUID(int=999).bytes_le,entries,128,128,binascii.crc32(table))
        struct.pack_into('<I',h,16,binascii.crc32(h[:92]))
        return h
    mbr=bytearray(512); mbr[510:]=b'\x55\xaa'; mbr[450]=0xee
    struct.pack_into('<II',mbr,454,1,last)
    return {0:mbr,512:header(1,27262975 if old else last,27262942 if old else last-33,2),
            1024:table,(last-32)*512:bytes(table),last*512:header(last,1,last-33,last-32)}


def repair_headers(chunks):
    last=p.DISK_BYTES//512-1
    chunks[(last-32)*512]=bytes(chunks[1024])
    for off in (512,last*512):
        h=bytearray(chunks[off]); struct.pack_into('<I',h,88,binascii.crc32(chunks[1024]))
        h[16:20]=bytes(4); struct.pack_into('<I',h,16,binascii.crc32(h[:92])); chunks[off]=h


def fat_fixture():
    image=bytearray(5000*512)
    image[510:512]=b'\x55\xaa'
    struct.pack_into('<HBHBHHBH',image,11,512,1,1,2,512,5000,0xf8,20)
    for offset in (512,21*512): image[offset:offset+4]=b'\xf8\xff\xff\xff'
    volume=p.Fat16(image)
    volume.add('BOOT    SCR',prep.BOOT_MARKER.ljust(2048,b'\n'))
    volume.add('MIRROR~1TXT',prep.CONFIG_MARKER.ljust(4096,b'\n'))
    volume.add('IMAGE      ',b'kernel fixture'*100)
    volume.add('IMX8MM~1DTB',b'device tree fixture'*100)
    return volume.image


def settings():
    blob=b'\x00\x00\x00\x0bssh-ed25519\x00\x00\x00\x20'+bytes(range(32))
    return dict(WIFI_SSID='Test network',WIFI_PASSWORD='test-only-pass',PASSWORD='test-only-linux',
                HOSTNAME='mirror',TIMEZONE='America/Los_Angeles',SSH_KEY='ssh-ed25519 '+base64.b64encode(blob).decode()+' fixture')


class GptTests(unittest.TestCase):
    def test_old_geometry_normalization_is_exact(self):
        layout,normalized=p.parse_gpt(SparseImage(gpt_fixture(True)))
        self.assertEqual(len(layout['partitions']),12)
        self.assertEqual(layout['partitions'][8]['offset'],p.ROOT_OFFSET)
        expected=p.sha(p.read_at(SparseImage(gpt_fixture(False)),0,34*512))
        self.assertEqual(normalized,expected)

    def test_normal_geometry_needs_no_exception(self):
        self.assertIsNone(p.parse_gpt(SparseImage(gpt_fixture(False)))[1])

    def test_corrupt_header_refused(self):
        chunks=gpt_fixture(); chunks[512][20]=1
        with self.assertRaises(ValueError): p.parse_gpt(SparseImage(chunks))

    def test_corrupt_table_refused(self):
        chunks=gpt_fixture(); chunks[1024][60]^=1
        with self.assertRaises(ValueError): p.parse_gpt(SparseImage(chunks))

    def test_partition_shift_refused_even_with_valid_crcs(self):
        chunks=gpt_fixture(); struct.pack_into('<Q',chunks[1024],8*128+32,p.ROOT_OFFSET//512+1); repair_headers(chunks)
        with self.assertRaises(ValueError): p.parse_gpt(SparseImage(chunks))

    def test_duplicate_guid_refused(self):
        chunks=gpt_fixture(); chunks[1024][128+16:128+32]=chunks[1024][16:32]; repair_headers(chunks)
        with self.assertRaises(ValueError): p.parse_gpt(SparseImage(chunks))

    def test_arbitrary_primary_bounds_refused(self):
        chunks=gpt_fixture(); struct.pack_into('<Q',chunks[512],32,27000000); repair_headers(chunks)
        with self.assertRaises(ValueError): p.parse_gpt(SparseImage(chunks))

    def test_hybrid_mbr_refused(self):
        chunks=gpt_fixture(); chunks[0][466]=0x83
        with self.assertRaises(ValueError): p.parse_gpt(SparseImage(chunks))

    def test_backup_gpt_mismatch_refused(self):
        chunks=gpt_fixture(); off=(p.DISK_BYTES//512-1)*512; chunks[off][56]^=1
        with self.assertRaises(ValueError): p.parse_gpt(SparseImage(chunks))

    def test_truncated_disk_refused(self):
        with self.assertRaises(ValueError): p.parse_gpt(SparseImage(gpt_fixture(),1024))


class FormatTests(unittest.TestCase):
    def test_stock_fit_payload_bounds_and_full_hash(self):
        # A synthetic FDT/FIT with the same external-data contract; no vendor
        # bytes are redistributed. The expected test payload hash is explicit.
        payload=bytearray(885144)
        defaults=b'\0'.join(p.DEFAULTS)+b'\0\0'
        payload[128:128+len(defaults)]=defaults
        def node(name):
            value=struct.pack('>I',1)+name.encode()+b'\0'
            return value.ljust((len(value)+3)//4*4,b'\0')
        strings=b'data-position\0data-size\0'
        block=node('')+node('images')+node('uboot@1')
        block+=struct.pack('>IIII',3,4,0,0x3000)
        block+=struct.pack('>IIII',3,4,len(b'data-position\0'),len(payload))
        block+=struct.pack('>IIII',2,2,2,9)
        total=40+len(block)+len(strings)
        fit=struct.pack('>10I',0xd00dfeed,total,40,40+len(block),0,17,16,0,len(strings),len(block))+block+strings
        image=bytearray(p.BOOT_HW_BYTES); image[0x60000:0x60000+len(fit)]=fit
        image[0x63000:0x63000+len(payload)]=payload
        with patch.object(p,'STOCK_UBOOT_SHA',p.sha(payload)):
            self.assertEqual(p.stock_defaults(image),p.DEFAULTS)
            image[0x63000]^=1
            with self.assertRaises(ValueError): p.stock_defaults(image)

    def test_wrong_stock_fit_refused(self):
        with self.assertRaises(ValueError): p.stock_defaults(bytes(p.BOOT_HW_BYTES))

    def test_env_crc_and_commands(self):
        for cmd in ('ums 0 mmc 2',p.BOOTCMD):
            data=p.env_image(p.DEFAULTS,cmd)
            self.assertEqual(len(data),4096)
            self.assertEqual(struct.unpack('<I',data[:4])[0],binascii.crc32(data[4:]))
            self.assertIn(('bootcmd='+cmd).encode()+b'\0',data)

    def test_unknown_env_refused(self):
        with self.assertRaises(ValueError): p.env_image([],p.BOOTCMD)
        with self.assertRaises(ValueError): p.env_image(p.DEFAULTS,'erase all')

    def test_boot_script_roundtrip_and_corruption(self):
        command=prep.ordinary_command(str(uuid.UUID(int=1)))
        image=p.boot_script(command); p.verify_script(image,command)
        corrupt=bytearray(image); corrupt[-1]^=1
        with self.assertRaises(ValueError): p.verify_script(corrupt,command)

    def test_usb_script_fits_slot(self):
        command=prep.usb_command(str(uuid.UUID(int=1)),str(uuid.UUID(int=2)))
        self.assertLessEqual(len(p.boot_script(command)),2048)
        self.assertIn('/USBBOOT.SH',command)
        self.assertIn('start multi-user.target',command)

    def test_fat_replace_and_add_preserve_files(self):
        volume=p.Fat16(fat_fixture()); before=volume.files()
        volume.add('USBBOOT SH ',b'new script'*1000)
        after=p.Fat16(volume.image).files()
        for name,data in before.items(): self.assertEqual(after[name],data)
        self.assertEqual(after['USBBOOT SH '],b'new script'*1000)

    def test_fat_copies_must_match(self):
        image=fat_fixture(); image[512+200]^=1
        with self.assertRaises(ValueError): p.Fat16(image)

    def test_fat_cycle_refused(self):
        image=fat_fixture()
        for off in (512,21*512): struct.pack_into('<H',image,off+4,2)
        with self.assertRaises(ValueError): p.Fat16(image)

    def test_fat_crosslink_refused(self):
        image=fat_fixture(); v=p.Fat16(image)
        rows=list(v.entries()); struct.pack_into('<H',image,rows[1][1]+26,rows[0][3][0])
        struct.pack_into('<I',image,rows[1][1]+28,rows[0][2])
        with self.assertRaises(ValueError): p.Fat16(image)

    def test_personalize_synthetic_boot(self):
        source=fat_fixture()
        with patch.object(prep,'BOOT_CAPACITY',len(source)):
            boot=prep.make_boot(source,prep.validate_settings(settings()),str(uuid.UUID(int=1)),str(uuid.UUID(int=2)),b'#!/bin/sh\nexit 0\n')
        files=p.Fat16(boot).files()
        self.assertEqual(files['IMAGE      '],p.Fat16(source).files()['IMAGE      '])
        self.assertIn(b'WIFI_SSID=Test network',files['MIRROR~1TXT'])
        self.assertIn('USBBOOT SH ',files)

    def test_rootfs_decompression_bounds_and_superblock(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td); image=bytearray(4096)
            image[1080:1082]=b'\x53\xef'; struct.pack_into('<I',image,1028,4)
            archive=root/'root.xz'; archive.write_bytes(lzma.compress(image))
            self.assertEqual(prep.extract_rootfs(archive,root/'root.img'),4096)
            image[1080]=0; archive.write_bytes(lzma.compress(image))
            with self.assertRaises(ValueError): prep.extract_rootfs(archive,root/'bad.img')


class InputTests(unittest.TestCase):
    def test_valid_settings(self): self.assertIn(b'HOSTNAME=mirror\n',prep.validate_settings(settings()))

    def test_invalid_settings(self):
        for key,value in [('HOSTNAME','../../bad'),('TIMEZONE','../../etc/passwd'),('WIFI_PASSWORD','short'),
                          ('WIFI_SSID','x\nPASSWORD=x'),('WIFI_SSID','x; y'),('SSH_KEY','ssh-rsa fixture'),
                          ('PASSWORD','short'),('WIFI_SSID','a'*33)]:
            with self.subTest(key=key,value=value):
                data=settings(); data[key]=value
                with self.assertRaises(ValueError): prep.validate_settings(data)

    def test_unknown_setting_refused(self):
        data=settings(); data['COMMAND']='anything'
        with self.assertRaises(ValueError): prep.validate_settings(data)

    def test_duplicate_json_refused(self):
        with tempfile.TemporaryDirectory() as td:
            path=Path(td)/'settings.json'; path.write_text('{"x":1,"x":2}')
            with self.assertRaises(ValueError): prep.json_read(path)

    def test_verified_receipt_chain_and_hash(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td); image=root/'boot0.img'; image.write_bytes(bytes(p.BOOT_HW_BYTES)); digest=prep.digest(image)
            receipt=root/'receipt.json'
            data=dict(schema='family-mirror-backup-v1',status='verified',region='Boot0',windows_write_protection=True,
                      bytes=p.BOOT_HW_BYTES,image_path=str(image),stored_image_sha256=digest,first_source_sha256=digest,
                      second_source_sha256=digest,ram_manifest_sha256='a'*64,ram_transfer_receipt_sha256='b'*64,
                      identity=dict(computer_name='test',usb_location_paths=['USBROOT(0)'],usb_instance_id='test',serial='test-unit'))
            receipt.write_text(json.dumps(data)); item,_=prep.verified_backup('Boot0',image,receipt)
            self.assertEqual(item['sha256'],digest)
            data['image_path']=r'C:\MirrorPrivate\backups\boot0.img'
            receipt.write_text(json.dumps(data))
            mapped,_=prep.verified_backup('Boot0',image,receipt,r'C:\MirrorPrivate\backups',root)
            self.assertEqual(mapped['path'],data['image_path'])
            self.assertEqual(mapped['receipt_path'],r'C:\MirrorPrivate\backups\receipt.json')
            with self.assertRaises(ValueError):
                prep.verified_backup('Boot0',image,receipt,r'C:\WrongRoot',root)
            data['image_path']=str(image); receipt.write_text(json.dumps(data))
            with image.open('r+b') as f: f.write(b'x')
            with self.assertRaises(ValueError): prep.verified_backup('Boot0',image,receipt)
            data['second_source_sha256']='c'*64; receipt.write_text(json.dumps(data))
            with self.assertRaises(ValueError): prep.verified_backup('Boot0',image,receipt)

    def test_unverified_or_wrong_region_receipt_refused(self):
        with tempfile.TemporaryDirectory() as td:
            image=Path(td)/'image'; image.write_bytes(b'fixture')
            receipt=Path(td)/'receipt'; receipt.write_text(json.dumps({'schema':'family-mirror-backup-v1','status':'unverified'}))
            with self.assertRaises(ValueError): prep.verified_backup('Boot0',image,receipt)

    def test_ordinary_file_only(self):
        with tempfile.TemporaryDirectory() as td:
            with self.assertRaises(ValueError): prep.regular(Path(td))

    def test_network_boot_and_cleanup_use_identical_scripts(self):
        import importlib.util
        filename=Path(__file__).parent.parent/'network'/'restore_ordinary_boot.py'
        spec=importlib.util.spec_from_file_location('test_restore',filename)
        module=importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
        root,boot=str(uuid.UUID(int=1)),str(uuid.UUID(int=2))
        old,new=module.expected_scripts(root,boot)
        self.assertEqual(old,p.boot_script(prep.usb_command(root,boot)).ljust(2048,b'\n'))
        self.assertEqual(new,p.boot_script(prep.ordinary_command(root)).ljust(2048,b'\n'))
        with self.assertRaises(ValueError): module.expected_scripts('bad-guid',boot)


if __name__ == '__main__': unittest.main()
