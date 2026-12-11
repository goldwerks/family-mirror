/* One continuous aerial scene beneath every Ocean surface. */
(() => {
  'use strict';
  const display = document.querySelector('.mirror-display');
  if (!display) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let video, playPending = false;
  const active = () => document.body.dataset.style === 'ocean' &&
    document.body.classList.contains('style-motion-active') &&
    document.body.dataset.motion !== 'off' && !reduced.matches && !document.hidden;

  function sync() {
    if (document.body.dataset.style === 'ocean' && !video) {
      const scene = document.createElement('div');
      scene.className = 'ocean-scene';
      scene.setAttribute('aria-hidden', 'true');
      video = document.createElement('video');
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.preload = 'none';
      video.poster = '/media/ocean-poster.jpg';
      video.setAttribute('tabindex', '-1');
      scene.append(video);
      display.prepend(scene);
    }
    if (!video) return;
    if (!active()) { video.pause(); return; }
    if (!video.hasAttribute('src')) video.src = '/media/ocean.mp4';
    video.playbackRate = document.body.dataset.motionLevel === 'subtle' ? .7 : 1;
    if (!video.paused || playPending) return;
    playPending = true;
    video.play().then(() => { if (!active()) video.pause(); })
      .catch(() => { /* The aerial poster remains if playback is unavailable. */ })
      .finally(() => { playPending = false; });
  }
  new MutationObserver(sync).observe(document.body, {
    attributes: true, attributeFilter: ['data-style', 'data-motion', 'data-motion-level', 'class']
  });
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pageshow', sync);
  window.addEventListener('pagehide', () => video?.pause());
  reduced.addEventListener('change', sync);
  sync();
})();
