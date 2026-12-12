"""Recreate the historical Ocean loop from the licensed Mixkit 51505 original.

No downloads, dependency installation or production-file changes. A receipt
pins the new intermediate for build-backgrounds.py; codec builds can vary.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

SOURCE_SHA256 = 'cf93a2d40151e2a37e7e0c33cf844bfb056f8c8e78026d789c6362f6356c961e'
SOURCE_BYTES = 78_430_747
INTERMEDIATE_SHA256 = '8dc6251a0e47f3bc87358b44ab2f25d7acd939d105b9307c26d2d153b0fb41c5'
GRAPH = ('[0:v]fps=24,split=2[main][first];'
         '[main]trim=start=1:end=21,setpts=PTS-STARTPTS[a];'
         '[first]trim=start=0:end=1,setpts=PTS-STARTPTS[b];'
         '[a][b]xfade=transition=fade:duration=1:offset=19,format=yuv420p[v]')


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def run(command, log):
    with log.open('xb') as stream:
        subprocess.run([str(item) for item in command], stdout=stream,
                       stderr=subprocess.STDOUT, check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', required=True, type=Path)
    parser.add_argument('--ffmpeg', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    args = parser.parse_args()
    source = args.source.resolve(strict=True)
    ffmpeg = args.ffmpeg.resolve(strict=True)
    if not source.is_file() or not ffmpeg.is_file():
        parser.error('Source and FFmpeg must be regular files')
    if source.stat().st_size != SOURCE_BYTES or sha(source) != SOURCE_SHA256:
        parser.error('Source differs from the verified Mixkit 51505 Full HD original')
    output = args.output.resolve()
    if output.exists():
        parser.error('Choose a new output directory')
    recipe_home = Path(__file__).resolve().parent
    if output == recipe_home or recipe_home in output.parents:
        parser.error('Keep generated files outside the recipe source folder')
    output.mkdir(parents=True)
    video = output / 'ocean-intermediate.mp4'
    # Preserve the observed encode argv; -n/nostdin only make file handling safer.
    command = [ffmpeg, '-hide_banner', '-loglevel', 'error', '-nostdin', '-n',
               '-i', source, '-filter_complex', GRAPH, '-map', '[v]', '-an',
               '-c:v', 'libx264', '-preset', 'fast', '-crf', '25',
               '-maxrate', '4500k', '-bufsize', '9000k', '-profile:v', 'high',
               '-level:v', '4.0', '-movflags', '+faststart', video]
    run(command, output / 'encode.log')
    digest = sha(video)
    matched = digest == INTERMEDIATE_SHA256
    run([ffmpeg, '-hide_banner', '-nostdin', '-n', '-i', video,
         '-map', '0:v:0', '-an', '-pix_fmt', 'yuv420p', '-f', 'framehash',
         output / 'decoded.framehash'], output / 'decode.log')
    decoded = (output / 'decoded.framehash').read_text()
    rows = [row.split(',') for row in decoded.splitlines()
            if row and not row.startswith('#')]
    frames_ok = ('#dimensions 0: 1080x1920' in decoded and '#tb 0: 1/24' in decoded
                 and len(rows) == 480
                 and all(int(row[2]) == index and int(row[3]) == 1
                         and int(row[4]) == 1080 * 1920 * 3 // 2
                         for index, row in enumerate(rows)))
    receipt = {
        'schema': 'family-mirror-ocean-intermediate-v1',
        'source_url': 'https://assets.mixkit.co/videos/51505/51505-1080.mp4',
        'source_sha256': SOURCE_SHA256,
        'source_bytes': SOURCE_BYTES,
        'recipe_graph': GRAPH,
        'ffmpeg_sha256': sha(ffmpeg),
        'command': [str(item) for item in command],
        'output_sha256': digest,
        'matches_historical_intermediate': matched,
        'decoded_1080x1920_480_frames': frames_ok,
        'valid': frames_ok,
    }
    (output / 'prepare-receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')
    if not frames_ok:
        raise SystemExit('Decoded frame count, timing or dimensions differ; see receipt')
    print(json.dumps({'valid': True, 'intermediate': str(video), 'sha256': digest,
                      'matches_historical_intermediate': matched,
                      'receipt': str(output / 'prepare-receipt.json')}))


if __name__ == '__main__':
    main()
