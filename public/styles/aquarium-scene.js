/* One pre-baked underwater scene beneath the translucent Aquarium UI. */
(() => {
  'use strict';
  // The native player owns media; never instantiate a browser decoder there.
  if (new URL(location.href).searchParams.get('nativeVideo') === '1' || document.body.dataset.nativeVideo === '1') return;
  const display = document.querySelector('.mirror-display');
  if (!display) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const sources = {
    aquarium: { video: '/media/fullres-v1/aquarium-loop.mp4', poster: '/media/fullres-v1/aquarium-poster.jpg' },
    'aquarium-static': { video: '/media/fullres-v1/aquarium-static-loop.mp4', poster: '/media/fullres-v1/aquarium-static-poster.jpg' }
  };
  const currentAsset = () => sources[document.body.dataset.style] || null;
  let activeSource = '', activeSourceUrl = '';
  const healthInterval = 5000, stallLimit = 15000, recoveryCooldown = 30000, healthyReset = 30000;
  let video, scene, playPending = false, playInterrupted = false, restartQueued = false, pageActive = true;
  let wasActive = false, playFailed = false, hasPlayed = false, playGeneration = 0;
  let healthTimer = null, lastMediaTime = null, lastProgressAt = 0, healthySince = null;
  let recoveryAttempts = 0, lastRecoveryAt = -Infinity;
  const active = () => pageActive && Boolean(currentAsset()) &&
    document.body.classList.contains('style-motion-active') &&
    document.body.dataset.motion !== 'off' && !reduced.matches && !document.hidden && !document.querySelector('dialog[open]');
  const now = () => performance.now();

  function stopHealth() {
    if (healthTimer !== null) clearTimeout(healthTimer);
    healthTimer = null;
  }

  function resetProgress(resetHealthy = false) {
    lastMediaTime = video.currentTime;
    lastProgressAt = now();
    if (resetHealthy) healthySince = null;
  }

  function scheduleHealth() {
    if (healthTimer === null && active() && hasPlayed && !playFailed && !video.error && !video.paused) {
      healthTimer = setTimeout(checkHealth, healthInterval);
    }
  }

  function recoverPlayback() {
    // Cancel ownership of an old unresolved play before pausing or reloading.
    // Its callbacks must not overwrite the newer request's state.
    ++playGeneration;
    playPending = false;
    playInterrupted = false;
    restartQueued = false;
    recoveryAttempts += 1;
    lastRecoveryAt = now();
    resetProgress(true);
    video.pause();
    // A pause/play recovered the observed stall. Rebuild only after that
    // attempt fails to produce movement; never reload repeatedly on errors.
    if (recoveryAttempts === 2) video.load();
    sync();
  }

  function checkHealth() {
    healthTimer = null;
    if (!active() || playFailed || video.error || video.paused) {
      resetProgress(true);
      return;
    }
    const time = video.currentTime, checkedAt = now();
    // Both forward movement and an ordinary loop wrap are progress.
    if (lastMediaTime === null || Math.abs(time - lastMediaTime) >= .04) {
      lastMediaTime = time;
      lastProgressAt = checkedAt;
      if (healthySince === null) healthySince = checkedAt;
      if (checkedAt - healthySince >= healthyReset) recoveryAttempts = 0;
    } else {
      healthySince = null;
      if (!video.ended && video.readyState >= 2 && checkedAt - lastProgressAt >= stallLimit &&
          recoveryAttempts < 2 && checkedAt - lastRecoveryAt >= recoveryCooldown) {
        recoverPlayback();
      }
    }
    scheduleHealth();
  }

  // Avoid the native segment-loop seek on this WebKit/GStreamer stack.
  // Replay only after actual completion, respecting normal lifecycle guards.
  function replayEnded() {
    if (active()) sync();
  }

  function sync() {
    const asset = currentAsset();
    if (asset && !video) {
      scene = document.createElement('div');
      scene.className = 'aquarium-scene';
      scene.setAttribute('aria-hidden', 'true');
      video = document.createElement('video');
      video.muted = true;
      video.loop = false;
      video.playsInline = true;
      video.preload = 'none';
      video.poster = asset.poster;
      video.setAttribute('tabindex', '-1');
      const showFrame = shown => {
        if (scene.classList.contains('has-video-frame') !== shown) {
          scene.classList.toggle('has-video-frame', shown);
        }
        // Suppress the live tint only for a frame from this known baked asset.
        const baked = shown && video.currentSrc === activeSourceUrl;
        if (scene.classList.contains('has-baked-tint') !== baked) {
          scene.classList.toggle('has-baked-tint', baked);
        }
      };
      video.addEventListener('playing', () => {
        showFrame(true);
        if (!hasPlayed) resetProgress(true);
        hasPlayed = true;
        scheduleHealth();
      });
      video.addEventListener('emptied', () => showFrame(false));
      video.addEventListener('error', () => { showFrame(false); stopHealth(); });
      scene.append(video);
      display.prepend(scene);
    }
    if (!video) return;
    if (!active()) {
      wasActive = false;
      if (playPending) playInterrupted = true;
      restartQueued = false;
      video.removeEventListener('ended', replayEnded);
      stopHealth();
      resetProgress(true);
      video.pause();
      return;
    }
    if (!wasActive) {
      wasActive = true;
      playFailed = false;
      resetProgress(true);
    }
    video.addEventListener('ended', replayEnded);
    if (activeSource !== asset.video) {
      activeSource = asset.video;
      activeSourceUrl = new URL(asset.video, location.href).href;
      video.poster = asset.poster;
      video.src = asset.video;
      playFailed = false;
      hasPlayed = false;
      resetProgress(true);
    }
    video.playbackRate = document.body.dataset.motionLevel === 'subtle' ? .7 : 1;
    if (playPending) {
      if (playInterrupted || video.ended) restartQueued = true;
      scheduleHealth();
      return;
    }
    if (!video.paused || playFailed || video.error) { scheduleHealth(); return; }
    if (video.ended) { video.currentTime = 0; resetProgress(); }
    const generation = ++playGeneration;
    playPending = true;
    playInterrupted = false;
    restartQueued = false;
    video.play().then(() => {
      if (generation !== playGeneration) return;
      if (!active()) video.pause();
    }).catch(() => {
      if (generation !== playGeneration) return;
      // A real failed play is not permission to retry indefinitely. An
      // explicit queued pause/resume transition still gets its one replay.
      if (!restartQueued) { playFailed = true; stopHealth(); }
    }).finally(() => {
      if (generation !== playGeneration) return;
      playPending = false;
      const restart = restartQueued;
      playInterrupted = false;
      restartQueued = false;
      if (restart && active() && video.paused) sync();
    });
    scheduleHealth();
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
