(() => {
  'use strict';
  const styles = {
    'base-style-1': 'Original charcoal pills, soft bevels, and blue controls.',
    'fui-cyan': 'Flowing cyan auroras, liquid gradients, and long comet trails.',
    'fui-cinematic': 'Indigo holographic sweeps, segmented light trains, and mechanical orbits.',
    'fui-amber': 'Molten copper gradients, golden ribbon flutters, and warm light pulses.'
  };
  const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
  const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* Preference still works for this page. */ } };
  const requested = new URL(location.href).searchParams.get('style');
  let current = Object.hasOwn(styles, requested) ? requested : read('mirror-style');
  if (!Object.hasOwn(styles, current)) current = 'base-style-1';
  let motion = read('mirror-style-motion') !== 'off';
  let level = read('mirror-motion-level') === 'subtle' ? 'subtle' : 'lively';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  function updateMotion() {
    document.body.dataset.motion = motion ? 'on' : 'off';
    document.body.dataset.motionLevel = level;
    document.body.classList.toggle('style-motion-active', current !== 'base-style-1' && motion && !reduced.matches && !document.hidden && !document.querySelector('dialog[open]'));
    document.querySelectorAll('[data-style-motion]').forEach(input => { input.checked = motion; input.disabled = current === 'base-style-1' || reduced.matches; });
    document.querySelectorAll('select[data-motion-level]').forEach(select => { select.value = level; select.disabled = current === 'base-style-1' || !motion || reduced.matches; });
    document.querySelectorAll('[data-preview-celebration]').forEach(button => { button.disabled = current === 'base-style-1' || !motion || reduced.matches || level !== 'lively'; });
    document.querySelectorAll('[data-motion-note]').forEach(element => { element.textContent = reduced.matches ? 'Your device’s Reduce Motion setting is active.' : current === 'base-style-1' ? 'Base Style 1 has no decorative animation.' : 'Motion pauses while editing and when this page is in the background.'; });
  }
  function apply(save = false) {
    document.body.dataset.style = current;
    document.querySelectorAll('[data-style-select]').forEach(select => { select.value = current; });
    document.querySelectorAll('[data-style-description]').forEach(element => { element.textContent = styles[current]; });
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
  reduced.addEventListener('change', updateMotion);
  const observer = new MutationObserver(updateMotion);
  document.querySelectorAll('dialog').forEach(dialog => observer.observe(dialog, {attributes:true,attributeFilter:['open']}));
  apply();
})();
