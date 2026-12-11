#!/usr/bin/env python3
"""Exact-build diagnostic: retain undamaged pixels in WebKit's software canvas.

Never edits the system library. This is a four-byte private-copy callsite patch,
equivalent to removing the early m_surface->clear({}) in updateRendering().
The later per-damage Src clears and first-frame full paint are untouched.
"""
import argparse, hashlib, json, os, pathlib, struct

SOURCE = pathlib.Path('/usr/lib/aarch64-linux-gnu/libwebkit2gtk-4.1.so.0.24.6')
SHA256 = '683b51f8a5edae2a8e0d27c1584e4e161826c49f3c76fffd06a480dda4b9e5e4'
BUILD_ID = 'b24ab3a4e0df82c8a89095d63627ce82cb8b4fa6'
CALLER, CALLER_SIZE, CALLSITE, CALLEE = 0x146b238, 2168, 0x146b410, 0x1466d1c
CONTEXT = bytes.fromhex('db433c94601640f9e1c30391fff300b943eeff97e00316aaccf3c094681a40f9')
NOP = bytes.fromhex('1f2003d5')

def main():
    parser=argparse.ArgumentParser();parser.add_argument('output',type=pathlib.Path);args=parser.parse_args()
    out=args.output.resolve()
    allowed=pathlib.Path('/home/mirror/family-mirror-browser-test/live-dashboard-v1/visual-fix/candidate').resolve(strict=True)
    assert out == allowed/'private-webkit' and not out.exists()
    data=SOURCE.read_bytes()
    assert len(data)==97836848 and hashlib.sha256(data).hexdigest()==SHA256
    assert data[:6]==b'\x7fELF\x02\x01' and struct.unpack_from('<H',data,18)[0]==183
    assert bytes.fromhex(BUILD_ID) in data
    phoff=struct.unpack_from('<Q',data,32)[0]
    entsize,count=struct.unpack_from('<HH',data,54)
    offsets=[]
    for i in range(count):
        kind,flags,off,va,pa,size,memsize,align=struct.unpack_from('<IIQQQQQQ',data,phoff+i*entsize)
        if kind==1 and flags&1 and va<=CALLSITE and CALLSITE+4<=va+size:
            offsets.append(off+CALLSITE-va)
    assert offsets==[CALLSITE]
    off=offsets[0]
    assert data[off-16:off+16]==CONTEXT
    calls=[]
    for address in range(CALLER,CALLER+CALLER_SIZE,4):
        instruction=struct.unpack_from('<I',data,address)[0]
        if instruction>>26!=0b100101:continue
        immediate=instruction&0x3ffffff
        if immediate&(1<<25):immediate-=1<<26
        if address+immediate*4==CALLEE:calls.append(address)
    assert calls==[CALLSITE]
    patched=data[:off]+NOP+data[off+4:]
    assert patched[:off]==data[:off] and patched[off+4:]==data[off+4:]
    digest=hashlib.sha256(patched).hexdigest()
    out.mkdir(mode=0o755)
    target=out/'libwebkit2gtk-4.1.so.0'
    with target.open('xb') as stream:
        stream.write(patched);stream.flush();os.fsync(stream.fileno())
    target.chmod(0o644)
    receipt={'original_path':str(SOURCE),'original_sha256':SHA256,'patched_sha256':digest,
             'original_build_id':BUILD_ID,'build_id_note_retained':True,
             'private_copy_only':True,'callsite_vaddr':hex(CALLSITE),'file_offset':hex(off),
             'old_bytes':data[off:off+4].hex(),'new_bytes':NOP.hex(),
             'source_equivalent':'Remove early m_surface->clear({}) from NonCompositedFrameRenderer::updateRendering; retain damage-local clears',
             'status':'unverified private diagnostic'}
    (out/'patch-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
    assert hashlib.sha256(SOURCE.read_bytes()).hexdigest()==SHA256
    print(json.dumps(receipt,indent=2))

if __name__=='__main__':main()
