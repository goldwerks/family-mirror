#!/usr/bin/env python3
"""Read-only verification of archived correction text; no device/library access."""
import ast
import difflib
import hashlib
import json
from pathlib import Path

BASE = Path(__file__).resolve().parent
manifest = json.loads((BASE / 'text-artifact-manifest.json').read_text())
for entry in manifest['files']:
    path = BASE / entry['path']
    assert path.resolve().is_relative_to(BASE)
    data = path.read_bytes()
    assert len(data) == entry['bytes']
    assert hashlib.sha256(data).hexdigest() == entry['sha256'], entry['path']
for entry in json.loads((BASE / 'upstream/source-download.json').read_text()):
    data = (BASE / 'upstream' / entry['name']).read_bytes()
    assert len(data) == entry['bytes']
    assert hashlib.sha256(data).hexdigest() == entry['sha256']
source = (BASE / 'upstream/NonCompositedFrameRenderer.cpp').read_bytes().decode()
removed = '        m_surface->clear({ });\n\n'
assert source.count(removed) == 1
patched = source.replace(removed, '', 1)
assert 'Only the damaged rects are repainted' in patched
assert 'canvas->clear(*clearColor);' in patched
assert 'canvas->drawRect(' in patched and 'drawRect(webPage->bounds());' in patched
name = 'Source/WebKit/WebProcess/WebPage/CoordinatedGraphics/NonCompositedFrameRenderer.cpp'
expected = ''.join(difflib.unified_diff(source.splitlines(keepends=True), patched.splitlines(keepends=True),
    fromfile='a/' + name, tofile='b/' + name))
assert (BASE / 'retain-undamaged-software-pixels.patch').read_bytes().decode() == expected
ast.parse((BASE / 'patch-private-webkit.py').read_text())
receipt = json.loads((BASE / 'patch-receipt.json').read_text())
symbols = json.loads((BASE / 'evidence/matched-symbols.json').read_text())
assert receipt['original_build_id'] == symbols['build_id'] == 'b24ab3a4e0df82c8a89095d63627ce82cb8b4fa6'
assert receipt['original_sha256'] == '683b51f8a5edae2a8e0d27c1584e4e161826c49f3c76fffd06a480dda4b9e5e4'
assert receipt['patched_sha256'] == 'd3375b29e994a20a4b240c9480c8b706f7d0bdf4b4fc6e0e8cc0167d03041b06'
assert receipt['old_bytes'] == '43eeff97' and receipt['new_bytes'] == '1f2003d5'
assert receipt['callsite_vaddr'] == receipt['file_offset'] == '0x146b410'
word = int.from_bytes(bytes.fromhex(receipt['old_bytes']), 'little')
assert word >> 26 == 0b100101
offset = word & 0x3ffffff
if offset & (1 << 25):
    offset -= 1 << 26
assert int(receipt['callsite_vaddr'], 16) + offset * 4 == 0x1466d1c
print(json.dumps({'text_files_verified': len(manifest['files']), 'source_patch_matches': True,
    'exact_build_references_consistent': True, 'library_or_live_device_access': False}))
