"""Offline, dependency-free implementation of public/styles/video-edge.css.

Writes only to an explicit NEW output directory. Pixel-center samples match the
CSS stops; H.264 chroma subsampling/quantization can make decoded edges differ.
Native UI's clear logical rightmost column is a separate overlay invariant,
never a request to leave the background video unmasked.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import struct
import zlib

WIDTH, HEIGHT, INSET, RADIUS, FADE = 1080, 1920, 12, 80, 4
STOPS = ((0, 0), (.5, 1 / 15), (1.5, 8 / 15), (2.5, 13 / 15), (4, 1))


def retention_at(x, y, width=WIDTH):
    # Signed distance inside a rounded rectangle; all coordinates are CSS px.
    qx = abs(x - width / 2) - (width / 2 - INSET - RADIUS)
    qy = abs(y - HEIGHT / 2) - (HEIGHT / 2 - INSET - RADIUS)
    inward = RADIUS - math.hypot(max(qx, 0), max(qy, 0)) - min(max(qx, qy), 0)
    if inward <= 0:
        return 0
    if inward >= FADE:
        return 255
    for (d0, r0), (d1, r1) in zip(STOPS, STOPS[1:]):
        if inward <= d1:
            return round(255 * (r0 + (r1 - r0) * (inward - d0) / (d1 - d0)))
    raise AssertionError('unreachable')


def png(path, width, height, pixels, channels):
    """PNG without external dependencies; unfiltered rows, lossless compression."""
    assert channels in (1, 3, 4) and len(pixels) == width * height * channels
    color_type = {1: 0, 3: 2, 4: 6}[channels]
    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data))
    stride = width * channels
    raw = b''.join(b'\0' + pixels[y * stride:(y + 1) * stride] for y in range(height))
    content = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, color_type, 0, 0, 0))
    content += chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    path.write_bytes(content)


def verify(retain, native_alpha):
    checks = []
    def require(value, label):
        assert value, label
        checks.append(label)
    require(len(retain) == WIDTH * HEIGHT, 'dimensions 1080x1920')
    require(all(retain[y * WIDTH:(y + 1) * WIDTH] == retain[y * WIDTH:(y + 1) * WIDTH][::-1]
                for y in range(HEIGHT)), 'exact left/right symmetry')
    require(all(retain[y * WIDTH:(y + 1) * WIDTH] == retain[(HEIGHT - 1 - y) * WIDTH:(HEIGHT - y) * WIDTH]
                for y in range(HEIGHT // 2)), 'exact top/bottom symmetry')
    require(not any(retain[:INSET * WIDTH]) and not any(retain[-INSET * WIDTH:]), '12 black top/bottom rows')
    require(all(not any(retain[y * WIDTH:y * WIDTH + INSET]) and not any(retain[(y + 1) * WIDTH - INSET:(y + 1) * WIDTH])
                for y in range(HEIGHT)), '12 black left/right columns')
    mid = HEIGHT // 2 * WIDTH
    profile = list(retain[mid + INSET - 1:mid + INSET + 6])
    require(profile == [0, 17, 136, 221, 244, 255, 255], 'exact CSS straight-edge inward fade stops')
    require(all(retention_at(INSET + RADIUS - r, INSET + RADIUS) == expected
                for r, expected in ((80, 0), (79.5, 17), (78.5, 136), (77.5, 221), (76, 255))), '80px corner radial stop samples')
    require(retain[(HEIGHT // 2) * WIDTH + WIDTH // 2] == 255, 'center fully retained')
    require(all(native_alpha[y * WIDTH + WIDTH - 1] == 0 for y in range(HEIGHT)), 'native last logical column stays clear')
    require(all(native_alpha[y * WIDTH + WIDTH - 2] == 255 for y in range(HEIGHT)), 'native right 1px offset retained')
    return checks, profile


def generate(out):
    out.mkdir(parents=True, exist_ok=False)
    retain = bytes(retention_at(x + .5, y + .5) for y in range(HEIGHT) for x in range(WIDTH))
    native_alpha = bytes(0 if x == WIDTH - 1 else 255 - retention_at(x + .5, y + .5, WIDTH - 1)
                         for y in range(HEIGHT) for x in range(WIDTH))
    checks, profile = verify(retain, native_alpha)
    overlay = bytearray(WIDTH * HEIGHT * 4)
    overlay[3::4] = bytes(255 - p for p in retain)
    native_overlay = bytearray(WIDTH * HEIGHT * 4)
    native_overlay[3::4] = native_alpha
    png(out / 'retention-1080x1920.png', WIDTH, HEIGHT, retain, 1)
    png(out / 'edge-overlay-1080x1920.png', WIDTH, HEIGHT, overlay, 4)
    png(out / 'native-overlay-reference-1080x1920.png', WIDTH, HEIGHT, native_overlay, 4)
    # Bright poster fixture makes every dark edge visible for visual inspection.
    preview = bytearray()
    for y in range(HEIGHT):
        for x in range(WIDTH):
            color = (235, 174, 80) if (x // 80 + y // 80) % 2 else (48, 192, 210)
            factor = retain[y * WIDTH + x] / 255
            preview.extend(round(c * factor) for c in color)
    png(out / 'masked-poster-fixture.png', WIDTH, HEIGHT, preview, 3)
    receipt = {'width': WIDTH, 'height': HEIGHT, 'inset': INSET, 'radius': RADIUS, 'fade_inward': FADE,
               'sampling': 'pixel centers; CSS alpha stops, 8-bit rounding', 'fade_profile': profile, 'checks': checks,
               'native_guard': 'Native UI logical last column remains transparent. Video remains symmetric.',
               'files': {p.name: {'bytes': p.stat().st_size, 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()}
                         for p in sorted(out.glob('*.png'))}}
    (out / 'verification.json').write_text(json.dumps(receipt, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(receipt, indent=2))


def ffmpeg_graph(base='base', mask_index=1, output='out'):
    # base must already be final 1080x1920, BT.709 limited-range YUV. Bake AFTER
    # every resize/crop/loop transform. A single final H.264 encode follows.
    return (f'[{base}]scale=iw:ih:in_color_matrix=bt709:in_range=tv:out_range=pc,format=rgb24[edge_rgb];'
            f'[{mask_index}:v]format=rgba[edge_alpha];'
            '[edge_rgb][edge_alpha]overlay=x=0:y=0:format=rgb:shortest=1:repeatlast=1[edge_composite];'
            f'[edge_composite]scale=iw:ih:out_color_matrix=bt709:in_range=pc:out_range=tv,format=yuv420p[{output}]')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    gen = sub.add_parser('generate')
    gen.add_argument('--output-dir', type=Path, required=True)
    graph = sub.add_parser('graph')
    graph.add_argument('--base-label', default='base')
    graph.add_argument('--mask-index', type=int, default=1)
    graph.add_argument('--output-label', default='out')
    args = parser.parse_args()
    if args.command == 'generate':
        generate(args.output_dir)
    else:
        print(ffmpeg_graph(args.base_label, args.mask_index, args.output_label))


if __name__ == '__main__':
    main()
