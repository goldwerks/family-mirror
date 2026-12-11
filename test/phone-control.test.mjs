import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createMirror} from '../server.mjs';

class MemoryStore {
  values={};secretWrites=[];
  read(name,fallback){return structuredClone(this.values[name]??fallback);}
  write(name,value,secret){this.values[name]=structuredClone(value);if(secret)this.secretWrites.push(name);}
}
async function setup({store=new MemoryStore(),clock=Date.now}={}) {
  const app=await createMirror({port:0,store,phone:{host:'127.0.0.1',port:0},phoneClock:clock,choreClock:clock});
  const response=await fetch(app.origin+'/api/state'),cookie=response.headers.get('set-cookie').split(';')[0],local=await response.json();
  const localGet=url=>fetch(app.origin+url,{headers:{Cookie:cookie}});
  const localPost=(url,body)=>fetch(app.origin+url,{method:'POST',headers:{Cookie:cookie,Origin:app.origin,'X-CSRF-Token':local.csrfToken,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const phonePost=(url,body,extra={})=>fetch(app.phoneOrigin+url,{method:'POST',headers:{Origin:app.phoneOrigin,'Content-Type':'application/json',...extra},body:JSON.stringify(body)});
  const code=async()=>(await (await localPost('/api/phone/code',{})).json()).code;
  async function pair(name='Test phone') {
    const response=await phonePost('/api/pair',{code:await code(),name});assert.equal(response.status,200);
    return {cookie:response.headers.get('set-cookie').split(';')[0],state:await response.json(),setCookie:response.headers.get('set-cookie')};
  }
  const phoneGet=(device,path='/api/state')=>fetch(app.phoneOrigin+path,{headers:{Cookie:device.cookie}});
  const asPhone=(device,url,body,extra={})=>phonePost(url,body,{Cookie:device.cookie,'X-CSRF-Token':device.state.csrfToken,...extra});
  return {...app,store,localGet,localPost,phonePost,phoneGet,asPhone,code,pair};
}
function rawHost(origin,host) {
  return new Promise((resolve,reject)=>{const request=http.get(origin+'/api/state',{headers:{Host:host}},response=>{response.resume();response.on('end',()=>resolve(response.statusCode));});request.on('error',reject);});
}

test('phone listener exposes no calendar or setup data, rejects other hosts/origins, and requires pairing',async()=>{
  const app=await setup();
  try {
    assert.deepEqual(await (await fetch(app.phoneOrigin+'/api/state')).json(),{paired:false});
    assert.equal(await rawHost(app.phoneOrigin,'attacker.example'),403);
    for(const headers of [{Origin:'https://attacker.example'},{'Sec-Fetch-Site':'cross-site'}])assert.equal((await fetch(app.phoneOrigin+'/api/state',{headers})).status,403);
    for(const route of ['/api/agenda','/api/google/client','/api/google/connect','/api/google/disconnect','/api/settings','/api/phone','/api/phone/code','/api/calendars','/oauth/callback','/app.js','/server.mjs','/phone.dat'])assert.equal((await fetch(app.phoneOrigin+route)).status,404,route);
    assert.equal((await app.phonePost('/api/chores',{action:'add',title:'Unpaired'})).status,401);
    assert.equal((await app.phonePost('/api/pair',{code:'123456'},{Origin:'https://attacker.example'})).status,403);
    assert.equal((await fetch(app.phoneOrigin+'/api/state')).headers.get('access-control-allow-origin'),null);
    const localInfo=await (await app.localGet('/api/phone')).json();
    assert.equal(localInfo.enabled,true);assert.equal(localInfo.url,app.phoneOrigin+'/phone');assert.deepEqual(localInfo.pairedDevices,[]);
    const navigation=await fetch(app.phoneOrigin+'/',{redirect:'manual',headers:{'Sec-Fetch-Site':'cross-site'}});
    assert.equal(navigation.status,303);assert.equal(navigation.headers.get('location'),'/phone');
  }finally{await app.close();}
});

test('pairing codes expire, are consumed once, and guesses are rate limited',async()=>{
  let now=Date.parse('2026-12-04T20:00:00Z');const app=await setup({clock:()=>now});
  try {
    const expired=await app.code();now+=300000;
    assert.equal((await app.phonePost('/api/pair',{code:expired})).status,401);
    const code=await app.code(),first=await app.phonePost('/api/pair',{code});
    assert.equal(first.status,200);assert.match(first.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);
    assert.equal((await app.phonePost('/api/pair',{code})).status,401);
    assert.equal((await app.phonePost('/api/pair',{code:'x'})).status,401);
    assert.equal((await app.phonePost('/api/pair',{code:'x'})).status,401);
    const limited=await app.phonePost('/api/pair',{code:await app.code()});
    assert.equal(limited.status,429);assert.equal(limited.headers.get('retry-after'),'60');
    now+=60000;
    assert.equal((await app.phonePost('/api/pair',{code:await app.code()})).status,200);
    const info=await (await app.localGet('/api/phone')).json();
    assert.equal(info.pairedDevices.length,2);assert.doesNotMatch(JSON.stringify(info),/tokenHash|csrf|expiresAt|code/);
  }finally{await app.close();}
});

test('paired phones share chore changes with the mirror and keep timer behavior and CSRF protection',async()=>{
  const now=Date.parse('2026-12-04T20:00:00Z'),app=await setup({clock:()=>now});
  try {
    const a=await app.pair('Phone A'),b=await app.pair('Phone B');
    assert.deepEqual(Object.keys(a.state).sort(),['paired','csrfToken','timezone','chores','display'].sort());
    const added=await (await app.asPhone(a,'/api/chores',{action:'add',title:'Water plants',repeat:'interval',intervalDays:7})).json();
    const id=added.chores[0].id;
    assert.equal((await (await app.phoneGet(b)).json()).chores[0].title,'Water plants');
    assert.equal((await app.asPhone(b,'/api/chores',{action:'update',id,done:true},{'X-CSRF-Token':'wrong'})).status,403);
    assert.equal((await app.asPhone(b,'/api/chores',{action:'update',id,done:true},{Origin:'https://attacker.example'})).status,403);
    assert.equal((await app.asPhone(b,'/api/chores',{action:'update',id,done:true})).status,200);
    const mirror=await (await app.localGet('/api/state')).json();
    assert.equal(mirror.chores[0].done,true);assert.equal(mirror.chores[0].nextDueAt,'2026-12-11T20:00:00.000Z');
    const changed=await (await app.asPhone(a,'/api/chores',{action:'update',id,intervalDays:14})).json();
    assert.equal(changed.chores[0].nextDueAt,'2026-12-18T20:00:00.000Z');
    assert.equal((await app.asPhone(b,'/api/chores',{action:'update',id,done:false})).status,200);
    assert.equal((await (await app.phoneGet(a)).json()).chores[0].nextDueAt,undefined);
    assert.equal((await app.asPhone(a,'/api/chores',{action:'update',id,title:'Must not change',intervalDays:0})).status,400);
    assert.equal((await (await app.phoneGet(b)).json()).chores[0].title,'Water plants');
    assert.equal((await app.asPhone(b,'/api/chores',{action:'delete',id})).status,200);
    assert.deepEqual((await (await app.localGet('/api/state')).json()).chores,[]);
    assert.equal((await app.asPhone(a,'/api/chores',{action:'add',title:'x'.repeat(17000)})).status,413);
  }finally{await app.close();}
});

test('phone sessions persist as hashes across restart, can be revoked individually, and expire',async()=>{
  let now=Date.parse('2026-12-04T20:00:00Z');const store=new MemoryStore();let app=await setup({store,clock:()=>now});
  try {
    const a=await app.pair('Phone A'),b=await app.pair('Phone B');
    const token=a.cookie.split('=')[1];
    assert.equal(JSON.stringify(store.values).includes(token),false);
    assert.ok(store.secretWrites.includes('phone.dat'));
    const id=(await (await app.localGet('/api/phone')).json()).pairedDevices.find(item=>item.name==='Phone A').id;
    await app.close();app=await setup({store,clock:()=>now});
    assert.equal((await (await app.phoneGet(a)).json()).paired,true);
    assert.equal((await app.localPost('/api/phone/revoke',{id})).status,200);
    assert.deepEqual(await (await app.phoneGet(a)).json(),{paired:false});
    assert.equal((await app.asPhone(a,'/api/chores',{action:'add',title:'Revoked'})).status,401);
    assert.equal((await (await app.phoneGet(b)).json()).paired,true);
    now+=90*86400000;
    assert.deepEqual(await (await app.phoneGet(b)).json(),{paired:false});
    assert.deepEqual((await (await app.localGet('/api/phone')).json()).pairedDevices,[]);
  }finally{await app.close();}
});

test('phone logout and revoke-all invalidate sessions and pending pairing codes',async()=>{
  const app=await setup();
  try {
    const a=await app.pair();
    assert.equal((await app.asPhone(a,'/api/logout',{})).status,200);
    assert.deepEqual(await (await app.phoneGet(a)).json(),{paired:false});
    const b=await app.pair(),pending=await app.code();
    assert.equal((await app.localPost('/api/phone/revoke',{all:true})).status,200);
    assert.deepEqual(await (await app.phoneGet(b)).json(),{paired:false});
    assert.equal((await app.phonePost('/api/pair',{code:pending})).status,401);
  }finally{await app.close();}
});

test('paired display controls sync between phones and mirror and persist across restarts',async()=>{
  const store=new MemoryStore();let app=await setup({store});
  try {
    const a=await app.pair('Phone A'),b=await app.pair('Phone B');
    assert.equal(a.state.display.style,'fui-amber');
    const display={style:'fui-cyan',motionEnabled:false,motionLevel:'lively',brightness:7,wakeEnabled:true,wakeTimeoutSeconds:120,calendarView:'three-days'};
    const changed=await app.asPhone(a,'/api/display',display);assert.equal(changed.status,200);
    assert.deepEqual((await changed.json()).display,display);
    assert.deepEqual((await (await app.phoneGet(b)).json()).display,display);
    assert.deepEqual((await (await app.localGet('/api/state')).json()).config.display,display);
    assert.deepEqual(store.values['settings.json'].config.display,display);
    assert.equal((await app.localPost('/api/display',{brightness:0})).status,200);
    assert.deepEqual((await (await app.phoneGet(a)).json()).display,{...display,brightness:0});
    await app.close();app=await setup({store});
    assert.deepEqual((await (await app.phoneGet(b)).json()).display,{...display,brightness:0});
    assert.equal((await app.asPhone(b,'/api/display',{brightness:100})).status,200);
  }finally{await app.close();}
});

test('Aquarium can be selected by a paired phone or local controls and survives restart with the three-day view',async()=>{
  const store=new MemoryStore();let app=await setup({store});
  try {
    const a=await app.pair('Phone A'),b=await app.pair('Phone B');
    const saved=await app.asPhone(a,'/api/display',{style:'aquarium',calendarView:'three-days'});assert.equal(saved.status,200);
    const display=(await saved.json()).display;
    assert.equal(display.style,'aquarium');assert.equal(display.calendarView,'three-days');
    assert.deepEqual((await (await app.phoneGet(b)).json()).display,display);
    assert.deepEqual((await (await app.localGet('/api/state')).json()).config.display,display);
    assert.equal((await app.localPost('/api/display',{style:'deep-sea'})).status,200);
    assert.equal((await (await app.phoneGet(a)).json()).display.style,'deep-sea');
    assert.equal((await app.localPost('/api/display',{style:'aquarium'})).status,200);
    assert.deepEqual(store.values['settings.json'].config.display,display);
    await app.close();app=await setup({store});
    assert.deepEqual((await (await app.phoneGet(b)).json()).display,display);
    for(const invalid of ['../aquarium','Aquarium','aquarium ! fakesink','https://example.test/aquarium.mp4']){
      assert.equal((await app.asPhone(b,'/api/display',{style:invalid})).status,400);
      assert.deepEqual((await (await app.phoneGet(b)).json()).display,display);
    }
  } finally {await app.close();}
});

test('display controls require pairing and CSRF and reject invalid or private settings atomically',async()=>{
  const app=await setup();
  try {
    assert.equal((await app.phonePost('/api/display',{brightness:100})).status,401);
    const a=await app.pair();
    for(const headers of [{'X-CSRF-Token':'wrong'},{Origin:'https://attacker.example'},{Origin:''}])assert.equal((await app.asPhone(a,'/api/display',{brightness:99},headers)).status,403);
    const invalid=[{style:'missing'},{style:'__proto__'},{motionEnabled:'true'},{motionLevel:'fast'},{brightness:-1},{brightness:101},{brightness:1.5},{brightness:'1'},{wakeEnabled:1},{wakeTimeoutSeconds:0},{wakeTimeoutSeconds:3601},{wakeTimeoutSeconds:60.5},{calendarView:'tomorrow'},{client_secret:'secret'},{timezone:'UTC'},{display:{brightness:5}},JSON.parse('{"__proto__":{"brightness":99}}')];
    for(const patch of invalid){assert.equal((await app.asPhone(a,'/api/display',patch)).status,400,JSON.stringify(patch));assert.deepEqual((await (await app.phoneGet(a)).json()).display,a.state.display);}
    assert.equal((await app.asPhone(a,'/api/display',{style:'ocean',brightness:-1})).status,400);
    assert.deepEqual((await (await app.phoneGet(a)).json()).display,a.state.display);
    const phoneState=await (await app.phoneGet(a)).json();
    assert.deepEqual(Object.keys(phoneState.display).sort(),['style','motionEnabled','motionLevel','brightness','wakeEnabled','wakeTimeoutSeconds','calendarView'].sort());
    assert.doesNotMatch(JSON.stringify(phoneState),/client_secret|accounts|tokens|projectId/);
  }finally{await app.close();}
});
