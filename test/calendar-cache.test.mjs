import test from 'node:test';
import assert from 'node:assert/strict';
import {OAuth2Client} from 'google-auth-library';
import {createMirror} from '../server.mjs';

const START=Date.parse('2026-12-11T20:00:00Z'),CACHE_MS=5*60000;
class MemoryStore {
  constructor(){this.values={'google.dat':{client:{client_id:'synthetic.apps.googleusercontent.com',client_secret:'synthetic'},accounts:[{id:'test',email:'person@example.test',tokens:{access_token:'synthetic',expiry_date:START+3600000},calendars:[{id:'test-calendar',summary:'Test',selected:true}]}]}};}
  read(name,fallback){return structuredClone(this.values[name]??fallback);}
  write(name,value){this.values[name]=structuredClone(value);}
}
async function setup(clock){
  const app=await createMirror({port:0,store:new MemoryStore(),calendarClock:clock});
  const response=await fetch(app.origin+'/api/state'),cookie=response.headers.get('set-cookie').split(';')[0],state=await response.json();
  const get=async()=>{
    const result=await fetch(app.origin+'/api/agenda',{headers:{Cookie:cookie}});
    assert.equal(result.status,200);return result.json();
  };
  const refresh=async()=>{
    const result=await fetch(app.origin+'/api/refresh',{method:'POST',headers:{Cookie:cookie,Origin:app.origin,'X-CSRF-Token':state.csrfToken,'Content-Type':'application/json'},body:'{}'});
    assert.equal(result.status,200);return result.json();
  };
  return {...app,get,refresh};
}
function payload(options){
  return {data:{items:options.url.endsWith('/calendarList')?[{id:'test-calendar',summary:'Test',primary:true,accessRole:'reader'}]:[{id:'event',summary:'Test event',start:{dateTime:'2026-12-11T21:00:00Z'},end:{dateTime:'2026-12-11T22:00:00Z'}}]}};
}

test('agenda exposes the provider cache deadline without extending it on cached reads',async t=>{
  let now=START,calls=0;
  t.mock.method(OAuth2Client.prototype,'request',async options=>{calls++;return payload(options);});
  const app=await setup(()=>now);
  try {
    const first=await app.get();assert.equal(calls,2);assert.equal(first.events.length,1);
    assert.equal(first.nextRefreshAt,new Date(START+CACHE_MS).toISOString());
    now=START+CACHE_MS-1;assert.deepEqual(await app.get(),first);assert.equal(calls,2);
    now++;const next=await app.get();assert.equal(calls,4);assert.equal(next.nextRefreshAt,new Date(now+CACHE_MS).toISOString());
  }finally{await app.close();}
});

test('failed provider refresh retains old events and gives the same five-minute retry deadline',async t=>{
  let now=START,calls=0,fail=false;
  t.mock.method(OAuth2Client.prototype,'request',async options=>{calls++;if(fail)throw new Error('offline');return payload(options);});
  const app=await setup(()=>now);
  try {
    const first=await app.get();fail=true;now+=CACHE_MS;
    const stale=await app.get();assert.equal(calls,4);assert.equal(stale.stale,true);
    assert.deepEqual(stale.events,first.events);assert.equal(stale.lastSuccess,first.lastSuccess);
    assert.equal(stale.nextRefreshAt,new Date(now+CACHE_MS).toISOString());
    now+=CACHE_MS-1;assert.deepEqual(await app.get(),stale);assert.equal(calls,4);
    now++;fail=false;assert.equal((await app.get()).stale,false);assert.equal(calls,6);
  }finally{await app.close();}
});

test('manual calendar refresh preserves the existing fifteen-second throttle and resets the cache deadline',async t=>{
  let now=START,calls=0;
  t.mock.method(OAuth2Client.prototype,'request',async options=>{calls++;return payload(options);});
  const app=await setup(()=>now);
  try {
    const first=await app.get();now+=14999;assert.deepEqual(await app.refresh(),first);assert.equal(calls,2);
    now++;const refreshed=await app.refresh();assert.equal(calls,4);assert.equal(refreshed.nextRefreshAt,new Date(now+CACHE_MS).toISOString());
    assert.deepEqual(await app.get(),refreshed);assert.equal(calls,4);
  }finally{await app.close();}
});

test('concurrent agenda reads share one provider refresh and its deadline',async t=>{
  let calls=0,release,started;
  const gate=new Promise(resolve=>{release=resolve;}),began=new Promise(resolve=>{started=resolve;});
  t.mock.method(OAuth2Client.prototype,'request',async options=>{calls++;if(options.url.endsWith('/calendarList')){started();await gate;}return payload(options);});
  const app=await setup(()=>START);
  try {
    const first=app.get();await began;const second=app.get();release();
    const [one,two]=await Promise.all([first,second]);assert.deepEqual(one,two);assert.equal(calls,2);
    assert.equal(one.nextRefreshAt,new Date(START+CACHE_MS).toISOString());
  }finally{release();await app.close();}
});
