/* One continuous aerial scene beneath every Ocean surface. */
(() => {
  'use strict';
  const display = document.querySelector('.mirror-display');
  if (!display) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let video, playPending = false, playInterrupted = false, restartQueued = false, pageActive = true;
  const active = () => pageActive && document.body.dataset.style === 'ocean' &&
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
    if (!active()) {
      if (playPending) playInterrupted = true;
      restartQueued = false;
      video.pause();
      return;
    }
    if (!video.hasAttribute('src')) video.src = '/media/ocean.mp4';
    video.playbackRate = document.body.dataset.motionLevel === 'subtle' ? .7 : 1;
    if (playPending) {
      // A pause aborts an unresolved play asynchronously. Remember an explicit
      // return to Ocean/motion while waiting for that old promise to settle.
      if (playInterrupted) restartQueued = true;
      return;
    }
    if (!video.paused) return;
    playPending = true;
    playInterrupted = false;
    restartQueued = false;
    video.play().then(() => { if (!active()) video.pause(); })
      .catch(() => { /* The aerial poster remains if playback is unavailable. */ })
      .finally(() => {
        playPending = false;
        const restart = restartQueued;
        playInterrupted = false;
        restartQueued = false;
        // Retry only a queued lifecycle transition, never a playback failure
        // alone (which could otherwise loop after autoplay/network rejection).
        if (restart && active() && video.paused) sync();
      });
  }
  new MutationObserver(sync).observe(document.body, {
    attributes: true, attributeFilter: ['data-style', 'data-motion', 'data-motion-level', 'class']
  });
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pageshow', () => { pageActive = true; sync(); });
  window.addEventListener('pagehide', () => { pageActive = false; sync(); });
  reduced.addEventListener('change', sync);
  sync();
})();
