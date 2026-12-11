import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {createMirror} from '../server.mjs';
import {createChangeEvents} from '../change-events.mjs';

class MemoryStore {
  values={};
  read(name,fallback){return structuredClone(this.values[name]??fallback);}
  write(name,value){this.values[name]=structuredClone(value);}
}
async function setup({clock=Date.now}={}) {
  let weatherCalls=0;
  const app=await createMirror({port:0,store:new MemoryStore(),phone:{host:'127.0.0.1',port:0},phoneClock:clock,choreClock:clock,fetchImpl:async()=>{weatherCalls++;throw new Error('No external requests expected');}});
  const response=await fetch(app.origin+'/api/state'),state=await response.json(),cookie=response.headers.get('set-cookie').split(';')[0];
  const get=path=>fetch(app.origin+path,{headers:{Cookie:cookie}});
  const post=(path,body)=>fetch(app.origin+path,{method:'POST',headers:{Cookie:cookie,Origin:app.origin,'X-CSRF-Token':state.csrfToken,'Content-Type':'application/json'},body:JSON.stringify(body)});
  async function pair() {
    const {code}=await (await post('/api/phone/code',{})).json();
    const response=await fetch(app.phoneOrigin+'/api/pair',{method:'POST',headers:{Origin:app.phoneOrigin,'Content-Type':'application/json'},body:JSON.stringify({code})});
    const state=await response.json(),cookie=response.headers.get('set-cookie').split(';')[0];
    return {state,cookie,post:(path,body)=>fetch(app.phoneOrigin+path,{method:'POST',headers:{Cookie:cookie,Origin:app.phoneOrigin,'X-CSRF-Token':state.csrfToken,'Content-Type':'application/json'},body:JSON.stringify(body)})};
  }
  return {...app,cookie,get,post,pair,weatherCalls:()=>weatherCalls};
}
function connect(origin,cookie,extra={}) {
  return new Promise((resolve,reject)=>{
    const request=http.get(origin+'/api/events',{headers:{...(cookie?{Cookie:cookie}:{}),...extra}},response=>{
      if(response.statusCode!==200){response.resume();resolve({status:response.statusCode});return;}
      let buffer='',ended=false;const frames=[],waiters=[];
      function deliver(frame){const waiter=waiters.shift();if(waiter){clearTimeout(waiter.timer);waiter.resolve(frame);}else frames.push(frame);}
      response.setEncoding('utf8');
      response.on('data',chunk=>{
        buffer+=chunk;let boundary;
        while((boundary=buffer.indexOf('\n\n'))!==-1){const raw=buffer.slice(0,boundary);buffer=buffer.slice(boundary+2);const event=/^event: (.+)$/m.exec(raw)?.[1];if(event)deliver({event,data:JSON.parse(/^data: (.+)$/m.exec(raw)[1])});}
      });
      const done=new Promise(done=>{response.on('end',()=>{ended=true;done();});response.on('close',()=>{ended=true;done();});});
      response.on('error',()=>{});
      resolve({status:200,headers:response.headers,frames,done,get ended(){return ended;},close(){request.destroy();},next(timeout=1500){if(frames.length)return Promise.resolve(frames.shift());return new Promise((resolve,reject)=>{const waiter={resolve,reject,timer:setTimeout(()=>{waiters.splice(waiters.indexOf(waiter),1);reject(new Error('Timed out waiting for SSE frame'));},timeout)};waiters.push(waiter);});}});
    });
    request.on('error',reject);
  });
}
async function ready(origin,cookie){const stream=await connect(origin,cookie);assert.equal(stream.status,200);assert.deepEqual(await stream.next(),{event:'ready',data:{}});return stream;}
const changed=domains=>({event:'change',data:{domains}});

test('live endpoints require sessions and enforce existing Host and Origin rules',async()=>{
  const app=await setup();
  try{
    assert.equal((await connect(app.origin)).status,401);
    assert.equal((await connect(app.phoneOrigin)).status,401);
    const phone=await app.pair();
    for(const [origin,cookie] of [[app.origin,app.cookie],[app.phoneOrigin,phone.cookie]]){
      for(const extra of [{Host:'attacker.example'},{Origin:'https://attacker.example'},{'Sec-Fetch-Site':'cross-site'}])assert.equal((await connect(origin,cookie,extra)).status,403);
      const stream=await ready(origin,cookie);assert.match(stream.headers['content-type'],/^text\/event-stream/);assert.equal(stream.headers['cache-control'],'no-store');assert.equal(stream.headers['access-control-allow-origin'],undefined);stream.close();
    }
  }finally{await app.close();}
});

test('SSE sends only actual invalidations and filters all private domains from phones',async()=>{
  const app=await setup();let main,phoneStream;
  try{
    const phone=await app.pair();main=await ready(app.origin,app.cookie);phoneStream=await ready(app.phoneOrigin,phone.cookie);
    const change={style:'aquarium',brightness:7,calendarView:'three-days'};
    assert.equal((await phone.post('/api/display',change)).status,200);
    assert.deepEqual(await main.next(),changed(['display']));assert.deepEqual(await phoneStream.next(),changed(['display']));
    await phone.post('/api/display',change);await phone.post('/api/display',{brightness:-1});
    const added=await (await phone.post('/api/chores',{action:'add',title:'PRIVATE CHORE TITLE',repeat:'none'})).json();
    assert.deepEqual(await main.next(),changed(['chores']));assert.deepEqual(await phoneStream.next(),changed(['chores']));
    await phone.post('/api/chores',{action:'update',id:added.chores[0].id,done:false});
    await app.post('/api/settings',{units:'fahrenheit'});assert.deepEqual(await main.next(),changed(['settings']));
    await app.post('/api/settings',{units:'fahrenheit'});
    await app.post('/api/google/client',{credential:{installed:{client_id:'test.apps.googleusercontent.com',client_secret:'PRIVATE CLIENT SECRET'}}});assert.deepEqual(await main.next(),changed(['settings']));
    await delay(40);assert.deepEqual(main.frames,[]);assert.deepEqual(phoneStream.frames,[]);assert.equal(app.weatherCalls(),0);
  }finally{main?.close();phoneStream?.close();await app.close();}
});

test('recurring chore rollover sends an invalidation without a user mutation',async()=>{
  let now=Date.parse('2026-12-09T20:00:00Z');const app=await setup({clock:()=>now});let main,phoneStream;
  try{
    const phone=await app.pair();main=await ready(app.origin,app.cookie);phoneStream=await ready(app.phoneOrigin,phone.cookie);
    const added=await (await phone.post('/api/chores',{action:'add',title:'Timer',repeat:'interval',intervalDays:1})).json();
    await main.next();await phoneStream.next();
    await phone.post('/api/chores',{action:'update',id:added.chores[0].id,done:true});await main.next();await phoneStream.next();
    now+=86400000;await app.get('/api/state');
    assert.deepEqual(await main.next(),changed(['chores']));assert.deepEqual(await phoneStream.next(),changed(['chores']));
  }finally{main?.close();phoneStream?.close();await app.close();}
});

test('logout, revocation and expiration close phone streams and notify local device controls',async()=>{
  let now=Date.parse('2026-12-09T20:00:00Z');const app=await setup({clock:()=>now});let main,aStream,bStream;
  try{
    main=await ready(app.origin,app.cookie);
    const a=await app.pair();assert.deepEqual(await main.next(),changed(['phones']));aStream=await ready(app.phoneOrigin,a.cookie);
    const b=await app.pair();assert.deepEqual(await main.next(),changed(['phones']));bStream=await ready(app.phoneOrigin,b.cookie);
    await a.post('/api/logout',{});await aStream.done;assert.equal((await connect(app.phoneOrigin,a.cookie)).status,401);assert.deepEqual(await main.next(),changed(['phones']));assert.equal(bStream.ended,false);
    const info=await (await app.get('/api/phone')).json();await app.post('/api/phone/revoke',{id:info.pairedDevices[0].id});await bStream.done;assert.deepEqual(await main.next(),changed(['phones']));
    const c=await app.pair();assert.deepEqual(await main.next(),changed(['phones']));const cStream=await ready(app.phoneOrigin,c.cookie);
    now+=90*86400000;await app.post('/api/display',{brightness:8});await cStream.done;assert.equal((await connect(app.phoneOrigin,c.cookie)).status,401);
  }finally{main?.close();aStream?.close();bStream?.close();await app.close();}
});

test('closing the app ends every live connection instead of hanging server shutdown',async()=>{
  const app=await setup(),phone=await app.pair(),main=await ready(app.origin,app.cookie),phoneStream=await ready(app.phoneOrigin,phone.cookie);
  await Promise.race([app.close(),delay(1500).then(()=>{throw new Error('Shutdown waited for live streams');})]);
  await Promise.all([main.done,phoneStream.done]);assert.equal(main.ended,true);assert.equal(phoneStream.ended,true);
});

test('stream heartbeat only keeps the socket alive and stops expired sessions',async()=>{
  let authorized=true;const hub=createChangeEvents({heartbeatMs:20});
  const server=http.createServer((req,res)=>hub.open(req,res,{key:'test',authorized:()=>authorized}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const stream=await ready(`http://127.0.0.1:${server.address().port}`);
  try{await delay(50);assert.deepEqual(stream.frames,[]);authorized=false;await stream.done;}
  finally{hub.shutdown();await new Promise(resolve=>{server.close(resolve);server.closeIdleConnections();});}
});
