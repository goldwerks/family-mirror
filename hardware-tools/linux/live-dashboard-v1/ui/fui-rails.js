(() => {
  'use strict';

  // Only the private native host takes this path. Ordinary page geometry below
  // remains unchanged. An axis-aligned quarter turn is invertible from DOMRects;
  // arbitrary skew/rotation is not, because a DOMRect has lost its corner data.
  const nativeVideoRequested = new URL(location.href).searchParams.get('nativeVideo') === '1';
  const nativeVideoGeometry = () => nativeVideoRequested && document.body.dataset.nativeVideo === '1';
  const nativeRailGeometry = {
    matrix(matrix) {
      if (!matrix || !['a','b','c','d','e','f'].every(key => Number.isFinite(matrix[key]))) return null;
      const {a,b,c,d,e,f} = matrix, epsilon = 1e-8;
      const aligned = Math.abs(b) <= epsilon && Math.abs(c) <= epsilon && Math.abs(a) > epsilon && Math.abs(d) > epsilon;
      const quarter = Math.abs(a) <= epsilon && Math.abs(d) <= epsilon && Math.abs(b) > epsilon && Math.abs(c) > epsilon;
      const determinant = a*d - b*c;
      return (aligned || quarter) && determinant > epsilon ? {a,b,c,d,e,f,determinant} : null;
    },
    point(matrix, x, y) { return {x:matrix.a*x + matrix.c*y + matrix.e, y:matrix.b*x + matrix.d*y + matrix.f}; },
    inversePoint(matrix, x, y) {
      const dx=x-matrix.e, dy=y-matrix.f;
      return {x:(matrix.d*dx-matrix.c*dy)/matrix.determinant, y:(matrix.a*dy-matrix.b*dx)/matrix.determinant};
    },
    bounds(points) {
      const x=Math.min(...points.map(p=>p.x)), y=Math.min(...points.map(p=>p.y));
      return {x,y,width:Math.max(...points.map(p=>p.x))-x,height:Math.max(...points.map(p=>p.y))-y};
    },
    corners(rect) { return [[rect.x,rect.y],[rect.x+rect.width,rect.y],[rect.x,rect.y+rect.height],[rect.x+rect.width,rect.y+rect.height]]; },
    screenRect(matrix, rect) { return this.bounds(this.corners(rect).map(([x,y])=>this.point(matrix,x,y))); },
    localRect(matrix, box) {
      return this.bounds(this.corners({x:box.left,y:box.top,width:box.width,height:box.height}).map(([x,y])=>this.inversePoint(matrix,x,y)));
    },
    localDelta(matrix, dx, dy) {
      return {x:(matrix.d*dx-matrix.c*dy)/matrix.determinant,y:(matrix.a*dy-matrix.b*dx)/matrix.determinant};
    }
  };

  function mountRails() {
    const display = document.querySelector('.mirror-display');
    if (!display || display.querySelector('.fui-rails-layer')) return;

    const namespace = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(namespace, 'svg');
    svg.setAttribute('class', 'fui-rails-layer');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('role', 'presentation');
    svg.setAttribute('preserveAspectRatio', 'none');

    const panels = [
      {name: 'outer', element: display, inset: 22, radius: 28},
      {name: 'clock', element: display.querySelector('.clock'), inset: 5},
      {name: 'weather', element: display.querySelector('.weather'), inset: 5},
      {name: 'calendar', element: display.querySelector('.calendar-area'), inset: 5},
      {name: 'chores', element: display.querySelector('.chore-area'), inset: 5}
    ].filter(panel => panel.element);

    for (const panel of panels) {
      const group = document.createElementNS(namespace, 'g');
      group.setAttribute('class', 'fui-rail');
      group.setAttribute('data-panel', panel.name);
      panel.rectangles = ['track', 'trail', 'head'].map(part => {
        const rect = document.createElementNS(namespace, 'rect');
        rect.setAttribute('class', `fui-rail-${part}`);
        rect.setAttribute('pathLength', '1000');
        rect.setAttribute('fill', 'none');
        group.append(rect);
        return rect;
      });
      svg.append(group);
    }
    display.append(svg);

    // Ocean's two static dashes need only their painted strips, not a transparent
    // display-sized SVG backing. Keep the original SVG intact for every fallback.
    const oceanPanels = panels.filter(panel => ['calendar', 'chores'].includes(panel.name));
    for (const panel of oceanPanels) {
      const strip = svg.cloneNode(false);
      strip.setAttribute('class', 'ocean-rail-strip');
      strip.setAttribute('data-panel', panel.name);
      const group = panel.rectangles[1].parentElement.cloneNode(false);
      panel.oceanRectangle = panel.rectangles[1].cloneNode(false);
      group.append(panel.oceanRectangle);
      strip.append(group);
      panel.oceanStrip = strip;
      display.append(strip);
    }
    function oceanCrop(rectangle) {
      const paint = getComputedStyle(rectangle);
      const dash = paint.strokeDasharray.split(/[\s,]+/).filter(Boolean).map(parseFloat);
      const x = Number(rectangle.getAttribute('x')), y = Number(rectangle.getAttribute('y'));
      const width = Number(rectangle.getAttribute('width')), radius = Number(rectangle.getAttribute('rx'));
      const stroke = parseFloat(paint.strokeWidth), length = rectangle.getTotalLength() * .185;
      const mask = paint.getPropertyValue('mask-image') || paint.getPropertyValue('-webkit-mask-image') || 'none';
      if (rectangle.getAttribute('pathLength') !== '1000' || dash.length !== 2 || dash[0] !== 185 || dash[1] !== 815 || parseFloat(paint.strokeDashoffset) !== 0 || paint.fill !== 'none' || paint.vectorEffect !== 'none' || paint.transform !== 'none' || paint.filter !== 'none' || paint.clipPath !== 'none' || mask !== 'none' || ![x,y,width,radius,stroke,length].every(Number.isFinite) || length <= 0 || stroke < 0) return null;
      const padding = Math.max(4, stroke / 2 + 2);
      if (length + padding >= width - 2 * radius) return null;
      return {x:x + radius - padding, y:y - padding, width:length + 2 * padding, height:2 * padding};
    }
    function updateNativeOceanStrips() {
      svg.removeAttribute('data-local-ocean-rails');
      if (document.body.dataset.style !== 'ocean' || oceanPanels.length !== 2) return;
      const oldDisplay=svg.style.getPropertyValue('display'), oldPriority=svg.style.getPropertyPriority('display');
      try {
        svg.style.setProperty('display','block','important');
        const matrix=nativeRailGeometry.matrix(svg.getScreenCTM());
        if (!matrix) return;
        for (const panel of panels) {
          const groupPaint=getComputedStyle(panel.rectangles[1].parentElement);
          if (!oceanPanels.includes(panel)) { if (groupPaint.display !== 'none') return; }
          else if (groupPaint.opacity !== '1' || groupPaint.transform !== 'none' || [0,2].some(index=>getComputedStyle(panel.rectangles[index]).display !== 'none')) return;
        }
        for (const panel of oceanPanels) {
          const original=panel.rectangles[1], crop=oceanCrop(original), originalMatrix=original.getScreenCTM();
          if (!crop || !originalMatrix || ['a','b','c','d','e','f'].some(key=>Math.abs(originalMatrix[key]-matrix[key]) > 1e-7)) return;
          for (const key of ['x','y','width','height','rx']) panel.oceanRectangle.setAttribute(key,original.getAttribute(key));
          const strip=panel.oceanStrip;
          strip.style.setProperty('display','block','important');
          strip.style.left=`${crop.x}px`; strip.style.top=`${crop.y}px`;
          strip.style.width=`${crop.width}px`; strip.style.height=`${crop.height}px`;
          strip.setAttribute('viewBox',`${crop.x} ${crop.y} ${crop.width} ${crop.height}`);
          const expected=nativeRailGeometry.screenRect(matrix,crop);
          let box=strip.getBoundingClientRect();
          const delta=nativeRailGeometry.localDelta(matrix,expected.x-box.left,expected.y-box.top);
          strip.style.left=`${crop.x+delta.x}px`; strip.style.top=`${crop.y+delta.y}px`;
          box=strip.getBoundingClientRect();
          if (Math.abs(box.left-expected.x)>=.02 || Math.abs(box.top-expected.y)>=.02 ||
              Math.abs(box.width-expected.width)>=.02 || Math.abs(box.height-expected.height)>=.02) return;
          const actual=panel.oceanRectangle.getScreenCTM();
          if (!actual || nativeRailGeometry.corners(crop).some(([x,y])=>{
            const want=nativeRailGeometry.point(matrix,x,y), got=nativeRailGeometry.point(actual,x,y);
            return Math.abs(got.x-want.x)>=.02 || Math.abs(got.y-want.y)>=.02;
          })) return;
        }
        svg.setAttribute('data-local-ocean-rails','');
      } catch { /* Unsupported geometry keeps the correctly mapped full-size rails. */ }
      finally {
        if (oldDisplay) svg.style.setProperty('display',oldDisplay,oldPriority);
        else svg.style.removeProperty('display');
        for (const panel of oceanPanels) panel.oceanStrip.style.removeProperty('display');
      }
    }
    function updateOceanStrips() {
      if (nativeVideoGeometry()) return updateNativeOceanStrips();
      svg.removeAttribute('data-local-ocean-rails');
      if (document.body.dataset.style !== 'ocean' || oceanPanels.length !== 2) return;
      const oldDisplay = svg.style.getPropertyValue('display'), oldPriority = svg.style.getPropertyPriority('display');
      try {
        // Measure even when motion/reduced-motion CSS currently hides the rails;
        // those preferences can then toggle visibility without any new listener.
        svg.style.setProperty('display', 'block', 'important');
        const matrix = svg.getScreenCTM();
        if (!matrix || ![matrix.a,matrix.b,matrix.c,matrix.d,matrix.e,matrix.f].every(Number.isFinite) || matrix.a <= 0 || matrix.d <= 0 || Math.abs(matrix.b) > 1e-8 || Math.abs(matrix.c) > 1e-8) return;
        for (const panel of panels) {
          const groupPaint = getComputedStyle(panel.rectangles[1].parentElement);
          if (!oceanPanels.includes(panel)) { if (groupPaint.display !== 'none') return; }
          else if (groupPaint.opacity !== '1' || groupPaint.transform !== 'none' || [0,2].some(index => getComputedStyle(panel.rectangles[index]).display !== 'none')) return;
        }
        for (const panel of oceanPanels) {
          const original = panel.rectangles[1], crop = oceanCrop(original);
          const originalMatrix = original.getScreenCTM();
          if (!crop || !originalMatrix || ['a','b','c','d','e','f'].some(key => Math.abs(originalMatrix[key] - matrix[key]) > 1e-7)) return;
          for (const key of ['x','y','width','height','rx']) panel.oceanRectangle.setAttribute(key, original.getAttribute(key));
          const strip = panel.oceanStrip;
          strip.style.setProperty('display', 'block', 'important');
          strip.style.left = `${crop.x}px`; strip.style.top = `${crop.y}px`;
          strip.style.width = `${crop.width}px`; strip.style.height = `${crop.height}px`;
          const expected = {left:matrix.a * crop.x + matrix.e, top:matrix.d * crop.y + matrix.f, width:matrix.a * crop.width, height:matrix.d * crop.height};
          let box = strip.getBoundingClientRect();
          // Account for containing-block origins; never let a translated viewport
          // clip a correctly mapped path (grid padding can otherwise do exactly that).
          strip.style.left = `${crop.x + (expected.left - box.left) / matrix.a}px`;
          strip.style.top = `${crop.y + (expected.top - box.top) / matrix.d}px`;
          box = strip.getBoundingClientRect();
          if (['left','top','width','height'].some(key => Math.abs(box[key] - expected[key]) >= .02)) return;
          strip.setAttribute('viewBox', `${(box.left - matrix.e) / matrix.a} ${(box.top - matrix.f) / matrix.d} ${box.width / matrix.a} ${box.height / matrix.d}`);
          const actual = panel.oceanRectangle.getScreenCTM();
          if (!actual || [[crop.x,crop.y],[crop.x + crop.width,crop.y + crop.height]].some(([x,y]) => Math.abs(actual.a*x + actual.c*y + actual.e - matrix.a*x - matrix.e) >= .02 || Math.abs(actual.b*x + actual.d*y + actual.f - matrix.d*y - matrix.f) >= .02)) return;
        }
        svg.setAttribute('data-local-ocean-rails', '');
      } catch { /* Unsupported SVG geometry keeps the original full-size rails. */ }
      finally {
        if (oldDisplay) svg.style.setProperty('display', oldDisplay, oldPriority);
        else svg.style.removeProperty('display');
        for (const panel of oceanPanels) panel.oceanStrip.style.removeProperty('display');
      }
    }

    let lastGeometry = '';
    function updateNativeGeometry() {
      const width=display.clientWidth, height=display.clientHeight;
      if (!width || !height) return;
      const oldDisplay=svg.style.getPropertyValue('display'), oldPriority=svg.style.getPropertyPriority('display');
      try {
        svg.style.setProperty('display','block','important');
        svg.setAttribute('viewBox',`0 0 ${width} ${height}`);
        const matrix=nativeRailGeometry.matrix(svg.getScreenCTM());
        if (!matrix) { svg.removeAttribute('data-local-ocean-rails'); return; }
        const geometry=panels.map(panel=>{
          const box=nativeRailGeometry.localRect(matrix,panel.element.getBoundingClientRect());
          const w=Math.max(0,box.width-panel.inset*2), h=Math.max(0,box.height-panel.inset*2);
          const radius=panel.radius ?? Math.max(0,parseFloat(getComputedStyle(panel.element).borderTopLeftRadius)-panel.inset);
          return {x:box.x+panel.inset,y:box.y+panel.inset,width:w,height:h,rx:Math.min(Number.isFinite(radius)?radius:24,w/2,h/2)};
        });
        const signature=JSON.stringify([width,height,geometry,document.body.dataset.style,'native']);
        if (signature===lastGeometry) return;
        lastGeometry=signature;
        panels.forEach((panel,index)=>{
          for (const rectangle of panel.rectangles) {
            for (const [key,value] of Object.entries(geometry[index])) rectangle.setAttribute(key,String(Math.round(value*100)/100));
          }
        });
        updateOceanStrips();
      } catch { svg.removeAttribute('data-local-ocean-rails'); }
      finally {
        if (oldDisplay) svg.style.setProperty('display',oldDisplay,oldPriority);
        else svg.style.removeProperty('display');
      }
    }
    function updateGeometry() {
      if (nativeVideoGeometry()) return updateNativeGeometry();
      const frame = display.getBoundingClientRect();
      const width = display.clientWidth, height = display.clientHeight;
      if (!width || !height || !frame.width || !frame.height) return;
      const scaleX = frame.width / width, scaleY = frame.height / height;
      const geometry = panels.map(panel => {
        const box = panel.element.getBoundingClientRect();
        const w = Math.max(0, box.width / scaleX - panel.inset * 2);
        const h = Math.max(0, box.height / scaleY - panel.inset * 2);
        const radius = panel.radius ?? Math.max(0, parseFloat(getComputedStyle(panel.element).borderTopLeftRadius) - panel.inset);
        return {
          x: (box.left - frame.left) / scaleX + panel.inset,
          y: (box.top - frame.top) / scaleY + panel.inset,
          width: w, height: h,
          rx: Math.min(Number.isFinite(radius) ? radius : 24, w / 2, h / 2)
        };
      });
      const signature = JSON.stringify([width, height, geometry, document.body.dataset.style]);
      if (signature === lastGeometry) return;
      lastGeometry = signature;
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      panels.forEach((panel, index) => {
        for (const rectangle of panel.rectangles) {
          for (const [key, value] of Object.entries(geometry[index])) rectangle.setAttribute(key, String(Math.round(value * 100) / 100));
        }
      });
      updateOceanStrips();
    }

    // Measuring only on size/style changes keeps the border animation in CSS.
    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(updateGeometry);
      for (const panel of panels) observer.observe(panel.element);
    } else {
      window.addEventListener('resize', updateGeometry, {passive: true});
    }
    window.addEventListener('mirror-style-change', updateGeometry);
    if (nativeVideoRequested) new MutationObserver(updateGeometry).observe(document.body,{attributes:true,attributeFilter:['data-native-video']});
    updateGeometry();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountRails, {once: true});
  else mountRails();
})();
