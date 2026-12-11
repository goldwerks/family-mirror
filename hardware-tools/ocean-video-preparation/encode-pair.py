#!/usr/bin/env python3
"""Encode Ocean control/full tint/half tint-softening variants; preserve inputs."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import struct
import subprocess
import time

ORIGINAL_SHA='8dc6251a0e47f3bc87358b44ab2f25d7acd939d105b9307c26d2d153b0fb41c5'
TO_RGB='scale=iw:ih:in_color_matrix=bt709:out_color_matrix=bt709:in_range=tv:out_range=pc:flags=bilinear+accurate_rnd+full_chroma_int,format=rgb24'
TO_YUV='scale=iw:ih:in_color_matrix=bt709:out_color_matrix=bt709:in_range=pc:out_range=tv:flags=bilinear+accurate_rnd+full_chroma_int,format=yuv420p,setsar=1'
ENCODE=['-c:v','libx264','-preset','slow','-crf','18','-profile:v','high','-level:v','4.0',
        '-pix_fmt','yuv420p','-threads','8','-bf','2','-refs','3','-g','48','-keyint_min','48',
        '-sc_threshold','0','-r','24','-fps_mode','cfr','-frames:v','480',
        '-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',
        '-video_track_timescale','12288','-movflags','+faststart','-map_metadata','-1','-an']


def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()


def framehash_check(path, size):
    text=path.read_text()
    rows=[]
    for line in text.splitlines():
        if line and not line.startswith('#'):
            fields=[s.strip() for s in line.split(',')]
            rows.append({'stream':int(fields[0]),'dts':int(fields[1]),'pts':int(fields[2]),
                         'duration':int(fields[3]),'size':int(fields[4]),'sha256':fields[5]})
    width,height=size
    if f'#dimensions 0: {width}x{height}' not in text or '#tb 0: 1/24' not in text:
        raise RuntimeError('Unexpected decoded dimensions or time base')
    if len(rows)!=480 or any(r['stream']!=0 or r['pts']!=i or r['dts']!=i or r['duration']!=1 or r['size']!=width*height*3//2 for i,r in enumerate(rows)):
        raise RuntimeError('Decoded frame count, timing or YUV420 frame size mismatch')
    return {'frames':len(rows),'time_base':'1/24','first_pts':rows[0]['pts'],
            'last_pts':rows[-1]['pts'],'duration_seconds':20,'decoded_size':list(size)}


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--ffmpeg',required=True,type=Path)
    ap.add_argument('--original',required=True,type=Path)
    ap.add_argument('--tint',required=True,type=Path)
    ap.add_argument('--out',required=True,type=Path)
    ap.add_argument('--dry-run',action='store_true')
    args=ap.parse_args()
    args.ffmpeg=args.ffmpeg.resolve();args.original=args.original.resolve();args.tint=args.tint.resolve();args.out=args.out.resolve()
    if sha(args.original)!=ORIGINAL_SHA:raise RuntimeError('Original asset hash mismatch')
    png=args.tint.read_bytes()
    if png[:8]!=b'\x89PNG\r\n\x1a\n' or struct.unpack('>IIBB',png[16:26])!=(1080,1920,8,6):
        raise RuntimeError('Tint must be native 8-bit RGBA PNG')
    sizes={'roundtrip-control':(1080,1920),'tint-baked':(1080,1920),'tint-baked-half-blur25':(540,960)}
    outputs={k:args.out/f'ocean-{k}.mp4' for k in sizes}
    if any(p.exists() for p in outputs.values()):raise RuntimeError('Output exists; choose a fresh isolated directory')
    if any(p in (args.original,args.tint) for p in outputs.values()):raise RuntimeError('Output would overwrite input')
    args.out.mkdir(parents=True,exist_ok=True)
    common=[str(args.ffmpeg),'-hide_banner','-nostdin','-n','-filter_complex_threads','8']
    tint_graph=f'[0:v]setpts=PTS-STARTPTS,{TO_RGB}[base];[1:v]setpts=PTS-STARTPTS,format=rgba[tint];[base][tint]overlay=x=0:y=0:eval=init:format=rgb:alpha=straight:eof_action=repeat:repeatlast=1'
    graphs={
        'roundtrip-control':f'[0:v]setpts=PTS-STARTPTS,{TO_RGB},{TO_YUV}[out]',
        'tint-baked':tint_graph+f',{TO_YUV}[out]',
        'tint-baked-half-blur25':tint_graph+',scale=540:960:flags=lanczos+accurate_rnd,format=gbrp,split=2[sharp][soft];[soft]gblur=sigma=3:steps=3[blurred];[sharp][blurred]blend=all_expr=0.75*A+0.25*B,format=rgb24,'+TO_YUV+'[out]'}
    commands={}
    for kind,p in outputs.items():
        cmd=common+['-i',str(args.original)]
        if kind!='roundtrip-control':cmd+=['-i',str(args.tint)]
        commands[kind]=cmd+['-filter_complex',graphs[kind],'-map','[out]']+ENCODE+[str(p)]
    report={'original_sha256':ORIGINAL_SHA,'original_bytes':args.original.stat().st_size,
            'tint_sha256':sha(args.tint),'encoder_options':ENCODE,'commands':commands,
            'color_method':'BT709 limited YUV to full RGB code values; straight-alpha RGB overlay; BT709 limited YUV420 output. No transfer-function conversion.',
            'variant_sizes':{k:list(v) for k,v in sizes.items()},
            'half_variant_softening':{'method':'0.75*sharp + 0.25*Gaussian-blurred after opaque full-size tint bake and Lanczos downscale','blur_sigma_half_pixels':3,'blur_steps':3,'ui_resolution_unchanged':[1080,1920]},
            'dry_run':args.dry_run,'outputs':{}}
    report_path=args.out/'encode-report.json'
    report_path.write_text(json.dumps(report,indent=2)+'\n')
    if args.dry_run:
        print(json.dumps(report,indent=2));return
    try:
        for kind,cmd in commands.items():
            start=time.monotonic()
            with (args.out/f'{kind}-encode.log').open('wb') as log:
                subprocess.run(cmd,stdout=log,stderr=subprocess.STDOUT,check=True)
            output=outputs[kind]
            decoded_hash=args.out/f'{kind}-decoded.framehash'
            decode=[str(args.ffmpeg),'-hide_banner','-nostdin','-n','-threads','8','-i',str(output),
                    '-map','0:v:0','-an','-pix_fmt','yuv420p','-f','framehash','-hash','sha256',str(decoded_hash)]
            with (args.out/f'{kind}-decode.log').open('wb') as log:
                subprocess.run(decode,stdout=log,stderr=subprocess.STDOUT,check=True)
            checks=framehash_check(decoded_hash,sizes[kind])
            report['outputs'][kind]={'sha256':sha(output),'bytes':output.stat().st_size,
                'encode_and_decode_seconds':time.monotonic()-start,'decoded_validation':checks}
            report_path.write_text(json.dumps(report,indent=2)+'\n')
            print(json.dumps({'completed':kind,**report['outputs'][kind]}),flush=True)
        if sha(args.original)!=ORIGINAL_SHA:raise RuntimeError('Original changed during operation')
        report.update({'valid':True,'original_preserved':True})
    except Exception as e:
        report.update({'valid':False,'error':str(e),'original_preserved':sha(args.original)==ORIGINAL_SHA})
        raise
    finally:report_path.write_text(json.dumps(report,indent=2)+'\n')


if __name__=='__main__':main()
