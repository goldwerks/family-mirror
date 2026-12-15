/* Private host script. No media monkeypatches and no content polling. */
(() => {
  'use strict';
  if (location.origin !== 'http://127.0.0.1:8792' ||
      new URL(location.href).searchParams.get('nativeVideo') !== '1') return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let awake = true, pageActive = true, previous = '', queued = false;
  const send = () => {
    queued = false;
    const body = document.body;
    if (!body) return;
    body.dataset.nativeVideo = '1';
    const style = body.dataset.style || 'base-style-1';
    const motionEnabled = body.dataset.motion === 'on';
    const motionLevel = body.dataset.motionLevel === 'subtle' ? 'subtle' : 'lively';
    const visible = pageActive && !document.hidden;
    const dialogOpen = Boolean(document.querySelector('dialog[open]'));
    const active = ['ocean', 'cyberpunk-retro', 'digital-rise', 'deep-sea', 'aquarium', 'aquarium-static'].includes(style) && awake && visible && motionEnabled &&
      !reduced.matches && !dialogOpen && body.classList.contains('style-motion-active');
    const value = {version: 1, style, motionEnabled, motionLevel, awake, visible,
      reduced: reduced.matches, dialogOpen, active, rate: motionLevel === 'subtle' ? 0.7 : 1};
    const serialized = JSON.stringify(value);
    if (serialized === previous) return;
    window.webkit.messageHandlers.nativeOcean.postMessage(value);
    previous = serialized;
  };
  const schedule = () => {
    if (!queued) { queued = true; queueMicrotask(send); }
  };
  const bodyReady = () => {
    if (!document.body) return false;
    document.body.dataset.nativeVideo = '1';
    new MutationObserver(schedule).observe(document.body, {
      attributes: true, attributeFilter: ['data-style', 'data-motion', 'data-motion-level', 'class']
    });
    schedule();
    return true;
  };
  if (!bodyReady()) {
    const waiting = new MutationObserver(() => { if (bodyReady()) waiting.disconnect(); });
    waiting.observe(document, {childList: true, subtree: true});
  }
  document.addEventListener('DOMContentLoaded', () => {
    const dialogs = new MutationObserver(schedule);
    document.querySelectorAll('dialog').forEach(dialog => dialogs.observe(dialog, {
      attributes: true, attributeFilter: ['open']
    }));
    schedule();
  }, {once: true});
  window.addEventListener('mirror-display-power', event => {
    if (typeof event.detail?.awake === 'boolean') { awake = event.detail.awake; schedule(); }
  });
  window.addEventListener('mirror-style-change', schedule);
  window.addEventListener('mirror-display-settings', schedule);
  document.addEventListener('visibilitychange', schedule);
  window.addEventListener('pagehide', () => { pageActive = false; schedule(); });
  window.addEventListener('pageshow', () => { pageActive = true; schedule(); });
  reduced.addEventListener('change', schedule);
})();
