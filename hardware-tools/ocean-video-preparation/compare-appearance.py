#!/usr/bin/env python3
"""Check three matching native frames after baking; no production changes."""
import argparse
import importlib.util
import json
from pathlib import Path
import re
import subprocess


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    for name in ('ffmpeg','original','tint','encoded'):
        ap.add_argument('--'+name,required=True,type=Path)
    args=ap.parse_args()
    ffmpeg=str(args.ffmpeg.resolve());encoded=args.encoded.resolve()
    output=encoded/'appearance';output.mkdir(exist_ok=True)
    spec=importlib.util.spec_from_file_location('encode_pair',Path(__file__).with_name('encode-pair.py'))
    encode=importlib.util.module_from_spec(spec);spec.loader.exec_module(encode)
    if encode.sha(args.original)!=encode.ORIGINAL_SHA:raise RuntimeError('Wrong original')
    base=[ffmpeg,'-hide_banner','-nostdin','-n','-threads','8','-filter_complex_threads','8']
    select=r'select=eq(n\,0)+eq(n\,120)+eq(n\,360),setpts=N/(24*TB)'
    commands=[]

    def run(name,cmd):
        commands.append({'name':name,'command':cmd})
        result=subprocess.run(cmd,cwd=output,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,check=True)
        text=result.stdout.decode('utf-8',errors='replace')
        (output/(name+'.log')).write_text(text)
        return text

    sources={'original-css-reference':args.original.resolve(),
             'roundtrip-css-reference':encoded/'ocean-roundtrip-control.mp4',
             'baked-decoded':encoded/'ocean-tint-baked.mp4'}
    for label,source in sources.items():
        cmd=base+['-i',str(source)]
        graph=f'[0:v]{select},{encode.TO_RGB}'
        if label!='baked-decoded':
            cmd+=['-i',str(args.tint.resolve())]
            graph+='[base];[1:v]format=rgba[tint];[base][tint]overlay=x=0:y=0:eval=init:format=rgb:alpha=straight:eof_action=repeat:repeatlast=1'
        graph+='[out]'
        cmd+=['-filter_complex',graph,'-map','[out]','-frames:v','3','-fps_mode','passthrough',
              '-pix_fmt','rgb24',label+'-%02d.png']
        run(label,cmd)
        if len(list(output.glob(label+'-??.png')))!=3:raise RuntimeError('Missing sample frames')

    results=[]
    for label in ('original-css-reference','roundtrip-css-reference'):
        cmd=base+['-framerate','24','-i',label+'-%02d.png','-framerate','24','-i','baked-decoded-%02d.png',
            '-filter_complex','[0:v]format=gbrp,split[refp][refs];[1:v]format=gbrp,split[testp][tests];[testp][refp]psnr=stats_file='+label+'-psnr.txt[p];[tests][refs]ssim=stats_file='+label+'-ssim.txt[s]',
            '-map','[p]','-map','[s]','-frames:v','3','-f','null','-']
        text=run(label+'-metrics',cmd)
        psnr=re.findall(r'PSNR .*?average:([\d.]+|inf)',text)
        ssim=re.findall(r'SSIM .*?All:([\d.]+)',text)
        if not psnr or not ssim:raise RuntimeError('Metric summary missing')
        results.append({'reference':label,'psnr_db':float(psnr[-1]),'ssim':float(ssim[-1])})
        run(label+'-comparison',base+['-i',label+'-01.png','-i','baked-decoded-01.png',
            '-filter_complex','[0:v][1:v]hstack=inputs=2[out]','-map','[out]','-frames:v','1',
            '-update','1',label+'-comparison.png'])
    report={'sample_frame_numbers':[0,120,360],'size':[1080,1920],
        'comparison_images':'Left: decoded reference with exact captured tint; right: decoded baked video.',
        'metrics':results,'commands':commands,
        'limits':['Static decoded RGB appearance check; not physical display presentation or decoder performance.',
                  'Metrics do not alone prove perceptual equivalence. Inspect the comparison images for color shifts and banding.',
                  'The reference applies the browser-captured gradient PNG to decoded RGB, preserving encoded-RGB blend semantics; real browser playback is a separate check.']}
    (output/'appearance-report.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'metrics':results,'sample_frame_numbers':[0,120,360],'comparison_images':report['comparison_images']},indent=2))


if __name__=='__main__':main()
