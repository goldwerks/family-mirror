"""Offline reviewed-shot assembly, bounded to at most two video inputs per job.

No installs, network, SSH, canonical writes or automatic source selection.
Final output: 1080x1920, 24fps, H.264 High4.0, BT.709 limited, silent.
The manifest must explicitly approve sources/crops/grades before final mode.
"""
import argparse
from fractions import Fraction
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import re
import shutil
import subprocess
import time

BASE = Path(__file__).resolve().parent
MASK_HOME = BASE
MASK = None
MASK_SHA = '2a77a50803542a2d026556a06c3d8eb2ebfedf149e8c91c3e99f41e065d58acb'
FPS = 24
COLOR = 'setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709'
COLOR_ARGS = ['-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709']


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()


def rgb_grade(grade):
    """Curves suppress dark water while keeping white endpoint and color detail."""
    if grade.get('mode') == 'luma-multiply':
        black, span = grade['black_255'], grade['span_255']
        assert 0 <= black <= 80 and 20 <= span <= 200
        factor=f"clip(((0.2126*r(X,Y)+0.7152*g(X,Y)+0.0722*b(X,Y))-{black})/{span},0,1)"
        return "geq=" + ':'.join(f"{c}='{c}(X,Y)*{factor}'" for c in 'rgb')
    b, lo, mid, saturation = (grade[k] for k in ('black_input','low_output','mid_output','saturation'))
    assert 0 <= b < .2 and 0 <= lo <= .2 and .2 <= mid <= .65 and .8 <= saturation <= 1.3
    s = saturation
    # RGB saturation around Rec.709 luminance, avoiding hidden YUV/601 conversion.
    matrix=[]
    for row in range(3):
        for col,weight in enumerate((.2126,.7152,.0722)):
            matrix.append(f'{"rgb"[row]}{"rgb"[col]}={((s if row==col else 0)+(1-s)*weight):.8f}')
    curve = f"curves=master='0/0 {b}/0 0.20/{lo} 0.50/{mid} 1/1'" if b else f"curves=master='0/0 0.20/{lo} 0.50/{mid} 1/1'"
    return curve + ',colorchannelmixer=' + ':'.join(matrix) + (f",colorchannelmixer=rr={grade['exposure']}:gg={grade['exposure']}:bb={grade['exposure']}" if grade.get('exposure',1) != 1 else '')


def normalize_filter(shot, frames, width, height):
    source = shot['source']
    x,y,w,h = shot['crop']
    start = shot['start_seconds']
    end = start + frames/FPS*shot['speed'] + 2/float(Fraction(str(source['fps'])))
    matrix = source['matrix']
    input_range = source['range']
    return (f'trim=start={start:.9f}:end={end:.9f},setpts=(PTS-STARTPTS)/{shot["speed"]},'
            f'fps=fps={FPS}:start_time=0,trim=end_frame={frames},'
            f'crop={w}:{h}:{x}:{y}:exact=1,'
            f'scale={width}:{height}:flags=lanczos:in_color_matrix={matrix}:in_range={input_range}:out_range=pc,'
            'format=rgb24,' + rgb_grade(shot['grade']) + ','
            'scale=iw:ih:out_color_matrix=bt709:in_range=pc:out_range=tv:flags=bilinear+accurate_rnd+full_chroma_int,'
            f'format=yuv420p,setsar=1,{COLOR},setpts=N/({FPS}*TB)')


def validate(plan, final, source_dir):
    assert plan['schema'] == 'jellyfish-reviewed-shots-v1'
    assert plan['fps'] == FPS and plan['canvas'] == [1080,1920]
    assert 6480 <= plan['target_frames'] <= 7200, 'Reviewed target must be270-300seconds'
    fade = plan['fade_frames']
    assert isinstance(fade,int) and 48 <= fade <= 96
    shots = plan['shots']
    assert 2 <= len(shots) <= 16
    assert len({s['id'] for s in shots}) == len(shots), 'Each shot ID must be unique'
    assert sum(s['output_frames']-fade for s in shots) == plan['target_frames'], 'No filler/frozen tails: planned cycle must equal reviewed target'
    if final:
        assert plan.get('final_visual_approval') is True, 'Final crop/grade/transition review is required'
    for shot in shots:
        assert re.fullmatch(r'[a-zA-Z0-9_-]+',shot['id'])
        assert isinstance(shot['output_frames'],int) and shot['output_frames'] > 2*fade
        source = shot['source']
        assert min(source['width'],source['height']) >= 2160 and max(source['width'],source['height']) >= 3840, 'Use real4Ksource, not1080upscale'
        rate = float(Fraction(str(source['fps'])))
        # 23.976fps may use a tiny1.001x cadence correction instead of a duplicate.
        assert .5 <= shot['speed'] <= 1.00101 and rate*shot['speed'] >= 23.999, 'Slowdown would duplicate frames'
        assert source['matrix'] in ('bt709','bt601','smpte170m','bt470bg') and source['range'] in ('tv','pc')
        assert len(shot['crop']) == 4
        x,y,w,h = shot['crop']
        assert all(isinstance(i,int) for i in (x,y,w,h))
        assert x>=0 and y>=0 and w>=1080 and h>=1920 and x+w<=source['width'] and y+h<=source['height']
        assert abs(w/h-9/16) < .002, 'Portrait crop ratio is not9:16'
        assert shot['start_seconds'] >= 0
        assert shot['start_seconds'] + shot['output_frames']/FPS*shot['speed'] + 2/rate <= source['duration_seconds']+.001, 'Selected trim exceeds available source'
        rgb_grade(shot['grade'])
        assert shot.get('visual_review',{}).get('notes'), 'Record the actual source/crop review'
        if final:
            assert shot['visual_review'].get('approved') is True, 'Unapproved shot: '+shot['id']
        assert shot['provenance']['page'] and shot['provenance']['license']
        path = Path(shot['file'])
        assert not path.is_absolute() and path.name == str(path), 'Source filenames must be basenames'
        path = source_dir/path
        shot['_path'] = path.resolve(strict=True)
        assert sha(shot['_path']) == shot['sha256'], 'Source hash mismatch: '+shot['id']
    assert sha(MASK) == MASK_SHA, 'Approved mask bytes changed'
    by_source={}
    for shot in shots:
        by_source.setdefault(shot['sha256'],[]).append((shot['start_seconds'],
            shot['start_seconds']+shot['output_frames']/FPS*shot['speed'],shot['id']))
    for intervals in by_source.values():
        intervals.sort()
        for previous,current in zip(intervals,intervals[1:]):
            assert previous[1] <= current[0]+.0001, 'Repeated source interval: '+previous[2]+' / '+current[2]
    return shots


class Build:
    def __init__(self,args,plan):
        self.args,self.plan = args,plan
        self.out = args.output.resolve()
        assert not self.out.exists(), 'Choose a new output directory'
        assert self.out != BASE and BASE not in self.out.parents, 'Keep output outside this recipe folder'
        self.out.mkdir(parents=True,exist_ok=False)
        self.commands=[]
        self.ff=str(args.ffmpeg.resolve(strict=True))

    def run(self,args,label,frames=None):
        progress = self.out/(label+'.progress')
        cmd=[self.ff,'-hide_banner','-nostdin','-n','-filter_complex_threads','2','-filter_threads','2',
             '-progress',str(progress),'-stats_period','1',*map(str,args)]
        began=time.monotonic()
        with (self.out/(label+'.log')).open('wb') as log:
            result=subprocess.run(cmd,stdout=log,stderr=subprocess.STDOUT)
        self.commands.append({'label':label,'argv':cmd,'seconds':round(time.monotonic()-began,3),'exit':result.returncode})
        (self.out/'commands.json').write_text(json.dumps(self.commands,indent=2)+'\n')
        if result.returncode:
            raise RuntimeError('FFmpeg failed; inspect '+label+'.log')
        values={}
        for line in progress.read_text().splitlines():
            if '=' in line:
                key,value=line.split('=',1);values[key]=value
        assert values.get('progress') == 'end', label+' incomplete'
        if frames is not None:
            assert int(values['frame']) == frames, f'{label}: expected{frames}frames, got{values.get("frame")}'
        print(label+' complete',flush=True)

    def lossless(self,filters,label,frames,inputs,graph=False):
        out=self.out/(label+'.mkv')
        command=[*inputs,'-filter_complex' if graph else '-vf',filters]
        if graph:command+=['-map','[out]']
        command+=['-an','-c:v','ffv1','-level','3','-threads','4','-pix_fmt','yuv420p',
                  '-r',str(FPS),'-fps_mode','cfr','-frames:v',str(frames),*COLOR_ARGS,out]
        self.run(command,label,frames)
        return out

    def review_stills(self,shots):
        # Three reviewed-time frames per clip, after exact crop/grade and scale.
        for shot in shots:
            frames=shot['output_frames']
            chosen=(max(0,frames//12),frames//2,min(frames-1,frames*11//12))
            select='+'.join(f'eq(n,{n})' for n in chosen)
            filt=normalize_filter(shot,frames,360,640)+f",select='{select}',tile=3x1:padding=8:color=black"
            self.run(['-threads','4','-i',shot['_path'],'-an','-vf',filt,'-frames:v','1','-update','1','-q:v','2',
                      self.out/(shot['id']+'-review.jpg')],shot['id']+'-stills',1)

    def render(self,shots,preview):
        width,height=(270,480) if preview else (1080,1920)
        fade=48 if preview else self.plan['fade_frames']
        counts=[min(s['output_frames'],168) if preview else s['output_frames'] for s in shots]
        total=sum(n-fade for n in counts)
        normalized=[]
        for shot,n in zip(shots,counts):
            normalized.append(self.lossless(normalize_filter(shot,n,width,height),shot['id']+'-normalized',n,
                                            ['-threads','4','-i',shot['_path']]))
        pieces=[]
        for i,(shot,n) in enumerate(zip(shots,counts)):
            nxt=(i+1)%len(shots)
            # Start inside the first shot after its head. Last transition ends
            # in that head; the loop advances directly into this starting frame.
            bodyframes=n-2*fade
            bodyfilter=f'trim=start_frame={fade}:end_frame={n-fade},setpts=N/({FPS}*TB),{COLOR}'
            body=self.lossless(bodyfilter,shot['id']+'-body',bodyframes,['-i',normalized[i]])
            graph=(f'[0:v]trim=start_frame={n-fade}:end_frame={n},settb=1/{FPS},setpts=PTS-STARTPTS[a];'
                   f'[1:v]trim=start_frame=0:end_frame={fade},settb=1/{FPS},setpts=PTS-STARTPTS[b];'
                   f'[a][b]xfade=transition=fade:duration={fade/FPS}:offset=0,format=yuv420p,setsar=1,{COLOR}[out]')
            transition=self.lossless(graph,shot['id']+'-to-'+shots[nxt]['id'],fade,
                                     ['-i',normalized[i],'-i',normalized[nxt]],True)
            pieces.extend([body,transition])
        # Generated basenames contain only safe characters; no shell/file-list
        # interpolation of source paths. FFV1 is lossless, only finalencode lossy.
        concat=self.out/'sequence.ffconcat'
        concat.write_text('ffconcat version1.0\n'.replace('version1.0','version 1.0')+
                          ''.join(f"file '{p.name}'\n" for p in pieces))
        spec=importlib.util.spec_from_file_location('edge_mask',MASK_HOME/'edge_mask.py')
        module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        maskgraph=module.ffmpeg_graph('base',1,'masked')
        prefix='[0:v]setpts=N/(24*TB),setsar=1,format=yuv420p[base];'
        if preview:
            # Scale approved fullres mask once to preview viewport; not a new
            # production matte and never copied to canonical/public assets.
            maskgraph=maskgraph.replace('[1:v]format=rgba[edge_alpha]',f'[1:v]scale={width}:{height}:flags=area,format=rgba[edge_alpha]')
        graph=prefix+maskgraph+f';[masked]setsar=1,{COLOR}[out]'
        video=self.out/('jellyfish-preview.mp4' if preview else 'deep-sea-loop.mp4')
        self.run(['-f','concat','-safe','1','-i',concat,'-loop','1','-framerate','24','-i',MASK,
                  '-filter_complex',graph,'-map','[out]','-an','-c:v','libx264',
                  '-preset','fast' if preview else 'slow','-crf','22' if preview else '18',
                  '-profile:v','high','-level:v','4.0','-pix_fmt','yuv420p','-threads','6',
                  '-maxrate','5M','-bufsize','10M',
                  '-bf','2','-refs','3','-g','48','-keyint_min','48','-sc_threshold','0',
                  '-r','24','-fps_mode','cfr','-frames:v',total,*COLOR_ARGS,
                  '-video_track_timescale','12288','-movflags','+faststart',
                  '-metadata','title=Deep Sea - five-minute jellyfish sequence',
                  '-metadata','comment=Licensed sources and offline edits are recorded in the separate build receipt.',video],
                 'final-encode',total)
        poster=self.out/'deep-sea-poster.jpg'
        self.run(['-ss',min(12,total/FPS/3),'-i',video,'-frames:v','1','-update','1','-q:v','2',poster],'poster',1)
        self.run(['-i',video,'-map','0:v:0','-an','-f','null','-'],'full-decode',total)
        if not preview:
            assert video.stat().st_size < 250_000_000, 'Final video exceeds agreed250MB budget'
        return {'video':video,'poster':poster,'frames':total,'duration_seconds':total/FPS,'canvas':[width,height]}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--plan',type=Path,required=True)
    p.add_argument('--mode',choices=('validate','stills','preview','final'),required=True)
    p.add_argument('--output',type=Path)
    p.add_argument('--ffmpeg',type=Path,required=True)
    p.add_argument('--source-dir',type=Path,required=True)
    p.add_argument('--mask',type=Path,required=True)
    args=p.parse_args()
    global MASK
    MASK=args.mask.resolve(strict=True)
    plan=json.loads(args.plan.read_text(encoding='utf-8'))
    shots=validate(plan,args.mode=='final',args.source_dir.resolve(strict=True))
    if args.mode=='validate':
        print(json.dumps({'valid':True,'shots':len(shots),'frames':plan['target_frames'],'seconds':plan['target_frames']/FPS,'no_frame_duplication_slowdowns':True}));return
    assert args.output is not None,'Specify a NEW --output directory'
    assert shutil.disk_usage(args.output.resolve().parent).free > (20 if args.mode=='final' else 2)*1024**3,'Insufficient free staging space'
    build=Build(args,plan)
    (build.out/'selected-plan.json').write_bytes(args.plan.read_bytes())
    if args.mode=='stills':
        build.review_stills(shots)
        result={'stills':True}
    else:result=build.render(shots,args.mode=='preview')
    assert all(sha(s['_path'])==s['sha256'] for s in shots),'Source changed during render'
    receipt={'schema':'jellyfish-offline-build-v1','mode':args.mode,'plan_sha256':sha(args.plan),
             'ffmpeg_sha256':sha(args.ffmpeg),'mask_sha256':MASK_SHA,'no_source_changes':True,
             'no_live_compositing_or_blur':True,'result':{k:(v.name if isinstance(v,Path) else v) for k,v in result.items()},
             'artifacts':{v.name:{'bytes':v.stat().st_size,'sha256':sha(v)} for v in result.values() if isinstance(v,Path)}}
    (build.out/'receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
    print(json.dumps(receipt,indent=2),flush=True)


if __name__=='__main__':main()
