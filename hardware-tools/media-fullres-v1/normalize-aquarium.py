"""Build Aquarium from five verified licensed source files into a NEW directory. No installs."""
import argparse,hashlib,json,subprocess
from pathlib import Path
P=argparse.ArgumentParser(description=__doc__)
P.add_argument('--source-dir',type=Path,required=True);P.add_argument('--ffmpeg',type=Path,required=True);P.add_argument('--output-dir',type=Path,required=True)
A=P.parse_args(); base=Path(__file__).resolve().parent;plan=json.loads((base.parent.parent/'design-presets/aquarium/grade-plan.json').read_text());out=A.output_dir.resolve();ff=A.ffmpeg.resolve(strict=True)
if out.exists():P.error('Choose a new output directory; existing files are never overwritten.')
sources=[]
for s in plan['shots']:
 p=(A.source_dir/s['file']).resolve(strict=True)
 if hashlib.sha256(p.read_bytes()).hexdigest()!=s['sha256']:P.error('Source hash mismatch: '+s['file'])
 sources.append(p)
out.mkdir(parents=True); commands=[]
def run(cmd,name):
 commands.append(cmd)
 with (out/name).open('wb') as log:subprocess.run(cmd,stdout=log,stderr=subprocess.STDOUT,check=True)
print('Normalizing five distinct takes at 24 unique frames/s',flush=True)
for i,(s,p) in enumerate(zip(plan['shots'],sources)):
 filt='trim=start_frame=30:end_frame=1710,setpts=N/(24*TB),'+(f"crop={s['crop']}," if s['crop'] else '')+'scale=1080:1920:flags=lanczos,'+plan['grade']+',setsar=1,format=yuv420p'
 run([str(ff),'-hide_banner','-nostdin','-n','-threads','4','-i',str(p),'-an','-vf',filt,'-c:v','ffv1','-level','3','-threads','4','-r','24','-fps_mode','cfr','-frames:v','1680','-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',str(out/f'shot-{i}.mkv')],f'shot-{i}.log')
 print(f'Shot {i+1}/5 normalized',flush=True)
