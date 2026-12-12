import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {streamStaticFile} from '../static-file.mjs';
import {createMirror} from '../server.mjs';

test('static streaming returns complete, bounded, open and suffix byte representations',async()=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'mirror-media-'));
  const filename=path.join(directory,'fixture.mp4'),contents=Buffer.from('0123456789abcdefghijklmnopqrstuvwxyz');
  await writeFile(filename,contents);
  const server=http.createServer((req,res)=>streamStaticFile(req,res,filename,'video/mp4').catch(error=>res.destroy(error)));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin=`http://127.0.0.1:${server.address().port}`;
  try {
    const full=await fetch(origin);
    assert.equal(full.status,200);
    assert.equal(full.headers.get('content-type'),'video/mp4');
    assert.equal(full.headers.get('content-length'),String(contents.length));
    assert.equal(full.headers.get('accept-ranges'),'bytes');
    assert.deepEqual(Buffer.from(await full.arrayBuffer()),contents);
    for(const [request,start,end] of [['bytes=0-0',0,0],['bytes=5-12',5,12],['bytes=30-',30,35],['bytes=-4',32,35],['bytes=-100',0,35],['bytes=32-99999999999999999999999',32,35]]) {
      const response=await fetch(origin,{headers:{Range:request}});
      assert.equal(response.status,206,request);
      assert.equal(response.headers.get('content-range'),`bytes ${start}-${end}/${contents.length}`);
      assert.equal(response.headers.get('content-length'),String(end-start+1));
      assert.deepEqual(Buffer.from(await response.arrayBuffer()),contents.subarray(start,end+1));
    }
    for(const range of ['bytes=36-','bytes=99999999999999999999999-','bytes=-0']) {
      const response=await fetch(origin,{headers:{Range:range}});
      assert.equal(response.status,416,range);
      assert.equal(response.headers.get('content-range'),'bytes */36');
      assert.equal(response.headers.get('content-length'),'0');
      assert.equal(await response.text(),'');
    }
    for(const range of ['bytes=abc-def','bytes=9-3','bytes=0-1,4-5','items=0-3']) {
      const response=await fetch(origin,{headers:{Range:range}});
      assert.equal(response.status,200,range);
      assert.equal(response.headers.get('content-range'),null);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()),contents);
    }
    const head=await fetch(origin,{method:'HEAD',headers:{Range:'bytes=5-10'}});
    assert.equal(head.status,200);
    assert.equal(head.headers.get('content-length'),'36');
    assert.equal(head.headers.get('content-range'),null);
    assert.equal(await head.text(),'');
    const conditional=await fetch(origin,{headers:{Range:'bytes=5-10','If-Range':'"stale-validator"'}});
    assert.equal(conditional.status,200);
    assert.deepEqual(Buffer.from(await conditional.arrayBuffer()),contents);
    await writeFile(filename,'');
    const empty=await fetch(origin);
    assert.equal(empty.status,200);
    assert.equal(empty.headers.get('content-length'),'0');
    assert.equal(await empty.text(),'');
    const emptyRange=await fetch(origin,{headers:{Range:'bytes=0-'}});
    assert.equal(emptyRange.status,416);
    assert.equal(emptyRange.headers.get('content-range'),'bytes */0');
    await emptyRange.arrayBuffer();
  } finally {
    await new Promise(resolve=>{server.close(resolve);server.closeIdleConnections();});
    await unlink(filename);
    await rmdir(directory);
  }
});

test('Ocean assets remain allowlisted on loopback and preserve security headers',async()=>{
  const store={read:(_name,fallback)=>structuredClone(fallback),write:()=>{}};
  const app=await createMirror({port:0,store,phone:{host:'127.0.0.1',port:0}});
  try {
    for(const [pathname,type] of [['/media/ocean.mp4','video/mp4'],['/media/ocean-poster.jpg','image/jpeg'],['/styles/ocean-scene.js','text/javascript; charset=utf-8']]) {
      const response=await fetch(app.origin+pathname,{method:'HEAD'});
      assert.ok([200,503].includes(response.status),`${pathname} is routed even before media arrives`);
      assert.equal(response.headers.get('x-content-type-options'),'nosniff');
      assert.equal(response.headers.get('cache-control'),'no-store');
      assert.equal(response.headers.get('x-frame-options'),'DENY');
      assert.match(response.headers.get('content-security-policy'),/default-src 'self'/);
      if(response.status===200)assert.equal(response.headers.get('content-type'),type);
      assert.equal((await fetch(app.phoneOrigin+pathname)).status,404);
    }
    for(const pathname of ['/media/private.mp4','/media/../server.mjs','/static-file.mjs'])assert.equal((await fetch(app.origin+pathname)).status,404);
    const range=await fetch(app.origin+'/style.css',{headers:{Range:'bytes=0-15'}});
    assert.equal(range.status,206);
    assert.equal((await range.arrayBuffer()).byteLength,16);
    assert.equal(range.headers.get('x-content-type-options'),'nosniff');
  } finally {await app.close();}
});

test('Aquarium assets use fixed routes and byte streaming while phones receive only the static style',async()=>{
  const store={read:(_name,fallback)=>structuredClone(fallback),write:()=>{}};
  const app=await createMirror({port:0,store,phone:{host:'127.0.0.1',port:0}});
  try {
    for(const [pathname,type,phoneAllowed] of [
      ['/styles/aquarium.css','text/css; charset=utf-8',true],
      ['/styles/aquarium-phone.css','text/css; charset=utf-8',true],
      ['/styles/aquarium-scene.js','text/javascript; charset=utf-8',false],
      ['/media/aquarium-loop.mp4','video/mp4',false],
      ['/media/aquarium-poster.jpg','image/jpeg',false]
    ]){
      const response=await fetch(app.origin+pathname,{method:'HEAD'});
      if(pathname.startsWith('/media/'))assert.ok([200,503].includes(response.status),`${pathname} remains routed before optional media is installed`);
      else assert.equal(response.status,200,pathname);
      if(response.status===200)assert.equal(response.headers.get('content-type'),type);
      assert.equal(response.headers.get('x-content-type-options'),'nosniff');assert.equal(response.headers.get('cache-control'),'no-store');
      assert.equal((await fetch(app.phoneOrigin+pathname,{method:'HEAD'})).status,phoneAllowed?200:404);
    }
    const video=await fetch(app.origin+'/media/aquarium-loop.mp4',{headers:{Range:'bytes=0-31'}});
    if(video.status===503)await video.arrayBuffer();
    else {assert.equal(video.status,206);assert.equal((await video.arrayBuffer()).byteLength,32);assert.match(video.headers.get('content-range'),/^bytes 0-31\/\d+$/);}
    for(const pathname of ['/media/aquarium-private.mp4','/styles/aquarium-private.js','/media/../server.mjs'])assert.equal((await fetch(app.origin+pathname)).status,404);
    const html=await (await fetch(app.origin+'/')).text(),phone=await (await fetch(app.phoneOrigin+'/phone')).text();
    assert.equal((html.match(/<option value="aquarium">Aquarium<\/option>/g)||[]).length,2);
    assert.match(phone,/<select data-style-select><\/select>/);
    assert.match(phone,/<select id="mirror-style"[^>]*><\/select>/);
    const catalog=await (await fetch(app.phoneOrigin+'/styles/controls.js')).text();
    assert.match(catalog,/'aquarium':\s*\{\s*name:\s*'Aquarium'/);
    assert.match(catalog,/querySelectorAll\('\[data-style-select\], #mirror-style'\)/);
    assert.match(html,/<script src="\/styles\/aquarium-scene\.js(?:\?[^\"]*)?" defer><\/script>/);
    assert.match(phone,/href="\/styles\/aquarium-phone\.css"/);assert.doesNotMatch(phone,/aquarium-scene\.js|aquarium-loop\.mp4/);
  } finally {await app.close();}
});
