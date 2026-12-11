"""Rebuild the licensed Deep Sea derivative into a NEW directory; install nothing."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--source', type=Path, required=True)
parser.add_argument('--ffmpeg', type=Path, required=True)
parser.add_argument('--output-dir', type=Path, required=True)
args = parser.parse_args()
source = args.source.resolve(strict=True)
ffmpeg = args.ffmpeg.resolve(strict=True)
output = args.output_dir.resolve()
expected = 'b6e044f4b183ba4a123521f4e67649d10b41133e5d5d4b076ca1fbd5d514905a'
if hashlib.sha256(source.read_bytes()).hexdigest() != expected:
    parser.error('Source does not match the verified Pexels original.')
if output.exists():
    parser.error('Output directory already exists; choose a new directory.')
output.mkdir(parents=True, exist_ok=False)
grade = "crop=608:1080:656:0,scale=540:960:flags=lanczos,curves=master='0/0 0.08/0 0.20/0.065 0.50/0.40 1/0.95',eq=saturation=1.16"
graph = (
    '[0:v]trim=start=7.5:end=19.5,setpts=2*(PTS-STARTPTS),fps=24,' + grade +
    ',tpad=stop_mode=clone:stop_duration=0.1,trim=duration=24,setpts=PTS-STARTPTS,split=2[a][b];'
    '[a]trim=start=4:end=24,setpts=PTS-STARTPTS[tail];'
    '[b]trim=start=0:end=4,setpts=PTS-STARTPTS[head];'
    '[tail][head]xfade=transition=fade:duration=4:offset=16,format=yuv420p[out]'
)
video = output / 'deep-sea-loop.mp4'
poster = output / 'deep-sea-poster.jpg'
command = [str(ffmpeg), '-hide_banner', '-nostdin', '-n', '-i', str(source),
    '-filter_complex_threads', '2', '-filter_complex', graph, '-map', '[out]', '-an',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-profile:v', 'high', '-level:v', '4.0',
    '-pix_fmt', 'yuv420p', '-threads', '8', '-bf', '2', '-refs', '3', '-g', '48', '-keyint_min', '48', '-sc_threshold', '0',
    '-r', '24', '-fps_mode', 'cfr', '-frames:v', '480', '-color_range', 'tv', '-colorspace', 'bt709',
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-video_track_timescale', '12288', '-movflags', '+faststart',
    '-metadata', 'title=Deep Sea - dark jellyfish loop',
    '-metadata', 'comment=Adapted from Pexels video17177445 by Nothing Ahead; see project provenance and Pexels License.', str(video)]
with (output / 'encode.log').open('wb') as log:
    subprocess.run(command, stdout=log, stderr=subprocess.STDOUT, check=True)
poster_command = [str(ffmpeg), '-hide_banner', '-nostdin', '-n', '-ss', '11', '-i', str(video),
    '-frames:v', '1', '-update', '1', '-q:v', '2', str(poster)]
with (output / 'poster.log').open('wb') as log:
    subprocess.run(poster_command, stdout=log, stderr=subprocess.STDOUT, check=True)
if hashlib.sha256(source.read_bytes()).hexdigest() != expected:
    raise RuntimeError('Source changed during the build.')
receipt = {'source_sha256': expected, 'source_unchanged': True,
    'ffmpeg_sha256': hashlib.sha256(ffmpeg.read_bytes()).hexdigest(), 'commands': [command, poster_command],
    'files': [{'path': p.name, 'bytes': p.stat().st_size, 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()} for p in (video, poster)]}
(output / 'rebuild-receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')
print(json.dumps(receipt['files'], indent=2))
