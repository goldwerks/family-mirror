import test from 'node:test';
import assert from 'node:assert/strict';
import {createMirror} from '../server.mjs';

const TWELVE_HOURS=12*60*60*1000;
const THIRTY_MINUTES=30*60*1000;
const START=Date.parse('2026-12-09T20:00:00Z');
class MemoryStore {
  constructor(seed={}){this.values=structuredClone(seed);}
  read(name,fallback){return structuredClone(this.values[name]??fallback);}
  write(name,value){this.values[name]=structuredClone(value);}
}
const forecast=(temperature=62)=>({ok:true,json:async()=>({current:{temperature_2m:temperature,weather_code:0},daily:{temperature_2m_max:[70],temperature_2m_min:[50]}})});
async function setup({store=new MemoryStore(),clock=()=>START,fetchImpl}={}) {
  const app=await createMirror({port:0,store,weatherClock:clock,fetchImpl});
  const response=await fetch(app.origin+'/api/state'),cookie=response.headers.get('set-cookie').split(';')[0],state=await response.json();
  const getWeather=async()=>{
    const response=await fetch(app.origin+'/api/weather',{headers:{Cookie:cookie}});
    assert.equal(response.status,200);return response.json();
  };
  const settings=async body=>{
    const response=await fetch(app.origin+'/api/settings',{method:'POST',headers:{Cookie:cookie,Origin:app.origin,'X-CSRF-Token':state.csrfToken,'Content-Type':'application/json'},body:JSON.stringify(body)});
    assert.equal(response.status,200);return response.json();
  };
  return {...app,store,getWeather,settings};
}

test('weather cache survives restart and makes one external request per twelve hours',async()=>{
  let now=START,calls=0;
  const store=new MemoryStore(),options={store,clock:()=>now,fetchImpl:async()=>forecast(60+(++calls))};
  let app=await setup(options);
  try {
    const first=await app.getWeather();
    assert.equal(first.temperature,61);assert.equal(first.stale,false);
    assert.equal(first.nextRefreshAt,new Date(START+TWELVE_HOURS).toISOString());
    assert.deepEqual(await app.getWeather(),first);assert.equal(calls,1);
    assert.equal(store.values['weather.json'].cache.fetchedAt,first.updatedAt);
    await app.close();now+=60*60*1000;app=await setup(options);
    assert.deepEqual(await app.getWeather(),first);assert.equal(calls,1);
    now=START+TWELVE_HOURS-1;
    assert.equal((await app.getWeather()).temperature,61);assert.equal(calls,1);
    now++;
    const refreshed=await app.getWeather();
    assert.equal(refreshed.temperature,62);assert.equal(calls,2);
    assert.equal(refreshed.nextRefreshAt,new Date(now+TWELVE_HOURS).toISOString());
  }finally {await app.close();}
});

test('concurrent weather readers share the same external request',async()=>{
  let calls=0,release,started;
  const gate=new Promise(resolve=>{release=resolve;}),began=new Promise(resolve=>{started=resolve;});
  const app=await setup({fetchImpl:async()=>{calls++;started();await gate;return forecast();}});
  try {
    const results=[app.getWeather(),app.getWeather(),app.getWeather()];
    await began;release();
    const values=await Promise.all(results);
    assert.equal(calls,1);assert.deepEqual(values[0],values[1]);assert.deepEqual(values[1],values[2]);
  }finally {release();await app.close();}
});

test('only weather-relevant configuration changes invalidate the cache',async()=>{
  const urls=[];
  const app=await setup({fetchImpl:async url=>{urls.push(new URL(url));return forecast();}});
  try {
    await app.getWeather();assert.equal(urls.length,1);
    await app.settings({timezone:'Europe/London',units:'celsius'});
    await app.getWeather();assert.equal(urls.length,1);
    await app.settings({location:{name:'Example city',latitude:51.5074,longitude:-0.1278}});
    assert.equal((await app.getWeather()).location,'Example city');assert.equal(urls.length,1);
    await app.settings({units:'fahrenheit'});
    assert.equal((await app.getWeather()).units,'fahrenheit');assert.equal(urls.length,2);
    assert.equal(urls.at(-1).searchParams.get('temperature_unit'),'fahrenheit');
    await app.settings({location:{name:'Nearby',latitude:34,longitude:-118.5}});
    assert.equal((await app.getWeather()).location,'Nearby');assert.equal(urls.length,3);
    assert.equal(urls.at(-1).searchParams.get('latitude'),'34');
    await app.settings({timezone:'UTC'});
    await app.getWeather();assert.equal(urls.length,4);
    assert.equal(urls.at(-1).searchParams.get('timezone'),'UTC');
  }finally {await app.close();}
});

test('failed refresh keeps last successful weather and retries after thirty minutes',async()=>{
  let now=START,calls=0,failed=false;
  const store=new MemoryStore(),options={store,clock:()=>now,fetchImpl:async()=>{calls++;if(failed)throw new Error('offline');return forecast(60+calls);}};
  let app=await setup(options);
  try {
    const first=await app.getWeather(),saved=structuredClone(store.values['weather.json'].cache);
    failed=true;now+=TWELVE_HOURS;
    const stale=await app.getWeather();
    assert.equal(stale.stale,true);assert.equal(stale.temperature,first.temperature);assert.equal(stale.updatedAt,first.updatedAt);
    assert.equal(stale.nextRefreshAt,new Date(now+THIRTY_MINUTES).toISOString());
    assert.deepEqual(store.values['weather.json'].cache,saved);assert.equal(calls,2);
    await app.close();app=await setup(options);
    assert.deepEqual(await app.getWeather(),stale);assert.equal(calls,2);
    now+=THIRTY_MINUTES-1;await app.getWeather();assert.equal(calls,2);
    now++;failed=false;
    assert.equal((await app.getWeather()).stale,false);assert.equal(calls,3);
  }finally {await app.close();}
});

test('malformed forecasts never replace successful weather and also obey the retry limit',async()=>{
  let now=START,calls=0;
  const app=await setup({clock:()=>now,fetchImpl:async()=>++calls===1?forecast():{ok:true,json:async()=>({current:{temperature_2m:65}})}});
  try {
    const first=await app.getWeather(),saved=structuredClone(app.store.values['weather.json'].cache);
    now+=TWELVE_HOURS;
    const stale=await app.getWeather();
    assert.equal(stale.stale,true);assert.equal(stale.temperature,first.temperature);
    assert.deepEqual(app.store.values['weather.json'].cache,saved);
    await app.getWeather();assert.equal(calls,2);
  }finally {await app.close();}
});

test('first failed connection is not repeated by page reload or process restart',async()=>{
  let calls=0;
  const store=new MemoryStore(),options={store,fetchImpl:async()=>{calls++;return {ok:false};}};
  let app=await setup(options);
  try {
    const first=await app.getWeather();
    assert.equal(first.temperature,null);assert.equal(first.stale,true);assert.equal(calls,1);
    assert.equal(store.values['weather.json'].cache,null);
    await app.close();app=await setup(options);
    assert.deepEqual(await app.getWeather(),first);assert.equal(calls,1);
  }finally {await app.close();}
});

test('an old location request cannot overwrite a newer location cache',async()=>{
  let release,started,calls=0;
  const gate=new Promise(resolve=>{release=resolve;}),began=new Promise(resolve=>{started=resolve;});
  const app=await setup({fetchImpl:async()=>{calls++;if(calls===1){started();await gate;return forecast(61);}return forecast(72);}});
  try {
    const old=app.getWeather();await began;
    await app.settings({location:{name:'New city',latitude:40,longitude:-73}});
    const current=await app.getWeather();assert.equal(current.temperature,72);assert.equal(current.location,'New city');
    release();await old;
    assert.deepEqual(await app.getWeather(),current);assert.equal(calls,2);
    assert.equal(app.store.values['weather.json'].cache.value.location,'New city');
  }finally {release();await app.close();}
});

test('paired phone sees stale weather status after a failed refresh and clears on recovery',async()=>{
  let now=START,failed=false;
  const store=new MemoryStore();
  const app=await createMirror({port:0,store,weatherClock:()=>now,phone:{host:'127.0.0.1',port:0},phoneClock:()=>now,fetchImpl:async()=>{if(failed)throw new Error('offline');return forecast(64);}});
  try {
    const stateRes=await fetch(app.origin+'/api/state'),cookie=stateRes.headers.get('set-cookie').split(';')[0],local=await stateRes.json();
    const code=(await (await fetch(app.origin+'/api/phone/code',{method:'POST',headers:{Cookie:cookie,Origin:app.origin,'X-CSRF-Token':local.csrfToken,'Content-Type':'application/json'},body:'{}'})).json()).code;
    const pairRes=await fetch(app.phoneOrigin+'/api/pair',{method:'POST',headers:{Origin:app.phoneOrigin,'Content-Type':'application/json'},body:JSON.stringify({code,name:'Test'})});
    const phoneCookie=pairRes.headers.get('set-cookie').split(';')[0];
    const phoneState=async()=> (await fetch(app.phoneOrigin+'/api/state',{headers:{Cookie:phoneCookie}})).json();

    assert.equal((await (await fetch(app.origin+'/api/weather',{headers:{Cookie:cookie}})).json()).stale,false);
    assert.equal((await phoneState()).weather.stale,false);

    failed=true;now+=TWELVE_HOURS;
    assert.equal((await (await fetch(app.origin+'/api/weather',{headers:{Cookie:cookie}})).json()).stale,true);
    const stalePhone=await phoneState();
    assert.equal(stalePhone.weather.stale,true);
    assert.equal(stalePhone.weather.location,undefined);

    failed=false;now+=THIRTY_MINUTES;
    assert.equal((await (await fetch(app.origin+'/api/weather',{headers:{Cookie:cookie}})).json()).stale,false);
    assert.equal((await phoneState()).weather.stale,false);
  }finally {await app.close();}
});
