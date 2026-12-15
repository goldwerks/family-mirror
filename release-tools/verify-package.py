#!/usr/bin/env python3
"""Read-only admission/privacy checks, plus generated file manifest and summary."""
from pathlib import Path
import hashlib
import json
import re
import struct
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
GENERATED = {'RELEASE_MANIFEST.json', 'release-tools/audit-report.json', 'release-tools/FILE_LIST.md'}
EXCLUDED = {'.git', 'node_modules', '__pycache__'}
HARDWARE_IMAGES = {
    'docs/images/prog1-detail.png': 'b147a70f829bafe7b6d2e5d42770b6977b09d58d3c7ba21b65988a4ded4c167a',
    'docs/images/prog1-location.jpg': '12a22d734e1e3dbbdf39e755fd51e370a1c9ab8fa25b44b8077e9bbe7534792b',
    'docs/images/build-01-model-label.jpg': 'b3b2e8ac3c2437f9bd598a597c57b759a9d65a4109b1739826374a4cbc05d67c',
    'docs/images/build-02-rear-internals.jpg': '59847204340f962888356b342ab4d905ec5e590d14544092ba2ca50aa4c0b14f',
    'docs/images/build-03-panel-label.jpg': 'efd2d9f6ccaa19a7d8d315bed1996c9ec357961e93a2482228128a261ac90c90',
    'docs/images/build-04-mainboard-prog1.jpg': '6169ca72c8900f5388821ff9ff0197806b2dae5075a6333d35fdef572b70b856',
    'docs/images/build-05-prog1-jumper.jpg': '8a9a8934c0a55e2b180aa75a269434993e7f904a1f257a7e2123c935dc97da5a',
    'docs/images/build-06-debian-tty1.jpg': '556ea2b70909fdaf3e8c462b2c37816578de7dea15df72c3d9dbdbf2720040be',
    'docs/images/build-07-display-calibration.jpg': 'be60b6aaabf84d77fd045cadcf76cbbc8b08989966791207bd2d15fc683b8a87',
}
BINARY = {'.mp4', '.mov', '.mkv', '.jpg', '.jpeg', '.zip', '.gz', '.xz', '.img', '.deb', '.dll', '.exe', '.so', '.a', '.o', '.bin', '.pyc', '.dat'}
PATTERNS = {
    'private-key': r'-----BEGIN (?:OPENSSH |RSA |EC |DSA )?PRIVATE KEY-----',
    'github-token': r'(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{30,})',
    'google-token': r'(?:ya29\.[A-Za-z0-9_-]{15,}|AIza[0-9A-Za-z_-]{30,}|1//[0-9A-Za-z_-]{40,})',
    'personal-windows-path': r'(?i)[a-z]:[\\/]+Users[\\/]+(?!Public(?:[\\/]|$)|example(?:[\\/]|$)|USER(?:[\\/]|$))[^\s\\/"\']+',
}
EMAIL = re.compile(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}')
ATTRIBUTION_PATHS = {
    'hardware-tools/linux/mesa-26.1.6/manifest.json',
    'hardware-tools/linux/video-compat/h264-flush-v1/gstv4l2codech264dec.c',
    'hardware-tools/linux/video-compat/h264-flush-v1/h264-flushing.patch',
    'hardware-tools/linux/live-dashboard-v1/cage-source/cage.1.scd',
    'hardware-tools/linux/live-dashboard-v1/cage-source/README.md',
    'hardware-tools/etnaviv-submit-trace-v1/headers/drm.h',
    'hardware-tools/etnaviv-submit-trace-v1/headers/drm_mode.h',
    'hardware-tools/etnaviv-submit-trace-v2/headers/drm.h',
    'hardware-tools/etnaviv-submit-trace-v2/headers/drm_mode.h',
    'hardware-tools/etnaviv-submit-trace-v2/reference/cmdstream.xml.h',
    'hardware-tools/etnaviv-submit-trace-v2/reference/state_3d.xml.h',
}

def sha(data):
    return hashlib.sha256(data).hexdigest()

def main():
    issues, reviewed, missing_links, rows = [], [], [], []
    package = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))
    lock = json.loads((ROOT / 'package-lock.json').read_text(encoding='utf-8'))
    version = package.get('version', '')
    if (not re.fullmatch(r'\d+\.\d+\.\d+', version)
            or lock.get('version') != version
            or lock.get('packages', {}).get('', {}).get('version') != version):
        issues.append({'kind': 'release-version-mismatch'})
    admission = json.loads((ROOT / 'release-tools/admission.json').read_text(encoding='utf-8'))
    receipt = json.loads((ROOT / 'release-tools/source-copy-receipt.json').read_text(encoding='utf-8'))
    owned = {row['path']: row for row in receipt['files']}
    if set(admission['files']) != set(owned):
        issues.append({'kind': 'admission-receipt-mismatch'})
    for rel, item in owned.items():
        path = ROOT / rel
        if not path.is_file() or sha(path.read_bytes()) != item['release_sha256']:
            issues.append({'path': rel, 'kind': 'source-copy-hash-mismatch'})
    for path in sorted(ROOT.rglob('*')):
        if not path.is_file() or any(part in EXCLUDED for part in path.relative_to(ROOT).parts):
            continue
        rel = path.relative_to(ROOT).as_posix()
        if rel in GENERATED:
            continue
        if path.is_symlink():
            issues.append({'path': rel, 'kind': 'symlink'})
            continue
        data = path.read_bytes()
        rows.append({'path': rel, 'bytes': len(data), 'sha256': sha(data)})
        if rel in HARDWARE_IMAGES:
            provenance = json.loads((ROOT / 'docs/images/HARDWARE_PROVENANCE.json').read_text(encoding='utf-8'))
            entries = [entry for entry in provenance['images'] if entry['file'] == path.name]
            if (sha(data) != HARDWARE_IMAGES[rel] or len(entries) != 1
                    or entries[0]['sha256'] != sha(data) or entries[0]['bytes'] != len(data)
                    or entries[0]['contains_real_account_data'] or entries[0]['exif_or_xmp_present']):
                issues.append({'path': rel, 'kind': 'hardware-photo-provenance'})
            continue
        if '.verification' in path.parts or path.name in {'MIRROR_DEVICE.md', 'GOOGLE_SETUP_STATUS.md', '.env', 'settings.json', 'weather.json', 'ram-manifest.json', 'build-evidence.json', 'install-plan.json', 'active-spl.json'} or path.suffix.lower() in BINARY or '.so.' in path.name:
            issues.append({'path': rel, 'kind': 'excluded-artifact'})
        if rel == 'docs/images/dashboard-demo.png':
            provenance = json.loads((path.parent / 'PROVENANCE.json').read_text(encoding='utf-8'))
            assert data[:8] == b'\x89PNG\r\n\x1a\n'
            if struct.unpack('>II', data[16:24]) != (1080, 1920) or sha(data) != provenance['sha256'] or provenance['contains_real_account_data']:
                issues.append({'path': rel, 'kind': 'synthetic-image-provenance'})
            continue
        try:
            text = data.decode('utf-8')
        except UnicodeError:
            issues.append({'path': rel, 'kind': 'unexpected-binary'})
            continue
        if '\x00' in text or '\ufffd' in text:
            issues.append({'path': rel, 'kind': 'invalid-text'})
        for kind, pattern in PATTERNS.items():
            if re.search(pattern, text):
                issues.append({'path': rel, 'kind': kind})
        if rel.startswith('public/') and path.suffix == '.html':
            for target in re.findall(r'(?:src|href)=["\'](/(?:styles/)?[^"\'?#]+)', text):
                if target.endswith(('.js', '.css')) and not (ROOT / 'public' / target.lstrip('/')).is_file():
                    issues.append({'path': rel, 'kind': 'missing-runtime-asset', 'target': target})
        emails = set(EMAIL.findall(text))
        if emails:
            synthetic = all(email.endswith(('@example.test', '@example.com', '@example.org')) for email in emails)
            test_source = rel.startswith('test/') or rel == 'hardware-tools/linux/live-dashboard-v1/tests/verify-supervisor-lifecycle.py'
            if rel in ATTRIBUTION_PATHS or (test_source and synthetic):
                reviewed.append({'path': rel, 'kind': 'retained-public-attribution' if rel in ATTRIBUTION_PATHS else 'synthetic-test-addresses', 'count': len(emails)})
            else:
                issues.append({'path': rel, 'kind': 'unreviewed-email', 'count': len(emails)})
        if path.suffix == '.md':
            for link in re.findall(r'\]\(([^)]+)\)', text):
                if '://' in link or link.startswith('#') or link.startswith('mailto:'):
                    continue
                target = link.split('#', 1)[0].split(' "', 1)[0]
                if target and not (path.parent / target).exists():
                    missing_links.append({'path': rel, 'target': target})
    manifest = {'schema': 'family-mirror-public-release-manifest-v1', 'release': 'v' + version, 'files': rows, 'file_count': len(rows), 'total_bytes': sum(row['bytes'] for row in rows), 'excludes_self_and_derived_reports': sorted(GENERATED)}
    (ROOT / 'RELEASE_MANIFEST.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8', newline='\n')
    report = {'schema': 'family-mirror-public-release-audit-v1', 'passed': not issues, 'file_count': len(rows), 'total_bytes': manifest['total_bytes'], 'source_files': len(owned), 'release_transformations': [{'path': rel, 'changes': row['transformations']} for rel, row in owned.items() if row['transformations']], 'issues': issues, 'reviewed_address_classes': reviewed, 'missing_local_markdown_targets': missing_links, 'media_policy': 'Only the reviewed synthetic dashboard PNG and two hash-pinned owner-confirmed hardware photos are included; no stock clips, generated video, posters or real UI capture.', 'scan_limit': 'Pattern/admission checks plus manual source review; not a proof of absence of every possible secret.'}
    (ROOT / 'release-tools/audit-report.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8', newline='\n')
    table = '# Release file list\n\nGenerated by `verify-package.py`. Hashes are in `RELEASE_MANIFEST.json`.\n\n| File | Bytes |\n| --- | ---: |\n' + ''.join(f"| `{row['path']}` | {row['bytes']:,} |\n" for row in rows)
    (ROOT / 'release-tools/FILE_LIST.md').write_text(table, encoding='utf-8', newline='\n')
    print(json.dumps({'passed': not issues, 'file_count': len(rows), 'total_bytes': manifest['total_bytes'], 'issues': issues, 'missing_local_markdown_targets': missing_links}))
    return 0 if not issues else 1

if __name__ == '__main__':
    raise SystemExit(main())
