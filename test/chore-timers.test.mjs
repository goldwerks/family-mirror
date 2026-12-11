import test from 'node:test';
import assert from 'node:assert/strict';
import {createMirror} from '../server.mjs';
import {newChore,updateChore,rollRecurring,choreIntervalDays,dateInZone} from '../lib.mjs';

const zone='America/Los_Angeles',day=86400000;
const create=(extra={})=>newChore({title:'Clean filters',repeat:'interval',intervalDays:7,...extra});

test('one-off and configurable repeating chores validate intervals without requiring a first due date',()=>{
  assert.equal(newChore({title:'One time'}).repeat,'none');
  assert.equal(create().due,'');
  assert.equal(create().nextDueAt,undefined);
  for(const intervalDays of [1,2,3,4,7,14,365])assert.equal(choreIntervalDays(create({intervalDays})),intervalDays);
  for(const intervalDays of [undefined,null,0,-1,366,1.5,'7',true,NaN])assert.throws(()=>create({intervalDays}),/interval/);
  assert.equal(choreIntervalDays(newChore({title:'Legacy daily',repeat:'daily'})),1);
  assert.equal(choreIntervalDays(newChore({title:'Legacy weekly',repeat:'weekly'})),7);
  const clean=create({nextDueAt:'2099-01-01T00:00:00Z',completedAt:'2098-01-01T00:00:00Z',done:true});
  assert.equal(clean.done,false);assert.equal(clean.nextDueAt,undefined);assert.equal(clean.completedAt,undefined);
});

test('completion starts exact intervals from now regardless of original due date and DST',()=>{
  const completed='2026-03-07T20:30:00.000Z';
  for(const due of ['', '2026-03-01','2026-03-20']) {
    for(const intervalDays of [1,2,3,4,7,14]) {
      const next=updateChore(create({due,intervalDays}),{done:true},completed,zone);
      assert.equal(next.done,true);
      assert.equal(next.completedAt,completed);
      assert.equal(Date.parse(next.nextDueAt)-Date.parse(completed),intervalDays*day);
      assert.equal(next.due,dateInZone(next.nextDueAt,zone));
      assert.equal(next.previousDue,due);
    }
  }
  const daily=updateChore(create({intervalDays:1}),{done:true},completed,zone);
  assert.equal(daily.nextDueAt,'2026-03-08T20:30:00.000Z'); // DST changes wall-clock hour, not timer duration.
  const oneOff=updateChore(newChore({title:'Buy paint',due:'2026-03-20'}),{done:true},completed,zone);
  assert.equal(oneOff.done,true);assert.equal(oneOff.nextDueAt,undefined);assert.equal(oneOff.due,'2026-03-20');
});

test('waiting timer completion is idempotent; undo restores first due and a later completion starts fresh',()=>{
  const first='2026-12-04T18:00:00.000Z',later='2026-12-05T21:15:00.000Z';
  const original=create({due:'2026-12-02',intervalDays:2});
  const done=updateChore(original,{done:true},first,zone);
  assert.deepEqual(updateChore(done,{done:true},later,zone),done);
  const undone=updateChore(done,{done:false},later,zone);
  assert.equal(undone.done,false);assert.equal(undone.due,original.due);
  assert.equal(undone.nextDueAt,undefined);assert.equal(undone.completedAt,undefined);assert.equal(undone.previousDue,undefined);
  const completedAgain=updateChore(undone,{done:true},later,zone);
  assert.equal(completedAgain.nextDueAt,'2026-12-07T21:15:00.000Z');
});

test('timer expiration after downtime keeps the original overdue deadline and timezone changes only its display date',()=>{
  const chore=updateChore(create({intervalDays:1}),{done:true},'2026-12-04T02:30:00.000Z',zone);
  const deadline=chore.nextDueAt;
  assert.equal(rollRecurring([chore],Date.parse(deadline)-1,zone),false);
  assert.equal(rollRecurring([chore],Date.parse(deadline),zone),true);
  assert.equal(chore.done,false);assert.equal(chore.nextDueAt,deadline);assert.equal(chore.due,'2026-12-04');
  assert.equal(rollRecurring([chore],'2027-01-12T18:00:00Z',zone),false);
  assert.equal(chore.nextDueAt,deadline);
  assert.equal(rollRecurring([chore],'2027-01-12T18:00:00Z','Asia/Tokyo'),true);
  assert.equal(chore.due,'2026-12-05');assert.equal(chore.nextDueAt,deadline);
});

test('editing a timer anchors its interval to original completion and can reopen an overdue chore',()=>{
  const completed='2026-12-04T18:00:00.000Z',edit='2026-12-07T18:00:00.000Z';
  const original=updateChore(create(),{done:true},completed,zone);
  const longer=updateChore(original,{title:'New title',intervalDays:14},edit,zone);
  assert.equal(longer.completedAt,completed);assert.equal(longer.nextDueAt,'2026-12-18T18:00:00.000Z');
  assert.equal(longer.done,true);
  const shorter=updateChore(original,{intervalDays:2},edit,zone);
  assert.equal(shorter.done,false);assert.equal(shorter.nextDueAt,'2026-12-06T18:00:00.000Z');
  const oneOff=updateChore(original,{repeat:'none'},edit,zone);
  assert.equal(oneOff.done,true);assert.equal(oneOff.nextDueAt,undefined);assert.equal(oneOff.intervalDays,undefined);
  assert.equal(oneOff.completedAt,undefined);assert.equal(oneOff.previousDue,undefined);
  const rescheduledOneOff=updateChore(original,{repeat:'none',due:'2026-12-25'},edit,zone);
  assert.equal(rescheduledOneOff.repeat,'none');assert.equal(rescheduledOneOff.due,'2026-12-25');
  assert.equal(rescheduledOneOff.done,true);assert.equal(rescheduledOneOff.nextDueAt,undefined);
  assert.equal(rescheduledOneOff.completedAt,undefined);assert.equal(rescheduledOneOff.intervalDays,undefined);
  assert.equal(rescheduledOneOff.previousDue,undefined);
  assert.throws(()=>updateChore(original,{due:'2026-12-25'},edit,zone),/unfinished/);
  const snapshot=structuredClone(original);
  assert.throws(()=>updateChore(original,{title:'Do not save',intervalDays:0,done:false},edit,zone),/interval/);
  assert.deepEqual(original,snapshot);
});

test('legacy completed-day chores upgrade from local midnight and malformed dates recover safely',()=>{
  const legacy={...newChore({title:'Legacy',repeat:'weekly',due:'2026-12-20'}),done:true,completedDay:'2026-12-04'};
  assert.equal(rollRecurring([legacy],'2026-12-05T18:00:00Z',zone),true);
  assert.equal(legacy.completedAt,'2026-12-04T08:00:00.000Z');
  assert.equal(legacy.nextDueAt,'2026-12-11T08:00:00.000Z'); // Original future due never postpones the completed-based timer.
  assert.equal(legacy.previousDue,'2026-12-20');
  const malformed={...create(),done:true,completedDay:'not-a-date',nextDueAt:'bad'};
  assert.equal(rollRecurring([malformed],'2026-12-05T18:00:00Z',zone),true);
  assert.equal(malformed.done,false);assert.equal(malformed.nextDueAt,undefined);
});

class MemoryStore {
  values={};
  read(name,fallback){return structuredClone(this.values[name]??fallback);}
  write(name,value){this.values[name]=structuredClone(value);}
}
async function api(store,choreClock) {
  const app=await createMirror({port:0,store,choreClock});
  const response=await fetch(app.origin+'/api/state'),cookie=response.headers.get('set-cookie').split(';')[0],state=await response.json();
  return {...app,state,read:async()=>{const response=await fetch(app.origin+'/api/state',{headers:{Cookie:cookie}});return response.json();},post:body=>fetch(app.origin+'/api/chores',{method:'POST',headers:{Cookie:cookie,Origin:app.origin,'Content-Type':'application/json','X-CSRF-Token':state.csrfToken},body:JSON.stringify(body)})};
}
test('timer API validates atomically, ignores internal fields, and persists across server restart',async()=>{
  const store=new MemoryStore();let now=Date.parse('2026-12-04T18:00:00.000Z');
  let app=await api(store,()=>now);
  try {
    const added=await (await app.post({action:'add',title:'Water plants',repeat:'interval',intervalDays:3})).json();
    const id=added.chores[0].id;
    assert.equal((await app.post({action:'update',id,done:true,nextDueAt:'2099-01-01T00:00:00Z',completedAt:'2098-01-01T00:00:00Z'})).status,200);
    const completed=(await app.read()).chores[0];
    assert.equal(completed.nextDueAt,'2026-12-07T18:00:00.000Z');
    assert.equal(completed.completedAt,'2026-12-04T18:00:00.000Z');
    for(const intervalDays of [0,366,2.5,'3']) {
      assert.equal((await app.post({action:'update',id,title:'Must not save',done:false,intervalDays})).status,400);
      assert.deepEqual((await app.read()).chores[0],completed);
    }
    now+=day;
    assert.equal((await app.post({action:'update',id,done:true})).status,200);
    assert.deepEqual((await app.read()).chores[0],completed);
    await app.close();app=null;
    now=Date.parse('2026-12-20T18:00:00.000Z');
    app=await api(store,()=>now);
    const restored=app.state.chores[0];
    assert.equal(restored.id,id);assert.equal(restored.done,false);
    assert.equal(restored.nextDueAt,completed.nextDueAt);assert.equal(restored.due,'2026-12-07');
    assert.equal((await app.post({action:'update',id,done:true})).status,200);
    assert.equal((await app.read()).chores[0].nextDueAt,'2026-12-23T18:00:00.000Z');
  }finally{if(app)await app.close();}
});

test('completed weekly chores remain stored and available to management throughout the hidden days and reveal window',async()=>{
  const store=new MemoryStore();let now=Date.parse('2026-03-01T20:30:00Z');
  const app=await api(store,()=>now);
  try {
    const added=await (await app.post({action:'add',title:'Weekly maintenance',repeat:'weekly'})).json(),id=added.chores[0].id;
    await app.post({action:'update',id,done:true});
    const completed=(await app.read()).chores[0];
    for(const offset of [day,6*day-1,6*day,7*day-1]){
      now=Date.parse(completed.completedAt)+offset;
      const state=await app.read();assert.equal(state.chores.length,1);assert.deepEqual(state.chores[0],completed);assert.deepEqual(store.values['settings.json'].chores[0],completed);
    }
    now=Date.parse(completed.nextDueAt);const due=(await app.read()).chores[0];
    assert.equal(due.id,id);assert.equal(due.done,false);assert.equal(due.nextDueAt,completed.nextDueAt);assert.equal(store.values['settings.json'].chores.length,1);
  }finally{await app.close();}
});
