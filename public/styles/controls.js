(() => {
  'use strict';
  const styles = {
    'base-style-1': { name: 'Base Style 1', description: 'Original charcoal pills, soft bevels, and blue controls.' },
    'fui-cyan': { name: 'FUI Cyan', description: 'Cool translucent pills, mint edges, and two small drifting accents.' },
    'fui-cinematic': { name: 'FUI Cinematic', description: 'Indigo translucent pills with small ice-blue and amber registration marks.' },
    'fui-amber': { name: 'FUI Amber', description: 'Soft copper gradients and gentle waves of warm light inside the pills.' },
    'ocean': { name: 'Ocean', description: 'Lagoon gradients, deep-blue glass, sandy light, and flowing ocean currents.' },
    'cyberpunk-retro': { name: 'Cyberpunk Retro', description: 'Neon wireframe mountains and sweeping valleys on a black background.' },
    'digital-rise': { name: 'Digital Rise', description: 'Cyan pixels and soft light trails rising through deep navy glass.' },
    'deep-sea': { name: 'Deep Sea · Jellyfish', description: 'Colorful jellyfish drifting through near-black water behind the smaller glass pills.' },
    'aquarium': { name: 'Aquarium', description: 'Reef fish and coral scenes behind translucent reading pills.' },
    'aquarium-static': { name: 'Aquarium Static', description: 'Steady center-framed reef tank behind translucent reading pills.' }
  };
  // Both the mirror controls and local appearance menus use this one catalog.
  document.querySelectorAll('[data-style-select], #mirror-style').forEach(select => {
    const selected = select.value;
    select.replaceChildren(...Object.entries(styles).map(([id, style]) => {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = style.name;
      option.dataset.description = style.description;
      return option;
    }));
    if (Object.hasOwn(styles, selected)) select.value = selected;
  });
  const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
  const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* Preference still works for this page. */ } };
  const requested = new URL(location.href).searchParams.get('style');
  let current = Object.hasOwn(styles, requested) ? requested : read('mirror-style');
  if (!Object.hasOwn(styles, current)) current = 'base-style-1';
  let motion = read('mirror-style-motion') !== 'off';
  let level = read('mirror-motion-level') === 'subtle' ? 'subtle' : 'lively';
  let displayAwake = true;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  function updateMotion() {
    const motionValue = motion ? 'on' : 'off';
    if (document.body.dataset.motion !== motionValue) document.body.dataset.motion = motionValue;
    if (document.body.dataset.motionLevel !== level) document.body.dataset.motionLevel = level;
    document.body.classList.toggle('style-motion-active', displayAwake && current !== 'base-style-1' && motion && !reduced.matches && !document.hidden && !document.querySelector('dialog[open]'));
    document.querySelectorAll('[data-style-motion]').forEach(input => { input.checked = motion; input.disabled = current === 'base-style-1' || reduced.matches; });
    document.querySelectorAll('select[data-motion-level]').forEach(select => { select.value = level; select.disabled = current === 'base-style-1' || !motion || reduced.matches; });
    document.querySelectorAll('[data-preview-celebration]').forEach(button => { button.disabled = current === 'base-style-1' || !motion || reduced.matches || level !== 'lively'; });
    document.querySelectorAll('[data-motion-note]').forEach(element => { element.textContent = reduced.matches ? 'Your device’s Reduce Motion setting is active.' : current === 'base-style-1' ? 'Base Style 1 has no decorative animation.' : 'Motion pauses while editing and when this page is in the background.'; });
  }
  function apply(save = false) {
    document.body.dataset.style = current;
    document.querySelectorAll('[data-style-select]').forEach(select => { select.value = current; });
    document.querySelectorAll('[data-style-description]').forEach(element => { element.textContent = styles[current].description; });
    if (save) {
      write('mirror-style', current);
      const url = new URL(location.href);
      url.searchParams.set('style', current);
      history.replaceState({}, '', url);
    }
    updateMotion();
    window.dispatchEvent(new CustomEvent('mirror-style-change', {detail:{style:current}}));
  }
  document.querySelectorAll('[data-style-select]').forEach(select => select.addEventListener('change', () => {
    if (Object.hasOwn(styles, select.value)) { current = select.value; apply(true); }
  }));
  document.querySelectorAll('[data-style-motion]').forEach(input => input.addEventListener('change', () => { motion = input.checked; write('mirror-style-motion', motion ? 'on' : 'off'); updateMotion(); }));
  document.querySelectorAll('select[data-motion-level]').forEach(select => select.addEventListener('change', () => {
    level = select.value === 'subtle' ? 'subtle' : 'lively';
    write('mirror-motion-level', level);
    updateMotion();
  }));
  document.addEventListener('visibilitychange', updateMotion);
  // The native kiosk reports backlight state; a sleeping mirror needs no animation.
  window.addEventListener('mirror-display-power', event => {
    if (typeof event.detail?.awake !== 'boolean' || displayAwake === event.detail.awake) return;
    displayAwake = event.detail.awake;
    updateMotion();
  });
  reduced.addEventListener('change', updateMotion);
  const observer = new MutationObserver(updateMotion);
  document.querySelectorAll('dialog').forEach(dialog => observer.observe(dialog, {attributes:true,attributeFilter:['open']}));
  // Physical displays follow the shared server preference; preview preferences stay local.
  window.addEventListener('mirror-display-settings', event => {
    const display=event.detail;
    if(!display||!Object.hasOwn(styles,display.style))return;
    const nextMotion=display.motionEnabled===true,nextLevel=display.motionLevel==='lively'?'lively':'subtle';
    if(current===display.style&&motion===nextMotion&&level===nextLevel)return;
    current=display.style;motion=nextMotion;level=nextLevel;apply();
  });
  apply();
})();
