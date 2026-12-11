"""Build Aquarium from five verified licensed source files into a NEW directory. No installs."""
import argparse,hashlib,json,subprocess
from pathlib import Path
P=argparse.ArgumentParser(description=__doc__)
P.add_argument('--source-dir',type=Path,required=True);P.add_argument('--ffmpeg',type=Path,required=True);P.add_argument('--output-dir',type=Path,required=True)
A=P.parse_args(); base=Path(__file__).resolve().parent;plan=json.loads((base/'grade-plan.json').read_text());out=A.output_dir.resolve();ff=A.ffmpeg.resolve(strict=True)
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
 filt='trim=start_frame=30:end_frame=1710,setpts=N/(24*TB),'+(f"crop={s['crop']}," if s['crop'] else '')+'scale=540:960:flags=lanczos,'+plan['grade']+',setsar=1,format=yuv420p'
 run([str(ff),'-hide_banner','-nostdin','-n','-threads','4','-i',str(p),'-an','-vf',filt,'-c:v','ffv1','-level','3','-threads','4','-r','24','-fps_mode','cfr','-frames:v','1680','-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',str(out/f'shot-{i}.mkv')],f'shot-{i}.log')
 print(f'Shot {i+1}/5 normalized',flush=True)
inputs=[x for i in range(5) for x in ['-i',str(out/f'shot-{i}.mkv')]]
graph=';'.join(f'[{i}:v]settb=AVTB,setpts=PTS-STARTPTS[v{i}]' for i in range(5))+';'
last='v0'
for i in range(1,5):
 nxt=f'x{i}';graph+=f'[{last}][v{i}]xfade=transition=fade:duration=4:offset={66*i}[{nxt}];';last=nxt
graph+=f'[{last}]split[a][b];[a]trim=start=4:end=334,setpts=PTS-STARTPTS[tail];[b]trim=start=0:end=4,setpts=PTS-STARTPTS[head];[tail][head]xfade=transition=fade:duration=4:offset=326,format=yuv420p[out]'
video=out/'aquarium-loop.mp4';poster=out/'aquarium-poster.jpg'
run([str(ff),'-hide_banner','-nostdin','-n',*inputs,'-filter_complex_threads','2','-filter_complex',graph,'-map','[out]','-an','-c:v','libx264','-preset','slow','-crf','19','-profile:v','high','-level:v','4.0','-pix_fmt','yuv420p','-threads','8','-bf','2','-refs','3','-g','48','-keyint_min','48','-sc_threshold','0','-r','24','-fps_mode','cfr','-frames:v','7920','-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-video_track_timescale','12288','-movflags','+faststart','-metadata','title=Aquarium - five-view reef sequence','-metadata','comment=Five licensed Pexels clips by Engin Akyurt; see preset provenance. Modified 330-second aquarium background.',str(video)],'encode.log')
run([str(ff),'-hide_banner','-nostdin','-n','-ss','15','-i',str(video),'-frames:v','1','-update','1','-q:v','2',str(poster)],'poster.log')
for s,p in zip(plan['shots'],sources):assert hashlib.sha256(p.read_bytes()).hexdigest()==s['sha256']
receipt={'purpose':'330-second varied Aquarium asset; no repeated short clip','sources_unchanged':True,'duration_seconds':330,'frames':7920,'fps':24,'ffmpeg_sha256':hashlib.sha256(ff.read_bytes()).hexdigest(),'commands':commands,'files':[{'path':p.name,'bytes':p.stat().st_size,'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in [video,poster]]}
(out/'render-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps(receipt['files'],indent=2),flush=True)
