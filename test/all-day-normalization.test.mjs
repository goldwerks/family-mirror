import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeEvent,mergeEvents} from '../lib.mjs';
const calendar={id:'synthetic',summary:'Synthetic calendar',timeZone:'America/Los_Angeles'};
const event=(start,end,extra={})=>({id:'synthetic',summary:'Absence',eventType:'outOfOffice',start:{dateTime:start},end:{dateTime:end},...extra});
test('date-only and timestamp full-day events share exclusive calendar-date semantics',()=>{
  const typed=normalizeEvent({id:'date',start:{date:'2026-12-04'},end:{date:'2026-12-06'}},calendar);
  const timed=normalizeEvent(event('2026-12-04T00:00:00-08:00','2026-12-06T00:00:00-08:00'),calendar);
  for(const e of [typed,timed]){assert.equal(e.allDay,true);assert.equal(e.start,'2026-12-04');assert.equal(e.end,'2026-12-06');}
  assert.equal(timed.eventType,'outOfOffice');
  assert.equal(mergeEvents([[timed],[{...timed,calendarName:'Other copy'}]]).length,1);
});
test('full local DST days remain all-day at 23 or 25 hours',()=>{
  for(const [start,end,hours] of [['2026-03-08T00:00:00-08:00','2026-03-09T00:00:00-07:00',23],['2026-11-01T00:00:00-07:00','2026-11-02T00:00:00-08:00',25]]){
    assert.equal((Date.parse(end)-Date.parse(start))/3600000,hours);
    const result=normalizeEvent(event(start,end),calendar);assert.equal(result.allDay,true);assert.equal(result.start,start.slice(0,10));assert.equal(result.end,end.slice(0,10));
  }
});
test('the observed midnight-to-midnight multiweek span is all-day without relying on title or event type',()=>{
  const result=normalizeEvent(event('2026-11-30T00:00:00-08:00','2026-12-15T00:00:00-08:00',{id:'synthetic-multiweek',summary:'Absence',eventType:'default'}),{id:'c',summary:'No cached zone'},'America/Los_Angeles');
  assert.equal(result.allDay,true);assert.equal(result.start,'2026-11-30');assert.equal(result.end,'2026-12-15');
});
test('event timezone overrides calendar and mirror zones; calendar then mirror fill missing metadata',()=>{
  const raw=event('2026-12-04T05:00:00Z','2026-12-05T05:00:00Z',{start:{dateTime:'2026-12-04T05:00:00Z',timeZone:'America/New_York'},end:{dateTime:'2026-12-05T05:00:00Z',timeZone:'America/New_York'}});
  assert.equal(normalizeEvent(raw,calendar,'Asia/Tokyo').allDay,true);
  assert.equal(normalizeEvent(event('2026-12-04T08:00:00Z','2026-12-05T08:00:00Z'),calendar,'Asia/Tokyo').allDay,true);
  assert.equal(normalizeEvent(event('2026-12-04T05:00:00Z','2026-12-05T05:00:00Z'),{id:'c',summary:'No zone'},'America/New_York').allDay,true);
});
test('partial-day, noon-to-noon, overnight and title-only events stay timed',()=>{
  for(const [start,end] of [['2026-12-04T09:00:00-08:00','2026-12-04T17:00:00-08:00'],['2026-12-04T12:00:00-08:00','2026-12-05T12:00:00-08:00'],['2026-12-04T23:00:00-08:00','2026-12-05T01:00:00-08:00'],['2026-12-04T00:00:00.001-08:00','2026-12-05T00:00:00-08:00']]){
    const result=normalizeEvent(event(start,end,{summary:'All day OOO'}),calendar);assert.equal(result.allDay,false);assert.equal(result.start,start);assert.equal(result.end,end);
  }
  assert.equal(normalizeEvent(event('2026-12-04T09:00:00-08:00','2026-12-04T10:00:00-08:00',{eventType:'default',summary:'OOO all day'}),calendar).allDay,false);
});
test('conflicting or invalid explicit zones conservatively preserve timed events',()=>{
  const raw=event('2026-12-04T00:00:00-08:00','2026-12-05T00:00:00-08:00');
  assert.equal(normalizeEvent({...raw,start:{...raw.start,timeZone:'America/Los_Angeles'},end:{...raw.end,timeZone:'America/New_York'}},calendar).allDay,false);
  assert.equal(normalizeEvent({...raw,start:{...raw.start,timeZone:'Not/A_Zone'}},calendar).allDay,false);
});
