'use strict';
(() => {
  const pill = document.querySelector('[data-surf-pill]');
  if (!pill) return;
  const heightEl = pill.querySelector('[data-surf-height]');
  const swellEl = pill.querySelector('[data-surf-swell]');
  const tideEl = pill.querySelector('[data-surf-tide]');
  const waterTempEl = pill.querySelector('[data-surf-water-temp]');
  const waterAlertEl = pill.querySelector('[data-water-alert]');
  const aqiAlertEl = pill.querySelector('[data-aqi-alert]');

  const SURF_REFRESH_MS = 30 * 60 * 1000;
  const SURF_RETRY_MS = 60 * 1000;
  let session = null;
  let state = null;
  let reading = false;
  let queued = false;
  let awake = true;
  let active = true;
  let timer = null;
  let refreshAt = 0;

  const setText = (element, value) => {
    const text = String(value);
    if (element && element.textContent !== text) element.textContent = text;
  };
  const setAttr = (element, name, value) => {
    if (!element) return;
    if (value === null || value === undefined) {
      if (element.hasAttribute(name)) element.removeAttribute(name);
    } else {
      const next = String(value);
      if (element.getAttribute(name) !== next) element.setAttribute(name, next);
    }
  };
  const sleeping = () => document.body.classList.contains('display-mode') && !awake;
  const canRead = () => active && !document.hidden && !sleeping() && Boolean(session?.paired);
  const timeZone = () => session?.timezone || 'America/Los_Angeles';

  function computeLocalTide(extremes, nowMs) {
    if (!Array.isArray(extremes) || extremes.length < 2 || !Number.isFinite(nowMs)) return null;
    let prev = null;
    let next = null;
    let nextHigh = null;
    let nextLow = null;
    for (const point of extremes) {
      const ms = Date.parse(point?.time);
      if (!Number.isFinite(ms)) continue;
      if (ms <= nowMs) {
        prev = { ...point, ms };
      } else {
        if (!next) next = { ...point, ms };
        if (point.type === 'H' && !nextHigh) nextHigh = { type: 'H', heightFt: point.heightFt, time: point.time };
        if (point.type === 'L' && !nextLow) nextLow = { type: 'L', heightFt: point.heightFt, time: point.time };
        if (next && nextHigh && nextLow) break;
      }
    }
    if (!prev || !next || next.ms <= prev.ms) return null;
    const fraction = (nowMs - prev.ms) / (next.ms - prev.ms);
    const heightFt = prev.heightFt + (next.heightFt - prev.heightFt) * (1 - Math.cos(Math.PI * fraction)) / 2;
    return {
      heightFt: Math.round(heightFt * 10) / 10,
      trend: next.heightFt >= prev.heightFt ? 'rising' : 'falling',
      next: { type: next.type, heightFt: next.heightFt, time: next.time },
      nextHigh,
      nextLow
    };
  }

  function compactTime(iso) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return '';
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: timeZone(),
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
      }).formatToParts(new Date(ms));
      const hour = parts.find(p => p.type === 'hour')?.value || '';
      const minute = parts.find(p => p.type === 'minute')?.value || '';
      const period = (parts.find(p => p.type === 'dayPeriod')?.value || '').toLowerCase();
      return `${hour}:${minute}${period ? period[0] : ''}`;
    } catch {
      return '';
    }
  }

  function formatHeight(surf) {
    if (!surf || !Number.isFinite(surf.minFt) || !Number.isFinite(surf.maxFt)) return '—';
    const min = Math.round(surf.minFt);
    const max = Math.round(surf.maxFt);
    return min === max ? `${min} ft` : `${min}–${max} ft`;
  }

  function formatWaterTemp(data) {
    if (data?.waterTemp && Number.isFinite(data.waterTemp.value)) {
      return `${Math.round(data.waterTemp.value)}°`;
    }
    return '—';
  }

  function formatSwellLine(data) {
    const swell = data?.swell;
    const parts = [];
    if (swell?.direction && Number.isFinite(swell?.degrees)) parts.push(`${swell.direction} ${Math.round(swell.degrees)}°`);
    else if (swell?.direction) parts.push(swell.direction);
    else if (Number.isFinite(swell?.degrees)) parts.push(`${Math.round(swell.degrees)}°`);
    if (Number.isFinite(swell?.periodS)) parts.push(`${swell.periodS}s`);
    if (data?.rating?.combo) parts.push('Combo');
    if (parts.length) return parts.join(' · ');
    return data?.stale ? 'Surf unavailable' : 'El Porto / MB';
  }

  function formatTideLine(data, nowMs) {
    const tide = computeLocalTide(data?.tides, nowMs) || data?.tide;
    if (!tide || !Number.isFinite(tide.heightFt)) return data?.stale ? 'Offline' : '';
    const arrow = tide.trend === 'rising' ? '↗' : '↘';
    const upcoming = [tide.nextLow, tide.nextHigh]
      .filter(point => point && point.type && point.time)
      .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
      .map(point => {
        const at = compactTime(point.time);
        return at ? `${point.type} ${at}` : '';
      })
      .filter(Boolean);
    if (upcoming.length) return `${arrow} ${upcoming.join(' · ')}`;
    const nextTime = tide.next?.time ? compactTime(tide.next.time) : '';
    const nextLabel = tide.next?.type && nextTime ? `${tide.next.type} ${nextTime}` : `${tide.heightFt.toFixed(1)} ft`;
    return `${arrow} ${nextLabel}`;
  }

  function formatTooltip(data, nowMs) {
    if (!data) return 'El Porto / MB surf';
    const lines = [`${data.spot || 'El Porto / MB'} surf`];
    if (data.surf) {
      const sets = Number.isFinite(data.surf.localSetsFt) ? ` (sets to ${data.surf.localSetsFt} ft)` : '';
      const src = data.surf.source === 'buoy-estimate' ? 'buoy est.' : 'NWS LOX';
      lines.push(`Surf: ${formatHeight(data.surf)}${sets} · ${data.rating?.label || '—'} (${src})`);
    }
    if (data.swell) {
      const dir = data.swell.direction ? `${data.swell.direction}${Number.isFinite(data.swell.degrees) ? ` ${data.swell.degrees}°` : ''}` : '';
      const ht = Number.isFinite(data.swell.heightFt) ? `${data.swell.heightFt} ft` : '';
      const per = Number.isFinite(data.swell.periodS) ? `@ ${data.swell.periodS}s` : '';
      lines.push(`Buoy 46221: ${[ht, per, dir].filter(Boolean).join(' ')}`);
    }
    if (data.wind && Number.isFinite(data.wind.speedKt)) {
      lines.push(`Wind: ${Math.round(data.wind.speedKt)} kt ${data.wind.direction || ''}`.trim());
    }
    if (data.waterTemp && Number.isFinite(data.waterTemp.value)) {
      lines.push(`Water: ${data.waterTemp.value}°${data.waterTemp.unit || 'F'}`);
    }
    const tide = computeLocalTide(data.tides, nowMs) || data.tide;
    if (tide && Number.isFinite(tide.heightFt)) {
      const parts = [];
      if (tide.nextLow?.time) parts.push(`L ${tide.nextLow.heightFt.toFixed(1)} ft @ ${compactTime(tide.nextLow.time)}`);
      if (tide.nextHigh?.time) parts.push(`H ${tide.nextHigh.heightFt.toFixed(1)} ft @ ${compactTime(tide.nextHigh.time)}`);
      lines.push(`Tide: ${tide.heightFt.toFixed(1)} ft (${tide.trend})${parts.length ? ` · ${parts.join(', ')}` : ''}`);
    }
    if (data.waterQuality) {
      const wq = data.waterQuality;
      if (wq.status !== 'ok' && Array.isArray(wq.reasons) && wq.reasons.length) {
        lines.push(`${wq.spot || 'Manhattan Beach'} water alert: ${wq.reasons.join('; ')}`);
      } else if (wq.riskBand || Number.isFinite(wq.rain72hIn)) {
        const parts = [];
        if (wq.riskBand) parts.push(`${wq.riskBand} bacteria risk`);
        if (Number.isFinite(wq.rain72hIn)) parts.push(`${wq.rain72hIn.toFixed(2)} in rain / 72h`);
        lines.push(`${wq.spot || 'Manhattan Beach'} water: ${parts.join(' · ')}`);
      }
    }
    if (data.airQuality && Number.isFinite(data.airQuality.usAqi)) {
      const aq = data.airQuality;
      const pm = Number.isFinite(aq.pm25) ? ` · PM2.5 ${aq.pm25}` : '';
      lines.push(`Air quality: US AQI ${aq.usAqi}${aq.label ? ` (${aq.label})` : ''}${pm}`);
    }
    if (data.stale && data.error) lines.push(data.error);
    return lines.join('\n');
  }

  function render(nowMs = Date.now(), force = false) {
    if ((!force && sleeping()) || document.hidden) return;
    if (!state) return;
    const level = state.rating?.level || 'unknown';
    const grade = state.rating?.grade || 'unknown';
    const accent = Boolean(state.rating?.accent);
    setAttr(pill, 'data-level', level);
    setAttr(pill, 'data-grade', grade);
    setAttr(pill, 'data-accent', String(accent));
    setAttr(pill, 'data-stale', String(Boolean(state.stale)));
    setAttr(pill, 'title', formatTooltip(state, nowMs));
    setText(heightEl, formatHeight(state.surf));
    setText(swellEl, formatSwellLine(state));
    setText(tideEl, formatTideLine(state, nowMs));
    setText(waterTempEl, formatWaterTemp(state));
    const wq = state.waterQuality;
    const alertStatus = wq && (wq.status === 'warning' || wq.status === 'caution') ? wq.status : 'ok';
    if (waterAlertEl) {
      const show = alertStatus !== 'ok';
      if (waterAlertEl.hidden !== !show) waterAlertEl.hidden = !show;
      setAttr(waterAlertEl, 'data-status', show ? alertStatus : null);
      setAttr(waterAlertEl, 'title', show ? (wq.reasons?.join('; ') || 'Manhattan Beach water quality advisory') : null);
    }
    const aq = state.airQuality;
    const aqStatus = aq && (aq.status === 'warning' || aq.status === 'caution') ? aq.status : 'ok';
    if (aqiAlertEl) {
      const showAq = aqStatus !== 'ok';
      if (aqiAlertEl.hidden !== !showAq) aqiAlertEl.hidden = !showAq;
      setAttr(aqiAlertEl, 'data-status', showAq ? aqStatus : null);
      setAttr(aqiAlertEl, 'title', showAq ? (aq.reason || 'Unhealthy air quality') : null);
    }
  }

  function updateTideOnly() {
    if (sleeping() || document.hidden || !state) return;
    const nowMs = Date.now();
    setText(tideEl, formatTideLine(state, nowMs));
    setAttr(pill, 'title', formatTooltip(state, nowMs));
  }

  function stopTimer() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }

  function scheduleRefresh() {
    stopTimer();
    if (!canRead()) return;
    const delay = refreshAt > 0
      ? Math.max(1000, Math.min(SURF_REFRESH_MS, refreshAt - Date.now()))
      : SURF_REFRESH_MS;
    timer = setTimeout(() => { timer = null; load(); }, delay);
  }

  async function load(initial = false) {
    if (!canRead() && !(initial && !state && active && !document.hidden && Boolean(session?.paired))) { queued = true; stopTimer(); return; }
    if (reading) { queued = true; return; }
    stopTimer();
    queued = false;
    reading = true;
    try {
      const response = await fetch('/api/surf', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(20000)
      });
      const next = await response.json();
      if (!response.ok || !next || typeof next !== 'object') throw new Error('Surf request failed.');
      state = next;
      const deadline = Date.parse(state.nextRefreshAt);
      const now = Date.now();
      refreshAt = Number.isFinite(deadline) ? (deadline > now ? deadline : now + SURF_RETRY_MS) : now + SURF_REFRESH_MS;
      render(now, initial);
    } catch {
      refreshAt = Date.now() + SURF_RETRY_MS;
      if (state) {
        state = { ...state, stale: true };
        render();
      } else {
        setAttr(pill, 'data-level', 'unknown');
        setAttr(pill, 'data-grade', 'unknown');
        setAttr(pill, 'data-accent', 'false');
        setAttr(pill, 'data-stale', 'true');
        setText(heightEl, '—');
        setText(swellEl, 'Surf unavailable');
        setText(tideEl, '');
        setText(waterTempEl, '—');
      }
    } finally {
      reading = false;
      if (queued && canRead()) load();
      else scheduleRefresh();
    }
  }

  window.addEventListener('mirror-data-session', event => {
    const next = event.detail;
    const changed = !session?.paired && Boolean(next?.paired) || session?.units !== next?.units || session?.timezone !== next?.timezone;
    session = next;
    if (!session?.paired) { stopTimer(); return; }
    if (changed || !state) load(!state);
    else render();
  });
  window.addEventListener('mirror-surf-change', load);
  window.addEventListener('mirror-data-minute', updateTideOnly);
  window.addEventListener('mirror-display-power', event => {
    if (typeof event.detail?.awake === 'boolean') {
      awake = event.detail.awake;
      if (!awake) { stopTimer(); queued = true; }
      else { render(); if (queued || Date.now() >= refreshAt) load(); else scheduleRefresh(); }
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { stopTimer(); queued = true; }
    else { render(); if (queued || Date.now() >= refreshAt) load(); else scheduleRefresh(); }
  });
  window.addEventListener('pagehide', () => { active = false; stopTimer(); });
  window.addEventListener('pageshow', () => { active = true; if (canRead()) load(); });
})();
