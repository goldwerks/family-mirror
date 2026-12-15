#!/usr/bin/env python3
"""Copy only admitted text sources into this release; never change the source tree."""
import argparse
import hashlib
import difflib
import json
import os
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent.parent
ADMISSION = ROOT / 'release-tools' / 'admission.json'
RECEIPT = ROOT / 'release-tools' / 'source-copy-receipt.json'
DECODER = 'hardware-tools/linux/video-compat/h264-flush-v1/gstv4l2codech264dec.c'
DECODER_PATCH = 'hardware-tools/linux/video-compat/h264-flush-v1/h264-flushing.patch'
DECODER_NOTICE = '''/*
 * FamilyMirror public-source modification notice - 2026-12-10.
 * This GStreamer 1.26.2 file carries the H.264-only backport of upstream
 * commit ac07f625c320a5b3ab38b0bdd098ed69104247dc, preserving normal
 * GST_FLOW_FLUSHING results during seek/loop handling. See h264-flushing.patch.
 * Original upstream copyright and license notices are retained below.
 */
'''

def sha(data):
    return hashlib.sha256(data).hexdigest()

def apply_unified(source, patch, reverse=False):
    """Strict context-checked single-file patch, used only for release provenance."""
    lines = source.splitlines(keepends=True)
    output, position, hunks = [], 0, []
    for line in patch.splitlines(keepends=True):
        match = re.match(r'@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@', line)
        if match:
            hunks.append([])
            continue
        if not hunks or line.startswith('\\ No newline'):
            continue
        if line[:1] not in (' ', '+', '-'):
            raise ValueError('Unexpected source-patch line')
        hunks[-1].append(line)
    for hunk in hunks:
        consumed = [line[1:] for line in hunk if line[0] in (' ', '+' if reverse else '-')]
        matches = [index for index in range(position, len(lines) - len(consumed) + 1) if lines[index:index + len(consumed)] == consumed]
        if len(matches) != 1:
            raise ValueError('Source-patch context missing or ambiguous')
        start = matches[0]
        output.extend(lines[position:start])
        output.extend(line[1:] for line in hunk if line[0] in (' ', '-' if reverse else '+'))
        position = start + len(consumed)
    output.extend(lines[position:])
    return ''.join(output)

def release_text(rel, data, source):
    text = data.decode('utf-8')
    changes = []
    if rel in ('package.json', 'package-lock.json'):
        package = json.loads(text)
        package['version'] = '0.3.0'
        if rel == 'package.json':
            package['license'] = 'MIT'
        elif '' in package.get('packages', {}):
            package['packages']['']['version'] = '0.3.0'
            package['packages']['']['license'] = 'MIT'
        text = json.dumps(package, indent=2) + '\n'
        changes.append('Public source release version 0.3.0 and authorized MIT metadata')
    if rel == 'server.mjs':
        pattern = r"const DEFAULTS=\{config:\{timezone:'[^']+',units:'[^']+',location:\{name:'[^']+',latitude:[-\d.]+,longitude:[-\d.]+\}\},chores:\[\]\};"
        after = "const DEFAULTS={config:{timezone:'Europe/London',units:'celsius',location:{name:'London, United Kingdom',latitude:51.5074,longitude:-0.1278}},chores:[]};"
        text, count = re.subn(pattern, after, text)
        if count != 1:
            raise ValueError('Default-location source contract changed')
        changes.append('Neutral example location, Celsius and Europe/London defaults')
    if rel in ('public/app.js', 'public/index.html', 'design-presets/base-style-1/index.html'):
        if rel == 'public/app.js':
            text, count = re.subn(r"(const place = [^\r\n]*\|\| )'[^']+';", r"\1'London';", text)
            if count != 1:
                raise ValueError('Location fallback contract changed')
        else:
            text = re.sub(r'(<p id="weather-location"[^>]*>)[^<]+', r'\1London', text)
            text = re.sub(r'(<input[^>]*id="weather-city"[^>]*placeholder=")[^"]+', r'\1London', text)
        changes.append('Neutral location placeholder')
        if rel == 'public/index.html':
            text = text.replace('id="time-zone" type="text" value="America/Los_Angeles"', 'id="time-zone" type="text" value="Europe/London"')
            text = re.sub(r'name="label" value="[^"]+"', 'name="label" value="Person 1"', text)
            text = re.sub(r'<datalist id="oura-person-labels">.*?</datalist>', '<datalist id="oura-person-labels"><option value="Person 1"><option value="Person 2"></datalist>', text)
            text = text.replace('add both of you as test users', 'add each household member as a test user')
            changes.append('Neutral Oura display-name examples and household-neutral wording')
    if rel == 'test/weather-cache.test.mjs':
        text = text.replace("timezone:'America/Los_Angeles',units:'fahrenheit'", "timezone:'Europe/London',units:'celsius'")
        location = re.search(r"name:'([^']+)',latitude:[-\d.]+,longitude:[-\d.]+", text)
        if not location:
            raise ValueError('Cache fixture location contract changed')
        text = text[:location.start()] + "name:'Example city',latitude:51.5074,longitude:-0.1278" + text[location.end():]
        text = text.replace(repr(location.group(1)), "'Example city'")
        text = text.replace("app.settings({units:'celsius'})", "app.settings({units:'fahrenheit'})")
        text = text.replace(".units,'celsius'", ".units,'fahrenheit'")
        text = text.replace("get('temperature_unit'),'celsius'", "get('temperature_unit'),'fahrenheit'")
        changes.append('Cache fixture aligned with neutral release defaults')
    if rel == 'test/live-events.test.mjs':
        text = text.replace("app.post('/api/settings',{units:'celsius'})", "app.post('/api/settings',{units:'fahrenheit'})")
        changes.append('Settings-change fixture uses nondefault units in the release')
    if rel in ('design-presets/cyberpunk-retro/render.mjs', 'design-presets/digital-rise/render.mjs'):
        text, count1 = re.subn(r"const pw = value\('--playwright', '[^']+'\);", "const pw = value('--playwright', process.env.PLAYWRIGHT_MODULE);", text)
        text, count2 = re.subn(r"const ffmpeg = value\('--ffmpeg', '[^']+'\);", "const ffmpeg = value('--ffmpeg', process.env.FFMPEG);\nif (!pw || !ffmpeg) throw new Error('Provide --playwright <module file> and --ffmpeg <executable>, or PLAYWRIGHT_MODULE and FFMPEG.');", text)
        if count1 != 1 or count2 != 1:
            raise ValueError('Generator dependency contract changed')
        changes.append('Explicit caller-provided tool paths; personal defaults removed')
    if rel == 'public/setup.html':
        text = text.replace('both of you', 'your household').replace('both Google accounts', 'your Google accounts')
        text = text.replace('your wife’s Google email', 'each additional account’s email')
        text = text.replace('your wife’s account', 'another household account')
        text = text.replace('your wife cannot', 'other people cannot')
        text = text.replace('If your wife ', 'If another person ')
        changes.append('Household-neutral setup wording')
    if rel == DECODER:
        text = DECODER_NOTICE + text
        changes.append('Dated LGPL modification notice; backport code and original notices unchanged')
    if rel == DECODER_PATCH:
        patched = (source / DECODER).read_text(encoding='utf-8')
        original = apply_unified(patched, text, reverse=True)
        modified = DECODER_NOTICE + patched
        name = 'subprojects/gst-plugins-bad/sys/v4l2codecs/gstv4l2codech264dec.c'
        text = f'diff --git a/{name} b/{name}\n' + ''.join(difflib.unified_diff(original.splitlines(keepends=True), modified.splitlines(keepends=True), fromfile='a/' + name, tofile='b/' + name))
        if apply_unified(original, text) != modified:
            raise ValueError('Release source patch does not reproduce the distributed decoder')
        changes.append('Source patch also emits the dated LGPL modification notice')
    if rel in ('hardware-tools/linux/camera-demand-v1/baseline-sha256.json',
               'public/phone.html', 'public/styles/deep-sea-scene.js', 'public/styles/deep-sea.css',
               'public/styles/fui-cinematic-lively.css', 'public/styles/fui-cyan-lively.css') and '\r\n' in text:
        text = text.replace('\r\n', '\n')
        changes.append('Normalize line endings to LF')
    if '\x00' in text or '\ufffd' in text:
        raise ValueError('Non-text or invalid text: ' + rel)
    return text.encode('utf-8'), changes

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, required=True)
    args = parser.parse_args()
    source = args.source.resolve(strict=True)
    if source == ROOT or ROOT in source.parents or source in ROOT.parents:
        raise SystemExit('Source and staging must be separate trees')
    admission = json.loads(ADMISSION.read_text(encoding='utf-8'))
    previous = json.loads(RECEIPT.read_text(encoding='utf-8')) if RECEIPT.exists() else {'files': []}
    owned = {row['path']: row['release_sha256'] for row in previous['files']}
    prepared = []
    for rel in admission['files']:
        pp = Path(rel)
        if pp.is_absolute() or '..' in pp.parts or any(part in {'.git', '.verification', 'node_modules', '__pycache__'} for part in pp.parts):
            raise ValueError('Unadmitted path: ' + rel)
        original = source / pp
        destination = ROOT / pp
        if original.is_symlink() or not original.is_file() or not original.resolve().is_relative_to(source):
            raise ValueError('Unsafe source: ' + rel)
        data = original.read_bytes()
        if len(data) > 2_000_000:
            raise ValueError('Unexpected large source: ' + rel)
        output, transformations = release_text(rel, data, source)
        if destination.exists() and (destination.is_symlink() or rel not in owned or sha(destination.read_bytes()) != owned[rel]):
            raise ValueError('Refusing to overwrite an unowned or edited file: ' + rel)
        prepared.append((rel, destination, output, {'path': rel, 'source_sha256': sha(data), 'release_sha256': sha(output), 'bytes': len(output), 'transformations': transformations}))
    # Keep source-preparation hashes coherent with the notice-only LGPL change.
    by_name = {item[0]: item for item in prepared}
    prefix = 'hardware-tools/linux/video-compat/'
    metadata_name = prefix + 'manifest.json'
    metadata = json.loads(by_name[metadata_name][2])
    for name in metadata['source_files']:
        metadata['source_files'][name] = sha(by_name[prefix + name][2])
    replacements = {metadata_name: json.dumps(metadata, indent=2).encode('utf-8') + b'\n'}
    checksums_name = prefix + 'SOURCE-SHA256SUMS'
    checksums = []
    for line in by_name[checksums_name][2].decode('utf-8').splitlines():
        _, relative = line.split('  ', 1)
        full = prefix + relative
        content = replacements.get(full, by_name[full][2])
        checksums.append(sha(content) + '  ' + relative)
    replacements[checksums_name] = ('\n'.join(checksums) + '\n').encode('utf-8')
    prepared = [(rel, destination, replacements.get(rel, output), row) for rel, destination, output, row in prepared]
    for rel, _, output, row in prepared:
        if rel in replacements:
            row.update({'release_sha256': sha(output), 'bytes': len(output)})
            row['transformations'].append('Release source hashes include LGPL notice; historical device hashes unchanged')
    # Validate the entire input set before replacing any owned output.
    for rel, destination, output, row in prepared:
        destination.parent.mkdir(parents=True, exist_ok=True)
        temporary = destination.with_name(destination.name + '.release-tmp')
        with temporary.open('xb') as stream:
            stream.write(output)
            stream.flush()
            os.fsync(stream.fileno())
        temporary.replace(destination)
    result = {'schema': 'family-mirror-release-source-copy-v1', 'source_root_recorded': False, 'files': [row for _, _, _, row in prepared]}
    RECEIPT.write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8', newline='\n')
    print(json.dumps({'copied_files': len(prepared), 'bytes': sum(row['bytes'] for row in result['files']), 'transformed_files': sum(bool(row['transformations']) for row in result['files'])}))

if __name__ == '__main__':
    main()
