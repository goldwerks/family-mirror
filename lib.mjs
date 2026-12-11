import {randomUUID} from 'node:crypto';

export const DISPLAY_DEFAULTS=Object.freeze({style:'fui-amber',motionEnabled:true,motionLevel:'subtle',brightness:1,wakeEnabled:false,wakeTimeoutSeconds:300,calendarView:'today'});
const DISPLAY_STYLES=new Set(['base-style-1','fui-cyan','fui-cinematic','fui-amber','ocean','cyberpunk-retro','digital-rise','deep-sea','aquarium']);
export function updateDisplay(current,input) {
  if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('Send mirror settings as an object.');
  if(Object.keys(input).some(key=>!Object.hasOwn(DISPLAY_DEFAULTS,key)))throw new Error('Unknown mirror setting.');
  const next={...DISPLAY_DEFAULTS,...current,...input};
  if(!DISPLAY_STYLES.has(next.style))throw new Error('Choose a saved mirror style.');
  if(typeof next.motionEnabled!=='boolean'||typeof next.wakeEnabled!=='boolean')throw new Error('Use on or off for motion and camera wake.');
  if(!['subtle','lively'].includes(next.motionLevel))throw new Error('Choose subtle or lively motion.');
  if(!Number.isInteger(next.brightness)||next.brightness<0||next.brightness>100)throw new Error('Brightness must be 0 to 100.');
  if(!Number.isInteger(next.wakeTimeoutSeconds)||next.wakeTimeoutSeconds<60||next.wakeTimeoutSeconds>3600)throw new Error('Choose a sleep timer between 1 and 60 minutes.');
  if(!['today','today-tomorrow','three-days','upcoming'].includes(next.calendarView))throw new Error('Choose a saved calendar view.');
  return next;
}

export function dateInZone(value, timeZone='America/Los_Angeles') {
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone, year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(value));
  const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export function addDays(date, days) {
  const d=new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate()+days); return d.toISOString().slice(0,10);
}
export function midnight(date, timeZone) {
  const target=Date.parse(`${date}T00:00:00Z`); let guess=target;
  for(let i=0;i<4;i++) {
    const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(guess)).map(x=>[x.type,x.value]));
    const shown=Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);
    const correction=target-shown; guess+=correction; if(!correction)break;
  }
  return new Date(guess).toISOString();
}
export function agendaRange(now, timeZone) {
  const from=dateInZone(now,timeZone),to=addDays(from,7);
  return {from,to,timeMin:midnight(from,timeZone),timeMax:midnight(to,timeZone)};
}
function fullCalendarDays(e,calendar,timeZone) {
  // Google status events (including outOfOffice) use dateTime even for full-day
  // absences. Classify by exact local day boundaries, never title or 24h length.
  const startZone=e.start?.timeZone,endZone=e.end?.timeZone;
  if(startZone&&endZone&&startZone!==endZone)return null;
  const zone=startZone||endZone||calendar.timeZone||timeZone;
  const start=Date.parse(e.start?.dateTime),end=Date.parse(e.end?.dateTime);
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return null;
  try {
    const first=dateInZone(start,zone),last=dateInZone(end,zone);
    if(first<last&&start===Date.parse(midnight(first,zone))&&end===Date.parse(midnight(last,zone)))return {start:first,end:last};
  } catch { /* An invalid time zone must not turn a timed event into an all-day one. */ }
  return null;
}
export function normalizeEvent(e,calendar,timeZone='America/Los_Angeles') {
  if(e.status==='cancelled'||e.attendees?.some(x=>x.self&&x.responseStatus==='declined'))return null;
  const dates=e.start?.date?{start:e.start.date,end:e.end?.date}:fullCalendarDays(e,calendar,timeZone);
  const allDay=Boolean(dates),start=allDay?dates.start:e.start?.dateTime,end=allDay?dates.end:e.end?.dateTime;
  if(!start||!end)return null;
  if(allDay?(!validDate(start)||!validDate(end)||end<=start):(!Number.isFinite(Date.parse(start))||!Number.isFinite(Date.parse(end))||Date.parse(end)<=Date.parse(start)))return null;
  return {key:`${e.iCalUID||e.id}|${allDay?start:new Date(start).toISOString()}`,title:typeof e.summary==='string'?e.summary:'Busy',start,end,allDay,eventType:typeof e.eventType==='string'?e.eventType:'default',calendarId:calendar.id,calendarName:calendar.summary,color:/^#[0-9a-f]{6}$/i.test(calendar.color||'')?calendar.color:'#b4c6e0',location:typeof e.location==='string'?e.location:''};
}
// Local presentation aliases never rename Google calendars or account records.
// Empty labels remove an alias; a batch is validated before anything is saved.
export function updateCalendarLabels(current,input,accounts) {
  if(!Array.isArray(input)||input.length>1000)throw new Error('Send up to 1000 calendar labels.');
  const key=value=>JSON.stringify([value.accountId,value.calendarId]);
  const next=new Map((Array.isArray(current)?current:[]).map(value=>[key(value),{...value}])),seen=new Set();
  for(const value of input) {
    if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(name=>!['accountId','calendarId','label'].includes(name))||typeof value.accountId!=='string'||typeof value.calendarId!=='string'||typeof value.label!=='string'||value.label.length>60||/[\u0000-\u001f\u007f]/.test(value.label))throw new Error('Use a calendar label of up to 60 characters.');
    if(!accounts.find(account=>account.id===value.accountId)?.calendars.some(calendar=>calendar.id===value.calendarId))throw new Error('A calendar is no longer available. Refresh the calendar list.');
    const identity=key(value);if(seen.has(identity))throw new Error('Send each calendar label only once.');seen.add(identity);
    const label=value.label.trim();
    if(label)next.set(identity,{accountId:value.accountId,calendarId:value.calendarId,label});
    else next.delete(identity);
  }
  if(next.size>1000)throw new Error('Remove unused calendar labels before adding more.');
  return [...next.values()];
}
export function mergeEvents(groups) {
  const map=new Map(),labels=new Map();
  for(const group of groups) for(const event of group) if(event) {
    const old=map.get(event.key);
    if(!old){map.set(event.key,{...event});labels.set(event.key,new Set([event.calendarLabel||event.calendarName]));}
    else {
      if(!old.calendarName.split(' · ').includes(event.calendarName))old.calendarName+=' · '+event.calendarName;
      const names=labels.get(event.key);names.add(event.calendarLabel||event.calendarName);
      if(old.calendarLabel!==undefined||event.calendarLabel!==undefined)old.calendarLabel=[...names].filter(Boolean).join(' · ');
    }
  }
  return [...map.values()].sort((a,b)=>a.start.slice(0,10).localeCompare(b.start.slice(0,10))||(Number(b.allDay)-Number(a.allDay))||(Date.parse(a.start)-Date.parse(b.start))||a.title.localeCompare(b.title));
}
export function validDate(value) {return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value))&&new Date(`${value}T12:00:00Z`).toISOString().slice(0,10)===value;}
export function newChore(input) {
  if(typeof input.title!=='string'||!input.title.trim()||input.title.length>150)throw new Error('Enter a chore name of up to 150 characters.');
  if(input.due&&!validDate(input.due))throw new Error('Choose a valid due date.');
  const repeat=input.repeat??'none';
  if(!['none','daily','weekly','interval'].includes(repeat))throw new Error('Choose a valid repeat schedule.');
  if(repeat==='interval'&&(!Number.isInteger(input.intervalDays)||input.intervalDays<1||input.intervalDays>365))throw new Error('Choose a repeat interval from 1 to 365 days.');
  return {id:randomUUID(),title:input.title.trim(),assignee:typeof input.assignee==='string'?input.assignee.trim().slice(0,60):'',due:input.due||'',repeat,...(repeat==='interval'?{intervalDays:input.intervalDays}:{}),done:false};
}
export function choreIntervalDays(chore) {
  if(chore.repeat==='daily')return 1;
  if(chore.repeat==='weekly')return 7;
  return chore.repeat==='interval'&&Number.isInteger(chore.intervalDays)&&chore.intervalDays>=1&&chore.intervalDays<=365?chore.intervalDays:0;
}
const instant=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(value)&&Number.isFinite(Date.parse(value))?Date.parse(value):null;
function choreNow(value,timeZone) {return validDate(value)?Date.parse(midnight(value,timeZone)):new Date(value).getTime();}
function completionTime(chore,timeZone) {
  return instant(chore.completedAt)??(validDate(chore.completedDay)?Date.parse(midnight(chore.completedDay,timeZone)):null);
}
function clearCompletion(chore) {delete chore.completedAt;delete chore.completedDay;delete chore.previousDue;}
function setTimer(chore,completedAt,timeZone) {
  chore.completedAt=new Date(completedAt).toISOString();
  chore.nextDueAt=new Date(completedAt+choreIntervalDays(chore)*86400000).toISOString();
  chore.due=dateInZone(chore.nextDueAt,timeZone);
}
// Return a fully validated replacement. Requests cannot write internal timer metadata.
export function updateChore(chore,input,now=Date.now(),timeZone='America/Los_Angeles') {
  if('done' in input&&typeof input.done!=='boolean')throw new Error('Invalid completion state.');
  const checked=newChore({...chore,...input}),next={...chore},nowMs=choreNow(now,timeZone);
  if(chore.done&&choreIntervalDays(chore)&&choreIntervalDays(checked)&&'due' in input&&checked.due!==chore.due&&input.done!==false)throw new Error('Mark this chore unfinished before changing its first due date.');
  for(const key of ['title','assignee','due','repeat'])if(key in input)next[key]=checked[key];
  if(checked.repeat==='interval')next.intervalDays=checked.intervalDays;else delete next.intervalDays;
  const days=choreIntervalDays(next),wasRepeating=choreIntervalDays(chore)>0;
  if('due' in input&&checked.due!==chore.due&&!chore.done)delete next.nextDueAt;
  if(!days) {
    delete next.nextDueAt;
    if(wasRepeating)clearCompletion(next);
  }
  if(input.done===false&&chore.done) {
    next.done=false;
    if(!('due' in input)&&typeof chore.previousDue==='string')next.due=chore.previousDue;
    delete next.nextDueAt;clearCompletion(next);
  } else if(input.done===true&&!chore.done) {
    next.done=true;
    next.completedAt=new Date(nowMs).toISOString();
    if(days) {next.previousDue=next.due;setTimer(next,nowMs,timeZone);}
    else delete next.nextDueAt;
  } else if(next.done&&days&&(days!==choreIntervalDays(chore)||instant(next.nextDueAt)===null)) {
    const completed=completionTime(chore,timeZone)??nowMs;
    if(typeof next.previousDue!=='string')next.previousDue=chore.due||'';
    setTimer(next,completed,timeZone);
  }
  rollRecurring([next],nowMs,timeZone);
  return next;
}
export function rollRecurring(chores,now=Date.now(),timeZone='America/Los_Angeles') {
  const nowMs=choreNow(now,timeZone);
  let changed=false;
  for(const c of chores) {
    if(!choreIntervalDays(c))continue;
    const before=JSON.stringify(c);
    if(c.done&&instant(c.nextDueAt)===null) {
      const completed=completionTime(c,timeZone);
      if(completed!==null) {
        if(typeof c.previousDue!=='string')c.previousDue=c.due||'';
        setTimer(c,completed,timeZone);
      } else {c.done=false;delete c.nextDueAt;clearCompletion(c);}
    }
    const next=instant(c.nextDueAt);
    if(next!==null) {
      c.due=dateInZone(next,timeZone);
      if(c.done&&next<=nowMs) {c.done=false;clearCompletion(c);}
    }
    if(JSON.stringify(c)!==before)changed=true;
  }
  return changed;
}
