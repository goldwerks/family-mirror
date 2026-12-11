const fs = require('fs');
const vm = require('vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync(__dirname + '/native-ui-bridge.js', 'utf8');
function fixture(delayedBody = false, optedIn = true, origin = 'http://127.0.0.1:8792') {
  const events = new Map(), tasks = [], messages = [], observers = [];
  const active = new Set();
  const body = {dataset:{style:'base-style-1',motion:'on',motionLevel:'lively'},classList:{contains:x=>active.has(x)}};
  const document = {body:delayedBody?null:body,hidden:false,dialog:false,
    querySelector:s=>s==='dialog[open]'&&document.dialog?{}:null,
    querySelectorAll:()=>[{}],addEventListener:(n,f)=>events.set('document:'+n,f)};
  const reduced = {matches:false,addEventListener:(n,f)=>events.set('reduced:'+n,f)};
  const window = {webkit:{messageHandlers:{nativeOcean:{postMessage:v=>messages.push(JSON.parse(JSON.stringify(v)))}}},
    addEventListener:(n,f)=>events.set('window:'+n,f)};
  class Observer {constructor(f){this.f=f;observers.push(this)} observe(target,options){this.target=target;this.options=options} disconnect(){this.off=true}}
  const context = {window,document,location:{origin,href:origin+'/?nativeVideo='+(optedIn?'1':'0')},URL,
    matchMedia:()=>reduced,MutationObserver:Observer,queueMicrotask:f=>tasks.push(f)};
  vm.runInNewContext(source,context);
  const flush=()=>{for(let guard=0;tasks.length;guard++){assert(guard<20);tasks.shift()()}};
  const event=(name,detail)=>{events.get(name)?.({detail});flush()};
  const mutation=()=>{for(const observer of [...observers])if(!observer.off)observer.f([]);flush()};
  return {body,document,active,reduced,messages,observers,flush,event,mutation};
}
const nativeStyles = ['ocean','cyberpunk-retro','digital-rise','deep-sea','aquarium'];
for (const style of nativeStyles) {
  const f=fixture(); f.flush(); assert.equal(f.messages.length,1);assert.equal(f.messages[0].active,false);
  f.body.dataset.style=style;f.active.add('style-motion-active');f.mutation();assert.equal(f.messages.at(-1).active,true);
  assert.equal(f.messages.at(-1).style,style);
  assert.deepEqual(Object.keys(f.messages.at(-1)).sort(),['version','style','motionEnabled','motionLevel','awake','visible','reduced','dialogOpen','active','rate'].sort(), 'no URI/media input in bridge contract');
  const count=f.messages.length;f.mutation();assert.equal(f.messages.length,count);
  f.body.dataset.motionLevel='subtle';f.mutation();assert.equal(f.messages.at(-1).rate,.7);
  f.event('window:mirror-display-power',{awake:false});assert.equal(f.messages.at(-1).active,false);
  f.event('window:mirror-display-power',{awake:true});assert.equal(f.messages.at(-1).active,true);
  f.document.dialog=true;f.mutation();assert.equal(f.messages.at(-1).active,false);
  f.document.dialog=false;f.mutation();assert.equal(f.messages.at(-1).active,true);
  f.document.hidden=true;f.event('document:visibilitychange');assert.equal(f.messages.at(-1).active,false);
  f.document.hidden=false;f.event('document:visibilitychange');assert.equal(f.messages.at(-1).active,true);
  f.reduced.matches=true;f.event('reduced:change');assert.equal(f.messages.at(-1).active,false);
  f.reduced.matches=false;f.event('reduced:change');assert.equal(f.messages.at(-1).active,true);
  f.body.dataset.motion='off';f.mutation();assert.equal(f.messages.at(-1).active,false);
  f.body.dataset.motion='on';f.mutation();assert.equal(f.messages.at(-1).active,true);
  f.active.delete('style-motion-active');f.mutation();assert.equal(f.messages.at(-1).active,false);
  f.active.add('style-motion-active');f.mutation();assert.equal(f.messages.at(-1).active,true);
  f.event('window:pagehide');assert.equal(f.messages.at(-1).active,false);
  f.event('window:pageshow');assert.equal(f.messages.at(-1).active,true);
  for (const other of nativeStyles.filter(value=>value!==style)) {
    f.body.dataset.style=style;f.event('window:mirror-style-change');
    const beforeSwitch=f.messages.length;
    f.body.dataset.style=other;f.event('window:mirror-style-change');
    assert.equal(f.messages.length,beforeSwitch+1);assert.equal(f.messages.at(-1).style,other);assert.equal(f.messages.at(-1).active,true);
  }
  for (const nonNative of ['base-style-1','fui-cyan','fui-cinematic','fui-amber','https://example.test/video.mp4','ocean ! fakesink']) {
    f.body.dataset.style=nonNative;f.mutation();assert.equal(f.messages.at(-1).active,false);
  }
}
let f=fixture(true);assert.equal(f.messages.length,0);f.document.body=f.body;f.mutation();assert.equal(f.body.dataset.nativeVideo,'1');assert.equal(f.messages.length,1);
f=fixture(false,false);f.flush();assert.equal(f.messages.length,0);assert.equal(f.observers.length,0);
for (const origin of ['http://127.0.0.1:8793','https://127.0.0.1:8792','http://localhost:8792','https://example.test']) {
  f=fixture(false,true,origin);f.flush();assert.equal(f.messages.length,0);assert.equal(f.observers.length,0);
}
console.log('PASS: Ocean, Cyberpunk, Digital Rise, Deep Sea and Aquarium startup/deduplication, all native style transitions, rates, power/dialog/motion/visibility/reduced/page lifecycle, no media URI contract, and exact-origin/opt-in gates');
