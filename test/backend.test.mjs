import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {OAuth2Client} from 'google-auth-library';
import {createMirror} from '../server.mjs';
import {Storage} from '../storage.mjs';
import {midnight,agendaRange,dateInZone,normalizeEvent,mergeEvents,newChore,rollRecurring} from '../lib.mjs';

const client={client_id:'synthetic-client.apps.googleusercontent.com',client_secret:'synthetic-secret',project_id:'synthetic-project'};
class MemoryStore {
  constructor(seed={}){this.values=structuredClone(seed);}
  read(name,fallback){return structuredClone(this.values[name]??fallback);}
  write(name,value){this.values[name]=structuredClone(value);}
}
async function setup(seed={}) {
  const store=new MemoryStore(seed),app=await createMirror({port:0,store});
  const stateResponse=await fetch(app.origin+'/api/state');
  const cookie=stateResponse.headers.get('set-cookie').split(';')[0],state=await stateResponse.json();
  const request=(url,options={})=>fetch(app.origin+url,{redirect:'manual',...options,headers:{Cookie:cookie,...options.headers}});
  const post=(url,body,extra={})=>request(url,{method:'POST',headers:{Origin:app.origin,'Content-Type':'application/json','X-CSRF-Token':state.csrfToken,...extra},body:JSON.stringify(body)});
  return {...app,store,cookie,state,request,post};
}
function rawRequest(origin,host) {
  return new Promise((resolve,reject)=>{const r=http.get(origin+'/api/state',{headers:{Host:host}},response=>{response.resume();response.on('end',()=>resolve(response.statusCode));});r.on('error',reject);});
}

test('loopback API keeps credentials private and rejects unrelated origins, hosts, and CSRF',async()=>{
  const app=await setup({'google.dat':{client,accounts:[{id:'fake',email:'fake@example.test',tokens:{access_token:'ACCESS-SHOULD-NOT-LEAK',refresh_token:'REFRESH-SHOULD-NOT-LEAK'},calendars:[]}]}});
  try {
    const serialized=JSON.stringify(app.state);
    assert.equal(app.state.setup.configured,true);
    assert.doesNotMatch(serialized,/SHOULD-NOT-LEAK|synthetic-secret|client_secret/);
    assert.equal((await fetch(app.origin+'/api/agenda')).status,401);
    assert.equal((await app.request('/api/state',{headers:{Origin:'https://unrelated.example'}})).status,403);
    assert.equal((await app.request('/api/state',{headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);
    assert.equal(await rawRequest(app.origin,'attacker.example'),403);
    assert.equal((await app.post('/api/chores',{action:'add',title:'Blocked'},{'X-CSRF-Token':'wrong'})).status,403);
    assert.equal((await app.post('/api/chores',{action:'add',title:'Blocked'},{Origin:'https://unrelated.example'})).status,403);
    assert.equal((await app.request('/api/state')).headers.get('access-control-allow-origin'),null);
    assert.equal((await app.request('/storage.mjs')).status,404);
  } finally {await app.close();}
});

test('chores persist on the server, complete, and delete',async()=>{
  const app=await setup();
  try {
    const added=await (await app.post('/api/chores',{action:'add',title:'Take out recycling',assignee:'Person A',due:'2026-12-05',repeat:'weekly'})).json();
    assert.equal(added.chores.length,1);
    const id=added.chores[0].id;
    assert.equal((await app.post('/api/chores',{action:'update',id,done:true})).status,200);
    assert.equal(app.store.values['settings.json'].chores[0].done,true);
    assert.equal(app.store.values['settings.json'].chores[0].assignee,'Person A');
    assert.equal((await app.post('/api/chores',{action:'delete',id})).status,200);
    assert.deepEqual(app.store.values['settings.json'].chores,[]);
  } finally {await app.close();}
});

test('invalid chore updates do not partially mutate state',async()=>{
  const app=await setup();
  try {
    const {chores}=await (await app.post('/api/chores',{action:'add',title:'Original chore'})).json();
    const response=await app.post('/api/chores',{action:'update',id:chores[0].id,title:'Should never be saved',done:'not-a-boolean'});
    assert.equal(response.status,400);
    const state=await (await app.request('/api/state')).json();
    assert.equal(state.chores[0].title,'Original chore');
    assert.equal(app.store.values['settings.json'].chores[0].title,'Original chore');
  } finally {await app.close();}
});

test('Google authorization uses PKCE and read-only scopes, bound single-use state',async()=>{
  const app=await setup({'google.dat':{client,accounts:[]}});
  try {
    const {url}=await (await app.post('/api/google/connect',{})).json(),auth=new URL(url);
    assert.equal(auth.origin,'https://accounts.google.com');
    assert.equal(auth.searchParams.get('code_challenge_method'),'S256');
    assert.match(auth.searchParams.get('code_challenge'),/^[A-Za-z0-9_-]{43}$/);
    assert.equal(auth.searchParams.get('redirect_uri'),app.origin+'/oauth/callback');
    const scopes=auth.searchParams.get('scope').split(' ');
    assert.deepEqual(scopes.sort(),['openid','email','https://www.googleapis.com/auth/calendar.calendarlist.readonly','https://www.googleapis.com/auth/calendar.events.readonly'].sort());
    const state=auth.searchParams.get('state');
    const noCookie=await fetch(app.origin+'/oauth/callback?state='+state+'&error=access_denied',{redirect:'manual'});
    assert.equal(noCookie.headers.get('location'),'/?oauth=invalid');
    const denied=await app.request('/oauth/callback?state='+state+'&error=access_denied');
    assert.equal(denied.headers.get('location'),'/?oauth=denied');
    const replay=await app.request('/oauth/callback?state='+state+'&error=access_denied');
    assert.equal(replay.headers.get('location'),'/?oauth=invalid');
  } finally {await app.close();}
});

test('Google client import rejects service-account and web credentials',async()=>{
  const app=await setup();
  try {
    assert.equal((await app.post('/api/google/client',{credential:{type:'service_account',private_key:'SYNTHETIC'}})).status,400);
    assert.equal((await app.post('/api/google/client',{credential:{web:client}})).status,400);
    assert.equal((await app.post('/api/google/client',{credential:{installed:{...client,client_id:'https://unrelated.example'}}})).status,400);
    assert.equal((await app.post('/api/google/client',{credential:{installed:client}})).status,200);
    const state=await (await app.request('/api/state')).json();
    assert.equal(state.setup.projectId,'synthetic-project');
    assert.doesNotMatch(JSON.stringify(state),/synthetic-secret|client_secret/);
    assert.equal(app.store.values['google.dat'].client.client_secret,'synthetic-secret');
  } finally {await app.close();}
});

test('Google callback verifies nonce, consumes authorization code once, and preserves refresh token on reconnect',async()=>{
  const original={getToken:OAuth2Client.prototype.getToken,verifyIdToken:OAuth2Client.prototype.verifyIdToken,request:OAuth2Client.prototype.request};
  let nonce='',challenge='',wrongNonce=true,withRefresh=true,exchanges=0;
  OAuth2Client.prototype.getToken=async function(args) {
    exchanges++;
    assert.equal(createHash('sha256').update(args.codeVerifier).digest('base64url'),challenge);
    return {tokens:{id_token:'synthetic-id',access_token:'synthetic-access',...(withRefresh?{refresh_token:'synthetic-refresh'}:{}),scope:'openid email https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events.readonly'}};
  };
  OAuth2Client.prototype.verifyIdToken=async function() {return {getPayload:()=>({sub:'synthetic-user',email:'synthetic@example.test',email_verified:true,nonce:wrongNonce?'wrong-nonce':nonce})};};
  OAuth2Client.prototype.request=async()=>({data:{items:[]}});
  const app=await setup({'google.dat':{client,accounts:[]}});
  async function begin() {
    const auth=new URL((await (await app.post('/api/google/connect',{})).json()).url);
    nonce=auth.searchParams.get('nonce');challenge=auth.searchParams.get('code_challenge');
    return '/oauth/callback?state='+auth.searchParams.get('state')+'&code=synthetic-code';
  }
  try {
    const rejected=await begin();
    assert.equal((await app.request(rejected)).headers.get('location'),'/?oauth=failed');
    assert.equal((await (await app.request('/api/state')).json()).accounts.length,0);
    wrongNonce=false;
    const accepted=await begin();
    assert.equal((await app.request(accepted)).headers.get('location'),'/?oauth=connected');
    assert.equal((await app.request(accepted)).headers.get('location'),'/?oauth=invalid');
    assert.equal(exchanges,2);
    assert.equal(app.store.values['google.dat'].accounts[0].tokens.refresh_token,'synthetic-refresh');
    withRefresh=false;
    assert.equal((await app.request(await begin())).headers.get('location'),'/?oauth=connected');
    assert.equal(app.store.values['google.dat'].accounts.length,1);
    assert.equal(app.store.values['google.dat'].accounts[0].tokens.refresh_token,'synthetic-refresh');
    assert.doesNotMatch(JSON.stringify(await (await app.request('/api/state')).json()),/synthetic-(access|refresh)|id_token/);
  }finally {
    Object.assign(OAuth2Client.prototype,original);await app.close();
  }
});

test('multi-account calendar reads merge shared events and retain stale data after a failed refresh',async()=>{
  const old=OAuth2Client.prototype.request;
  let fail=false;
  const now=new Date();now.setUTCHours(now.getUTCHours()+1);
  const start=now.toISOString(),end=new Date(now.getTime()+3600000).toISOString();
  OAuth2Client.prototype.request=async function(options) {
    if(fail)throw {response:{status:503,data:{error:'unavailable'}}};
    if(options.url.endsWith('/calendarList'))return {data:{items:[{id:'shared@example.test',summary:'Family',primary:true,accessRole:'reader',backgroundColor:'#aabbcc'}]}};
    return {data:{items:[{id:'provider-event',iCalUID:'shared-event',summary:'Shared appointment',start:{dateTime:start},end:{dateTime:end}}]}};
  };
  const account=id=>({id,email:`${id}@example.test`,tokens:{access_token:'synthetic',expiry_date:Date.now()+3600000},calendars:[]});
  const app=await setup({'google.dat':{client,accounts:[account('a'),account('b')]}});
  try {
    const first=await (await app.request('/api/agenda')).json();
    assert.equal(first.events.length,1);
    assert.equal(first.events[0].title,'Shared appointment');
    assert.equal(first.stale,false);
    assert.ok(first.lastSuccess);
    const accounts=(await (await app.request('/api/state')).json()).accounts;
    assert.equal(accounts.length,2);
    assert.equal(accounts[0].calendars[0].selected,true);
    fail=true;
    await app.post('/api/calendars',{selections:[]}); // User refresh path clears the retry throttle.
    const stale=await (await app.request('/api/agenda')).json();
    assert.equal(stale.events.length,1);
    assert.equal(stale.stale,true);
    assert.ok(stale.errors.length);
    assert.equal(stale.lastSuccess,first.lastSuccess);
    await app.post('/api/calendars',{selections:accounts.map(a=>({accountId:a.id,calendarId:'shared@example.test',selected:false}))});
    assert.equal((await (await app.request('/api/agenda')).json()).events.length,0);
  } finally {OAuth2Client.prototype.request=old;await app.close();}
});

test('calendar dates account for daylight savings and exclusive all-day end',()=>{
  assert.equal(midnight('2026-03-08','America/Los_Angeles'),'2026-03-08T08:00:00.000Z');
  assert.equal(midnight('2026-03-09','America/Los_Angeles'),'2026-03-09T07:00:00.000Z');
  assert.equal(midnight('2026-11-01','America/Los_Angeles'),'2026-11-01T07:00:00.000Z');
  assert.equal(midnight('2026-11-02','America/Los_Angeles'),'2026-11-02T08:00:00.000Z');
  assert.equal(dateInZone('2026-12-05T02:00:00Z','America/Los_Angeles'),'2026-12-04');
  const range=agendaRange('2026-03-07T20:00:00Z','America/Los_Angeles');
  assert.equal(range.from,'2026-03-07');assert.equal(range.to,'2026-03-14');
  assert.equal(Date.parse(range.timeMax)-Date.parse(range.timeMin),167*3600000);
  const c={id:'c',summary:'Family',color:'#abcdef'};
  const event=normalizeEvent({id:'a',summary:'Trip',start:{date:'2026-12-04'},end:{date:'2026-12-07'}},c);
  assert.equal(event.allDay,true);assert.equal(event.end,'2026-12-07');
  assert.equal(normalizeEvent({status:'cancelled'},c),null);
  assert.equal(normalizeEvent({attendees:[{self:true,responseStatus:'declined'}]},c),null);
  assert.equal(mergeEvents([[event],[{...event,calendarName:'Other account'}]]).length,1);
});

test('recurring chores return when due, without duplicating or prematurely reopening',()=>{
  const daily={...newChore({title:'Dishes',due:'2026-12-04',repeat:'daily'}),done:true,completedDay:'2026-12-04'};
  assert.equal(rollRecurring([daily],'2026-12-04'),true); // Legacy completion is upgraded to an exact deadline.
  assert.equal(daily.done,true);
  assert.equal(rollRecurring([daily],'2026-12-04'),false);
  assert.equal(rollRecurring([daily],'2026-12-05'),true);
  assert.equal(daily.done,false);assert.equal(daily.due,'2026-12-05');
  const weekly={...newChore({title:'Bins',due:'2026-12-04',repeat:'weekly'}),done:true,completedDay:'2026-12-04'};
  assert.equal(rollRecurring([weekly],'2026-12-10'),true);
  assert.equal(weekly.done,true);
  assert.equal(rollRecurring([weekly],'2026-12-10'),false);
  assert.equal(rollRecurring([weekly],'2026-12-11'),true);
  assert.equal(weekly.due,'2026-12-11');
  assert.throws(()=>newChore({title:'Invalid',due:'2026-02-30'}));
});

test('private storage round trips without plaintext Windows credentials',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mirror-synthetic-storage-'));
  try {
    const store=new Storage(dir),value={token:'SYNTHETIC-SECRET-ONLY',label:'Reykjavík 日本語'};
    store.write('synthetic.dat',value,true);
    assert.deepEqual(store.read('synthetic.dat',null,true),value);
    if(process.platform==='win32')assert.doesNotMatch(fs.readFileSync(path.join(dir,'synthetic.dat'),'utf8'),/SYNTHETIC-SECRET-ONLY/);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
