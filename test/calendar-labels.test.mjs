import test from 'node:test';
import assert from 'node:assert/strict';
import {OAuth2Client} from 'google-auth-library';
import {createMirror} from '../server.mjs';
import {updateCalendarLabels,mergeEvents,dateInZone,addDays} from '../lib.mjs';

const client={client_id:'synthetic-client.apps.googleusercontent.com',client_secret:'synthetic-secret'};
const accounts=['work','home','family'].map((id,index)=>({id:'synthetic-'+id,email:id+'@example.test',tokens:{access_token:id,expiry_date:Date.now()+3600000},calendars:[{id:id+'@example.test',summary:id+'@example.test',selected:true,color:['#123456','#abcdef','#fedcba'][index]}]}));
const labels=accounts.map((account,index)=>({accountId:account.id,calendarId:account.calendars[0].id,label:index<2?'Alex':'Sam'}));

test('calendar label patches validate atomically, clear exact identities and preserve unrelated labels',()=>{
  const current=structuredClone(labels),original=structuredClone(current);
  const changed=updateCalendarLabels(current,[{...labels[0],label:'  Alex Work  '}],accounts);
  assert.equal(changed[0].label,'Alex Work');assert.deepEqual(changed.slice(1),labels.slice(1));
  const cleared=updateCalendarLabels(current,[{...labels[0],label:'   '}],accounts);
  assert.deepEqual(cleared,labels.slice(1));assert.deepEqual(current,original);
  for(const invalid of [null,{},[{...labels[0],label:12}],[{...labels[0],label:'x'.repeat(61)}],[{...labels[0],label:'bad\nlabel'}],[{...labels[0],calendarId:'unknown'}],[{...labels[0],accountId:accounts[1].id}],[{...labels[0],selected:false}],[labels[0],labels[0]]]){
    assert.throws(()=>updateCalendarLabels(current,invalid,accounts));assert.deepEqual(current,original);
  }
  assert.throws(()=>updateCalendarLabels(current,[{...labels[0],label:'Should not persist'},{...labels[1],calendarId:'unknown'}],accounts));
  assert.deepEqual(current,original);
});

test('shared events deduplicate friendly labels while retaining original names, identity and color',()=>{
  const sources=accounts.map((account,index)=>({key:'same-event|same-start',title:'Shared event',start:'2026-12-12T18:00:00Z',end:'2026-12-12T19:00:00Z',allDay:false,calendarId:account.calendars[0].id,calendarName:account.calendars[0].summary,color:account.calendars[0].color,calendarLabel:labels[index].label}));
  const before=structuredClone(sources),[merged]=mergeEvents(sources.map(source=>[source]));
  assert.equal(merged.calendarLabel,'Alex · Sam');
  assert.equal(merged.calendarName,sources.map(source=>source.calendarName).join(' · '));
  assert.equal(merged.calendarId,sources[0].calendarId);assert.equal(merged.color,sources[0].color);
  assert.deepEqual(sources,before);
  const [punctuation]=mergeEvents([[{...sources[0],calendarLabel:'Alex · Work'}],[{...sources[1],calendarLabel:'Alex · Work'}]]);
  assert.equal(punctuation.calendarLabel,'Alex · Work','whole labels must deduplicate without splitting their text');
});

class MemoryStore {
  constructor(){this.values={'google.dat':{client,accounts:structuredClone(accounts)}};this.writes=[];}
  read(name,fallback){const value=structuredClone(this.values[name]??fallback);if(name==='settings.json')value.config.timezone='UTC';return value;}
  write(name,value){this.values[name]=structuredClone(value);this.writes.push(name);}
}
async function connect(store){
  const app=await createMirror({port:0,store,phone:{host:'127.0.0.1',port:0}});
  const response=await fetch(app.origin+'/api/state'),state=await response.json(),cookie=response.headers.get('set-cookie').split(';')[0];
  const get=path=>fetch(app.origin+path,{headers:{Cookie:cookie}});
  const post=(path,body,csrf=state.csrfToken)=>fetch(app.origin+path,{method:'POST',headers:{Cookie:cookie,Origin:app.origin,'X-CSRF-Token':csrf,'Content-Type':'application/json'},body:JSON.stringify(body)});
  return {...app,get,post};
}

test('aliases update cached timed/all-day events without Google calls and survive refresh/restart, while phone state stays private',async()=>{
  const request=OAuth2Client.prototype.request;let requests=0,app;
  const now=Date.now(),today=dateInZone(now,'UTC'),start=new Date(now+3600000).toISOString(),end=new Date(now+7200000).toISOString();
  OAuth2Client.prototype.request=async function(options){
    requests++;assert.equal(options.method,'GET');
    if(options.url.endsWith('/calendarList')){
      const account=accounts.find(value=>value.tokens.access_token===this.credentials.access_token);
      const calendar=account.calendars[0];
      return {data:{items:[{id:calendar.id,summary:calendar.summary,primary:true,accessRole:'reader',backgroundColor:calendar.color}]}};
    }
    return {data:{items:[{id:'shared-timed',iCalUID:'shared-timed',summary:'Shared meeting',start:{dateTime:start},end:{dateTime:end}},{id:'shared-day',iCalUID:'shared-day',summary:'Shared day',start:{date:today},end:{date:addDays(today,1)}}]}};
  };
  const store=new MemoryStore();
  try {
    app=await connect(store);
    const first=await (await app.get('/api/agenda')).json();assert.equal(first.events.length,2);
    const beforeState=await (await app.get('/api/state')).json(),beforeRequests=requests;
    assert.equal((await app.post('/api/calendar-labels',{labels},'invalid')).status,403);
    const saved=await app.post('/api/calendar-labels',{labels});assert.equal(saved.status,200);
    assert.equal(requests,beforeRequests,'writing presentation aliases must not contact Google');
    const after=await (await app.get('/api/agenda')).json();assert.equal(requests,beforeRequests,'warm cached agenda must not refresh for an alias');
    for(const event of after.events){assert.equal(event.calendarLabel,'Alex · Sam');const original=first.events.find(value=>value.key===event.key);assert.equal(event.calendarName,original.calendarName);assert.equal(event.calendarId,original.calendarId);assert.equal(event.color,original.color);}
    const state=await (await app.get('/api/state')).json();assert.deepEqual(state.accounts,beforeState.accounts);assert.deepEqual(state.config.calendarLabels,labels);assert.equal(state.config.display.calendarLabels,undefined);
    const settings=structuredClone(store.values['settings.json']);
    assert.equal((await app.post('/api/calendar-labels',{labels:[{...labels[0],label:'Wrong replacement'},{...labels[1],calendarId:'unknown'}]})).status,400);
    assert.deepEqual(store.values['settings.json'],settings);
    const writeCount=store.writes.length;await app.post('/api/calendar-labels',{labels});assert.equal(store.writes.length,writeCount,'unchanged aliases do not write storage');
    // Existing explicit-refresh path reconstructs Google calendar records.
    await app.post('/api/calendars',{selections:[]});assert.ok(requests>beforeRequests);
    assert.ok((await (await app.get('/api/agenda')).json()).events.every(event=>event.calendarLabel==='Alex · Sam'));
    const {code}=await (await app.post('/api/phone/code',{})).json();
    const phone=await fetch(app.phoneOrigin+'/api/pair',{method:'POST',headers:{Origin:app.phoneOrigin,'Content-Type':'application/json'},body:JSON.stringify({code})});
    const phoneState=await phone.json();assert.equal(phoneState.paired,true);assert.equal(phoneState.config,undefined);assert.equal(phoneState.accounts,undefined);assert.equal(phoneState.display.calendarLabels,undefined);assert.doesNotMatch(JSON.stringify(phoneState),/work@example\.test|home@example\.test|family@example\.test|synthetic-work|synthetic-home|synthetic-family/);
    await app.close();app=await connect(store);
    assert.deepEqual((await (await app.get('/api/state')).json()).config.calendarLabels,labels);
    assert.ok((await (await app.get('/api/agenda')).json()).events.every(event=>event.calendarLabel==='Alex · Sam'));
    const warm=requests;await app.post('/api/calendar-labels',{labels:labels.map(value=>({...value,label:''}))});
    const reset=await (await app.get('/api/agenda')).json();assert.equal(requests,warm);assert.ok(reset.events.every(event=>event.calendarLabel===event.calendarName));assert.deepEqual(store.values['settings.json'].config.calendarLabels,[]);
  } finally {OAuth2Client.prototype.request=request;if(app)await app.close();}
});
