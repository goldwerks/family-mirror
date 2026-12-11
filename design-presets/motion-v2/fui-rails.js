(() => {
  'use strict';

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

    let lastGeometry = '';
    function updateGeometry() {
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
      const signature = JSON.stringify([width, height, geometry]);
      if (signature === lastGeometry) return;
      lastGeometry = signature;
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      panels.forEach((panel, index) => {
        for (const rectangle of panel.rectangles) {
          for (const [key, value] of Object.entries(geometry[index])) rectangle.setAttribute(key, String(Math.round(value * 100) / 100));
        }
      });
    }

    // Measuring only on size/style changes keeps the border animation in CSS.
    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(updateGeometry);
      for (const panel of panels) observer.observe(panel.element);
    } else {
      window.addEventListener('resize', updateGeometry, {passive: true});
    }
    window.addEventListener('mirror-style-change', updateGeometry);
    updateGeometry();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountRails, {once: true});
  else mountRails();
})();
