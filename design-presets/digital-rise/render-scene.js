/* Original Digital Rise artwork. Deterministic, upward-only 16-second loop.
   Canvas is used offline to bake the video, never on the mirror at runtime. */
(() => {
  'use strict';
  const W = 540, H = 960, DURATION = 16, FPS = 24, TAU = Math.PI * 2;
  const MARGIN = 84, PERIOD = H + MARGIN * 2;
  let seed = 0xD1617A1;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const rgba = (r,g,b,a) => `rgba(${r},${g},${b},${a})`;
  const particles = [];
  // Most particles sit in gently curved sheets at the right, with a lighter
  // ribbon at the left. The middle remains dark enough for reading the UI.
  for (let i = 0; i < 1720; i++) {
    const depth = i < 1080 ? 0 : i < 1560 ? 1 : 2;
    const side = random() < .70 ? 'right' : random() < .72 ? 'left' : 'center';
    const baseX = side === 'right' ? 316 + Math.pow(random(), .72) * 249 :
      side === 'left' ? -14 + Math.pow(random(), 1.6) * 126 : 140 + random() * 200;
    const size = depth === 0 ? .5 + random() * .7 : depth === 1 ? .9 + random() * 1.25 : 1.7 + random() * 1.55;
    particles.push({
      side, baseX, y0: random() * PERIOD, depth, size,
      cycles: depth === 2 && random() < .18 ? 2 : 1,
      curve: random() * TAU,
      alpha: (depth === 0 ? .22 + random() * .32 : depth === 1 ? .34 + random() * .37 : .63 + random() * .3) * (side === 'center' ? .48 : 1),
      trail: depth === 0 ? 0 : (depth === 1 ? 4 + random() * 8 : 9 + random() * 15),
      turquoise: random() < .7,
      glint: depth === 2 && random() < .045,
    });
  }
  function position(p, seconds) {
    const phase = ((seconds / DURATION) % 1 + 1) % 1;
    const wrapped = ((p.y0 - phase * PERIOD * p.cycles) % PERIOD + PERIOD) % PERIOD;
    const y = wrapped - MARGIN;
    const arc = Math.sin(wrapped / PERIOD * TAU + (p.side === 'left' ? .8 : -.9));
    const x = p.baseX + arc * (p.side === 'right' ? 28 : p.side === 'left' ? 14 : 5)
      + Math.sin(wrapped / PERIOD * TAU * 2 + p.curve) * (p.depth + 1) * 1.2;
    return {x,y};
  }
  function render(ctx, seconds) {
    ctx.setTransform(1,0,0,1,0,0); ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over'; ctx.shadowBlur = 0;
    const base = ctx.createLinearGradient(0,0,W,H);
    base.addColorStop(0,'#030b1e'); base.addColorStop(.45,'#041127'); base.addColorStop(1,'#06152b');
    ctx.fillStyle = base; ctx.fillRect(0,0,W,H);
    const rightLight = ctx.createRadialGradient(528,470,16,528,470,560);
    rightLight.addColorStop(0,'rgba(10,63,83,.20)'); rightLight.addColorStop(.65,'rgba(4,30,52,.06)'); rightLight.addColorStop(1,'rgba(0,0,0,0)');
    ctx.fillStyle = rightLight; ctx.fillRect(0,0,W,H);
    for (const p of particles) {
      const {x,y} = position(p,seconds);
      if (x < -18 || x > W + 18 || y < -24 || y > H + 24) continue;
      const rgb = p.turquoise ? [62,222,231] : [88,174,242];
      const centerDim = .48 + .52 * Math.min(1,Math.abs(x-W*.48)/(W*.32));
      const a = p.alpha * centerDim;
      if (p.trail > 0) {
        // The square is the leading top edge: the short fading tail is below.
        const tail = ctx.createLinearGradient(x,y,x,y+p.trail);
        tail.addColorStop(0,rgba(...rgb,a*.32)); tail.addColorStop(1,rgba(...rgb,0));
        ctx.fillStyle = tail; ctx.fillRect(x-p.size*.18,y+p.size*.45,Math.max(.5,p.size*.36),p.trail);
      }
      if (p.depth === 2) {
        const r = p.size * 2.8, halo = ctx.createRadialGradient(x,y,0,x,y,r);
        halo.addColorStop(0,rgba(...rgb,a*.27)); halo.addColorStop(.4,rgba(...rgb,a*.08)); halo.addColorStop(1,rgba(...rgb,0));
        ctx.fillStyle = halo; ctx.fillRect(x-r,y-r,r*2,r*2);
      }
      ctx.fillStyle = rgba(...rgb,a);
      ctx.fillRect(x-p.size/2,y-p.size/2,p.size,p.size);
      if (p.glint) {
        ctx.fillStyle=rgba(187,250,251,a*.36);
        ctx.fillRect(x-p.size*1.45,y-.2,p.size*2.9,.4);
        ctx.fillRect(x-.2,y-p.size*1.45,.4,p.size*2.9);
      }
    }
    // Calm center and gentle outer falloff are baked once into every frame.
    const calm = ctx.createLinearGradient(0,0,W,0);
    calm.addColorStop(0,'rgba(0,3,12,.02)'); calm.addColorStop(.28,'rgba(0,3,12,.1)');
    calm.addColorStop(.47,'rgba(0,3,12,.27)'); calm.addColorStop(.64,'rgba(0,3,12,.12)'); calm.addColorStop(1,'rgba(0,3,12,0)');
    ctx.fillStyle=calm; ctx.fillRect(0,0,W,H);
  }
  globalThis.DigitalRiseArtwork=Object.freeze({width:W,height:H,duration:DURATION,fps:FPS,render,
    inspect:seconds=>particles.map(p=>({...position(p,seconds),cycles:p.cycles,side:p.side})),
    particleCount:particles.length});
})();
