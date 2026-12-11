(() => {
  'use strict';
  const clock = document.querySelector('.mirror-display .clock');
  if (!clock || clock.querySelector('.fui-clock-instrument')) return;

  const svgNS = 'http://www.w3.org/2000/svg';
  const makeSvg = (name, attributes) => {
    const element = document.createElementNS(svgNS, name);
    Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)));
    return element;
  };
  const instrument = document.createElement('div');
  instrument.className = 'fui-clock-instrument';
  instrument.setAttribute('aria-hidden', 'true');
  const svg = makeSvg('svg', {viewBox: '0 0 126 126', width: 126, height: 126, focusable: 'false'});
  svg.append(makeSvg('circle', {cx: 63, cy: 63, r: 34, class: 'fui-dial-face'}));
  const ticks = [];
  for (let index = 0; index < 60; index += 1) {
    const angle = (index * 6 - 90) * Math.PI / 180;
    const radius = index % 5 === 0 ? 51 : 54;
    const tick = makeSvg('line', {
      x1: 63 + Math.cos(angle) * radius, y1: 63 + Math.sin(angle) * radius,
      x2: 63 + Math.cos(angle) * 59, y2: 63 + Math.sin(angle) * 59,
      class: 'fui-dial-tick'
    });
    ticks.push(tick);
    svg.append(tick);
  }
  svg.append(makeSvg('circle', {cx: 63, cy: 63, r: 47, class: 'fui-dial-track'}));
  const outerArc = makeSvg('g', {class: 'fui-dial-orbit fui-dial-orbit-outer'});
  outerArc.append(makeSvg('circle', {cx: 63, cy: 63, r: 47, class: 'fui-dial-arc', 'stroke-dasharray': '72 76 23 124'}));
  const innerArc = makeSvg('g', {class: 'fui-dial-orbit fui-dial-orbit-inner'});
  innerArc.append(makeSvg('circle', {cx: 63, cy: 63, r: 38, class: 'fui-dial-arc fui-dial-arc-inner', 'stroke-dasharray': '38 81 38 82'}));
  const satellite = makeSvg('g', {class: 'fui-dial-orbit fui-dial-orbit-satellite'});
  satellite.append(makeSvg('circle', {cx: 63, cy: 16, r: 3, class: 'fui-dial-satellite'}));
  svg.append(outerArc, innerArc, satellite);
  const readout = document.createElement('span');
  readout.className = 'fui-dial-readout';
  const seconds = document.createElement('span');
  seconds.className = 'fui-dial-seconds';
  const unit = document.createElement('span');
  unit.className = 'fui-dial-unit';
  unit.textContent = 'SEC';
  readout.append(seconds, unit);
  instrument.append(svg, readout);
  clock.append(instrument);

  const body = document.body;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let timer = null;
  let previousSecond = -1;
  let pageActive = true;
  const isLively = () => body.dataset.style?.startsWith('fui-') && body.dataset.motionLevel === 'lively';
  const canRun = () => isLively() && pageActive && body.classList.contains('style-motion-active') &&
    body.dataset.motion !== 'off' && !document.hidden && !reduced.matches && !document.querySelector('dialog[open]');
  function renderSeconds() {
    const value = new Date().getSeconds();
    if (value === previousSecond) return;
    previousSecond = value;
    seconds.textContent = String(value).padStart(2, '0');
    ticks.forEach((tick, index) => {
      tick.classList.toggle('is-elapsed', index <= value);
      tick.classList.toggle('is-current', index === value);
    });
  }
  function stop() {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }
  function sync() {
    if (!canRun()) { stop(); return; }
    renderSeconds();
    if (timer === null) timer = setInterval(() => {
      if (canRun()) renderSeconds();
      else stop();
    }, 1000);
  }
  // Render once before display; the recurring clock exists only while motion is active.
  renderSeconds();
  const stateObserver = new MutationObserver(sync);
  stateObserver.observe(body, {attributes: true, attributeFilter: ['class', 'data-style', 'data-motion', 'data-motion-level']});
  const dialogObserver = new MutationObserver(sync);
  document.querySelectorAll('dialog').forEach(dialog => dialogObserver.observe(dialog, {attributes: true, attributeFilter: ['open']}));
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', sync);
  window.addEventListener('pagehide', () => { pageActive = false; stop(); });
  window.addEventListener('pageshow', () => { pageActive = true; sync(); });

  const weather = document.querySelector('#weather-symbol');
  const condition = document.querySelector('#weather-condition');
  if (weather && condition) {
    function updateWeather() {
      const label = condition.textContent.toLowerCase();
      const kind = /thunder|hail/.test(label) ? 'storm' : /snow/.test(label) ? 'snow' :
        /rain|drizzle|showers/.test(label) ? 'rain' : /fog/.test(label) ? 'fog' :
        /clear/.test(label) ? 'sun' : /cloud|overcast/.test(label) ? 'cloud' : 'none';
      weather.dataset.fuiWeather = kind;
    }
    new MutationObserver(updateWeather).observe(condition, {childList: true, characterData: true, subtree: true});
    updateWeather();
  }
  sync();
})();
