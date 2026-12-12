"""Isolated HLG to SDR derivative; source original remains untouched."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import time

RECIPE_HOME = Path(__file__).resolve().parent
BASE = SOURCE = FF = None
SOURCE_SHA = '77b98b90b20288a7d7415ad73daccd1f7ccd32354e2773eb1ccbfecec36a1303'
COLOR = 'setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709'
TAGS = ['-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709']
CROP = [738,24,1188,2112]

def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def conversion(algorithm, preview=False):
    # Input is explicitly tagged limited-range BT.2020 non-constant/HLG.
    # 1000-nit HLG reference white ceiling, expressed as 10*100-nit SDR.
    # No source mastering-display metadata claims are inferred from this choice.
    resize=':w=432:h=768:f=lanczos' if preview else ''
    return ('zscale=pin=bt2020:tin=arib-std-b67:min=bt2020nc:rin=limited:t=linear:npl=100'+resize+
            ',format=gbrpf32le,zscale=p=bt709,'+
            f'tonemap={algorithm}:desat=2:peak=10'+(':param=0.3' if algorithm=='mobius' else '')+
            ',zscale=t=bt709:m=bt709:r=limited:d=error_diffusion,format=yuv444p10le,'+COLOR)

def run(args,label):
    command=[str(FF),'-hide_banner','-nostdin','-n','-threads','4','-filter_threads','2',
             '-progress',str(BASE/(label+'.progress')),'-stats_period','1',*map(str,args)]
    began=time.monotonic()
    with (BASE/(label+'.log')).open('wb') as f:
        result=subprocess.run(command,stdout=f,stderr=subprocess.STDOUT)
    (BASE/(label+'.command.json')).write_text(json.dumps({'argv':command,'seconds':time.monotonic()-began,'exit':result.returncode},indent=2)+'\n')
    if result.returncode:raise RuntimeError(label+' failed; see log')
    return command

def main():
    global BASE, SOURCE, FF
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode',choices=['preview','final'])
    parser.add_argument('--source',type=Path,required=True)
    parser.add_argument('--ffmpeg',type=Path,required=True)
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--algorithm',choices=['mobius','hable'],default='hable')
    args=parser.parse_args()
    if args.mode=='final' and args.algorithm!='hable': parser.error('The published final shot plan requires Hable')
    SOURCE=args.source.resolve(strict=True); FF=args.ffmpeg.resolve(strict=True); BASE=args.output.resolve()
    if BASE.exists(): parser.error('Choose a new output directory')
    BASE.mkdir(parents=True)
    assert digest(SOURCE)==SOURCE_SHA
    graph=conversion(args.algorithm,args.mode=='preview')
    if args.mode=='preview':
        name='preview-'+args.algorithm
        crop='crop='+':'.join(map(str,(CROP[2],CROP[3],CROP[0],CROP[1])))+':exact=1,'
        video=BASE/(name+'.mp4')
        run(['-i',SOURCE,'-an','-vf',crop+graph+',setpts=(PTS-STARTPTS)/0.5,fps=24,format=yuv420p',
             '-c:v','libx264','-crf','18','-preset','fast','-threads','4',*TAGS,'-movflags','+faststart',video],name)
        run(['-i',video,'-an','-vf','fps=3/10,scale=216:384,tile=3x2','-frames:v','1','-update','1','-q:v','2',BASE/(name+'-contact.jpg')],name+'-contact')
    else:
        video=BASE/'pexels-26592990-sdr-bt709-3840x2160-5994.mkv'
        run(['-i',SOURCE,'-an','-vf',graph,'-c:v','ffv1','-level','3','-coder','1','-context','1','-slicecrc','1','-pix_fmt','yuv444p10le','-threads','4',
             '-fps_mode','passthrough',*TAGS,video],'final-sdr')
        run(['-i',video,'-map','0:v:0','-an','-f','null','-'],'final-full-decode')
        source_info={'page_url':'https://www.pexels.com/video/orange-jellyfish-swimming-26592990/',
                     'creator':'Sherlene Q','download_url':'https://videos.pexels.com/video-files/26592990/11967730_3840_2160_60fps.mp4',
                     'license_url':'https://www.pexels.com/license/','sha256':SOURCE_SHA}
        receipt={'schema':'jellyfish-hlg-to-sdr-v1','source':source_info,
          'source_unchanged':digest(SOURCE)==SOURCE_SHA,
          'derivative':{'file':str(video),'sha256':digest(video),'bytes':video.stat().st_size,
            'width':3840,'height':2160,'fps':'60000/1001','matrix':'bt709','primaries':'bt709','transfer':'bt709','range':'tv','pixel_format':'yuv444p10le','codec':'FFV1 level3'},
          'conversion_graph':graph,'tonemap_algorithm':args.algorithm,'reference_assumption':'HLG reference display peak1000nits, SDR100nits; fixed peak10, no fabricated mastering metadata',
          'notes':'Lossless encoding of converted SDR pixels, not a reversible HDR conversion. Original source remains unchanged. No crop, scale, temporal resampling, montage grade or edge mask in 4K derivative.',
          'recommended_crop_xywh':CROP,'recommended_source_trim':[0.5,9.5],'recommended_speed':0.5,
          'provenance':{'original_page':source_info['page_url'],'creator':source_info['creator'],'original_download_url':source_info['download_url'],'license_url':source_info['license_url']}}
        assert receipt['source_unchanged']
        (BASE/'derivative-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
        # FFV1 container bytes can differ across FFmpeg builds. Pin this locally
        # rebuilt derivative in a separate plan only after verified source + conversion.
        plan=json.loads((RECIPE_HOME/'jellyfish-plan.json').read_text(encoding='utf-8'))
        for shot in plan['shots']:
            if shot['id']=='amber-tentacles': shot['sha256']=receipt['derivative']['sha256']
        (BASE/'jellyfish-plan-local.json').write_text(json.dumps(plan,indent=2)+'\n',encoding='utf-8')
        print(json.dumps(receipt,indent=2),flush=True)

if __name__=='__main__':main()
