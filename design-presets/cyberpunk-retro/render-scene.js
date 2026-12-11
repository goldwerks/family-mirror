/* Original procedural landscape artwork. No external textures or footage.
   Camera travels forwards through a periodic height field, never reverses.
   Pure black sky/faces; selective ridge bloom is baked into the wire strokes. */
(() => {
  'use strict';
  const W=540, H=960, FPS=24, DURATION=16, PERIOD=560, STEP=28, TAU=Math.PI*2;
  const clamp=(n,a=0,b=1)=>Math.max(a,Math.min(b,n));
  const smooth=n=>{n=clamp(n);return n*n*(3-2*n);};
  const mix=(a,b,t)=>a.map((v,i)=>Math.round(v+(b[i]-v)*t));
  const color=(rgb,a)=>`rgba(${rgb.join(',')},${clamp(a)})`;
  const CYAN=[47,176,187], BLUE=[65,91,170], MAGENTA=[160,59,159];

  function height(x,z) {
    const t=z/PERIOD*TAU;
    const valley=64*Math.sin(t)+24*Math.sin(t*2+.7);
    const lx=-340+62*Math.sin(t+.5), rx=370+74*Math.sin(t*2+.8);
    const left=(170+63*Math.sin(t+.9)+35*Math.cos(t*3))*Math.exp(-(((x-lx)/236)**2));
    const right=(198+67*Math.sin(t+2.2)+29*Math.cos(t*2+.3))*Math.exp(-(((x-rx)/244)**2));
    const outer=(260+65*Math.sin(t+1.1))*Math.exp(-(((Math.abs(x)-720)/270)**2));
    const valleyMask=smooth((Math.abs(x-valley)-26)/190);
    const detail=valleyMask*(12*Math.sin(x*.034+t*3)+9*Math.sin(x*.071-t*4)+5*Math.cos(x*.017+t*7));
    const floor=6+4*Math.sin(x*.023+t*2)+3*Math.cos(x*.039-t);
    return floor+(left+right)*(.28+.72*valleyMask)+outer+detail;
  }

  function render(ctx,seconds) {
    const phase=((seconds/DURATION)%1+1)%1, angle=phase*TAU;
    const cameraZ=phase*PERIOD, cameraX=10*Math.sin(angle), cameraY=212+4*Math.sin(angle);
    const focal=450, horizon=270;
    ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';ctx.shadowBlur=0;
    ctx.fillStyle='#000000';ctx.fillRect(0,0,W,H);
    const project=(x,y,z)=>[W/2+focal*(x-cameraX)/z,horizon+focal*(cameraY-y)/z];
    const first=Math.floor(cameraZ/STEP)+1,last=Math.ceil((cameraZ+2400)/STEP);
    function point(column,row){const x=column*STEP,z=row*STEP,depth=z-cameraZ;return {x,y:height(x,z),z,depth,p:project(x,height(x,z),depth)};}
    function triangle(a,b,c,diagonal) {
      const points=[a.p,b.p,c.p];
      if(points.every(p=>p[0]<-30)||points.every(p=>p[0]>W+30)||points.every(p=>p[1]<-30)||points.every(p=>p[1]>H+30))return;
      const depth=(a.depth+b.depth+c.depth)/3;
      const near=1-smooth((depth-90)/1600), heightMean=(a.y+b.y+c.y)/3;
      const farColor=mix(BLUE,MAGENTA,smooth((depth-420)/1300));
      const rgb=mix(farColor,CYAN,smooth((near-.12)/.8));
      ctx.beginPath();ctx.moveTo(...points[0]);ctx.lineTo(...points[1]);ctx.lineTo(...points[2]);ctx.closePath();
      // Black faces hide occluded edges without adding any coloured surface.
      ctx.fillStyle='#000000';ctx.fill();
      const fog=clamp((2400-depth)/850), elevation=clamp(heightMean/300);
      ctx.strokeStyle=color(rgb,(.13+.45*near)*fog*(.8+.2*elevation));
      ctx.lineWidth=.55+.35*near;ctx.lineJoin='round';ctx.stroke();
      // Only a few nearer, high contour segments receive faint baked bloom.
      // Most triangulation remains a single crisp antialiased stroke.
      if(!diagonal && Math.round(a.z/STEP)%5===0 && depth<850 && heightMean>115 && Math.abs(a.y-b.y)<22){
        ctx.beginPath();ctx.moveTo(...a.p);ctx.lineTo(...b.p);
        ctx.shadowColor=color(rgb,.25*near);ctx.shadowBlur=3;
        ctx.strokeStyle=color(rgb,.24*near);ctx.lineWidth=1.15;ctx.stroke();
        ctx.shadowBlur=0;ctx.shadowColor='rgba(0,0,0,0)';
      }
    }
    // Painter-order opaque facets keep hidden terrain invisible. Every grid
    // vertex belongs to one continuous landscape, including the open valley.
    for(let row=last-1;row>=first;row--){
      const far=[],near=[];
      for(let col=-54;col<=54;col++){far.push(point(col,row+1));near.push(point(col,row));}
      for(let i=0;i<108;i++){
        if((i+row)%2){triangle(far[i],far[i+1],near[i],false);triangle(far[i+1],near[i+1],near[i],true);}
        else{triangle(far[i],far[i+1],near[i+1],false);triangle(far[i],near[i+1],near[i],true);}
      }
    }
  }
  globalThis.CyberpunkArtwork=Object.freeze({width:W,height:H,duration:DURATION,fps:FPS,render});
})();
