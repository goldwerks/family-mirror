import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createOura,OURA_REDIRECT_URI} from '../oura.mjs';

const CLIENT={clientId:'synthetic-oura-client',clientSecret:'synthetic-private-secret'};
const START=Date.parse('2026-12-10T20:00:00Z');
class MemoryStore {
  constructor(value){this.values=value?{'oura.dat':structuredClone(value)}:{};this.calls=[];this.fail=false;}
  read(name,fallback,secret){this.calls.push({read:name,secret});return structuredClone(this.values[name]??fallback);}
  write(name,value,secret){this.calls.push({write:name,secret,value:structuredClone(value)});if(this.fail)throw new Error('private disk detail');this.values[name]=structuredClone(value);}
}
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
function setup(options={}) {
  let time=START,serial=0,hook=null,changes=0;
  const calls=[],store=options.store??new MemoryStore();
  const fetchImpl=async(url,init)=>{
    calls.push({url:String(url),init});
    if(hook){const result=await hook(String(url),init);if(result!==undefined)return result;}
    if(String(url).endsWith('/oauth/token'))return response({token_type:'bearer',access_token:'access-'+(++serial),refresh_token:'refresh-'+serial,expires_in:3600,scope:'daily'});
    if(String(url).includes('daily_readiness'))return response({data:[{day:'2026-12-10',score:0}],next_token:null});
    if(String(url).includes('daily_activity'))return response({data:[{day:'2026-12-10',steps:0}],next_token:null});
    if(/\/(sleep|daily_sleep|daily_stress)\?/.test(String(url)))return response({data:[],next_token:null});
    throw new Error('Unexpected URL');
  };
  const api=createOura({store,fetchImpl,clock:()=>time,getTimezone:()=>options.zone??'America/Los_Angeles',onChange:()=>changes++});
  return {api,store,calls,setHook:value=>hook=value,advance:ms=>time+=ms,setTime:value=>time=value,changes:()=>changes};
}
function start(api,label='Alex',sessionId='session-one',redirectUri=OURA_REDIRECT_URI){const result=api.begin({label,sessionId,redirectUri});return {result,url:new URL(result.url),sessionId,redirectUri};}
function finish(api,p,extra={}){return api.callback({sessionId:p.sessionId,state:p.url.searchParams.get('state'),code:'synthetic-authorization-code',redirectUri:p.redirectUri,...extra});}
async function connected(h,label='Alex'){h.api.configure(CLIENT);return finish(h.api,start(h.api,label));}
const tokenCalls=h=>h.calls.filter(c=>c.url.endsWith('/oauth/token'));
const dataCalls=h=>h.calls.filter(c=>/\/daily_(readiness|activity)\?/.test(c.url));
const optionalCalls=h=>h.calls.filter(c=>/\/(sleep|daily_sleep|daily_stress)\?/.test(c.url));

test('requests only daily scope, S256 PKCE, private storage and User-Agent; safe zero metrics survive restart',async()=>{
  const h=setup();assert.equal(h.api.summary().configured,false);h.api.configure(CLIENT);
  const p=start(h.api);assert.equal(p.url.origin,'https://cloud.ouraring.com');
  assert.equal(p.url.searchParams.get('scope'),'daily');assert.equal(p.url.searchParams.get('response_type'),'code');assert.equal(p.url.searchParams.get('code_challenge_method'),'S256');
  assert.equal(p.url.searchParams.get('redirect_uri'),OURA_REDIRECT_URI);assert.equal(p.url.searchParams.has('client_secret'),false);
  const result=await finish(h.api,p);assert.equal(result.status,'connected');
  const body=new URLSearchParams(tokenCalls(h)[0].init.body),verifier=body.get('code_verifier');
  assert.ok(verifier.length>=43&&verifier.length<=128);assert.equal(createHash('sha256').update(verifier).digest('base64url'),p.url.searchParams.get('code_challenge'));
  assert.equal(body.get('redirect_uri'),OURA_REDIRECT_URI);assert.equal(body.get('client_secret'),CLIENT.clientSecret);
  for(const call of h.calls){assert.match(call.init.headers['User-Agent'],/^FamilyMirror\//);assert.equal(call.init.redirect,'error');assert.equal(call.url.includes('access-'),false);}
  assert.equal(dataCalls(h).length,2);
  assert.equal(optionalCalls(h).length,3);assert.ok(h.calls.every(call=>/\/oauth\/token$|\/usercollection\/(daily_readiness|daily_activity|sleep|daily_sleep|daily_stress)\?/.test(call.url)));
  for(const call of dataCalls(h)){const u=new URL(call.url);assert.equal(u.searchParams.get('start_date'),'2026-12-03');assert.equal(u.searchParams.get('end_date'),'2026-12-11');assert.match(u.searchParams.get('fields'),/^day,(score|steps)$/);}
  const publicState=h.api.summary(),account=publicState.accounts[0];
  assert.equal(account.readiness.score,0);assert.equal(account.activity.steps,0);assert.equal(account.readiness.current,true);assert.equal(account.readiness.stale,false);
  assert.equal(account.lastSync,new Date(START).toISOString());
  const serialized=JSON.stringify(publicState);for(const secret of ['synthetic-private-secret','access-1','refresh-1','code_verifier','clientId'])assert.equal(serialized.includes(secret),false);
  assert.ok(h.store.calls.every(c=>c.secret===true));assert.ok(h.store.calls.every(c=>(c.read||c.write)==='oura.dat'));
  h.api.close();const again=setup({store:h.store});assert.deepEqual(again.api.summary(),publicState);
});

test('state is session/redirect bound, expiring and one-use; mismatch does not consume legitimate attempt',async()=>{
  const h=setup();h.api.configure(CLIENT);const p=start(h.api);
  assert.equal((await finish(h.api,p,{sessionId:'other'})).status,'invalid');
  assert.equal((await finish(h.api,p,{redirectUri:'http://localhost:9999/oauth/oura/callback'})).status,'invalid');
  assert.equal((await finish(h.api,p)).status,'connected');assert.equal((await finish(h.api,p)).status,'invalid');assert.equal(tokenCalls(h).length,1);
  const expired=start(h.api,'Sam');h.advance(600_000);assert.equal((await finish(h.api,expired)).status,'invalid');assert.equal(tokenCalls(h).length,1);
  const denied=start(h.api,'Sam');assert.equal((await finish(h.api,denied,{error:'access_denied'})).status,'denied');assert.equal((await finish(h.api,denied)).status,'invalid');assert.equal(tokenCalls(h).length,1);
});

test('input validation prevents arbitrary callbacks and secret-bearing unknown fields',()=>{
  const h=setup();assert.throws(()=>h.api.configure({...CLIENT,extra:'ignored?'}),/valid/);
  assert.throws(()=>h.api.configure({clientId:'x',clientSecret:'\nsecret'}));h.api.configure(CLIENT);
  for(const redirectUri of ['https://evil.test/oauth/oura/callback','http://127.0.0.1:8792/oauth/oura/callback','http://localhost.evil.test:8792/oauth/oura/callback','http://x@localhost:8792/oauth/oura/callback',OURA_REDIRECT_URI+'?x=1',OURA_REDIRECT_URI+'#x'])assert.throws(()=>start(h.api,'Alex','session',redirectUri));
  assert.doesNotThrow(()=>start(h.api,'Alex','session','http://localhost:42123/oauth/oura/callback'));
  for(const label of ['','x'.repeat(41),'bad\nlabel',null])assert.throws(()=>start(h.api,label));
});

test('explicit missing daily scope rejects; omitted token scope is verified through actual daily endpoints',async()=>{
  const h=setup();h.api.configure(CLIENT);
  h.setHook(url=>url.endsWith('/oauth/token')?response({token_type:'bearer',access_token:'private-access',refresh_token:'private-refresh',expires_in:3600,scope:'email'}):undefined);
  assert.equal((await finish(h.api,start(h.api))).status,'scope');assert.equal(h.api.summary().accounts.length,0);assert.equal(dataCalls(h).length,0);
  h.setHook(url=>url.endsWith('/oauth/token')?response({token_type:'bearer',access_token:'private-access',refresh_token:'private-refresh',expires_in:3600}):undefined);
  assert.equal((await finish(h.api,start(h.api))).status,'connected');assert.equal(dataCalls(h).length,2);
});

test('namespaced daily grant works for initial authorization without expanding requested scope',async()=>{
  const h=setup();h.api.configure(CLIENT);
  h.setHook(url=>url.endsWith('/oauth/token')?response({token_type:'bearer',access_token:'private-access',refresh_token:'private-refresh',expires_in:3600,scope:'extapi:personal\t extapi:daily\n'}):undefined);
  const p=start(h.api);assert.equal(p.url.searchParams.get('scope'),'daily');
  assert.equal((await finish(h.api,p)).status,'connected');assert.equal(dataCalls(h).length,2);
  assert.equal(h.api.summary().accounts[0].readiness.score,0);assert.equal(h.api.summary().accounts[0].activity.steps,0);
  assert.ok(dataCalls(h).every(call=>/\/daily_(readiness|activity)\?/.test(call.url)));
});

test('wrong namespace, substrings, malformed scope and explicit missing daily remain rejected',async()=>{
  const h=setup();h.api.configure(CLIENT);
  for(const scope of ['evil:daily','extapi:extapi:daily','extapi:daily:write','extapi:daily-more','prefixextapi:daily','daily:write','notdaily','personal email','',[],['daily'],['extapi:daily'],{daily:true},'daily '+'x'.repeat(1024)]) {
    h.setHook(url=>url.endsWith('/oauth/token')?response({token_type:'bearer',access_token:'private-access',refresh_token:'private-refresh',expires_in:3600,scope}):undefined);
    assert.deepEqual(await finish(h.api,start(h.api)),{status:'scope'},JSON.stringify(scope));
    assert.equal(h.api.summary().accounts.length,0);
  }
  assert.equal(dataCalls(h).length,0);
});

test('a namespaced grant still needs both daily endpoints to succeed before saving an account',async()=>{
  const h=setup();h.api.configure(CLIENT);
  h.setHook(url=>url.endsWith('/oauth/token')?response({token_type:'bearer',access_token:'private-access',refresh_token:'private-refresh',expires_in:3600,scope:'extapi:daily'}):url.includes('daily_activity')?response({error:'synthetic denied'},403):undefined);
  assert.deepEqual(await finish(h.api,start(h.api)),{status:'failed'});
  assert.equal(h.api.summary().accounts.length,0);assert.equal(h.store.values['oura.dat'].accounts.length,0);
});

test('forbidden access on a daily endpoint cannot falsely finish connection',async()=>{
  const h=setup();h.api.configure(CLIENT);h.setHook(url=>url.includes('daily_activity')?response({error:'private-provider-detail'},403):undefined);
  assert.deepEqual(await finish(h.api,start(h.api)),{status:'failed'});assert.equal(h.api.summary().accounts.length,0);
});

test('missing, yesterday, today and future data remain distinct; provider zero is not absence',async()=>{
  const h=setup();h.setHook(url=>url.includes('daily_readiness')?response({data:[{day:'2026-12-09',score:84},{day:'2026-12-11',score:100},{day:'2026-12-10',score:null}]}):url.includes('daily_activity')?response({data:[{day:'2026-12-09',steps:0}]}):undefined);
  await connected(h);let a=h.api.summary().accounts[0];assert.equal(a.readiness.score,null);assert.equal(a.readiness.day,'2026-12-10');assert.equal(a.readiness.current,true);assert.equal(a.activity.steps,0);assert.equal(a.activity.current,false);assert.equal(a.activity.stale,true);
  h.setHook(url=>url.includes('/usercollection/')?response({data:[]}):undefined);await h.api.refresh(true);a=h.api.summary().accounts[0];assert.equal(a.readiness.day,null);assert.equal(a.activity.day,null);
});

test('timezone rollover updates current/stale without a network call',async()=>{
  const h=setup();await connected(h);h.setTime(Date.parse('2026-12-11T07:59:59Z'));assert.equal(h.api.summary().today,'2026-12-10');
  h.advance(1000);assert.equal(h.api.summary().today,'2026-12-11');assert.equal(h.api.summary().accounts[0].readiness.current,false);assert.equal(h.api.summary().accounts[0].readiness.stale,true);assert.equal(dataCalls(h).length,2);
});

test('15-minute cache, explicit refresh throttle and concurrent calls coalesce',async()=>{
  const h=setup();await connected(h);await h.api.refresh();assert.equal(dataCalls(h).length,2);
  await h.api.refresh(true);assert.equal(dataCalls(h).length,4);await h.api.refresh(true);assert.equal(dataCalls(h).length,4);
  h.advance(60_000);let release;const gate=new Promise(resolve=>release=resolve);let held=false;
  h.setHook(async url=>{if(url.includes('daily_readiness')&&!held){held=true;await gate;}});
  const one=h.api.refresh(true),two=h.api.refresh(true);assert.equal(one,two);release();await one;assert.equal(dataCalls(h).length,6);
  h.advance(899_999);await h.api.refresh();assert.equal(dataCalls(h).length,6);h.advance(1);await h.api.refresh();assert.equal(dataCalls(h).length,8);
});

test('two-account refresh persists each result immediately and publishes one complete batch',async()=>{
  const h=setup();await connected(h);await connected(h,'Sam');h.advance(900_000);
  const before=h.changes();let release,started;
  const gate=new Promise(resolve=>release=resolve),signal=new Promise(resolve=>started=resolve);
  h.setHook(async(url,init)=>{
    if(!url.includes('daily_readiness'))return;
    if(init.headers.Authorization==='Bearer access-2'){started();await gate;return response({data:[{day:'2026-12-10',score:66}]});}
    return response({data:[{day:'2026-12-10',score:88}]});
  });
  const refresh=h.api.refresh();assert.equal(h.api.refresh(true),refresh);await signal;
  assert.equal(h.store.values['oura.dat'].accounts[0].readiness.score,88);
  assert.equal(h.store.values['oura.dat'].accounts[1].readiness.score,0);
  assert.equal(h.changes(),before,'no notification for the intermediate pair');
  release();const result=await refresh;
  assert.deepEqual(result.accounts.map(account=>account.readiness.score),[88,66]);
  assert.equal(h.store.values['oura.dat'].accounts[1].readiness.score,66);
  assert.equal(h.changes(),before+1);
  const requests=h.calls.length;await h.api.refresh();
  assert.equal(h.calls.length,requests);assert.equal(h.changes(),before+1,'cached refresh publishes nothing');
});

test('a mixed successful and failed refresh publishes both final states once',async()=>{
  const h=setup();await connected(h);await connected(h,'Sam');const before=h.changes();
  h.setHook((url,init)=>{
    if(!url.includes('daily_readiness'))return;
    return init.headers.Authorization==='Bearer access-2'?response({},503):response({data:[{day:'2026-12-10',score:88}]});
  });
  const result=await h.api.refresh(true);
  assert.equal(result.accounts[0].readiness.score,88);assert.equal(result.accounts[0].errorCode,null);
  assert.equal(result.accounts[1].readiness.score,0);assert.equal(result.accounts[1].errorCode,'unavailable');
  assert.equal(h.store.values['oura.dat'].accounts[1].errorCode,'unavailable');assert.equal(h.changes(),before+1);
  await h.api.refresh(true);assert.equal(h.changes(),before+1,'manual throttle publishes nothing');
});

test('disconnect still publishes immediately during a batch and never restores the removed account',async()=>{
  const h=setup();const first=await connected(h);await connected(h,'Sam');const before=h.changes();
  let release,started;const gate=new Promise(resolve=>release=resolve),signal=new Promise(resolve=>started=resolve);
  h.setHook(async(url,init)=>{
    if(url.includes('daily_readiness')&&init.headers.Authorization==='Bearer access-2'){
      started();await gate;return response({data:[{day:'2026-12-10',score:66}]});
    }
  });
  const refresh=h.api.refresh(true);await signal;h.api.disconnect(first.accountId);
  assert.equal(h.changes(),before+1);assert.equal(h.api.summary().accounts.length,1);
  release();const result=await refresh;
  assert.equal(h.changes(),before+2);assert.deepEqual(result.accounts.map(account=>account.label),['Sam']);
  assert.equal(result.accounts[0].readiness.score,66);assert.equal(h.store.values['oura.dat'].accounts.length,1);
});

test('close or account removal and reconfiguration suppress obsolete batch notifications',async()=>{
  for(const action of ['close','reconfigure']){
    const h=setup();const first=await connected(h),second=await connected(h,'Sam');const before=h.changes();
    let release,started;const gate=new Promise(resolve=>release=resolve),signal=new Promise(resolve=>started=resolve);
    h.setHook(async(url,init)=>{
      if(url.includes('daily_readiness')&&init.headers.Authorization==='Bearer access-2'){
        started();await gate;return response({data:[{day:'2026-12-10',score:66}]});
      }
    });
    const refresh=h.api.refresh(true);await signal;
    if(action==='close')h.api.close();
    else {h.api.disconnect(first.accountId);h.api.disconnect(second.accountId);h.api.configure({...CLIENT,clientId:'replacement-client'});}
    const expected=before+(action==='close'?0:3);assert.equal(h.changes(),expected);
    release();await refresh;assert.equal(h.changes(),expected,action+' must not publish obsolete results');
    if(action==='reconfigure'){
      assert.deepEqual(h.api.summary().accounts,[]);assert.deepEqual(h.store.values['oura.dat'].accounts,[]);
      assert.equal(h.store.values['oura.dat'].client.clientId,'replacement-client');
    }
  }
});

test('single-use refresh is serialized, marked consumed and persisted before new access is used',async()=>{
  const h=setup();await connected(h);h.advance(3_600_000);
  h.setHook((url,init)=>{
    if(url.endsWith('/oauth/token')){const body=new URLSearchParams(init.body);assert.equal(body.get('grant_type'),'refresh_token');assert.equal(body.get('refresh_token'),'refresh-1');assert.equal(h.store.values['oura.dat'].accounts[0].needsReconnect,true);return response({token_type:'bearer',access_token:'rotated-access',refresh_token:'rotated-refresh',expires_in:3600});}
    if(url.includes('/usercollection/')){assert.equal(init.headers.Authorization,'Bearer rotated-access');assert.equal(h.store.values['oura.dat'].accounts[0].tokens.refreshToken,'rotated-refresh');}
  });
  await Promise.all([h.api.refresh(),h.api.refresh(),h.api.refresh(true)]);assert.equal(tokenCalls(h).length,2);assert.equal(h.api.summary().accounts[0].needsReconnect,false);
});

test('namespaced daily grant on refresh persists rotated tokens and continues daily reads',async()=>{
  const h=setup();await connected(h);h.advance(3_600_000);
  h.setHook((url,init)=>{
    if(url.endsWith('/oauth/token')) {
      assert.equal(new URLSearchParams(init.body).get('grant_type'),'refresh_token');
      assert.equal(h.store.values['oura.dat'].accounts[0].needsReconnect,true);
      return response({token_type:'bearer',access_token:'namespaced-access',refresh_token:'namespaced-refresh',expires_in:3600,scope:'extapi:daily'});
    }
    if(url.includes('/usercollection/')) {
      assert.equal(init.headers.Authorization,'Bearer namespaced-access');
      assert.equal(h.store.values['oura.dat'].accounts[0].tokens.refreshToken,'namespaced-refresh');
    }
  });
  await h.api.refresh();assert.equal(tokenCalls(h).length,2);assert.equal(dataCalls(h).length,4);
  assert.equal(h.api.summary().accounts[0].needsReconnect,false);assert.equal(h.api.summary().accounts[0].errorCode,null);
});

test('401 triggers one refresh and retry, repeated 401 requires reconnect without leaking body',async()=>{
  const h=setup();await connected(h);let failures=0;
  h.setHook(url=>url.includes('daily_readiness')&&failures++===0?response({error:'SECRET body'},401):undefined);
  await h.api.refresh(true);assert.equal(tokenCalls(h).length,2);assert.equal(h.api.summary().accounts[0].needsReconnect,false);
  h.advance(60_000);h.setHook(url=>url.includes('/usercollection/')?response({error:'SECRET body'},401):undefined);await h.api.refresh(true);
  const state=h.api.summary();assert.equal(state.accounts[0].needsReconnect,true);assert.equal(state.accounts[0].errorCode,'reconnect');assert.equal(JSON.stringify(state).includes('SECRET'),false);
});

test('ambiguous refresh failure does not replay single-use token, including after restart',async()=>{
  const h=setup();await connected(h);h.advance(3_600_000);h.setHook(url=>{if(url.endsWith('/oauth/token'))throw new Error('private network detail with refresh-1');});
  await h.api.refresh();assert.equal(h.api.summary().accounts[0].needsReconnect,true);assert.equal(h.api.summary().accounts[0].readiness.score,0);assert.equal(h.api.summary().accounts[0].readiness.stale,true);
  h.advance(3_600_000);await h.api.refresh(true);assert.equal(tokenCalls(h).length,2);
  const restarted=setup({store:h.store});await restarted.api.refresh(true);assert.equal(restarted.calls.length,0);
});

test('disconnect during token refresh cannot resurrect the account or overwrite other state',async()=>{
  const h=setup();const result=await connected(h);h.advance(3_600_000);let release,started;
  const signal=new Promise(resolve=>started=resolve),gate=new Promise(resolve=>release=resolve);
  h.setHook(async url=>{if(url.endsWith('/oauth/token')){started();await gate;return response({token_type:'bearer',access_token:'late-access',refresh_token:'late-refresh',expires_in:3600});}});
  const refresh=h.api.refresh();await signal;h.api.disconnect(result.accountId);release();await refresh;
  assert.deepEqual(h.api.summary().accounts,[]);assert.deepEqual(h.store.values['oura.dat'].accounts,[]);assert.equal(dataCalls(h).length,2);
});

test('reconnect uses same label/id, account limit is two, client replacement requires disconnect',async()=>{
  const h=setup();const first=await connected(h);const reconnect=await finish(h.api,start(h.api,'alex'));assert.equal(reconnect.accountId,first.accountId);assert.equal(h.api.summary().accounts.length,1);
  const second=await finish(h.api,start(h.api,'Sam'));assert.equal(second.status,'connected');assert.throws(()=>start(h.api,'Third'),/two/);
  assert.throws(()=>h.api.configure({...CLIENT,clientId:'another'}),/Disconnect/);h.api.disconnect(first.accountId);h.api.disconnect(second.accountId);h.api.configure({...CLIENT,clientId:'another'});assert.equal(h.api.summary().configured,true);
});

test('pagination is bounded and validates cursors, dates, integers and null without retaining extra health fields',async()=>{
  const h=setup();h.setHook(url=>{
    if(url.includes('daily_readiness'))return response(new URL(url).searchParams.has('next_token')?{data:[{day:'2026-12-10',score:76,contributors:{private:'not needed'}}],next_token:null}:{data:[{day:'2026-12-09',score:78}],next_token:'page-two'});
    if(url.includes('daily_activity'))return response({data:[{day:'2026-12-10',steps:-1},{day:'2026-12-10',steps:'55'},{day:'2026-13-45',steps:10},{day:'2026-12-09',steps:42}]});
  });await connected(h);assert.equal(h.api.summary().accounts[0].readiness.score,76);assert.equal(h.api.summary().accounts[0].activity.steps,42);assert.equal(JSON.stringify(h.store.values).includes('contributors'),false);
  h.setHook(url=>url.includes('/usercollection/')?response({data:[],next_token:'repeat'}):undefined);await h.api.refresh(true);assert.equal(h.api.summary().accounts[0].errorCode,'unavailable');assert.equal(dataCalls(h).length,5);
});

test('oversized or malformed upstream replies become generic failures; close invalidates pending work',async()=>{
  const h=setup();h.api.configure(CLIENT);h.setHook(()=>new Response('x'.repeat(1_048_577),{status:200}));
  assert.deepEqual(await finish(h.api,start(h.api)),{status:'failed'});assert.equal(h.api.summary().accounts.length,0);
  const p=start(h.api);h.api.close();assert.deepEqual(await finish(h.api,p),{status:'invalid'});assert.throws(()=>h.api.refresh(),/closed/);
});

test('persistence failure after rotation prevents old-token replay and does not expose storage exception',async()=>{
  const h=setup();await connected(h);h.advance(3_600_000);
  h.setHook(url=>{if(url.endsWith('/oauth/token')){h.store.fail=true;return response({token_type:'bearer',access_token:'new-access',refresh_token:'new-refresh',expires_in:3600});}});
  await h.api.refresh();const a=h.api.summary().accounts[0];assert.equal(a.needsReconnect,true);assert.equal(a.errorCode,'storage');assert.equal(a.error.includes('private disk'),false);
  assert.equal(h.store.values['oura.dat'].accounts[0].needsReconnect,true);
});

const mainSleep=(overrides={})=>({day:'2026-12-10',type:'long_sleep',bedtime_start:'2026-12-10T00:00:00-08:00',bedtime_end:'2026-12-10T04:00:00-08:00',total_sleep_duration:13_000,sleep_phase_5_min:'2'.repeat(48),...overrides});
function optionalRows(h,{sleep=[],score=[],stress=[]}={}) {
  h.setHook(url=>/\/sleep\?/.test(url)?response({data:sleep}):/\/daily_sleep\?/.test(url)?response({data:score}):/\/daily_stress\?/.test(url)?response({data:stress}):undefined);
}
const stageString=(middle,leading='444',trailing='444')=>leading+'2'.repeat(48-leading.length-trailing.length-middle.length)+middle+trailing;

test('wakeups are contiguous awake runs between sleep; leading latency and final wake are excluded',async()=>{
  const h=setup();optionalRows(h,{sleep:[mainSleep({sleep_phase_5_min:stageString('14444234423'),restless_periods:99,awake_time:9999})]});await connected(h);
  const a=h.api.summary().accounts[0];assert.equal(a.sleep.wakeups,2);assert.equal(a.sleep.epochSeconds,300);assert.equal(a.sleep.current,true);assert.equal(a.sleep.stale,false);assert.equal(a.sleep.totalSleepSeconds,13_000);
  const saved=JSON.stringify(h.store.values['oura.dat']);assert.doesNotMatch(saved,/sleep_phase|restless_periods|awake_time|bedtime_start|bedtime_end/);
});

test('valid uninterrupted stages produce0; absent, all-awake or malformed stages remain null',async()=>{
  for(const phases of [undefined,null,'','4'.repeat(48),'0'.repeat(48),'12?34','12 34','2'.repeat(289)]) {
    const h=setup();optionalRows(h,{sleep:[mainSleep({sleep_phase_5_min:phases})]});await connected(h);
    const s=h.api.summary().accounts[0].sleep;assert.equal(s.wakeups,null,String(phases).slice(0,20));assert.equal(s.epochSeconds,null);assert.equal(s.totalSleepSeconds,13_000);
  }
  const h=setup();optionalRows(h,{sleep:[mainSleep({sleep_phase_5_min:stageString('123')})]});await connected(h);assert.equal(h.api.summary().accounts[0].sleep.wakeups,0);
});

test('app-aligned five-minute stages take priority; regular five-minute stages are the only fallback',async()=>{
  const h=setup();optionalRows(h,{sleep:[mainSleep({app_sleep_phase_5_min:stageString('242'),sleep_phase_5_min:stageString('2424242'),sleep_phase_30_sec:'2424'.repeat(120)})]});await connected(h);
  assert.equal(h.api.summary().accounts[0].sleep.wakeups,1);assert.equal(h.api.summary().accounts[0].sleep.epochSeconds,300);
  optionalRows(h,{sleep:[mainSleep({app_sleep_phase_5_min:'invalid',sleep_phase_5_min:stageString('24242')})]});await h.api.refresh(true);
  assert.equal(h.api.summary().accounts[0].sleep.wakeups,2);assert.equal(h.api.summary().accounts[0].sleep.epochSeconds,300);
  h.advance(60_000);optionalRows(h,{sleep:[mainSleep({app_sleep_phase_5_min:null,sleep_phase_5_min:stageString('242')})]});await h.api.refresh(true);
  assert.equal(h.api.summary().accounts[0].sleep.wakeups,1);
  h.advance(60_000);optionalRows(h,{sleep:[mainSleep({app_sleep_phase_5_min:stageString('222'),sleep_phase_5_min:stageString('242')})]});await h.api.refresh(true);
  assert.equal(h.api.summary().accounts[0].sleep.wakeups,0);
});

test('valid30-second stages are ignored when five-minute stages are absent or invalid, never invented as zero',async()=>{
  const h=setup();optionalRows(h,{sleep:[mainSleep({app_sleep_phase_5_min:null,sleep_phase_5_min:null,sleep_phase_30_sec:'2424'.repeat(120)})]});await connected(h);
  let s=h.api.summary().accounts[0].sleep;assert.equal(s.wakeups,null);assert.equal(s.epochSeconds,null);assert.equal(s.totalSleepSeconds,13_000);
  optionalRows(h,{sleep:[mainSleep({app_sleep_phase_5_min:'invalid',sleep_phase_5_min:'invalid',sleep_phase_30_sec:'2'.repeat(480)})]});await h.api.refresh(true);
  s=h.api.summary().accounts[0].sleep;assert.equal(s.wakeups,null);assert.equal(s.epochSeconds,null);
  for(const call of optionalCalls(h).filter(call=>/\/sleep\?/.test(call.url)))assert.doesNotMatch(new URL(call.url).searchParams.get('fields'),/sleep_phase_30_sec/);
});

test('main sleep uses latest provider day then longest completed long_sleep, excluding naps/rest/deleted/future records',async()=>{
  const h=setup();
  const old=mainSleep({day:'2026-12-09',bedtime_start:'2026-12-08T21:00:00-08:00',bedtime_end:'2026-12-09T07:00:00-08:00',total_sleep_duration:30_000,sleep_phase_5_min:stageString('2424242')});
  const long=mainSleep({bedtime_start:'2026-12-09T22:00:00-08:00',bedtime_end:'2026-12-10T06:00:00-08:00',total_sleep_duration:25_000,sleep_phase_5_min:stageString('24242')});
  const laterShort=mainSleep({bedtime_start:'2026-12-10T07:00:00-08:00',bedtime_end:'2026-12-10T11:00:00-08:00',sleep_phase_5_min:stageString('242')});
  const ignored=['sleep','late_nap','rest','deleted'].map(type=>({...long,type,bedtime_end:'2026-12-10T11:00:00-08:00'}));
  optionalRows(h,{sleep:[old,laterShort,long,...ignored,{...long,bedtime_end:'2026-12-11T06:00:00-08:00'},{...long,day:'2026-12-11'}]});await connected(h);
  const s=h.api.summary().accounts[0].sleep;assert.equal(s.day,'2026-12-10');assert.equal(s.totalSleepSeconds,25_000);assert.equal(s.wakeups,2);
});

test('latest main sleep missing stages cannot silently borrow an older night; duration and score retain their own days',async()=>{
  const h=setup();optionalRows(h,{sleep:[mainSleep({day:'2026-12-09',bedtime_start:'2026-12-09T00:00:00-08:00',bedtime_end:'2026-12-09T04:00:00-08:00'}),mainSleep({sleep_phase_5_min:null})],score:[{day:'2026-12-09',score:83}]});await connected(h);
  const a=h.api.summary().accounts[0];assert.equal(a.sleep.day,'2026-12-10');assert.equal(a.sleep.wakeups,null);assert.equal(a.sleep.totalSleepSeconds,13_000);assert.equal(a.sleep.current,true);assert.equal(a.sleepScore.score,83);assert.equal(a.sleepScore.day,'2026-12-09');assert.equal(a.sleepScore.current,false);assert.equal(a.sleepScore.stale,true);
});

test('sleep and stress requests use bounded recent dates, minimal fields and the existing daily grant',async()=>{
  const h=setup();optionalRows(h,{sleep:[mainSleep()],score:[{day:'2026-12-10',score:0}],stress:[{day:'2026-12-10',stress_high:0,recovery_high:7200,day_summary:'restored',private_field:'discard'}]});await connected(h);
  const a=h.api.summary().accounts[0];assert.equal(a.sleepScore.score,0);assert.equal(a.stress.stressSeconds,0);assert.equal(a.stress.recoverySeconds,7200);assert.equal(a.stress.summary,'restored');assert.equal(a.stress.current,true);
  for(const call of optionalCalls(h)){const url=new URL(call.url);assert.equal(url.searchParams.get('start_date'),'2026-12-03');assert.equal(url.searchParams.get('end_date'),'2026-12-11');assert.ok(url.searchParams.get('fields'));assert.doesNotMatch(url.searchParams.get('fields'),/heart_rate|movement|restless|awake_time/);}
  assert.doesNotMatch(JSON.stringify(h.store.values),/private_field/);
  const before=optionalCalls(h).length;await h.api.refresh();assert.equal(optionalCalls(h).length,before);await h.api.refresh(true);assert.equal(optionalCalls(h).length,before+3);await h.api.refresh(true);assert.equal(optionalCalls(h).length,before+3);
});

test('optional failures do not block account creation or mandatory readings, and retain last good optional metrics as stale',async()=>{
  const h=setup();h.setHook(url=>/\/(sleep|daily_sleep|daily_stress)\?/.test(url)?response({error:'private provider message'},403):undefined);
  assert.equal((await connected(h)).status,'connected');let a=h.api.summary().accounts[0];assert.equal(a.readiness.score,0);assert.equal(a.activity.steps,0);assert.equal(a.needsReconnect,false);assert.equal(a.error,null);assert.equal(a.sleep.wakeups,null);assert.equal(a.sleepScore.score,null);assert.equal(a.stress.stressSeconds,null);assert.ok(a.sleepError&&a.sleepScoreError&&a.stressError);assert.doesNotMatch(JSON.stringify(a),/private provider/);
  optionalRows(h,{sleep:[mainSleep({sleep_phase_5_min:stageString('242')})],score:[{day:'2026-12-10',score:80}],stress:[{day:'2026-12-10',stress_high:1800,recovery_high:3600,day_summary:'normal'}]});await h.api.refresh(true);
  h.advance(60_000);h.setHook(url=>/\/(sleep|daily_sleep|daily_stress)\?/.test(url)?response({},500):undefined);await h.api.refresh(true);a=h.api.summary().accounts[0];
  assert.equal(a.sleep.wakeups,1);assert.equal(a.sleep.stale,true);assert.equal(a.sleepScore.score,80);assert.equal(a.sleepScore.stale,true);assert.equal(a.stress.stressSeconds,1800);assert.equal(a.stress.stale,true);assert.equal(a.readiness.stale,false);assert.equal(a.error,null);assert.equal(a.needsReconnect,false);
  const restarted=setup({store:h.store});assert.deepEqual(restarted.api.summary().accounts[0].sleep,a.sleep);
});

test('optional metrics validate duration bounds, stress units/sum/enum and missing values without inventing zeros',async()=>{
  const h=setup();optionalRows(h,{sleep:[mainSleep({total_sleep_duration:99999})],score:[{day:'2026-12-10',score:null}],stress:[{day:'2026-12-10',stress_high:70000,recovery_high:70000,day_summary:'invented'}]});await connected(h);
  let a=h.api.summary().accounts[0];assert.equal(a.sleep.totalSleepSeconds,null);assert.equal(a.sleepScore.score,null);assert.equal(a.stress.stressSeconds,null);assert.equal(a.stress.recoverySeconds,null);assert.equal(a.stress.summary,null);
  optionalRows(h,{sleep:[mainSleep({total_sleep_duration:0})],score:[{day:'2026-12-10',score:0}],stress:[{day:'2026-12-10',stress_high:null,recovery_high:0,day_summary:'stressful'}]});await h.api.refresh(true);a=h.api.summary().accounts[0];assert.equal(a.sleep.totalSleepSeconds,0);assert.equal(a.sleepScore.score,0);assert.equal(a.stress.stressSeconds,null);assert.equal(a.stress.recoverySeconds,0);assert.equal(a.stress.summary,'stressful');
});

test('optional pagination combines pages, rejects repeated cursors and never stores raw stage arrays',async()=>{
  const h=setup();h.setHook(url=>/\/sleep\?/.test(url)?response(new URL(url).searchParams.has('next_token')?{data:[mainSleep()],next_token:null}:{data:[],next_token:'next'}):undefined);await connected(h);assert.equal(h.api.summary().accounts[0].sleep.wakeups,0);
  h.setHook(url=>/\/sleep\?/.test(url)?response({data:[],next_token:'repeat'}):undefined);await h.api.refresh(true);assert.equal(h.api.summary().accounts[0].sleep.wakeups,0);assert.equal(h.api.summary().accounts[0].sleep.stale,true);assert.ok(h.api.summary().accounts[0].sleepError);
});

test('disconnect while optional requests are in flight cannot restore account or cached sleep data',async()=>{
  const h=setup();const result=await connected(h);let release,started;
  const gate=new Promise(resolve=>release=resolve),signal=new Promise(resolve=>started=resolve);
  h.setHook(async url=>{if(/\/sleep\?/.test(url)){started();await gate;return response({data:[mainSleep()]});}});
  const pending=h.api.refresh(true);await signal;h.api.disconnect(result.accountId);release();await pending;assert.deepEqual(h.api.summary().accounts,[]);assert.deepEqual(h.store.values['oura.dat'].accounts,[]);
});

test('legacy wake-up counts are suppressed before refresh; migration preserves other data and persists through failed reads and restart',async()=>{
  for(const oldEpoch of [30,300]) {
    const h=setup();optionalRows(h,{sleep:[mainSleep()],score:[{day:'2026-12-10',score:81}],stress:[{day:'2026-12-10',stress_high:1200,recovery_high:3600,day_summary:'normal'}]});await connected(h);
    const old=h.store.values['oura.dat'].accounts[0];delete old.sleep.wakeupsPolicy;old.sleep.wakeups=29;old.sleep.epochSeconds=oldEpoch;
    const before=structuredClone(old),previousPublic=h.api.summary().accounts[0];
    const restarted=setup({store:h.store}),initial=restarted.api.summary().accounts[0];
    assert.equal(restarted.calls.length,0);assert.equal(initial.sleep.wakeups,null);assert.equal(initial.sleep.epochSeconds,null);
    assert.equal(initial.sleep.day,previousPublic.sleep.day);assert.equal(initial.sleep.totalSleepSeconds,13_000);
    for(const key of ['readiness','activity','sleepScore','stress','lastSync'])assert.deepEqual(initial[key],previousPublic[key]);
    restarted.setHook(url=>url.includes('/usercollection/')?response({},503):undefined);
    await restarted.api.refresh();assert.equal(restarted.calls.length,1);assert.equal(tokenCalls(restarted).length,0);
    const failed=restarted.api.summary().accounts[0];assert.equal(failed.sleep.wakeups,null);assert.equal(failed.sleep.epochSeconds,null);assert.equal(failed.sleep.totalSleepSeconds,13_000);
    const saved=h.store.values['oura.dat'].accounts[0];assert.equal(saved.sleep.wakeupsPolicy,'graph-5min-v1');assert.equal(saved.lastAttempt,START);
    assert.deepEqual(saved.tokens,before.tokens);assert.equal(saved.sleepLastSync,before.sleepLastSync);assert.deepEqual(saved.readiness,before.readiness);assert.deepEqual(saved.activity,before.activity);assert.deepEqual(saved.sleepScore,before.sleepScore);assert.deepEqual(saved.stress,before.stress);
    assert.doesNotMatch(JSON.stringify(failed),/wakeupsPolicy|graph-5min-v1/);
    const again=setup({store:h.store});assert.equal(again.api.summary().accounts[0].sleep.wakeups,null);await again.api.refresh();assert.equal(again.calls.length,0);
    again.advance(900_000);optionalRows(again,{sleep:[mainSleep({app_sleep_phase_5_min:stageString('24242')})]});await again.api.refresh();
    assert.equal(again.api.summary().accounts[0].sleep.wakeups,2);assert.equal(again.api.summary().accounts[0].sleep.epochSeconds,300);
    const finalRestart=setup({store:h.store});assert.equal(finalRestart.api.summary().accounts[0].sleep.wakeups,2);
  }
});

test('policy migration persists its marker when only the optional sleep read fails',async()=>{
  const h=setup();optionalRows(h,{sleep:[mainSleep()]});await connected(h);
  const old=h.store.values['oura.dat'].accounts[0];old.sleep.wakeupsPolicy='older-policy';old.sleep.wakeups=29;old.sleep.epochSeconds=30;
  const next=setup({store:h.store});next.setHook(url=>/\/sleep\?/.test(url)?response({},500):undefined);await next.api.refresh();
  const a=next.api.summary().accounts[0];assert.equal(a.sleep.wakeups,null);assert.equal(a.sleep.totalSleepSeconds,13_000);assert.ok(a.sleepError);assert.equal(a.error,null);
  assert.equal(h.store.values['oura.dat'].accounts[0].sleep.wakeupsPolicy,'graph-5min-v1');
  const restarted=setup({store:h.store});await restarted.api.refresh();assert.equal(restarted.calls.length,0);assert.equal(restarted.api.summary().accounts[0].sleep.wakeups,null);
});
