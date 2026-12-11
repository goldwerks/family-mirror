/* Run with existing Playwright and FFmpeg; does not install either dependency.
   node render.mjs --ffmpeg <path> [--playwright <module file>] [--preview-only] */
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath, pathToFileURL} from 'node:url';
import path from 'node:path';
const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const value = (key, fallback) => args.includes(key) ? args[args.indexOf(key) + 1] : fallback;
const pw = value('--playwright', process.env.PLAYWRIGHT_MODULE);
const ffmpeg = value('--ffmpeg', process.env.FFMPEG);
if (!pw || !ffmpeg) throw new Error('Provide --playwright <module file> and --ffmpeg <executable>, or PLAYWRIGHT_MODULE and FFMPEG.');
const {chromium} = await import(pathToFileURL(pw).href);
const media = here;
await fs.mkdir(media, {recursive:true});
const browser = await chromium.launch({headless:true});
let encoder;
try {
  const page = await browser.newPage({viewport:{width:540,height:960},deviceScaleFactor:1});
  await page.setContent('<canvas width="540" height="960"></canvas>');
  await page.addScriptTag({path:path.join(here,'render-scene.js')});
  const receipt = await page.evaluate(() => {
    const art = CyberpunkArtwork, canvas = document.querySelector('canvas'), ctx = canvas.getContext('2d');
    const pixels = t => { art.render(ctx,t); return new Uint8Array(ctx.getImageData(0,0,540,960).data); };
    const first = pixels(0), end = pixels(art.duration), last = pixels(art.duration-1/art.fps), second = pixels(1/art.fps);
    const diff = (a,b) => { let sum=0,max=0,count=0; for(let i=0;i<a.length;i++){const d=Math.abs(a[i]-b[i]);sum+=d;max=Math.max(max,d);if(d)count++;}return {mean:sum/a.length,max,changed_values:count}; };
    const blackFrames=[0,4,8,12].map(time=>{
      const image=pixels(time);let black=0,skyMax=0;
      for(let i=0;i<image.length;i+=4){
        if(image[i]===0 && image[i+1]===0 && image[i+2]===0)black++;
        if(i<540*80*4)skyMax=Math.max(skyMax,image[i],image[i+1],image[i+2]);
      }
      return {time,pure_black_pixels:black,pure_black_fraction:black/(540*960),top80_sky_max_rgb:skyMax};
    });
    return {width:art.width,height:art.height,fps:art.fps,duration:art.duration,frames:art.fps*art.duration,endpoint:diff(first,end),seam:diff(last,first),ordinary_step:diff(first,second),background_rgb:[0,0,0],black_frames:blackFrames};
  });
  if(receipt.endpoint.max !== 0) throw new Error('Procedural endpoint is not identical');
  for (const t of [0,4,8,12]) {
    await page.evaluate(t=>CyberpunkArtwork.render(document.querySelector('canvas').getContext('2d'),t), t);
    const image=Buffer.from(await page.locator('canvas').evaluate(c=>c.toDataURL('image/png').split(',')[1]),'base64');
    await fs.writeFile(path.join(here,`preview-${t}s.png`),image);
  }
  await page.evaluate(() => CyberpunkArtwork.render(document.querySelector('canvas').getContext('2d'),4));
  const png = Buffer.from(await page.locator('canvas').evaluate(c => c.toDataURL('image/png').split(',')[1]),'base64');
  const poster = Buffer.from(await page.locator('canvas').evaluate(c => c.toDataURL('image/jpeg',.94).split(',')[1]),'base64');
  await fs.writeFile(path.join(media,'cyberpunk-retro-poster.jpg'),poster);
  await fs.writeFile(path.join(here,'preview-background.png'),png);
  if(!args.includes('--preview-only')) {
    const output = path.join(media,'cyberpunk-retro-loop.mp4');
    const command = ['-hide_banner','-loglevel','warning','-y','-f','image2pipe','-framerate','24','-vcodec','png','-i','pipe:0','-an','-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p,setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709','-c:v','libx264','-preset','slow','-crf','18','-profile:v','high','-level:v','4.0','-threads','8','-bf','2','-refs','3','-g','48','-keyint_min','48','-sc_threshold','0','-r','24','-fps_mode','cfr','-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-video_track_timescale','12288','-movflags','+faststart',output];
    encoder = spawn(ffmpeg,command,{windowsHide:true,stdio:['pipe','ignore','pipe']});
    const stderr=[];encoder.stderr.on('data',b=>stderr.push(b));
    const completed = new Promise((resolve,reject)=>{encoder.once('error',reject);encoder.once('close',code=>code===0?resolve():reject(new Error(Buffer.concat(stderr).toString()||`ffmpeg ${code}`)));});
    encoder.stdin.on('error',()=>{});
    for(let frame=0;frame<receipt.frames;frame++) {
      const encoded = await page.evaluate(t=>{const c=document.querySelector('canvas');CyberpunkArtwork.render(c.getContext('2d'),t);return c.toDataURL('image/png').split(',')[1];},frame/receipt.fps);
      if(!encoder.stdin.write(Buffer.from(encoded,'base64'))) await once(encoder.stdin,'drain');
      if(frame%96===0) process.stdout.write(`Rendered ${frame}/${receipt.frames}\n`);
    }
    encoder.stdin.end(); await completed;
    receipt.encoder_command=command;receipt.video_sha256=createHash('sha256').update(await fs.readFile(output)).digest('hex');
    receipt.video_bytes=(await fs.stat(output)).size;
  }
  receipt.poster_sha256=createHash('sha256').update(poster).digest('hex');
  await fs.writeFile(path.join(here,'render-receipt.json'),JSON.stringify(receipt,null,2)+'\n');
  process.stdout.write(JSON.stringify(receipt,null,2)+'\n');
} finally { if(encoder && encoder.exitCode===null)encoder.kill(); await browser.close(); }
