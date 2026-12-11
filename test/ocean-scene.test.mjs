import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {getEventListeners} from 'node:events';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/styles/ocean-scene.js', import.meta.url), 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));

function createScene() {
  const plays = [], observers = [], timers = new Map();
  let clock = 0, nextTimer = 1;
  function advance(ms) {
    const target = clock + ms;
    while (true) {
      const due = [...timers].filter(([,t]) => t.at <= target).sort((a,b) => a[1].at - b[1].at)[0];
      if (!due) break;
      clock = due[1].at; timers.delete(due[0]); due[1].callback();
    }
    clock = target;
  }
  class Element extends EventTarget {
    children = [];
    attributes = new Map();
    classes = new Set();
    classList = {
      contains: name => this.classes.has(name),
      toggle: (name, enabled = !this.classes.has(name)) => { enabled ? this.classes.add(name) : this.classes.delete(name); return enabled; }
    };
    setAttribute(name, value) { this.attributes.set(name, value); }
    hasAttribute(name) { return this.attributes.has(name) || (name === 'src' && Boolean(this.src)); }
    append(child) { this.children.push(child); }
    prepend(child) { this.children.unshift(child); }
  }
  class Video extends Element {
    paused = true;
    ended = false;
    readyState = 4;
    error = null;
    loads = 0;
    seekRequests = [];
    _currentTime = 0;
    currentSrc = '';
    get currentTime() { return this._currentTime; }
    set currentTime(value) { this._currentTime = value; this.ended = false; this.seekRequests.push(value); }
    finish() { this._currentTime = 20; this.ended = true; this.paused = true; this.dispatchEvent(new Event('ended')); }
    pause() { this.paused = true; }
    load() { this.loads++; this.paused = true; this.ended = false; this._currentTime = 0; this.error = null; this.dispatchEvent(new Event('emptied')); }
    play() {
      this.paused = false;
      return new Promise((resolve, reject) => {
        plays.push({resolve: () => { this.currentSrc = new URL(this.src,'http://localhost/').href; this.dispatchEvent(new Event('playing')); resolve(); }, reject: name => { this.paused = true; reject(Object.assign(new Error(name), {name})); }});
      });
    }
  }
  const display = new Element(), classes = new Set(['style-motion-active']);
  const document = new EventTarget();
  document.hidden = false;
  document.body = {
    dataset: {style: 'ocean', motion: 'on', motionLevel: 'lively'},
    classList: {contains: name => classes.has(name)}
  };
  document.querySelector = selector => selector === '.mirror-display' ? display : null;
  document.createElement = name => name === 'video' ? new Video() : new Element();
  const window = new EventTarget(), reduced = new EventTarget();
  reduced.matches = false;
  vm.runInNewContext(source, {
    document, window, URL,
    performance: {now: () => clock},
    setTimeout: (callback, delay) => { const id = nextTimer++; timers.set(id, {callback, at:clock + delay}); return id; },
    clearTimeout: id => timers.delete(id),
    location:{href:'http://localhost/'}, matchMedia: () => reduced,
    MutationObserver: class { constructor(callback) { observers.push(callback); } observe() {} }
  }, {filename: 'ocean-scene.js'});
  return {
    document, window, reduced, classes, plays, timers, advance,
    video: display.children[0].children[0], scene:display.children[0],
    sync() { observers.forEach(callback => callback()); }
  };
}

test('a pending Ocean play restarts once after quick pause/resume transitions',async()=>{
  const transitions = {
    style: (scene, active) => { scene.document.body.dataset.style = active ? 'ocean' : 'base-style-1'; scene.sync(); },
    motion: (scene, active) => { scene.document.body.dataset.motion = active ? 'on' : 'off'; scene.sync(); },
    dialog: (scene, active) => { active ? scene.classes.add('style-motion-active') : scene.classes.delete('style-motion-active'); scene.sync(); },
    visibility: (scene, active) => { scene.document.hidden = !active; scene.document.dispatchEvent(new Event('visibilitychange')); },
    reduced: (scene, active) => { scene.reduced.matches = !active; scene.reduced.dispatchEvent(new Event('change')); },
    page: (scene, active) => { scene.window.dispatchEvent(new Event(active ? 'pageshow' : 'pagehide')); }
  };
  for (const [name, transition] of Object.entries(transitions)) {
    const scene = createScene();
    assert.equal(scene.plays.length, 1);
    transition(scene, false);
    assert.equal(scene.video.paused, true, name);
    transition(scene, true);
    scene.sync(); scene.sync();
    assert.equal(scene.plays.length, 1, `${name}: wait for the interrupted promise`);
    scene.plays[0].reject('AbortError');
    await settle();
    assert.equal(scene.plays.length, 2, `${name}: exactly one queued restart`);
    assert.equal(scene.video.paused, false, name);
    scene.plays[1].resolve();
    await settle();
    scene.sync();
    assert.equal(scene.plays.length, 2, `${name}: playing does not spawn more requests`);
  }
});

test('only a playing frame from the exact baked asset suppresses the live tint',async()=>{
  const s=createScene();
  assert.equal(s.video.src,'/media/ocean-tint-baked-half-blur25.mp4');
  assert.equal(s.scene.classList.contains('has-video-frame'),false);
  assert.equal(s.scene.classList.contains('has-baked-tint'),false);
  s.plays[0].resolve();await settle();
  assert.equal(s.scene.classList.contains('has-video-frame'),true);
  assert.equal(s.scene.classList.contains('has-baked-tint'),true);
  s.document.body.dataset.motion='off';s.sync();
  assert.equal(s.video.paused,true);
  assert.equal(s.scene.classList.contains('has-baked-tint'),true,'the retained baked frame still needs no extra tint');
  for(const source of ['http://localhost/media/ocean.mp4','http://example.invalid/media/ocean-tint-baked-half-blur25.mp4','http://localhost/media/ocean-tint-baked-half-blur25.mp4?other=1']){
    s.video.dispatchEvent(new Event('emptied'));
    assert.equal(s.scene.classList.contains('has-video-frame'),false);
    assert.equal(s.scene.classList.contains('has-baked-tint'),false);
    s.video.currentSrc=source;s.video.dispatchEvent(new Event('playing'));
    assert.equal(s.scene.classList.contains('has-video-frame'),true);
    assert.equal(s.scene.classList.contains('has-baked-tint'),false,source);
  }
});

test('decode errors and emptied media restore the original poster/tint without retrying',async()=>{
  for(const event of ['error','emptied']){
    const s=createScene();s.plays[0].resolve();await settle();
    assert.equal(s.scene.classList.contains('has-baked-tint'),true);
    s.video.dispatchEvent(new Event(event));await settle();
    assert.equal(s.scene.classList.contains('has-video-frame'),false,event);
    assert.equal(s.scene.classList.contains('has-baked-tint'),false,event);
    assert.equal(s.video.poster,'/media/ocean-poster.jpg');
    assert.equal(s.plays.length,1,'no error retry timer or loop');
  }
});

test('playback failures do not retry themselves and a newer pause cancels a queued restart',async()=>{
  for (const error of ['NotAllowedError', 'NotSupportedError', 'NetworkError']) {
    const scene = createScene();
    scene.plays[0].reject(error);
    await settle(); await settle();
    assert.equal(scene.plays.length, 1, `${error}: retain the poster without a retry loop`);
  }
  const scene = createScene();
  scene.document.body.dataset.motion = 'off'; scene.sync();
  scene.document.body.dataset.motion = 'on'; scene.sync();
  scene.document.body.dataset.motion = 'off'; scene.sync();
  scene.plays[0].reject('AbortError');
  await settle();
  assert.equal(scene.plays.length, 1, 'the latest inactive state cancels the queued restart');
  scene.document.body.dataset.motion = 'on'; scene.sync();
  assert.equal(scene.plays.length, 2);
  scene.plays[1].reject('NetworkError');
  await settle(); await settle();
  assert.equal(scene.plays.length, 2, 'a restarted playback failure does not retry itself');
});

test('pagehide prevents restart until pageshow even when document visibility still says visible',async()=>{
  const scene = createScene();
  scene.window.dispatchEvent(new Event('pagehide'));
  assert.equal(scene.video.paused, true);
  scene.sync();
  scene.document.dispatchEvent(new Event('visibilitychange'));
  scene.plays[0].reject('AbortError');
  await settle();
  scene.sync();
  assert.equal(scene.plays.length, 1);
  scene.window.dispatchEvent(new Event('pageshow'));
  assert.equal(scene.plays.length, 2);
  scene.plays[1].resolve();
  await settle();
  assert.equal(scene.video.paused, false);
});

test('Ocean replays only after ended and keeps the existing frame and baked tint',async()=>{
  const s=createScene();s.plays[0].resolve();await settle();
  assert.equal(s.video.loop,false);
  s.video.currentTime=17.2;
  s.video.dispatchEvent(new Event('timeupdate'));s.sync();await settle();
  assert.equal(s.plays.length,1,'no early reset based on time or an ordinary sync');
  assert.equal(s.video.currentTime,17.2);
  s.video.finish();
  assert.equal(s.plays.length,2);
  assert.equal(s.video.currentTime,0);
  assert.equal(s.scene.classList.contains('has-video-frame'),true);
  assert.equal(s.scene.classList.contains('has-baked-tint'),true);
  assert.equal(s.video.src,'/media/ocean-tint-baked-half-blur25.mp4');
  s.sync();s.video.dispatchEvent(new Event('ended'));
  assert.equal(s.plays.length,2,'an unresolved restart cannot spawn another play');
  s.plays[1].resolve();await settle();s.video.finish();
  assert.equal(s.plays.length,3,'subsequent completed clips also restart');
  s.plays[2].resolve();await settle();
});

test('ended cannot restart an inactive scene; resume installs one listener and restarts once',async()=>{
  const transitions={
    style:(s,on)=>{s.document.body.dataset.style=on?'ocean':'base-style-1';s.sync();},
    motion:(s,on)=>{s.document.body.dataset.motion=on?'on':'off';s.sync();},
    powerOrDialog:(s,on)=>{on?s.classes.add('style-motion-active'):s.classes.delete('style-motion-active');s.sync();},
    visibility:(s,on)=>{s.document.hidden=!on;s.document.dispatchEvent(new Event('visibilitychange'));},
    reduced:(s,on)=>{s.reduced.matches=!on;s.reduced.dispatchEvent(new Event('change'));},
    page:(s,on)=>{s.window.dispatchEvent(new Event(on?'pageshow':'pagehide'));}
  };
  for(const [name,transition] of Object.entries(transitions)){
    const s=createScene();s.plays[0].resolve();await settle();
    assert.equal(getEventListeners(s.video,'ended').length,1,name);
    transition(s,false);
    assert.equal(getEventListeners(s.video,'ended').length,0,`${name}: inactive listener removed`);
    s.video.finish();await settle();
    assert.equal(s.plays.length,1,`${name}: no inactive restart`);
    assert.equal(s.video.currentTime,20,`${name}: no inactive seek`);
    transition(s,true);s.sync();s.sync();
    assert.equal(getEventListeners(s.video,'ended').length,1,`${name}: no duplicate listener`);
    assert.equal(s.plays.length,2,`${name}: exactly one resumed play`);
    assert.equal(s.video.currentTime,0,name);
    s.plays[1].resolve();await settle();
  }
});

test('an ended restart failure stays stopped and sleep interrupts a pending restart',async()=>{
  for(const error of ['NotAllowedError','NotSupportedError','NetworkError']){
    const s=createScene();s.plays[0].resolve();await settle();s.video.finish();
    s.plays[1].reject(error);await settle();await settle();
    assert.equal(s.plays.length,2,`${error}: no automatic failure retry`);
  }
  const s=createScene();s.plays[0].resolve();await settle();s.video.finish();
  s.classes.delete('style-motion-active');s.sync();
  s.plays[1].resolve();await settle();
  assert.equal(s.video.paused,true,'a late fulfilled restart stays paused while asleep');
  assert.equal(s.plays.length,2);
  assert.equal(getEventListeners(s.video,'ended').length,0);
});

test('ended while the previous play promise settles queues just one replay',async()=>{
  const s=createScene();s.video.finish();
  assert.equal(s.plays.length,1);
  s.plays[0].resolve();await settle();
  assert.equal(s.plays.length,2);
  assert.equal(s.video.currentTime,0);
  s.plays[1].resolve();await settle();
  assert.equal(s.plays.length,2);
});

test('advancing playback, loop wraps and short stalls do not invoke recovery',async()=>{
  const s=createScene();s.plays[0].resolve();await settle();
  for(const time of [5,10,15,19.9,.2,5,10,15,.3]){
    s.video._currentTime=time;s.advance(5000);await settle();
  }
  assert.equal(s.plays.length,1);
  s.advance(10000);await settle();
  assert.equal(s.plays.length,1,'two unchanged checks are tolerated');
  s.video._currentTime=4;s.advance(5000);await settle();
  assert.equal(s.plays.length,1,'progress before threshold clears the stall');
  assert.equal(s.video.loads,0);
  assert.equal(s.timers.size,1,'one low-frequency timer');
});

test('a falsely playing frozen clock gets pause/play before a bounded load fallback',async()=>{
  const s=createScene();s.plays[0].resolve();await settle();
  s.advance(15000);await settle();
  assert.equal(s.plays.length,2,'first recovery is one pause/play');
  assert.equal(s.video.loads,0);
  s.plays[1].resolve();await settle();
  s.advance(25000);await settle();
  assert.equal(s.plays.length,2,'cooldown prevents premature second recovery');
  s.advance(5000);await settle();
  assert.equal(s.plays.length,3);
  assert.equal(s.video.loads,1,'only the second attempt rebuilds the resource');
  s.plays[2].resolve();await settle();
  s.advance(300000);await settle();
  s.sync();await settle();
  assert.equal(s.plays.length,3,'a permanently stalled resource cannot reset endlessly');
  assert.equal(s.video.loads,1);
  assert.equal(s.timers.size,1);
});

test('sustained real progress re-arms recovery; playing events alone do not',async()=>{
  const s=createScene();s.plays[0].resolve();await settle();
  s.advance(15000);s.plays[1].resolve();await settle();
  for(let i=0;i<7;i++){
    s.video._currentTime=(i*5+1)%20;s.advance(5000);await settle();
  }
  s.advance(15000);await settle();
  assert.equal(s.plays.length,3);
  assert.equal(s.video.loads,0,'successful movement restores pause/play as first recovery');
  s.plays[2].resolve();await settle();
  for(let i=0;i<6;i++){
    s.video.dispatchEvent(new Event('playing'));s.advance(5000);await settle();
  }
  assert.equal(s.video.loads,1,'playing without clock movement cannot replenish the budget');
});

test('all inactive transitions stop checks and late play settlement cannot wake the scene',async()=>{
  const transitions={
    style:s=>{s.document.body.dataset.style='base-style-1';s.sync();},
    motion:s=>{s.document.body.dataset.motion='off';s.sync();},
    power:s=>{s.classes.delete('style-motion-active');s.sync();},
    visibility:s=>{s.document.hidden=true;s.document.dispatchEvent(new Event('visibilitychange'));},
    reduced:s=>{s.reduced.matches=true;s.reduced.dispatchEvent(new Event('change'));},
    page:s=>{s.window.dispatchEvent(new Event('pagehide'));}
  };
  for(const [name,inactivate] of Object.entries(transitions)){
    const s=createScene();s.plays[0].resolve();await settle();
    s.advance(15000);assert.equal(s.plays.length,2,name);
    inactivate(s);
    assert.equal(s.timers.size,0,name);
    s.plays[1].resolve();await settle();s.advance(300000);await settle();
    assert.equal(s.video.paused,true,name);
    assert.equal(s.plays.length,2,name);
    assert.equal(s.video.loads,0,name);
    assert.equal(s.timers.size,0,name);
  }
});

test('failed recovery promises and media errors do not initiate automatic reloads',async()=>{
  for(const name of ['NotAllowedError','NetworkError','NotSupportedError']){
    const s=createScene();s.plays[0].resolve();await settle();s.advance(15000);
    s.plays[1].reject(name);await settle();s.advance(300000);s.sync();await settle();
    assert.equal(s.plays.length,2,name);
    assert.equal(s.video.loads,0,name);
    assert.equal(s.timers.size,0,name);
  }
  const s=createScene();s.plays[0].resolve();await settle();
  s.video.error={code:3};s.video.dispatchEvent(new Event('error'));
  s.video.paused=true;s.sync();
  s.advance(300000);await settle();
  assert.equal(s.plays.length,1);
  assert.equal(s.video.loads,0);
  assert.equal(s.timers.size,0);
});

test('a pending old recovery play cannot interfere after the fallback creates a new request',async()=>{
  const s=createScene();s.plays[0].resolve();await settle();
  s.advance(15000);await settle();
  assert.equal(s.plays.length,2);
  s.advance(30000);await settle();
  assert.equal(s.plays.length,3,'an unresolved recovery promise does not prevent the bounded fallback');
  assert.equal(s.video.loads,1);
  s.plays[1].reject('AbortError');await settle();
  // The fake rejected old request marks paused, as a pause transition can.
  // Its finally must not clear the newer playPending or launch another play.
  s.sync();await settle();
  assert.equal(s.plays.length,3);
  s.plays[2].resolve();await settle();
  assert.equal(s.plays.length,3);
});

test('normal ended replay still works after a recovered stall',async()=>{
  const s=createScene();s.plays[0].resolve();await settle();
  s.advance(15000);s.plays[1].resolve();await settle();
  s.video._currentTime=10;s.advance(5000);await settle();
  s.video.finish();s.sync();await settle();
  assert.equal(s.plays.length,3);
  assert.equal(s.video.currentTime,0);
  assert.equal(s.video.loads,0);
  assert.equal(getEventListeners(s.video,'ended').length,1);
  s.plays[2].resolve();await settle();
});
