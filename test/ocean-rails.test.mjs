import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
const source = readFileSync(new URL('../public/styles/fui-rails.js', import.meta.url), 'utf8');
const cropBody = source.match(/    function oceanCrop\(rectangle\) \{([\s\S]*?)\n    \}/)?.[1];
const updateBody = source.match(/    function updateOceanStrips\(\) \{([\s\S]*?)\n    \}/)?.[1];
assert.ok(cropBody && updateBody);
const identity = {a:1,b:0,c:0,d:1,e:0,f:0};
function element(attributes = {}) {
  const values = new Map(), priorities = new Map();
  return {attributes:{...attributes}, paint:{display:'inline',opacity:'1',transform:'none'},
    getAttribute(name){return this.attributes[name] ?? null;},
    setAttribute(name,value){this.attributes[name]=String(value);},
    removeAttribute(name){delete this.attributes[name];},
    getScreenCTM(){return identity;},
    style:{getPropertyValue:name=>values.get(name)||'',getPropertyPriority:name=>priorities.get(name)||'',setProperty(name,value,priority=''){values.set(name,value);priorities.set(name,priority);},removeProperty(name){values.delete(name);priorities.delete(name);}}
  };
}
function fixture() {
  const svg = element({'data-local-ocean-rails':''});
  const panels = ['calendar','chores'].map((name,index) => {
    const group = element();
    const rect = element({x:'53',y:index?'1357':'181',width:'974',height:index?'424':'1150',rx:index?'25':'27',pathLength:'1000'});
    rect.parentElement=group;
    rect.paint={strokeDasharray:'185px, 815px',strokeDashoffset:'0px',fill:'none',vectorEffect:'none',transform:'none',filter:'none',clipPath:'none',strokeWidth:'1.8px',getPropertyValue:()=> 'none'};
    rect.getTotalLength=()=>index?2753.1025390625:4201.6708984375;
    const strip=element(), clone=element();
    // Reproduce the discovered grid-area shift and CSS layout quantization.
    strip.getBoundingClientRect=()=>({left:parseFloat(strip.style.left)+(index?16:0),top:parseFloat(strip.style.top),width:Math.floor(parseFloat(strip.style.width)*64)/64,height:parseFloat(strip.style.height)});
    clone.getScreenCTM=()=>{const b=strip.getBoundingClientRect(),[x,y,w,h]=strip.getAttribute('viewBox').split(' ').map(Number);return {a:b.width/w,b:0,c:0,d:b.height/h,e:b.left-x*b.width/w,f:b.top-y*b.height/h};};
    const hidden=()=>{const e=element();e.paint.display='none';return e;};
    return {name,rectangles:[hidden(),rect,hidden()],oceanStrip:strip,oceanRectangle:clone};
  });
  const getComputedStyle = node => node.paint;
  const oceanCrop = new Function('getComputedStyle',`return function(rectangle){${cropBody}}`)(getComputedStyle);
  const document={body:{dataset:{style:'ocean'}}};
  const update = new Function('svg','panels','oceanPanels','document','getComputedStyle','oceanCrop',`return function(){${updateBody}}`)(svg,panels,panels,document,getComputedStyle,oceanCrop);
  return {svg,panels,document,update,oceanCrop};
}
test('valid Ocean paths preserve geometry, correct grid offset, and select small SVGs', () => {
  const f=fixture();f.update();
  assert.equal(f.svg.getAttribute('data-local-ocean-rails'),'');
  assert.equal(f.svg.style.getPropertyValue('display'),'');
  for(const panel of f.panels){
    for(const key of ['x','y','width','height','rx'])assert.equal(panel.oceanRectangle.getAttribute(key),panel.rectangles[1].getAttribute(key));
    assert.equal(panel.oceanStrip.style.getPropertyValue('display'),'');
    const crop=f.oceanCrop(panel.rectangles[1]),box=panel.oceanStrip.getBoundingClientRect();
    assert.equal(box.left,crop.x);assert.equal(box.top,crop.y);
    assert.ok(Math.abs(box.width-crop.width)<.02);
    assert.deepEqual(panel.oceanRectangle.getScreenCTM(),identity);
  }
});
test('unsupported dash or corner-spanning stroke keeps original SVG and restores temporary display styles', () => {
  for(const mutate of [f=>{f.panels[0].rectangles[1].paint.strokeDashoffset='-60px';},f=>{f.panels[1].rectangles[1].getTotalLength=()=>6000;}]){
    const f=fixture();f.svg.style.setProperty('display','inline','important');mutate(f);f.update();
    assert.equal(f.svg.getAttribute('data-local-ocean-rails'),null);
    assert.equal(f.svg.style.getPropertyValue('display'),'inline');
    assert.equal(f.svg.style.getPropertyPriority('display'),'important');
    for(const panel of f.panels)assert.equal(panel.oceanStrip.style.getPropertyValue('display'),'');
  }
});
test('switching to another style only restores its original SVG', () => {
  const f=fixture();f.update();f.document.body.dataset.style='fui-cyan';f.update();
  assert.equal(f.svg.getAttribute('data-local-ocean-rails'),null);
  assert.equal(f.svg.style.getPropertyValue('display'),'');
});
test('unexpected transformed SVG or visible extra rail falls back without hiding artwork', () => {
  const transformed=fixture();transformed.svg.getScreenCTM=()=>({...identity,b:.1});transformed.update();
  assert.equal(transformed.svg.getAttribute('data-local-ocean-rails'),null);
  const visible=fixture();visible.panels[0].rectangles[0].paint.display='inline';visible.update();
  assert.equal(visible.svg.getAttribute('data-local-ocean-rails'),null);
});
