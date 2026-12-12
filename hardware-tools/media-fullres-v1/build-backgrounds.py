"""Offline native-size background rebuilds with pre-rasterized aperture baked in."""
import hashlib, json, subprocess, sys, time
from pathlib import Path
import argparse
import importlib.util
RECIPE_HOME = Path(__file__).resolve().parent
ROOT = RECIPE_HOME.parent.parent
BASE = OUT = FF = MASK = ARGS = None
TO_RGB='scale=iw:ih:in_color_matrix=bt709:out_color_matrix=bt709:in_range=tv:out_range=pc:flags=bilinear+accurate_rnd+full_chroma_int,format=rgb24'
TO_YUV='scale=iw:ih:in_color_matrix=bt709:out_color_matrix=bt709:in_range=pc:out_range=tv:flags=bilinear+accurate_rnd+full_chroma_int,format=yuv420p,setsar=1,setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709'
ENC=['-an','-c:v','libx264','-preset','slow','-crf','18','-profile:v','high','-level:v','4.0','-pix_fmt','yuv420p','-threads','8','-bf','2','-refs','3','-g','48','-keyint_min','48','-sc_threshold','0','-r','24','-fps_mode','cfr','-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-video_track_timescale','12288','-movflags','+faststart']

def run(cmd,log):
    with log.open('wb') as f: subprocess.run([str(x) for x in cmd],stdout=f,stderr=subprocess.STDOUT,check=True)
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def wait_mask():
    if not MASK.is_file(): raise RuntimeError('Final offline edge PNG is not ready')
def post(name,frames,cmd):
    video=OUT/f'{name}-loop.mp4'; poster=OUT/f'{name}-poster.jpg'
    run([FF,'-hide_banner','-nostdin','-n','-ss','4','-i',video,'-frames:v','1','-update','1','-q:v','2',poster],OUT/f'{name}-poster.log')
    run([FF,'-hide_banner','-nostdin','-n','-threads','4','-i',video,'-map','0:v:0','-an','-pix_fmt','yuv420p','-f','framehash',OUT/f'{name}-framehash.txt'],OUT/f'{name}-decode.log')
    rows=[x for x in (OUT/f'{name}-framehash.txt').read_text().splitlines() if x and not x.startswith('#')]
    assert len(rows)==frames, (name,len(rows),frames)
    assert '#dimensions 0: 1080x1920' in (OUT/f'{name}-framehash.txt').read_text()
    for n,row in enumerate(rows):
        fields=[x.strip() for x in row.split(',')]
        assert int(fields[2])==n and int(fields[3])==1 and int(fields[4])==1080*1920*3//2
    receipt={'native_size':[1080,1920],'fps':24,'frames':frames,'mask_sha256':sha(MASK),'files':[{'path':p.name,'bytes':p.stat().st_size,'sha256':sha(p)} for p in [video,poster]],'command':[str(x) for x in cmd]}
    (OUT/f'{name}-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
    print(json.dumps(receipt['files']),flush=True)

def procedures():
    wait_mask()
    for name in ['cyberpunk-retro','digital-rise']:
        target=BASE/'procedural-recipes'/name; target.mkdir(parents=True,exist_ok=False)
        source=ROOT/'design-presets'/name
        scene=(source/'render-scene.js').read_text().replace('ctx.setTransform(1,0,0,1,0,0)','ctx.setTransform(2,0,0,2,0,0)').replace('ctx.shadowBlur=3;','ctx.shadowBlur=6;').replace('width:W,height:H','width:W*2,height:H*2')
        (target/'render-scene.js').write_text(scene)
        script=(source/'render.mjs').read_text().replace('viewport:{width:540,height:960}','viewport:{width:1080,height:1920}').replace('<canvas width="540" height="960">','<canvas width="1080" height="1920">').replace('getImageData(0,0,540,960)','getImageData(0,0,1080,1920)').replace('540*80*4','1080*160*4').replace('(540*960)','(1080*1920)')
        script=script.replace('const media = here;', 'const media = '+json.dumps(str(OUT))+';')
        # Mask is added after vector artwork is rasterized directly at1080x1920.
        graph=f'[0:v]format=rgb24[base];[1:v]format=rgba[edge];[base][edge]overlay=x=0:y=0:format=rgb:shortest=1:repeatlast=1,{TO_YUV}[out]'
        cmd=['-hide_banner','-loglevel','warning','-n','-filter_complex_threads','4','-f','image2pipe','-framerate','24','-vcodec','png','-i','pipe:0','-loop','1','-framerate','24','-i',str(MASK),'-filter_complex',graph,'-map','[out]',*ENC,'-frames:v','384']
        start=script.index('    const command = '); end=script.index('\n',start)
        script=script[:start]+'    const command = '+json.dumps(cmd)+'; command.push(output);'+script[end:]
        # Original poster is unmasked; final poster is replaced only within new isolated media directory below.
        script=script.replace("await fs.writeFile(path.join(media,'"+name+"-poster.jpg'),poster);", "await fs.writeFile(path.join(here,'unmasked-poster.jpg'),poster);")
        (target/'render.mjs').write_text(script)
        print('Building '+name,flush=True)
        run(['node',target/'render.mjs','--ffmpeg',FF,'--playwright',ARGS.playwright],target/'render.log')
        post(name,384,cmd)

def aquarium():
    wait_mask()
    intermediate=BASE/'aquarium-normalized'
    run([sys.executable,RECIPE_HOME/'normalize-aquarium.py','--source-dir',ARGS.source_dir,'--ffmpeg',FF,'--output-dir',intermediate],BASE/'aquarium-normalize.log')
    inputs=[x for i in range(5) for x in ['-i',str(intermediate/f'shot-{i}.mkv')]]
    graph=';'.join(f'[{i}:v]settb=AVTB,setpts=PTS-STARTPTS[v{i}]' for i in range(5))+';'; last='v0'
    for i in range(1,5):
        nxt=f'x{i}';graph+=f'[{last}][v{i}]xfade=transition=fade:duration=4:offset={66*i}[{nxt}];';last=nxt
    graph+=f'[{last}]split[a][b];[a]trim=start=4:end=334,setpts=PTS-STARTPTS[tail];[b]trim=start=0:end=4,setpts=PTS-STARTPTS[head];[tail][head]xfade=transition=fade:duration=4:offset=326,format=yuv420p,{TO_RGB}[base];[5:v]format=rgba[edge];[base][edge]overlay=x=0:y=0:format=rgb:shortest=1:repeatlast=1,{TO_YUV}[out]'
    cmd=[FF,'-hide_banner','-nostdin','-n',*inputs,'-loop','1','-framerate','24','-i',MASK,'-filter_complex_threads','2','-filter_complex',graph,'-map','[out]',*ENC,'-frames:v','7920','-metadata','title=Aquarium - five-view reef sequence','-metadata','comment=Five licensed Pexels clips by Engin Akyurt; see preset provenance. Modified330-second aquarium background.',OUT/'aquarium-loop.mp4']
    print('Building aquarium final',flush=True);run(cmd,OUT/'aquarium-encode.log');post('aquarium',7920,cmd)

def ocean():
    wait_mask()
    original=ARGS.ocean_source.resolve(strict=True); tint=ARGS.ocean_tint.resolve(strict=True)
    if ARGS.ocean_preparation:
        # Read only; receipt content is never executed or used as a command/path.
        spec=importlib.util.spec_from_file_location('ocean_recipe',RECIPE_HOME/'prepare-ocean.py')
        recipe=importlib.util.module_from_spec(spec);spec.loader.exec_module(recipe)
        receipt=json.loads(ARGS.ocean_preparation.read_text())
        required={'schema':'family-mirror-ocean-intermediate-v1',
                  'source_sha256':recipe.SOURCE_SHA256,'source_bytes':recipe.SOURCE_BYTES,
                  'recipe_graph':recipe.GRAPH,'output_sha256':sha(original),
                  'decoded_1080x1920_480_frames':True,'valid':True}
        if any(receipt.get(key)!=value for key,value in required.items()):
            raise ValueError('Ocean preparation receipt does not match the source or recipe')
    elif sha(original)!='8dc6251a0e47f3bc87358b44ab2f25d7acd939d105b9307c26d2d153b0fb41c5':
        raise ValueError('Ocean intermediate differs; provide its checked --ocean-preparation receipt')
    if sha(tint)!='f75c22e7ebb6cae681a411da28d43831ec91f2a23fd453fb80779a86b08885e5':
        raise ValueError('Ocean tint differs from the reviewed offscreen capture')
    graph=f'[0:v]setpts=PTS-STARTPTS,{TO_RGB}[source];[1:v]setpts=PTS-STARTPTS,format=rgba[tint];[source][tint]overlay=x=0:y=0:eval=init:format=rgb:alpha=straight:eof_action=repeat:repeatlast=1,format=gbrp,split=2[sharp][soft];[soft]gblur=sigma=6:steps=3[blurred];[sharp][blurred]blend=all_expr=0.75*A+0.25*B,format=rgb24[base];[2:v]format=rgba[edge];[base][edge]overlay=x=0:y=0:format=rgb:shortest=1:repeatlast=1,{TO_YUV}[out]'
    cmd=[FF,'-hide_banner','-nostdin','-n','-filter_complex_threads','4','-i',original,'-i',tint,'-loop','1','-framerate','24','-i',MASK,'-filter_complex',graph,'-map','[out]',*ENC,'-frames:v','480',OUT/'ocean-loop.mp4']
    print('Building ocean',flush=True);run(cmd,OUT/'ocean-encode.log');post('ocean',480,cmd)

def main():
    global BASE, OUT, FF, MASK, ARGS
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('style', choices=('procedures','aquarium','ocean'))
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--ffmpeg', type=Path, required=True)
    parser.add_argument('--mask', type=Path, required=True)
    parser.add_argument('--playwright', type=Path)
    parser.add_argument('--source-dir', type=Path)
    parser.add_argument('--ocean-source', type=Path)
    parser.add_argument('--ocean-tint', type=Path)
    parser.add_argument('--ocean-preparation', type=Path,
                        help='Receipt from prepare-ocean.py for a newly encoded intermediate')
    ARGS=parser.parse_args()
    if ARGS.style=='procedures' and ARGS.playwright is None: parser.error('--playwright is required')
    if ARGS.style=='aquarium' and ARGS.source_dir is None: parser.error('--source-dir is required')
    if ARGS.style=='ocean' and (ARGS.ocean_source is None or ARGS.ocean_tint is None): parser.error('--ocean-source and --ocean-tint are required')
    OUT=ARGS.output.resolve(); FF=ARGS.ffmpeg.resolve(strict=True); MASK=ARGS.mask.resolve(strict=True)
    if sha(MASK)!='2a77a50803542a2d026556a06c3d8eb2ebfedf149e8c91c3e99f41e065d58acb': parser.error('Mask differs from the approved generated edge')
    if OUT.exists(): parser.error('Choose a new output directory')
    if RECIPE_HOME==OUT or RECIPE_HOME in OUT.parents: parser.error('Keep output outside the source recipe folder')
    OUT.mkdir(parents=True); BASE=OUT/'.work'; BASE.mkdir()
    {'procedures':procedures,'aquarium':aquarium,'ocean':ocean}[ARGS.style]()

if __name__=='__main__': main()
