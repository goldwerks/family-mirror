import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import vm from 'node:vm';
import {normalizeEvent} from '../lib.mjs';

const appSource = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const instrumentPath = new URL('../public/styles/fui-instruments.js', import.meta.url);
const instrumentSource = readFileSync(existsSync(instrumentPath) ? instrumentPath : new URL('../../../public/styles/fui-instruments.js', import.meta.url), 'utf8');
const phonePath = new URL('../public/phone.js', import.meta.url);
const phoneSource = readFileSync(existsSync(phonePath) ? phonePath : new URL('../../../public/phone.js', import.meta.url), 'utf8');

// Run the actual browser scripts against an isolated clock and DOM. No server,
// calendar, or chore data is accessed; the initial state fetch stays pending.
function createClock(initialTime, initialStyle = 'fui-amber', responses = null, options = {}) {
  let now = Date.parse(initialTime), timerId = 0;
  const timeouts = new Map(), intervals = [], observers = [], requests = [], streams = [];
  const work = { eventRowCreations: 0, eventRowMeasurements: 0 };
  class Element extends EventTarget {
    constructor() {
      super();
      this.children = []; this.dataset = {}; this.attributes = {}; this.open = false;
      this.selectedOptions = [];
      this.textWrites = 0; this.classWrites = 0; this.replacements = 0;
      let text = '';
      Object.defineProperty(this, 'textContent', {get: () => text, set: value => { text = String(value); this.textWrites++; }});
      this.clientWidth = 1080; this.clientHeight = 1920;
      this.style = {properties:{},setProperty(name,value){this.properties[name]=value;},getPropertyValue(name){return this.properties[name]??'';}};
      const classes = new Set();
      this.classList = {
        contains: name => classes.has(name),
        add: (...names) => { this.classWrites++; names.forEach(name => classes.add(name)); },
        remove: (...names) => { this.classWrites++; names.forEach(name => classes.delete(name)); },
        toggle: (name, enabled = !classes.has(name)) => { this.classWrites++; enabled ? classes.add(name) : classes.delete(name); return enabled; }
      };
      Object.defineProperty(this, 'className', {
        get: () => [...classes].join(' '),
        set: value => {
          classes.clear(); value.split(/\s+/).filter(Boolean).forEach(name => classes.add(name));
          if(classes.has('event-row'))work.eventRowCreations++;
          if(classes.has('day-column-events'))Object.defineProperty(this,'clientHeight',{configurable:true,get:()=>Math.max(1,element('#agenda-content').clientHeight-50)});
        }
      });
    }
    setAttribute(name, value) { this.attributes[name] = String(value); if (name === 'class') this.className = value; }
    getAttribute(name) { return this.attributes[name] ?? null; }
    append(...children) { this.children.push(...children); }
    get childElementCount() { return this.children.length; }
    replaceChildren(...children) { this.replacements++; this.children = children; }
    focus() { document.activeElement = this; }
    showModal() { this.open = true; }
    close() { this.open = false; this.dispatchEvent(new Event('close')); }
    reportValidity() { return true; }
    querySelectorAll() { return []; }
    querySelector(selector) {
      return this.children.find(child => child.classList?.contains(selector.slice(1))) ||
        this.children.map(child => child.querySelector?.(selector)).find(Boolean) || null;
    }
  }
  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  class FakeEventSource extends EventTarget {
    constructor(url) { super(); this.url=url; this.closed=false; streams.push(this); }
    close() { this.closed=true; }
    emit(type, data={}) { const event=new Event(type); Object.defineProperty(event,'data',{value:JSON.stringify(data)}); this.dispatchEvent(event); }
  }
  const elements = new Map();
  const element = selector => {
    if (!elements.has(selector)) elements.set(selector, new Element());
    return elements.get(selector);
  };
  const dialog = element('#settings-dialog');
  const document = new EventTarget();
  document.hidden = false;
  document.body = new Element();
  Object.assign(document.body.dataset, {style: initialStyle, motion: 'on', motionLevel: 'lively'});
  document.body.classList.add('style-motion-active');
  document.querySelector = selector => selector === 'dialog[open]' ? (dialog.open ? dialog : null) : element(selector);
  document.querySelectorAll = selector => {
    if(selector==='dialog')return [dialog];
    const values=selector==='[data-filter]'?['ready','timers','finished']:selector==='[data-page]'?['chores','settings']:selector==='[data-view]'?['today','today-tomorrow','three-days','upcoming']:null;
    if(!values)return [];
    const key=selector.slice(6,-1);
    return values.map(value=>{const button=element(`${selector}:${value}`);button.dataset[key]=value;return button;});
  };
  document.createElement = document.createElementNS = () => new Element();
  document.createTextNode = text => { const value = new Element(); value.textContent = text; return value; };
  const window = new EventTarget();
  const reduced = new EventTarget(); reduced.matches = false;
  const context = vm.createContext({
    window, document, Date: FakeDate, Event, CustomEvent, URL, URLSearchParams, AbortController, AbortSignal,
    ...(options.eventSource===false?{}:{EventSource:FakeEventSource}),
    location: {href: `http://localhost:3000/${options.display?'?display=1':''}`}, history: {replaceState() {}},
    localStorage: {getItem(key) { return key==='mirror-view'?options.view||null:key==='mirror-show-completed'&&options.showCompleted?'true':null; },setItem(){}}, matchMedia: () => reduced,
    getComputedStyle: element => {if(element?.classList?.contains('event-row'))work.eventRowMeasurements++;return {paddingLeft: '0', paddingRight: '0', paddingTop: '0', paddingBottom: '0', height: '80'};},
    MutationObserver: class { constructor(callback) { observers.push(callback); } observe() {} },
    ResizeObserver: class { observe() {} },
    setTimeout(callback, delay) { const id = ++timerId; timeouts.set(id, {callback, delay, due: now + delay}); return id; },
    clearTimeout(id) { timeouts.delete(id); },
    setInterval(callback, delay) { intervals.push({callback, delay}); return intervals.length; },
    fetch(path, options) {
      requests.push({path, options});
      if(!responses)return new Promise(() => {});
      const source=responses[path];
      return Promise.resolve(typeof source==='function'?source(path,options):source||{}).then(value=>({ok:!value.__status||value.__status<400,status:value.__status||200,json:async()=>structuredClone(value.__body||value)}));
    }
  });
  vm.runInContext(options.source || (options.phone?phoneSource:appSource), context, {filename:options.phone?'phone.js':'app.js'});
  if(!options.phone)vm.runInContext(instrumentSource, context, {filename: 'fui-instruments.js'});
  const clockTasks = () => [...timeouts.values()].filter(task => task.callback.name === 'syncClock');
  return {
    window, document, dialog, reduced, intervals, requests, streams, element, clockTasks, work,
    tasks: () => [...timeouts.values()],
    async runTask(name) { const entry=[...timeouts].find(([,task])=>task.callback.name===name); assert.ok(entry,`scheduled ${name}`); timeouts.delete(entry[0]); return entry[1].callback(); },
    weatherTasks: () => [...timeouts.values()].filter(task => task.callback.name === 'loadWeather'),
    seconds: () => element('#clock-seconds').textContent.slice(1),
    setTime(value) { now = Date.parse(value); },
    flushObservers() { observers.forEach(callback => callback()); },
    tick(value) {
      now = Date.parse(value);
      const [id, task] = [...timeouts.entries()].find(([, task]) => task.callback.name === 'syncClock') || [];
      assert.ok(task, 'one shared clock callback is scheduled');
      timeouts.delete(id); task.callback();
    }
  };
}

test('seconds, hour, minute and AM/PM change together at noon; delayed ticks realign to wall time', () => {
  const clock = createClock('2026-12-04T19:59:59.250Z');
  assert.equal(clock.element('#clock-hours-minutes').textContent, '11:59');
  assert.equal(clock.element('#clock-period').textContent, 'AM');
  assert.equal(clock.seconds(), '59');
  assert.equal(clock.clockTasks()[0].delay, 750);
  clock.tick('2026-12-04T20:00:00.004Z');
  assert.equal(clock.element('#clock-hours-minutes').textContent, '12:00');
  assert.equal(clock.element('#clock-period').textContent, 'PM');
  assert.equal(clock.seconds(), '00');
  assert.equal(clock.clockTasks()[0].delay, 996);
  clock.tick('2026-12-04T20:00:03.187Z');
  assert.equal(clock.seconds(), '03');
  assert.equal(clock.clockTasks()[0].delay, 813);
  assert.equal(clock.clockTasks().length, 1);
  assert.ok(clock.intervals.every(interval => interval.delay !== 1000 && interval.delay !== 10000));
  assert.deepEqual(clock.requests.map(request => request.path), ['/api/state']);
  assert.ok(clock.requests.every(request => !request.options.method));
});

test('unchanged hours and minutes stay untouched while only changed inline seconds are written', () => {
  const clock = createClock('2026-12-04T19:59:40.250Z');
  const fields = ['#clock-hours-minutes', '#clock-period', '#mirror-date'].map(clock.element);
  const writes = fields.map(field => field.textWrites);
  const seconds = clock.element('#clock-seconds'), initialWrites = seconds.textWrites;
  clock.tick('2026-12-04T19:59:41.001Z');
  assert.deepEqual(fields.map(field => field.textWrites), writes);
  assert.equal(seconds.textWrites, initialWrites + 1);
  assert.equal(seconds.textContent, ':41');
  clock.tick('2026-12-04T19:59:41.250Z');
  assert.equal(seconds.textWrites, initialWrites + 1, 'same second does not rewrite text');
  clock.tick('2026-12-04T19:59:44.002Z');
  assert.equal(seconds.textContent, ':44');
  clock.tick('2026-12-04T20:00:00.002Z');
  assert.equal(seconds.textContent, ':00');
  assert.equal(clock.element('.mirror-display .clock').children.length, 0, 'instrument script creates no dial or ticks');
});

test('backlight sleep stops clock work and wake refreshes the same wall-clock instant', () => {
  const clock = createClock('2026-12-04T19:59:58.500Z');
  clock.window.dispatchEvent(new CustomEvent('mirror-display-power', {detail:{awake:false}}));
  assert.equal(clock.clockTasks().length, 0);
  const writes = clock.element('#clock-hours-minutes').textWrites;
  clock.setTime('2026-12-04T20:01:04.321Z');
  assert.equal(clock.element('#clock-hours-minutes').textWrites, writes);
  clock.window.dispatchEvent(new CustomEvent('mirror-display-power', {detail:{awake:true}}));
  assert.equal(clock.element('#clock-hours-minutes').textContent, '12:01');
  assert.equal(clock.seconds(), '04');
  assert.equal(clock.clockTasks()[0].delay, 679);
});

const settle = () => new Promise(resolve => setImmediate(resolve));
function populatedResponses() {
  return {
    '/api/state': {
      csrfToken:'test', config:{timezone:'America/Los_Angeles',display:{}}, setup:{configured:true},
      accounts:[{id:'one',calendars:[{id:'primary',selected:true}]}], sync:{errors:[]},
      chores:[{id:'timer',title:'Water plants',done:true,repeat:'daily',nextDueAt:'2026-12-04T20:01:10Z'}]
    },
    '/api/agenda': {events:[{id:'event',title:'Lunch',start:'2026-12-04T20:00:00Z',end:'2026-12-04T20:01:00Z',allDay:false}],errors:[],stale:false},
    '/api/weather': {temperature:60,code:0,high:65,low:50,nextRefreshAt:'2026-12-04T21:59:10Z'}
  };
}

test('Oura summary keeps six chore rows per column without rebuilding calendar rows, including asleep layout changes', async () => {
  const responses=populatedResponses();
  responses['/api/state'].chores=Array.from({length:14},(_,i)=>({id:`oura-chore-${i}`,title:`Chore ${i}`,done:false,repeat:'none'}));
  const clock=createClock('2026-12-04T19:59:10Z','base-style-1',responses,{display:true});await settle();
  const rows=calendarRows(clock),work={...clock.work},list=clock.element('#chore-list');
  assert.equal(list.children.length,12);
  clock.element('.mirror-display').classList.add('has-oura');
  clock.window.dispatchEvent(new CustomEvent('mirror-oura-layout'));
  assert.equal(list.children.length,12);assert.deepEqual(calendarRows(clock),rows);assert.deepEqual(clock.work,work);
  clock.window.dispatchEvent(new CustomEvent('mirror-display-power',{detail:{awake:false}}));
  const replacements=list.replacements;
  clock.element('.mirror-display').classList.remove('has-oura');
  clock.window.dispatchEvent(new CustomEvent('mirror-oura-layout'));
  assert.equal(list.replacements,replacements,'asleep layout updates defer work');
  clock.window.dispatchEvent(new CustomEvent('mirror-display-power',{detail:{awake:true}}));
  assert.equal(list.children.length,12);assert.deepEqual(calendarRows(clock),rows);assert.deepEqual(clock.work,work);
});

test('Oura notices reuse mirror and phone streams without refetching unrelated app data', async () => {
  for(const phone of [false,true]){
    const clock=createClock('2026-12-04T19:59:10Z','base-style-1',phone?phoneResponses():populatedResponses(),{phone});await settle();
    let notices=0;clock.window.addEventListener('mirror-oura-change',()=>notices++);
    const requests=clock.requests.length;
    clock.streams[0].emit('change',{domains:['oura']});
    if(!phone)await clock.runTask('drainLiveChanges');
    await settle();assert.equal(notices,1);assert.equal(clock.requests.length,requests);
    assert.equal(clock.streams.length,1);
  }
});

test('daily verse stays unchanged through seconds and minutes, changes at local midnight, and survives reload', () => {
  const clock = createClock('2026-12-10T07:58:59.250Z');
  const verse = clock.element('#daily-quote-text'), reference = clock.element('#daily-quote-reference');
  const initial = verse.textContent, writes = verse.textWrites, referenceWrites = reference.textWrites;
  assert.ok(initial.length > 20);
  assert.match(reference.textContent, /^Dhammapada · \d+( · excerpt)?$/);
  clock.tick('2026-12-10T07:59:00.001Z');
  clock.tick('2026-12-10T07:59:59.001Z');
  assert.equal(verse.textWrites, writes);
  assert.equal(reference.textWrites, referenceWrites);
  clock.tick('2026-12-10T08:00:00.001Z');
  assert.notEqual(verse.textContent, initial);
  assert.equal(verse.textWrites, writes + 1);
  assert.equal(createClock('2026-12-10T16:00:00Z').element('#daily-quote-text').textContent, verse.textContent);
  assert.equal(clock.clockTasks().length, 1);
});

test('daily verse uses configured timezone changes without rewriting an unchanged local day', async () => {
  const responses = populatedResponses();
  const clock = createClock('2026-12-10T07:00:00Z', 'ocean', responses);
  await settle();
  const verse = clock.element('#daily-quote-text'), previous = verse.textContent;
  const changeZone = async timezone => {
    responses['/api/state'].config.timezone = timezone;
    clock.streams.at(-1).emit('change', {domains:['settings']});
    await clock.runTask('drainLiveChanges'); await settle();
  };
  await changeZone('Asia/Tokyo');
  assert.notEqual(verse.textContent, previous);
  const writes = verse.textWrites;
  await changeZone('America/New_York');
  assert.equal(verse.textWrites, writes, 'both zones are December 10 at this instant');
});

test('local daily collection rotates through sixteen distinct verses and repeats deterministically', () => {
  const clock = createClock('2026-10-25T19:00:00Z');
  const first = clock.element('#daily-quote-text').textContent, verses = new Set([first]);
  // This sequence crosses the November daylight-saving change in Los Angeles.
  for (let day = 1; day <= 16; day++) {
    clock.tick(new Date(Date.parse('2026-10-25T19:00:00Z') + day * 86400000).toISOString());
    verses.add(clock.element('#daily-quote-text').textContent);
  }
  assert.equal(verses.size, 16);
  assert.equal(clock.element('#daily-quote-text').textContent, first);
  assert.deepEqual(clock.requests.map(request => request.path), ['/api/state']);
});

test('unchanged notices retain calendar and chore rows; event boundaries and timer labels stay current', async () => {
  const responses = populatedResponses();
  const clock = createClock('2026-12-04T19:59:10Z', 'fui-amber', responses);
  await settle();
  const agenda = clock.element('#agenda-content'), chores = clock.element('#chore-list');
  const agendaWrites = agenda.replacements, choreWrites = chores.replacements;
  const choreRow = chores.children[0];
  const label = choreRow.querySelector('.chore-meta');
  const notify = async()=>{clock.streams.at(-1).emit('change',{domains:['chores']});await clock.runTask('drainLiveChanges');await settle();};
  await notify();
  assert.equal(agenda.replacements, agendaWrites);
  assert.equal(chores.replacements, choreWrites);
  assert.match(label.textContent, /Next in 2m/);
  clock.setTime('2026-12-04T20:00:15Z');
  await notify();
  assert.ok(agenda.replacements > agendaWrites);
  assert.equal(agenda.children[0].children[0].classList.contains('is-current'), true);
  assert.equal(chores.children[0], choreRow);
  assert.equal(chores.replacements, choreWrites);
  assert.match(label.textContent, /Next in 1m/);
  clock.setTime('2026-12-04T20:01:15Z');
  await notify();
  assert.equal(agenda.children[0].children[0].classList.contains('is-past'), true);
  assert.equal(chores.children[0], choreRow);
  responses['/api/state'].chores[0].title = 'Water all plants';
  await notify();
  assert.ok(chores.replacements > choreWrites);
  responses['/api/state'].config.timezone = 'America/New_York';
  await notify();
  assert.equal(clock.element('#clock-hours-minutes').textContent, '3:01');
});

test('weather refresh follows the persisted expiry instead of restarting a twelve-hour wait on reload', async () => {
  const responses = populatedResponses();
  const first = createClock('2026-12-04T19:59:10Z', 'fui-amber', responses);
  await settle();
  assert.equal(first.weatherTasks().length, 1);
  assert.equal(first.weatherTasks()[0].delay, 2 * 60 * 60 * 1000);
  assert.ok(first.intervals.every(interval => interval.delay !== 15 * 60 * 1000));
  const reloaded = createClock('2026-12-04T20:59:10Z', 'fui-amber', responses);
  await settle();
  assert.equal(reloaded.weatherTasks()[0].delay, 60 * 60 * 1000);
});

test('weather deadlines at or just past response arrival refresh promptly without a tight loop', async () => {
  for (const nextRefreshAt of ['2026-12-04T19:59:09.900Z', '2026-12-04T19:59:10Z', '2026-12-04T19:59:10.100Z']) {
    const responses = populatedResponses();
    responses['/api/weather'].nextRefreshAt = nextRefreshAt;
    const clock = createClock('2026-12-04T19:59:10Z', 'fui-amber', responses);
    await settle();
    assert.equal(clock.weatherTasks().length, 1);
    assert.equal(clock.weatherTasks()[0].delay, 1000);
  }
});

test('live mirror notices replace five-second polling and renew state before stream recovery', async () => {
  const clock=createClock('2026-12-04T19:59:10Z','fui-amber',populatedResponses());
  await settle();
  assert.ok(clock.intervals.every(interval=>interval.delay!==5000));
  assert.equal(clock.streams.length,1);
  clock.streams[0].emit('ready');
  await clock.runTask('drainLiveChanges');await settle();
  assert.ok(clock.tasks().every(task=>task.callback.name!=='recoverLiveUpdates'));
  const before=clock.requests.length;
  clock.streams[0].emit('change',{domains:['unrecognized']});
  await clock.runTask('drainLiveChanges');
  assert.equal(clock.requests.length,before);
  clock.streams[0].emit('error');
  assert.equal(clock.streams[0].closed,true);
  assert.equal(clock.tasks().find(task=>task.callback.name==='recoverLiveUpdates').delay,60000);
  await clock.runTask('drainLiveChanges');await settle();
  assert.equal(clock.streams.length,1,'an error does not start an immediate reconnect loop');
  const reads=clock.requests.filter(request=>request.path==='/api/state').length;
  await clock.runTask('recoverLiveUpdates');await settle();
  assert.equal(clock.requests.filter(request=>request.path==='/api/state').length,reads+1);
  assert.equal(clock.streams.length,2);
  clock.document.hidden=true;clock.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(clock.streams[1].closed,true);
  assert.ok(clock.tasks().every(task=>task.callback.name!=='recoverLiveUpdates'));
});

test('a browser without live events uses one sixty-second recovery check', async () => {
  const clock=createClock('2026-12-04T19:59:10Z','fui-amber',populatedResponses(),{eventSource:false});
  await settle();
  assert.equal(clock.streams.length,0);
  assert.equal(clock.tasks().filter(task=>task.callback.name==='recoverLiveUpdates').length,1);
  assert.equal(clock.tasks().find(task=>task.callback.name==='recoverLiveUpdates').delay,60000);
  await clock.runTask('recoverLiveUpdates');await settle();
  assert.equal(clock.tasks().filter(task=>task.callback.name==='recoverLiveUpdates').length,1);
});

test('calendar event boundaries update from the clock without another state request', async () => {
  const clock=createClock('2026-12-04T19:59:59.500Z','fui-amber',populatedResponses());
  await settle();
  const requests=clock.requests.length;
  clock.tick('2026-12-04T20:00:00.002Z');
  assert.equal(clock.element('#agenda-content').children[0].children[0].classList.contains('is-current'),true);
  clock.tick('2026-12-04T20:01:00.002Z');
  assert.equal(clock.element('#agenda-content').children[0].children[0].classList.contains('is-past'),true);
  assert.equal(clock.requests.length,requests);
});

test('agenda follows the server cache deadline rather than making minute reads',async()=>{
  const responses=populatedResponses();responses['/api/agenda'].nextRefreshAt='2026-12-04T20:02:10Z';
  const clock=createClock('2026-12-04T19:59:10Z','fui-amber',responses);await settle();
  const deadlines=()=>clock.tasks().filter(task=>task.callback.name==='refreshAgendaAtDeadline');
  assert.equal(deadlines().length,1);assert.equal(deadlines()[0].delay,180000);
  assert.ok(clock.intervals.every(interval=>interval.delay!==60000));
  const reads=clock.requests.filter(request=>request.path==='/api/agenda').length;
  clock.tick('2026-12-04T20:00:00Z');clock.tick('2026-12-04T20:01:00Z');
  assert.equal(clock.requests.filter(request=>request.path==='/api/agenda').length,reads);
  responses['/api/agenda'].nextRefreshAt='2026-12-04T20:07:10Z';clock.setTime('2026-12-04T20:02:10Z');
  await clock.runTask('refreshAgendaAtDeadline');await settle();
  assert.equal(clock.requests.filter(request=>request.path==='/api/agenda').length,reads+1);
  assert.equal(deadlines().length,1);assert.equal(deadlines()[0].delay,300000);
});

test('calendar changes read immediately and retain a single timer for the returned deadline',async()=>{
  const responses=populatedResponses();responses['/api/agenda'].nextRefreshAt='2026-12-04T20:04:10Z';
  const clock=createClock('2026-12-04T19:59:10Z','fui-amber',responses);await settle();
  const reads=clock.requests.filter(request=>request.path==='/api/agenda').length;
  clock.setTime('2026-12-04T20:00:10Z');responses['/api/agenda'].events[0].title='Immediate change';
  clock.streams.at(-1).emit('change',{domains:['calendar']});await clock.runTask('drainLiveChanges');await settle();
  assert.equal(clock.requests.filter(request=>request.path==='/api/agenda').length,reads+1);
  assert.ok(allText(clock.element('#agenda-content')).includes('Immediate change'));
  const deadlines=clock.tasks().filter(task=>task.callback.name==='refreshAgendaAtDeadline');
  assert.equal(deadlines.length,1);assert.equal(deadlines[0].delay,240000);
});

test('calendar network failures and past deadlines use bounded retries while old responses keep a five-minute fallback',async()=>{
  for(const [reply,delay] of [
    [{__status:503,__body:{error:'Offline'}},60000],
    [{events:[],nextRefreshAt:'2026-12-04T19:59:09Z'},60000],
    [{events:[],nextRefreshAt:'2026-12-04T19:59:10Z'},60000],
    [{events:[]},300000],
    [{events:[],nextRefreshAt:'invalid'},300000],
  ]){
    const responses=populatedResponses();responses['/api/agenda']=reply;
    const clock=createClock('2026-12-04T19:59:10Z','fui-amber',responses);await settle();
    const deadlines=clock.tasks().filter(task=>task.callback.name==='refreshAgendaAtDeadline');
    assert.equal(deadlines.length,1);assert.equal(deadlines[0].delay,delay);
  }
});

test('hidden calendar cancels its deadline and catches up on visibility without accumulating timers',async()=>{
  const responses=populatedResponses();responses['/api/agenda'].nextRefreshAt='2026-12-04T20:04:10Z';
  const clock=createClock('2026-12-04T19:59:10Z','fui-amber',responses,{display:true});await settle();
  const reads=clock.requests.filter(request=>request.path==='/api/agenda').length;
  clock.document.hidden=true;clock.document.dispatchEvent(new Event('visibilitychange'));
  assert.ok(clock.tasks().every(task=>task.callback.name!=='refreshAgendaAtDeadline'));
  clock.setTime('2026-12-04T20:09:10Z');responses['/api/agenda'].nextRefreshAt='2026-12-04T20:14:10Z';
  responses['/api/agenda'].events[0].title='Changed while hidden';
  assert.equal(clock.requests.filter(request=>request.path==='/api/agenda').length,reads);
  clock.document.hidden=false;clock.document.dispatchEvent(new Event('visibilitychange'));await settle();
  assert.equal(clock.requests.filter(request=>request.path==='/api/agenda').length,reads+1);
  assert.ok(allText(clock.element('#agenda-content')).includes('Changed while hidden'));
  assert.equal(clock.tasks().filter(task=>task.callback.name==='refreshAgendaAtDeadline').length,1);
});

test('calendar deadline resumes after failed visibility renewal without EventSource and does not become minute polling',async()=>{
  const responses=populatedResponses(),state=responses['/api/state'];
  responses['/api/agenda'].nextRefreshAt='2026-12-04T20:04:10Z';
  const clock=createClock('2026-12-04T19:59:10Z','fui-amber',responses,{eventSource:false});await settle();
  const agendaReads=()=>clock.requests.filter(request=>request.path==='/api/agenda').length;
  const agendaTimers=()=>clock.tasks().filter(task=>task.callback.name==='refreshAgendaAtDeadline');
  assert.equal(agendaReads(),1);assert.equal(agendaTimers().length,1);
  clock.document.hidden=true;clock.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(agendaTimers().length,0);
  responses['/api/state']={__status:503,__body:{error:'Temporarily offline'}};
  clock.document.hidden=false;clock.document.dispatchEvent(new Event('visibilitychange'));await settle();
  assert.equal(agendaReads(),1);assert.equal(agendaTimers().length,0);
  responses['/api/state']=state;
  await clock.runTask('recoverLiveUpdates');await settle();
  assert.equal(agendaReads(),2);assert.equal(agendaTimers().length,1);
  await clock.runTask('recoverLiveUpdates');await settle();
  assert.equal(agendaReads(),2,'ordinary one-minute session recovery must not read a warm agenda');
  assert.equal(agendaTimers().length,1);
});

function phoneResponses(paired=true) {
  return {'/api/state':{paired,csrfToken:'phone-csrf',timezone:'America/Los_Angeles',chores:[{id:'one',title:'Sweep',done:false,repeat:'none'}],display:{style:'fui-amber',calendarView:'today',motionEnabled:true,motionLevel:'lively',brightness:1,wakeEnabled:true,wakeTimeoutSeconds:300}}};
}

function approachingChores() {
  return [
    {id:'far',title:'Weekly next week',repeat:'weekly',done:true,completedAt:'2026-03-07T20:30:00Z',nextDueAt:'2026-03-14T20:30:00Z'},
    {id:'outside',title:'One millisecond outside',repeat:'interval',intervalDays:2,done:true,nextDueAt:'2026-03-08T20:30:00.001Z'},
    {id:'edge',title:'Exactly one day away',repeat:'weekly',done:true,nextDueAt:'2026-03-08T20:30:00Z'},
    {id:'due',title:'Due now repeat',repeat:'daily',done:true,nextDueAt:'2026-03-07T20:30:00Z'},
    {id:'late',title:'Overdue repeat',repeat:'weekly',done:true,nextDueAt:'2026-03-07T19:30:00Z'},
    {id:'first',title:'First due in future',repeat:'weekly',done:false,due:'2026-04-01'},
    {id:'one-open',title:'Open one-off',repeat:'none',done:false,due:'2026-04-01'},
    {id:'one-done',title:'Finished one-off',repeat:'none',done:true,due:'2026-04-01'}
  ];
}
const choreTitles=(clock,phone=false)=>clock.element(phone?'#phone-chores':'#chore-list').children.map(row=>row.querySelector(phone?'.chore-title':'.chore-name').textContent).sort();

test('mirror hides completed-cycle timers beyond 24 hours even with Show finished, while first dues and one-offs keep their behavior',async()=>{
  const expected=['Exactly one day away','Due now repeat','Overdue repeat','First due in future','Open one-off'].sort();
  for(const showCompleted of [false,true])for(const timezone of ['America/Los_Angeles','Asia/Tokyo']){
    const responses=populatedResponses();responses['/api/state'].chores=approachingChores();responses['/api/state'].config.timezone=timezone;
    const original=structuredClone(responses['/api/state'].chores);
    const clock=createClock('2026-03-07T20:30:00Z','base-style-1',responses,{display:true,showCompleted});await settle();
    assert.deepEqual(choreTitles(clock),[...expected,...(showCompleted?['Finished one-off']:[])].sort());
    assert.equal(clock.element('#remaining-count').textContent,'2 left · 3 timers');
    assert.equal(clock.element('#chores-empty').hidden,true);
    assert.equal(clock.element('#show-completed').checked,showCompleted);
    assert.deepEqual(responses['/api/state'].chores,original,'visibility never deletes or modifies timer data');
    assert.equal(clock.requests.some(request=>request.options.method),false);
  }
});

test('weekly mirror timer returns at completion plus six exact days through the existing clock, without polling or repeated row rebuilds',async()=>{
  const chore=approachingChores()[0],responses=populatedResponses();responses['/api/state'].chores=[chore];
  const before='2026-03-13T20:29:59.999Z',boundary='2026-03-13T20:30:00Z';
  const clock=createClock(before,'base-style-1',responses,{display:true,showCompleted:true});await settle();
  const list=clock.element('#chore-list'),requests=clock.requests.length,writes=list.replacements;
  assert.deepEqual(choreTitles(clock),[]);assert.equal(clock.element('#chores-empty').hidden,false);assert.equal(clock.element('#remaining-count').textContent,'All caught up');
  clock.tick(boundary);
  assert.deepEqual(choreTitles(clock),['Weekly next week']);assert.equal(clock.element('#chores-empty').hidden,true);assert.equal(clock.element('#remaining-count').textContent,'1 timer');
  assert.equal(list.replacements,writes+1);assert.equal(list.children[0].classList.contains('waiting'),true);assert.equal(list.children[0].querySelector('.chore-label').children[0].checked,true);
  const revealed=list.replacements;clock.tick('2026-03-13T20:30:01Z');clock.tick('2026-03-13T20:31:00Z');
  assert.equal(list.replacements,revealed);assert.equal(clock.requests.length,requests);assert.equal(chore.done,true);assert.equal(chore.nextDueAt,'2026-03-14T20:30:00Z');
  assert.equal(clock.clockTasks().length,1);assert.deepEqual(clock.intervals.map(interval=>interval.delay),[20000]);
});

test('phone To do shows approaching repeats, while Timers retains every running timer and Finished retains one-offs',async()=>{
  const responses=phoneResponses();responses['/api/state'].chores=approachingChores();
  const original=structuredClone(responses['/api/state'].chores);
  const phone=createClock('2026-03-07T20:30:00Z','base-style-1',responses,{phone:true});await settle();
  assert.deepEqual(choreTitles(phone,true),['Exactly one day away','Due now repeat','Overdue repeat','First due in future','Open one-off'].sort());
  assert.equal(phone.element('#count-ready').textContent,'5');assert.equal(phone.element('#count-timers').textContent,'5');assert.equal(phone.element('#count-finished').textContent,'1');
  const row=phone.element('#phone-chores').children.find(item=>item.querySelector('.chore-title').textContent==='Exactly one day away');
  assert.equal(row.classList.contains('waiting'),true);assert.equal(row.querySelector('.completion-control').children[0].checked,true);
  phone.element('[data-filter]:timers').dispatchEvent(new Event('click'));
  assert.deepEqual(choreTitles(phone,true),['Weekly next week','One millisecond outside','Exactly one day away','Due now repeat','Overdue repeat'].sort());
  assert.match(phone.element('#list-notice').textContent,/one day before/);
  phone.element('#phone-chores').children.find(item=>item.querySelector('.chore-title').textContent==='Weekly next week').querySelector('.chore-edit').dispatchEvent(new Event('click'));
  assert.equal(phone.element('#chore-editor').open,true);assert.equal(phone.element('#chore-name').value,'Weekly next week');
  phone.element('#chore-editor').close();phone.element('[data-filter]:finished').dispatchEvent(new Event('click'));
  assert.deepEqual(choreTitles(phone,true),['Finished one-off']);assert.deepEqual(responses['/api/state'].chores,original);
  assert.equal(phone.requests.some(request=>request.options.method),false);
});

test('phone existing minute tick reveals a weekly timer at the inclusive boundary with consistent counts and empty state',async()=>{
  const responses=phoneResponses();responses['/api/state'].timezone='Asia/Tokyo';responses['/api/state'].chores=[approachingChores()[0]];
  const phone=createClock('2026-03-13T20:29:59.999Z','base-style-1',responses,{phone:true});await settle();
  const list=phone.element('#phone-chores'),requests=phone.requests.length,writes=list.replacements;
  assert.deepEqual(choreTitles(phone,true),[]);assert.equal(phone.element('#count-ready').textContent,'0');assert.equal(phone.element('#count-timers').textContent,'1');assert.equal(phone.element('#empty-list').hidden,false);assert.equal(phone.element('#empty-title').textContent,'All caught up');
  assert.equal(phone.intervals.length,1);assert.equal(phone.intervals[0].delay,60000);
  phone.intervals[0].callback();assert.equal(list.replacements,writes);
  phone.setTime('2026-03-13T20:30:00Z');phone.intervals[0].callback();
  assert.deepEqual(choreTitles(phone,true),['Weekly next week']);assert.equal(phone.element('#count-ready').textContent,'1');assert.equal(phone.element('#count-timers').textContent,'1');assert.equal(phone.element('#empty-list').hidden,true);
  assert.equal(list.replacements,writes+1);phone.setTime('2026-03-13T20:31:00Z');phone.intervals[0].callback();assert.equal(list.replacements,writes+1);assert.equal(phone.requests.length,requests);
});

test('a daily repeat is immediately within its next 24 hours across daylight-saving changes',async()=>{
  for(const [start,end] of [['2026-03-07T20:30:00Z','2026-03-08T20:30:00Z'],['2026-10-31T20:30:00Z','2026-11-01T20:30:00Z']]){
    const chore={id:'daily',title:'Daily repeat',repeat:'daily',done:true,completedAt:start,nextDueAt:end};
    const responses=populatedResponses();responses['/api/state'].chores=[chore];const clock=createClock(start,'base-style-1',responses,{display:true});await settle();assert.deepEqual(choreTitles(clock),['Daily repeat']);
    const phoneState=phoneResponses();phoneState['/api/state'].chores=[chore];const phone=createClock(start,'base-style-1',phoneState,{phone:true});await settle();assert.deepEqual(choreTitles(phone,true),['Daily repeat']);
  }
});

test('phone live updates close while hidden and revoked phones stop network recovery', async () => {
  const responses=phoneResponses();
  const phone=createClock('2026-12-04T19:59:10Z','fui-amber',responses,{phone:true});
  await settle();
  assert.equal(phone.streams.length,1);
  assert.ok(phone.intervals.every(interval=>interval.delay===60000));
  phone.streams[0].emit('ready');await phone.runTask('drainRefresh');await settle();
  assert.ok(phone.tasks().every(task=>task.callback.name!=='recoverConnection'));
  phone.document.hidden=true;phone.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(phone.streams[0].closed,true);
  const requests=phone.requests.length;
  phone.intervals[0].callback();
  assert.equal(phone.requests.length,requests,'hidden timer updates do not poll');
  phone.document.hidden=false;phone.document.dispatchEvent(new Event('visibilitychange'));await settle();
  assert.equal(phone.streams.length,2);
  responses['/api/state']={paired:false};
  phone.streams[1].emit('error');await phone.runTask('drainRefresh');await settle();
  assert.equal(phone.element('#pair-panel').hidden,false);
  assert.equal(phone.streams[1].closed,true);
  assert.ok(phone.tasks().every(task=>task.callback.name!=='recoverConnection'));
});

test('unpaired phones do not open a stream or schedule background state checks', async () => {
  const phone=createClock('2026-12-04T19:59:10Z','fui-amber',phoneResponses(false),{phone:true});
  await settle();
  assert.equal(phone.streams.length,0);
  assert.ok(phone.tasks().every(task=>task.callback.name!=='recoverConnection'));
  assert.equal(phone.requests.length,1);
});

test('phone changes wait for an active save and preserve an open chore draft', async () => {
  const responses=phoneResponses();
  let finishSave;
  responses['/api/display']=()=>new Promise(resolve=>{finishSave=resolve;});
  const phone=createClock('2026-12-04T19:59:10Z','fui-amber',responses,{phone:true});
  await settle();
  phone.element('#add-chore').dispatchEvent(new Event('click'));
  phone.element('#chore-name').value='Draft that should stay';
  phone.element('#mirror-style').value='fui-cyan';
  phone.element('#mirror-style').dispatchEvent(new Event('change'));
  phone.streams[0].emit('change',{domains:['chores']});
  const reads=phone.requests.filter(request=>request.path==='/api/state').length;
  await phone.runTask('drainRefresh');
  assert.equal(phone.requests.filter(request=>request.path==='/api/state').length,reads);
  assert.equal(phone.tasks().find(task=>task.callback.name==='drainRefresh').delay,250);
  responses['/api/state'].display.style='fui-cyan';
  responses['/api/state'].chores.push({id:'two',title:'Wash towels',done:false,repeat:'none'});
  finishSave({ok:true,display:responses['/api/state'].display});await settle();
  await phone.runTask('drainRefresh');await settle();
  assert.equal(phone.element('#phone-chores').children.length,2);
  assert.equal(phone.element('#chore-editor').open,true);
  assert.equal(phone.element('#chore-name').value,'Draft that should stay');
});

const allText=element=>[element.textContent,...element.children.flatMap(allText)];
const calendarRows=clock=>{
  const visit=element=>[...(element.classList?.contains('event-row')?[element]:[]),...element.children.flatMap(visit)];
  return visit(clock.element('#agenda-content'));
};

test('friendly calendar labels render for timed and all-day events and change through the existing live notification', async () => {
  const responses=populatedResponses();
  responses['/api/agenda'].events=[
    {id:'timed-alias',title:'Review',start:'2026-12-04T20:00:00Z',end:'2026-12-04T21:00:00Z',calendarName:'person@example.test',calendarLabel:'Alex',color:'#123456'},
    {id:'legacy',title:'Unaliased event',start:'2026-12-04T22:00:00Z',end:'2026-12-04T23:00:00Z',calendarName:'Shared calendar'},
    {id:'day-alias',title:'Day event',allDay:true,start:'2026-12-04',end:'2026-12-05',calendarName:'second@example.test',calendarLabel:'Sam',color:'#abcdef'}
  ];
  const clock=createClock('2026-12-04T19:59:10Z','base-style-1',responses,{display:true});await settle();
  const rows=calendarRows(clock);
  assert.match(rows[0].querySelector('.event-meta').textContent,/^Alex · Until /);
  assert.match(rows[1].querySelector('.event-meta').textContent,/^Shared calendar · Until /);
  assert.equal(rows[0].querySelector('.event-info').style.getPropertyValue('--calendar-color'),'#123456');
  assert.equal(clock.element('#all-day-list').children[0].children[1].textContent,'Sam');
  assert.doesNotMatch([...allText(clock.element('#agenda-content')),...allText(clock.element('#all-day-list'))].join(' '),/person@example\.test|second@example\.test/);
  responses['/api/agenda'].events[0].calendarLabel='Alex · Sam';
  clock.streams.at(-1).emit('change',{domains:['calendar']});await clock.runTask('drainLiveChanges');await settle();
  assert.match(calendarRows(clock)[0].querySelector('.event-meta').textContent,/^Alex · Sam · Until /);
  assert.equal(clock.streams.length,1,'alias update does not reload the browser or replace its live connection');
});

test('the next meeting pulses hours ahead, pauses at its start and resumes after it ends', async () => {
  const responses=populatedResponses();
  responses['/api/agenda'].events=[
    {id:'next',title:'Meeting',start:'2026-12-04T22:30:00Z',end:'2026-12-04T23:00:00Z'},
    {id:'later',title:'Later meeting',start:'2026-12-04T23:15:00Z',end:'2026-12-04T23:45:00Z'}
  ];
  const clock=createClock('2026-12-04T16:00:00Z','base-style-1',responses);await settle();
  const content=clock.element('#agenda-content'),row=calendarRows(clock)[0];
  const replacements=content.replacements,requests=clock.requests.length;
  assert.equal(row.classList.contains('is-starting-soon'),true,'a meeting hours away is still next');
  clock.tick('2026-12-04T16:01:00.002Z');
  assert.equal(calendarRows(clock)[0],row);
  assert.equal(content.replacements,replacements);
  const writes=row.classWrites;
  clock.tick('2026-12-04T22:23:00.002Z');
  assert.equal(row.classList.contains('is-starting-soon'),true,'2:23 reminder for a2:30 meeting');
  assert.equal(row.classWrites,writes,'no redundant class mutations');
  assert.equal(clock.requests.length,requests);
  clock.tick('2026-12-04T22:30:00.002Z');
  const current=calendarRows(clock);
  assert.equal(current[0].classList.contains('is-current'),true);
  assert.equal(current[0].classList.contains('is-starting-soon'),false);
  assert.equal(current[1].classList.contains('is-starting-soon'),false,'no pulse during the current meeting');
  clock.tick('2026-12-04T23:00:00.002Z');
  assert.equal(calendarRows(clock)[1].classList.contains('is-starting-soon'),true);
});

test('reminders select exactly one closest timed event even when input is unsorted or tied', async () => {
  const responses=populatedResponses();
  responses['/api/state'].config.display.calendarView='today-tomorrow';
  responses['/api/agenda'].events=[
    {id:'later',title:'Later',start:'2026-12-04T22:32:00Z',end:'2026-12-04T23:00:00Z'},
    {id:'allday',title:'All day',allDay:true,start:'2026-12-04',end:'2026-12-05'},
    {id:'closest',title:'Zeta closest',start:'2026-12-04T22:28:00Z',end:'2026-12-04T23:00:00Z'},
    {id:'tie',title:'Alpha simultaneous',start:'2026-12-04T22:28:00Z',end:'2026-12-04T23:00:00Z'},
    {id:'tomorrow',title:'Tomorrow',start:'2026-12-05T22:25:00Z',end:'2026-12-05T23:00:00Z'},
    {id:'past',title:'Already finished',start:'2026-12-04T21:00:00Z',end:'2026-12-04T22:00:00Z'}
  ];
  const clock=createClock('2026-12-04T22:23:00Z','fui-cyan',responses,{display:true});await settle();
  const selected=calendarRows(clock).filter(row=>row.classList.contains('is-starting-soon'));
  assert.equal(selected.length,1);
  assert.ok(allText(selected[0]).includes('Zeta closest'));
  assert.equal(clock.element('#all-day-list').children.some(row=>row.classList.contains('is-starting-soon')),false);
});

test('every overlapping current meeting suppresses the next pulse until the last one ends', async () => {
  const responses=populatedResponses();
  responses['/api/agenda'].events=[
    {id:'future',title:'Next meeting',start:'2026-12-04T22:30:00Z',end:'2026-12-04T23:00:00Z'},
    {id:'active',title:'Current meeting',start:'2026-12-04T22:00:00Z',end:'2026-12-04T22:25:00Z'},
    {id:'overlap',title:'Overlapping meeting',start:'2026-12-04T22:20:00Z',end:'2026-12-04T22:27:00Z'},
    {id:'all-day',title:'All day',allDay:true,start:'2026-12-04',end:'2026-12-05'}
  ];
  const clock=createClock('2026-12-04T22:23:00Z','fui-amber',responses);await settle();
  const pulsing=()=>calendarRows(clock).filter(row=>row.classList.contains('is-starting-soon'));
  const requests=clock.requests.length;
  assert.equal(pulsing().length,0);
  clock.tick('2026-12-04T22:25:00.002Z');assert.equal(pulsing().length,0);
  clock.tick('2026-12-04T22:27:00.002Z');
  assert.equal(pulsing().length,1);
  assert.ok(allText(pulsing()[0]).includes('Next meeting'));
  assert.equal(clock.requests.length,requests);
});

test('the next meeting remains highlighted across local midnight in its correct day column', async () => {
  const responses=populatedResponses();
  responses['/api/state'].config.display.calendarView='today-tomorrow';
  responses['/api/agenda'].events=[{id:'tomorrow',title:'After midnight',start:'2026-12-05T08:01:00Z',end:'2026-12-05T08:30:00Z'}];
  const clock=createClock('2026-12-05T07:55:00Z','ocean',responses,{display:true});await settle();
  assert.equal(calendarRows(clock).filter(row=>row.classList.contains('is-starting-soon')).length,1);
  clock.tick('2026-12-05T08:00:00.002Z');
  assert.equal(calendarRows(clock).filter(row=>row.classList.contains('is-starting-soon')).length,1);
});

test('tomorrow pulses when no timed meeting remains today, after any current meeting ends', async () => {
  const responses=populatedResponses();
  responses['/api/state'].config.display.calendarView='today-tomorrow';
  responses['/api/agenda'].events=[
    {id:'current',title:'Last today',start:'2026-12-04T22:00:00Z',end:'2026-12-04T23:00:00Z'},
    {id:'allday',title:'All day tomorrow',allDay:true,start:'2026-12-05',end:'2026-12-06'},
    {id:'tomorrow',title:'Tomorrow meeting',start:'2026-12-05T22:30:00Z',end:'2026-12-05T23:00:00Z'}
  ];
  const clock=createClock('2026-12-04T22:59:00Z','base-style-1',responses,{display:true});await settle();
  assert.equal(calendarRows(clock).some(row=>row.classList.contains('is-starting-soon')),false);
  clock.tick('2026-12-04T23:00:00.002Z');
  const [today,tomorrow]=clock.element('#agenda-content').children[0].children;
  assert.equal(today.children[1].children[0].children[0].classList.contains('is-starting-soon'),false);
  const pulsing=calendarRows(clock).filter(row=>row.classList.contains('is-starting-soon'));
  assert.equal(pulsing.length,1);
  assert.ok(allText(pulsing[0]).includes('Tomorrow meeting'));
  assert.ok(allText(tomorrow).includes('Tomorrow meeting'));
});

test('Today + Tomorrow shows only those days, labels all-day coverage, and preserves compact past rows', async () => {
  const responses=populatedResponses();
  responses['/api/state'].config.display.calendarView='today-tomorrow';
  responses['/api/agenda'].events=[
    {id:'past',title:'Morning',start:'2026-12-04T18:00:00Z',end:'2026-12-04T19:00:00Z'},
    {id:'next',title:'Tomorrow appointment',start:'2026-12-05T20:00:00Z',end:'2026-12-05T21:00:00Z'},
    {id:'later',title:'Outside this view',start:'2026-12-06T20:00:00Z',end:'2026-12-06T21:00:00Z'},
    {id:'alltoday',title:'Today only',allDay:true,start:'2026-12-04',end:'2026-12-05'},
    {id:'alltomorrow',title:'Tomorrow only',allDay:true,start:'2026-12-05',end:'2026-12-06'},
    {id:'both',title:'Both days',allDay:true,start:'2026-12-04',end:'2026-12-06'}
  ];
  const clock=createClock('2026-12-04T19:59:10Z','fui-amber',responses,{display:true});await settle();
  assert.equal(clock.element('#agenda-title').textContent,'Today + Tomorrow');
  const groups=clock.element('#agenda-content').children[0].children;
  assert.deepEqual(groups.map(group=>group.children[0].textContent),['Today','Tomorrow']);
  assert.equal(groups[0].children[1].children[0].children[0].classList.contains('is-past'),true);
  assert.ok(allText(clock.element('#agenda-content')).includes('Tomorrow appointment'));
  assert.ok(!allText(clock.element('#agenda-content')).includes('Outside this view'));
  const cards=clock.element('#all-day-list').children;
  assert.equal(cards.length,3);
  assert.deepEqual(cards.map(card=>card.children[1].textContent).sort(),['Today','Today + Tomorrow','Tomorrow']);
});

test('3 days uses Today, Tomorrow and weekday columns with exact all-day coverage and exclusive ends', async () => {
  const responses=populatedResponses();responses['/api/state'].config.display.calendarView='three-days';
  responses['/api/agenda'].events=[
    {id:'past',title:'Past today',start:'2026-12-04T18:00:00Z',end:'2026-12-04T19:00:00Z'},
    {id:'tomorrow',title:'Tomorrow appointment',start:'2026-12-05T20:00:00Z',end:'2026-12-05T21:00:00Z'},
    {id:'third',title:'Sunday appointment',start:'2026-12-06T20:00:00Z',end:'2026-12-06T21:00:00Z'},
    {id:'outside',title:'Outside the three days',start:'2026-12-07T20:00:00Z',end:'2026-12-07T21:00:00Z'},
    {id:'overnight',title:'Overnight Saturday',start:'2026-12-06T07:00:00Z',end:'2026-12-06T09:00:00Z'},
    ...[
      ['Today only','2026-12-04','2026-12-05'],['Tomorrow only','2026-12-05','2026-12-06'],
      ['Third only','2026-12-06','2026-12-07'],['All three','2026-12-04','2026-12-07'],
      ['First two','2026-12-04','2026-12-06'],['Last two','2026-12-05','2026-12-07'],
      ['Long absence','2026-12-03','2026-12-09'],['Ended before window','2026-12-03','2026-12-04'],
      ['Starts after window','2026-12-07','2026-12-08']
    ].map(([title,start,end])=>({id:title,title,start,end,allDay:true,calendarLabel:'Alex'}))
  ];
  const clock=createClock('2026-12-04T19:30:00Z','ocean',responses,{display:true});await settle();
  const area=clock.element('.calendar-area'),groups=clock.element('#agenda-content').children[0].children;
  assert.equal(area.classList.contains('split-days'),true);assert.equal(area.classList.contains('three-days'),true);
  assert.equal(clock.element('#agenda-count').textContent,'3 days');assert.equal(groups.length,3);
  assert.deepEqual(groups.map(group=>group.children[0].textContent),['Today','Tomorrow','Sunday']);
  assert.deepEqual(groups.map(group=>group.children[0].children[0].textContent),['Dec 4','Dec 5','Dec 6']);
  assert.equal(groups[0].children[1].children[0].children[0].classList.contains('is-past'),true);
  assert.ok(allText(groups[2]).includes('Sunday appointment'));assert.ok(allText(groups[1]).includes('Overnight Saturday'));
  assert.ok(allText(groups[2]).includes('Continues'));assert.ok(!allText(clock.element('#agenda-content')).includes('Outside the three days'));
  const labels=Object.fromEntries(clock.element('#all-day-list').children.map(card=>[card.children[0].textContent,card.children[1].textContent]));
  assert.deepEqual(labels,{'Long absence':'All 3 days · Through Dec 8 · Alex','All three':'All 3 days · Alex','First two':'Today + Tomorrow · Alex','Today only':'Today · Alex','Last two':'Tomorrow + Sunday · Alex','Tomorrow only':'Tomorrow · Alex','Third only':'Sunday · Alex'});
  assert.equal(clock.element('#all-day-list').children.length,7);
});

test('3 days paginates each busy column and retains all events without adding a fourth day', async () => {
  const responses=populatedResponses();responses['/api/state'].config.display.calendarView='three-days';
  responses['/api/agenda'].events=Array.from({length:18},(_,index)=>{const day=4+Math.floor(index/6),hour=16+index%6;return{id:String(index),title:`Appointment ${index}`,start:`2026-12-0${day}T${hour}:00:00Z`,end:`2026-12-0${day}T${hour}:30:00Z`};});
  const clock=createClock('2026-12-04T15:00:00Z','fui-amber',responses,{display:true});clock.element('#agenda-content').clientHeight=240;await settle();
  const seen=new Set(),turn=clock.intervals.find(interval=>interval.delay===20000).callback;
  for(let index=0;index<3;index++){
    const groups=clock.element('#agenda-content').children[0].children;
    assert.deepEqual(groups.map(group=>group.children[0].textContent),['Today','Tomorrow','Sunday']);
    assert.equal(calendarRows(clock).length,6);
    allText(clock.element('#agenda-content')).filter(text=>text.startsWith('Appointment ')).forEach(title=>seen.add(title));turn();
  }
  assert.equal(seen.size,18);
  assert.equal(clock.element('#agenda-pagination').querySelector('.page-count').textContent,'1 / 3');
});

test('3 days defers sleeping updates and can return to the unchanged two-day view', async () => {
  const responses=populatedResponses();responses['/api/state'].config.display.calendarView='three-days';
  responses['/api/agenda'].events=[{id:'third',title:'Third day before sleep',start:'2026-12-06T20:00:00Z',end:'2026-12-06T21:00:00Z'}];
  const clock=createClock('2026-12-04T15:00:00Z','ocean',responses,{display:true});await settle();
  const content=clock.element('#agenda-content'),before=content.replacements,work={...clock.work};
  clock.window.dispatchEvent(new CustomEvent('mirror-display-power',{detail:{awake:false}}));
  responses['/api/agenda'].events[0].title='Third day after sleep';
  clock.streams.at(-1).emit('change',{domains:['calendar']});await clock.runTask('drainLiveChanges');await settle();
  clock.intervals.find(interval=>interval.delay===20000).callback();
  assert.equal(content.replacements,before);assert.deepEqual(clock.work,work);
  clock.window.dispatchEvent(new CustomEvent('mirror-display-power',{detail:{awake:true}}));
  await settle();assert.ok(allText(content).includes('Third day after sleep'));assert.equal(content.children[0].children.length,3);
  responses['/api/state'].config.display.calendarView='today-tomorrow';
  clock.streams.at(-1).emit('change',{domains:['display']});await clock.runTask('drainLiveChanges');await settle();
  assert.equal(content.children[0].children.length,2);assert.equal(clock.element('.calendar-area').classList.contains('three-days'),false);
  assert.deepEqual(content.children[0].children.map(group=>group.children[0].textContent),['Today','Tomorrow']);
  assert.ok(!allText(content).includes('Third day after sleep'));
});

test('all-day chips stack eight per page and overflow pages retain every event', async () => {
  const responses=populatedResponses();responses['/api/state'].config.display.calendarView='today-tomorrow';
  responses['/api/agenda'].events=Array.from({length:11},(_,index)=>({id:`all-${index}`,title:`All day ${index}`,allDay:true,start:'2026-12-04',end:'2026-12-06'}));
  const clock=createClock('2026-12-04T15:00:00Z','fui-amber',responses,{display:true});await settle();
  const list=clock.element('#all-day-list'),seen=new Set();
  assert.equal(list.children.length,8);assert.equal(clock.element('#all-day-pagination').querySelector('.page-count').textContent,'1 / 2');
  assert.equal(clock.element('.calendar-area').style.getPropertyValue('--all-day-rows'),'2');
  list.children.forEach(card=>seen.add(card.children[0].textContent));
  clock.intervals.find(interval=>interval.delay===20000).callback();
  assert.equal(list.children.length,3);assert.equal(clock.element('#all-day-pagination').querySelector('.page-count').textContent,'2 / 2');
  assert.equal(clock.element('.calendar-area').style.getPropertyValue('--all-day-rows'),'2','sparse overflow page must not change timed-event page capacity');
  list.children.forEach(card=>seen.add(card.children[0].textContent));
  assert.equal(seen.size,11);
});

function overflowingAllDayResponses(view='today') {
  const responses=populatedResponses();responses['/api/state'].config.display.calendarView=view;
  responses['/api/agenda'].events=[
    ...Array.from({length:11},(_,index)=>({id:`all-${index}`,title:`All day ${String(index).padStart(2,'0')}`,allDay:true,start:'2026-12-04',end:'2026-12-05',calendarLabel:'Alex',color:'#123456'})),
    ...Array.from({length:7},(_,index)=>({id:`timed-${index}`,title:`Meeting ${index}`,start:new Date(Date.parse('2026-12-04T20:00:00Z')+index*1800000).toISOString(),end:new Date(Date.parse('2026-12-04T20:25:00Z')+index*1800000).toISOString(),calendarLabel:'Sam'}))
  ];
  return responses;
}

test('all-day-only manual and automatic turns retain timed rows, measurements and the next-meeting pulse in every view', async () => {
  for(const view of ['today','today-tomorrow','three-days','upcoming']) {
    const clock=createClock('2026-12-04T15:00:00Z','ocean',overflowingAllDayResponses(view),{display:true});await settle();
    const content=clock.element('#agenda-content'),rows=calendarRows(clock),work={...clock.work},replacements=content.replacements;
    assert.equal(rows.length,7);assert.equal(rows[0].classList.contains('is-starting-soon'),true);
    const pulseWrites=rows[0].classWrites,area=clock.element('.calendar-area');
    const footprint=['--all-day-rows','--all-day-footer-height'].map(name=>area.style.getPropertyValue(name));
    clock.intervals.find(interval=>interval.delay===20000).callback();
    assert.equal(clock.element('#all-day-list').children.length,3);
    assert.equal(clock.element('#all-day-pagination').querySelector('.page-count').textContent,'2 / 2');
    assert.deepEqual(calendarRows(clock),rows);assert.equal(content.replacements,replacements);assert.deepEqual(clock.work,work);
    assert.equal(rows[0].classWrites,pulseWrites,'pagination must not restart the existing reminder class');
    clock.element('#all-day-pagination').children[1].dispatchEvent(new Event('click'));
    assert.equal(clock.element('#all-day-list').children.length,8);
    assert.equal(clock.element('#all-day-pagination').querySelector('.page-count').textContent,'1 / 2');
    assert.deepEqual(calendarRows(clock),rows);assert.equal(content.replacements,replacements);assert.deepEqual(clock.work,work);
    assert.deepEqual(['--all-day-rows','--all-day-footer-height'].map(name=>area.style.getPropertyValue(name)),footprint);
    assert.match(clock.element('#all-day-list').children[0].children[1].textContent,/Alex/);
    // The fast path must still invalidate at a real timed-event boundary.
    clock.tick('2026-12-04T20:00:00Z');
    assert.notEqual(calendarRows(clock)[0],rows[0]);assert.equal(calendarRows(clock)[0].classList.contains('is-current'),true);
    assert.ok(clock.work.eventRowMeasurements>work.eventRowMeasurements);
  }
});

test('simultaneous timed and all-day page turns reuse measured rows and show both correct pages', async () => {
  const clock=createClock('2026-12-04T15:00:00Z','ocean',overflowingAllDayResponses('today-tomorrow'),{display:true});
  clock.element('#agenda-content').clientHeight=240;await settle();
  const rows=calendarRows(clock),measurements=clock.work.eventRowMeasurements;
  clock.intervals.find(interval=>interval.delay===20000).callback();
  assert.notEqual(calendarRows(clock)[0],rows[0]);
  assert.equal(clock.work.eventRowMeasurements,measurements);
  assert.equal(clock.element('#all-day-list').children.length,3);
  assert.match(clock.element('#agenda-pagination').querySelector('.page-count').textContent,/^2 \/ /);
  assert.ok(allText(clock.element('#agenda-content')).includes('Meeting 2'));
});

test('timed page turns retain measured row identity through repeated manual and automatic wraps in every view', async () => {
  for(const view of ['today','today-tomorrow','three-days','upcoming']) {
    const responses=overflowingAllDayResponses(view);responses['/api/agenda'].events=responses['/api/agenda'].events.filter(event=>!event.allDay);
    const clock=createClock('2026-12-04T15:00:00Z','fui-cyan',responses,{display:true});clock.element('#agenda-content').clientHeight=240;await settle();
    const work={...clock.work},allDay=clock.element('#all-day-list').replacements,seen=new Map();
    const remember=()=>{for(const row of calendarRows(clock)){const title=row.querySelector('.event-title').textContent;if(seen.has(title))assert.equal(row,seen.get(title),`${view}: ${title} was rebuilt`);else seen.set(title,row);}};
    const total=Number(clock.element('#agenda-pagination').querySelector('.page-count').textContent.split('/')[1]);assert.ok(total>1);
    remember();clock.intervals.find(interval=>interval.delay===20000).callback();remember();assert.deepEqual(clock.work,work);
    for(let page=0;page<total*2;page++){clock.element('#agenda-pagination').children[3].dispatchEvent(new Event('click'));remember();assert.deepEqual(clock.work,work);}
    assert.equal(seen.size,7);assert.equal(clock.element('#all-day-list').replacements,allDay);
    clock.element('#agenda-pagination').children[1].dispatchEvent(new Event('click'));assert.deepEqual(clock.work,work);
    assert.ok([...seen.values()].some(row=>row.classList.contains('is-starting-soon')));
  }
});

test('unequal split-day page counts retain columns and leave a short pulsing column untouched', async () => {
  const responses=populatedResponses();responses['/api/state'].config.display.calendarView='three-days';
  responses['/api/agenda'].events=[1,3,7].flatMap((count,day)=>Array.from({length:count},(_,i)=>({id:`${day}-${i}`,title:`Day ${day} event ${i}`,start:`2026-12-0${4+day}T${String(10+i).padStart(2,'0')}:00:00-08:00`,end:`2026-12-0${4+day}T${String(10+i).padStart(2,'0')}:30:00-08:00`})));
  const clock=createClock('2026-12-04T15:00:00Z','fui-cyan',responses,{display:true});clock.element('#agenda-content').clientHeight=240;await settle();
  const content=clock.element('#agenda-content'),columns=content.children[0],firstList=columns.children[0].querySelector('.event-list'),firstRow=firstList.children[0];
  const replacements=firstList.replacements,pulseWrites=firstRow.classWrites,work={...clock.work};
  assert.equal(firstRow.classList.contains('is-starting-soon'),true);
  for(let n=0;n<8;n++){
    assert.equal(content.children[0],columns);assert.equal(firstList.children[0],firstRow);assert.equal(firstList.replacements,replacements);assert.equal(firstRow.classWrites,pulseWrites);
    assert.match(columns.children[1].children[0].children[0].textContent,new RegExp(`${n%2+1}/2`));
    assert.match(columns.children[2].children[0].children[0].textContent,new RegExp(`${n%4+1}/4`));
    clock.intervals.find(interval=>interval.delay===20000).callback();assert.deepEqual(clock.work,work);
  }
});

test('cached pages invalidate on event content, calendar labels/colors, style, motion and geometry changes', async () => {
  for(const change of ['title','label','color','style','motion','width','height']){
    const responses=overflowingAllDayResponses('three-days');responses['/api/agenda'].events=responses['/api/agenda'].events.filter(event=>!event.allDay);
    const clock=createClock('2026-12-04T15:00:00Z','fui-cyan',responses,{display:true});const content=clock.element('#agenda-content');content.clientHeight=240;await settle();
    const initial=calendarRows(clock)[0],before=clock.work.eventRowMeasurements;
    if(['title','label','color'].includes(change)){
      responses['/api/agenda'].events[0][{title:'title',label:'calendarLabel',color:'color'}[change]]={title:'Updated title',label:'Updated label',color:'#abcdef'}[change];
      clock.streams.at(-1).emit('change',{domains:['calendar']});await clock.runTask('drainLiveChanges');await settle();
    }else{
      if(change==='style')clock.document.body.dataset.style='fui-amber';
      if(change==='motion')clock.document.body.dataset.motionLevel='subtle';
      if(change==='width')content.clientWidth=900;
      if(change==='height')content.clientHeight=400;
      clock.window.dispatchEvent(new CustomEvent('mirror-style-change'));
    }
    assert.equal(clock.work.eventRowMeasurements,before+7,change);assert.notEqual(calendarRows(clock)[0],initial,change);
    const updated=calendarRows(clock)[0],measured=clock.work.eventRowMeasurements;
    clock.intervals.find(interval=>interval.delay===20000).callback();clock.element('#agenda-pagination').children[1].dispatchEvent(new Event('click'));
    assert.equal(clock.work.eventRowMeasurements,measured);assert.equal(calendarRows(clock)[0],updated);
  }
});

test('all-day footprint changes remeasure timed capacity and clamp a no-longer-existing page', async () => {
  const responses=overflowingAllDayResponses('three-days');responses['/api/agenda'].events=responses['/api/agenda'].events.filter(event=>!event.allDay);
  const clock=createClock('2026-12-04T15:00:00Z','ocean',responses,{display:true});const content=clock.element('#agenda-content');content.clientHeight=240;await settle();
  for(let n=0;n<3;n++)clock.intervals.find(interval=>interval.delay===20000).callback();assert.equal(clock.element('#agenda-pagination').querySelector('.page-count').textContent,'4 / 4');
  const before=clock.work.eventRowMeasurements;responses['/api/agenda'].events.push(...Array.from({length:5},(_,i)=>({id:`new-all-${i}`,title:`All day ${i}`,allDay:true,start:'2026-12-04',end:'2026-12-05'})));
  // The DOM fixture models the resulting viewport separately; real CSS is checked in browser QA.
  content.clientHeight=400;await clock.runTask('refreshAgendaAtDeadline');await settle();
  assert.equal(clock.element('.calendar-area').style.getPropertyValue('--all-day-rows'),'2');assert.equal(clock.work.eventRowMeasurements,before+7);
  assert.equal(clock.element('#agenda-pagination').querySelector('.page-count').textContent,'2 / 2');assert.equal(calendarRows(clock).length,3);
});

test('event phase changes discard off-page cached rows and preserve current/next-meeting rules', async () => {
  const responses=overflowingAllDayResponses('today');responses['/api/agenda'].events=responses['/api/agenda'].events.filter(event=>!event.allDay);
  const clock=createClock('2026-12-04T19:59:10Z','fui-cyan',responses,{display:true});clock.element('#agenda-content').clientHeight=170;await settle();
  const first=calendarRows(clock)[0];clock.intervals.find(interval=>interval.delay===20000).callback();const before=clock.work.eventRowMeasurements;
  clock.tick('2026-12-04T20:00:00Z');assert.equal(clock.work.eventRowMeasurements,before+7);
  clock.element('#agenda-pagination').children[1].dispatchEvent(new Event('click'));assert.notEqual(calendarRows(clock)[0],first);assert.equal(calendarRows(clock)[0].classList.contains('is-current'),true);assert.equal(calendarRows(clock).some(row=>row.classList.contains('is-starting-soon')),false);
  clock.tick('2026-12-04T20:25:00Z');assert.equal(calendarRows(clock)[0].classList.contains('is-past'),true);assert.equal(calendarRows(clock)[1].classList.contains('is-starting-soon'),true);
});

test('sleep/wake with unchanged data preserves cached page while sleeping changes replace it once on wake', async () => {
  const responses=overflowingAllDayResponses('three-days');responses['/api/agenda'].events=responses['/api/agenda'].events.filter(event=>!event.allDay);
  const clock=createClock('2026-12-04T15:00:00Z','fui-cyan',responses,{display:true});clock.element('#agenda-content').clientHeight=240;await settle();clock.intervals.find(interval=>interval.delay===20000).callback();
  const rows=calendarRows(clock),work={...clock.work};clock.window.dispatchEvent(new CustomEvent('mirror-display-power',{detail:{awake:false}}));clock.setTime('2026-12-04T15:01:00Z');clock.intervals.find(interval=>interval.delay===20000).callback();
  clock.window.dispatchEvent(new CustomEvent('mirror-display-power',{detail:{awake:true}}));await settle();assert.deepEqual(calendarRows(clock),rows);assert.deepEqual(clock.work,work);assert.equal(clock.element('#agenda-pagination').querySelector('.page-count').textContent,'2 / 4');
  clock.window.dispatchEvent(new CustomEvent('mirror-display-power',{detail:{awake:false}}));responses['/api/agenda'].events[2].title='New while asleep';clock.streams.at(-1).emit('change',{domains:['calendar']});await clock.runTask('drainLiveChanges');await settle();assert.deepEqual(clock.work,work);
  clock.window.dispatchEvent(new CustomEvent('mirror-display-power',{detail:{awake:true}}));await settle();assert.equal(clock.work.eventRowMeasurements,work.eventRowMeasurements+7);assert.ok(allText(clock.element('#agenda-content')).includes('New while asleep'));assert.equal(clock.element('#agenda-pagination').querySelector('.page-count').textContent,'2 / 4');
});

test('account removal clears cached pages and restored calendar state cannot revive old rows', async () => {
  const responses=overflowingAllDayResponses('three-days');responses['/api/agenda'].events=responses['/api/agenda'].events.filter(event=>!event.allDay);
  const clock=createClock('2026-12-04T15:00:00Z','fui-cyan',responses,{display:true});clock.element('#agenda-content').clientHeight=240;await settle();const original=calendarRows(clock)[0];clock.intervals.find(interval=>interval.delay===20000).callback();
  responses['/api/state'].accounts[0].calendars[0].selected=false;clock.streams.at(-1).emit('change',{domains:['calendar']});await clock.runTask('drainLiveChanges');await settle();assert.equal(calendarRows(clock).length,0);assert.equal(clock.element('#agenda-pagination').children.length,0);
  responses['/api/agenda'].events[0].title='Replacement event';responses['/api/agenda'].stale=true;responses['/api/state'].accounts[0].calendars[0].selected=true;clock.streams.at(-1).emit('change',{domains:['calendar']});await clock.runTask('drainLiveChanges');await settle();
  assert.notEqual(calendarRows(clock)[0],original);assert.ok(allText(clock.element('#agenda-content')).includes('Replacement event'));assert.match(clock.element('#agenda-pagination').querySelector('.page-count').textContent,/^1 \/ /);
  assert.match(clock.element('#calendar-notice').textContent,/out of date/);
});

test('sleep keeps live notices without agenda reads, pagination or measurements; wake reads and renders the latest schedule once', async () => {
  const responses=overflowingAllDayResponses('today-tomorrow');
  responses['/api/state'].chores=Array.from({length:10},(_,index)=>({id:`chore-${index}`,title:`Chore ${index}`,done:false,repeat:'none'}));
  const clock=createClock('2026-12-04T15:00:00Z','ocean',responses,{display:true});clock.element('#agenda-content').clientHeight=240;await settle();
  const content=clock.element('#agenda-content'),chores=clock.element('#chore-list'),allDay=clock.element('#all-day-list');
  const originalRows=calendarRows(clock),originalChore=chores.children[0];
  clock.window.dispatchEvent(new CustomEvent('mirror-display-power',{detail:{awake:false}}));
  const before={content:content.replacements,chores:chores.replacements,allDay:allDay.replacements,...clock.work};
  const turns=clock.intervals.find(interval=>interval.delay===20000);
  assert.ok(clock.tasks().every(task=>task.callback.name!=='refreshAgendaAtDeadline'));
  for(const time of ['2026-12-04T15:00:20Z','2026-12-04T15:00:40Z','2026-12-04T15:01:00Z']){clock.setTime(time);turns.callback();}
  responses['/api/state'].chores[0].title='Updated while asleep';
  responses['/api/agenda'].events.find(event=>event.id==='timed-0').title='Updated meeting while asleep';
  responses['/api/agenda'].events.find(event=>event.id==='all-0').calendarLabel='Alex + Sam';
  const requests=clock.requests.length,stream=clock.streams.at(-1);
  stream.emit('change',{domains:['calendar','chores']});await clock.runTask('drainLiveChanges');await settle();
  clock.window.dispatchEvent(new CustomEvent('mirror-style-change'));
  assert.deepEqual({content:content.replacements,chores:chores.replacements,allDay:allDay.replacements,...clock.work},before);
  assert.deepEqual(calendarRows(clock),originalRows);assert.equal(chores.children[0],originalChore);
  assert.deepEqual(clock.requests.slice(requests).map(request=>request.path),['/api/state']);
  assert.equal(stream.closed,false);assert.equal(clock.streams.length,1);assert.equal(clock.document.hidden,false);
  assert.equal(clock.clockTasks().length,0);
  clock.window.dispatchEvent(new CustomEvent('mirror-display-power',{detail:{awake:true}}));
  await settle();
  assert.deepEqual(clock.requests.slice(requests).map(request=>request.path),['/api/state','/api/agenda']);
  assert.ok(allText(content).includes('Updated meeting while asleep'));assert.ok(allText(chores).includes('Updated while asleep'));
  assert.match(allDay.children[0].children[1].textContent,/Alex \+ Sam/);
  assert.equal(clock.element('#agenda-pagination').querySelector('.page-count').textContent,'1 / 4','sleep must not silently turn to a later timed page');
  assert.equal(clock.element('#all-day-pagination').querySelector('.page-count').textContent,'1 / 2');
  assert.equal(chores.replacements,before.chores+1);assert.equal(clock.work.eventRowCreations,before.eventRowCreations+7);
  assert.equal(clock.work.eventRowMeasurements,before.eventRowMeasurements+7);assert.equal(clock.clockTasks().length,1);
});

test('ordinary desktop controls still apply data and manual pagination if a backlight message arrives', async () => {
  const responses=overflowingAllDayResponses();const clock=createClock('2026-12-04T15:00:00Z','base-style-1',responses);await settle();
  clock.window.dispatchEvent(new CustomEvent('mirror-display-power',{detail:{awake:false}}));
  responses['/api/state'].chores[0].title='Editable preview';responses['/api/agenda'].events.find(event=>event.id==='timed-0').title='Preview meeting';
  clock.streams.at(-1).emit('change',{domains:['chores','calendar']});await clock.runTask('drainLiveChanges');await settle();
  assert.ok(allText(clock.element('#chore-list')).includes('Editable preview'));assert.ok(allText(clock.element('#agenda-content')).includes('Preview meeting'));
  clock.element('#all-day-pagination').children[3].dispatchEvent(new Event('click'));
  assert.equal(clock.element('#all-day-list').children.length,3);
});

test('wake across local midnight applies the next day and a recurring chore reveal without sleeping layout work', async () => {
  const responses=populatedResponses();
  responses['/api/agenda'].events=[
    {id:'old',title:'Previous day',start:'2026-12-04T20:00:00Z',end:'2026-12-04T21:00:00Z'},
    {id:'new',title:'New day',start:'2026-12-05T20:00:00Z',end:'2026-12-05T21:00:00Z'}
  ];
  const timer={id:'weekly',title:'Approaching weekly chore',done:true,repeat:'weekly',nextDueAt:'2026-12-06T08:00:00Z'};
  responses['/api/state'].chores=[timer];
  const clock=createClock('2026-12-05T07:59:30Z','ocean',responses,{display:true});await settle();
  assert.ok(allText(clock.element('#agenda-content')).includes('Previous day'));assert.equal(clock.element('#chore-list').children.length,0);
  clock.window.dispatchEvent(new CustomEvent('mirror-display-power',{detail:{awake:false}}));
  const work={...clock.work};clock.setTime('2026-12-05T08:00:01Z');
  clock.intervals.find(interval=>interval.delay===20000).callback();
  assert.deepEqual(clock.work,work);assert.equal(clock.element('#chore-list').children.length,0);
  clock.window.dispatchEvent(new CustomEvent('mirror-display-power',{detail:{awake:true}}));await settle();
  assert.ok(allText(clock.element('#agenda-content')).includes('New day'));assert.ok(!allText(clock.element('#agenda-content')).includes('Previous day'));
  assert.equal(clock.element('#chore-list').children.length,1);assert.equal(clock.element('#chore-list').children[0].classList.contains('waiting'),true);
  assert.equal(clock.work.eventRowCreations,work.eventRowCreations+1);assert.equal(clock.work.eventRowMeasurements,work.eventRowMeasurements+1);
  assert.equal(timer.done,true);assert.equal(timer.nextDueAt,'2026-12-06T08:00:00Z');assert.equal(clock.clockTasks().length,1);
});

test('Today + Tomorrow paginates overflowing rows through both day groups', async () => {
  const responses=populatedResponses();
  responses['/api/state'].config.display.calendarView='today-tomorrow';
  responses['/api/agenda'].events=Array.from({length:12},(_,index)=>({id:String(index),title:`Appointment ${index}`,start:`2026-12-0${index<6?4:5}T${String(16+index%6).padStart(2,'0')}:00:00Z`,end:`2026-12-0${index<6?4:5}T${String(17+index%6).padStart(2,'0')}:00:00Z`}));
  const clock=createClock('2026-12-04T15:00:00Z','fui-amber',responses,{display:true});
  clock.element('#agenda-content').clientHeight=240;await settle();
  assert.match(clock.element('#agenda-pagination').querySelector('.page-count').textContent,/1 \/ [2-9]/);
  const turn=clock.intervals.find(interval=>interval.delay===20000).callback;
  const seen=new Set();
  for(let index=0;index<12;index++){
    const columns=clock.element('#agenda-content').children[0].children;
    assert.deepEqual(columns.map(column=>column.children[0].textContent),['Today','Tomorrow'],'both days remain visible on every page');
    allText(clock.element('#agenda-content')).forEach(text=>seen.add(text));turn();
  }
  assert.ok(seen.has('Today'));assert.ok(seen.has('Tomorrow'));
  for(let index=0;index<12;index++)assert.ok(seen.has(`Appointment ${index}`));
});

test('a short Today column remains visible while Tomorrow pages independently', async () => {
  const responses=populatedResponses();
  responses['/api/state'].config.display.calendarView='today-tomorrow';
  responses['/api/agenda'].events=[
    {id:'today',title:'Only today',start:'2026-12-04T20:00:00Z',end:'2026-12-04T21:00:00Z'},
    ...Array.from({length:5},(_,index)=>({id:`tomorrow-${index}`,title:`Tomorrow ${index}`,start:`2026-12-05T${16+index}:00:00Z`,end:`2026-12-05T${17+index}:00:00Z`}))
  ];
  const clock=createClock('2026-12-04T15:00:00Z','fui-amber',responses,{display:true});
  clock.element('#agenda-content').clientHeight=240;await settle();
  const turn=clock.intervals.find(interval=>interval.delay===20000).callback,seen=new Set();
  for(let index=0;index<3;index++){
    const [today,tomorrow]=clock.element('#agenda-content').children[0].children;
    assert.ok(allText(today).includes('Only today'));
    assert.ok(!today.children[0].children[0].textContent.includes('/'),'one-page Today needs no page counter');
    assert.match(tomorrow.children[0].children[0].textContent,new RegExp(`${index+1}/3`));
    allText(tomorrow).forEach(text=>seen.add(text));turn();
  }
  for(let index=0;index<5;index++)assert.ok(seen.has(`Tomorrow ${index}`));
});

test('the date and seconds cross midnight together in the configured fallback time zone', () => {
  const clock = createClock('2027-01-01T07:59:59.900Z', 'ocean');
  assert.equal(clock.element('#mirror-date').textContent, 'Thursday, December 31');
  clock.tick('2027-01-01T08:00:00.002Z');
  assert.equal(clock.element('#clock-hours-minutes').textContent, '12:00');
  assert.equal(clock.element('#clock-period').textContent, 'AM');
  assert.equal(clock.element('#mirror-date').textContent, 'Friday, January 1');
  assert.equal(clock.seconds(), '00');
});

test('hidden and pagehide stop the scheduler; returning immediately refreshes both clocks', () => {
  const clock = createClock('2026-12-04T19:59:58.500Z');
  clock.document.hidden = true;
  clock.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(clock.clockTasks().length, 0);
  clock.setTime('2026-12-04T20:01:04.321Z');
  clock.document.hidden = false;
  clock.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(clock.element('#clock-hours-minutes').textContent, '12:01');
  assert.equal(clock.seconds(), '04');
  assert.equal(clock.clockTasks()[0].delay, 679);
  clock.window.dispatchEvent(new Event('pagehide'));
  assert.equal(clock.clockTasks().length, 0);
  clock.setTime('2026-12-04T20:02:09.010Z');
  clock.window.dispatchEvent(new Event('pageshow'));
  assert.equal(clock.element('#clock-hours-minutes').textContent, '12:02');
  assert.equal(clock.seconds(), '09');
  assert.equal(clock.clockTasks().length, 1);
});

test('inline seconds remain functional in every style, motion preference and editing state', () => {
  const clock = createClock('2026-12-04T19:59:57.500Z');
  const states = [
    () => { clock.dialog.open = true; },
    () => { clock.document.body.dataset.motion = 'off'; },
    () => { clock.reduced.matches = true; },
    () => { clock.document.body.dataset.motionLevel = 'subtle'; },
    () => { clock.document.body.dataset.style = 'base-style-1'; },
    () => { clock.document.body.dataset.style = 'ocean'; },
    () => { clock.document.body.classList.toggle('style-motion-active', false); }
  ];
  states.forEach((change, index) => {
    change(); clock.flushObservers();
    clock.tick(`2026-12-04T20:00:${String(index).padStart(2, '0')}.010Z`);
    assert.equal(clock.seconds(), String(index).padStart(2, '0'));
    assert.equal(clock.element('#clock-hours-minutes').textContent, '12:00');
    assert.equal(clock.clockTasks().length, 1);
  });
});

test('weather classification still updates independently of the removed dial', () => {
  const clock=createClock('2026-12-04T19:59:10Z');
  const condition=clock.element('#weather-condition'),symbol=clock.element('#weather-symbol');
  condition.textContent='Clear sky';clock.flushObservers();assert.equal(symbol.dataset.fuiWeather,'sun');
  condition.textContent='Rain showers';clock.flushObservers();assert.equal(symbol.dataset.fuiWeather,'rain');
  condition.textContent='Thunderstorm';clock.flushObservers();assert.equal(symbol.dataset.fuiWeather,'storm');
});

test('full-day absences never become current or pulsing and do not suppress the next real meeting',async()=>{
  const responses=populatedResponses();responses['/api/state'].config.display.calendarView='today-tomorrow';
  const calendar={id:'c',summary:'Family',timeZone:'America/Los_Angeles'};
  responses['/api/agenda'].events=[
    normalizeEvent({id:'absence',summary:'Absence',eventType:'outOfOffice',start:{dateTime:'2026-12-04T00:00:00-08:00'},end:{dateTime:'2026-12-06T00:00:00-08:00'}},calendar),
    normalizeEvent({id:'holiday',summary:'Holiday',start:{date:'2026-12-04'},end:{date:'2026-12-05'}},calendar),
    normalizeEvent({id:'next',summary:'Next meeting',start:{dateTime:'2026-12-04T12:00:00-08:00'},end:{dateTime:'2026-12-04T13:00:00-08:00'}},calendar)
  ];
  const clock=createClock('2026-12-04T19:00:00Z','ocean',responses,{display:true});await settle();
  assert.equal(clock.element('#all-day-list').children.length,2);
  assert.ok(clock.element('#all-day-list').children.every(row=>!row.classList.contains('is-current')&&!row.classList.contains('is-starting-soon')));
  const rows=calendarRows(clock);assert.equal(rows.length,1);
  assert.equal(rows[0].querySelector('.event-title').textContent,'Next meeting');
  assert.equal(rows[0].classList.contains('is-starting-soon'),true);
  clock.tick('2026-12-04T20:00:00Z');
  assert.equal(calendarRows(clock)[0].classList.contains('is-current'),true);
  assert.equal(calendarRows(clock)[0].classList.contains('is-starting-soon'),false);
});

test('a real overnight meeting keeps its current state and a separate compact Continues label',async()=>{
  const responses=populatedResponses();responses['/api/state'].config.display.calendarView='today-tomorrow';
  responses['/api/agenda'].events=[normalizeEvent({id:'night',summary:'Overnight work',start:{dateTime:'2026-12-03T23:30:00-08:00'},end:{dateTime:'2026-12-04T01:30:00-08:00'}},{id:'c',summary:'Family',timeZone:'America/Los_Angeles'})];
  const clock=createClock('2026-12-04T08:30:00Z','ocean',responses,{display:true});await settle();
  const row=calendarRows(clock)[0],time=row.querySelector('.event-time');
  assert.equal(row.classList.contains('is-current'),true);
  assert.equal(time.textContent,'Continues');assert.equal(time.classList.contains('continues'),true);assert.equal(time.classList.contains('all-day'),false);
  assert.equal(clock.element('#all-day-list').children.length,0);
});
