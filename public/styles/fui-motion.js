(() => {
  'use strict';
  const panel = document.querySelector('.mirror-display .chore-area');
  if (!panel) return;
  document.querySelectorAll('.mirror-display :is(.clock, .weather, .calendar-area, .chore-area)').forEach(surface => {
    if (surface.querySelector('.fui-atmosphere')) return;
    const atmosphere = document.createElement('div');
    atmosphere.className = 'fui-atmosphere';
    atmosphere.setAttribute('aria-hidden', 'true');
    for (const className of ['fui-wash-a', 'fui-wash-b', 'fui-ribbon', 'fui-flutter fui-flutter-a', 'fui-flutter fui-flutter-b', 'fui-flutter fui-flutter-c']) {
      const detail = document.createElement('span');
      detail.className = className;
      atmosphere.append(detail);
    }
    surface.prepend(atmosphere);
  });
  let burst;
  let cleanup;
  const enabled = () => (document.body.dataset.style?.startsWith('fui-') || document.body.dataset.style === 'ocean') && document.body.dataset.motionLevel === 'lively' && document.body.classList.contains('style-motion-active');
  function clear() {
    clearTimeout(cleanup);
    burst?.remove();
    burst = null;
  }
  function celebrate() {
    if (!enabled()) return;
    clear();
    burst = document.createElement('div');
    burst.className = 'fui-celebration';
    burst.setAttribute('aria-hidden', 'true');
    for (let index = 0; index < 2; index++) {
      const ring = document.createElement('i');
      ring.className = 'fui-celebration-ring';
      burst.append(ring);
    }
    for (let index = 0; index < 14; index++) {
      const spark = document.createElement('i');
      const angle = index * Math.PI * 2 / 14;
      const radius = index % 2 ? 56 : 80;
      spark.className = 'fui-celebration-spark';
      spark.style.setProperty('--spark-x', `${Math.cos(angle) * radius}px`);
      spark.style.setProperty('--spark-y', `${Math.sin(angle) * radius}px`);
      spark.style.setProperty('--spark-turn', `${index * 61}deg`);
      burst.append(spark);
    }
    panel.append(burst);
    cleanup = setTimeout(clear, 1500);
  }
  window.addEventListener('mirror-chores-completed', celebrate);
  document.querySelector('[data-preview-celebration]')?.addEventListener('click', () => {
    document.querySelector('#settings-dialog')?.close();
    // Let the shared dialog observer restore animation before the preview.
    requestAnimationFrame(celebrate);
  });
  new MutationObserver(() => { if (!enabled()) clear(); }).observe(document.body, {attributes: true, attributeFilter: ['class','data-style','data-motion-level']});
})();
