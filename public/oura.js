'use strict';
(() => {
  const summary = document.querySelector('[data-oura-summary]');
  if (!summary) return;
  const settings = document.querySelector('[data-oura-settings]');
  const phone = document.querySelector('[data-oura-phone]');
  const display = document.querySelector('.mirror-display');
  const $ = selector => document.querySelector(selector);
  let session = null, state = null, reading = false, queued = false, busy = false;
  let awake = true, active = true, revision = 0;
  const cards = new Map(), accountRows = new Map();
  const node = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const setText = (element, value) => { if (element && element.textContent !== value) element.textContent = value; };
  const setProperty = (element, key, value) => { if (element && element[key] !== value) element[key] = value; };
  const setAttribute = (element, key, value) => {
    if (value === null) { if (element.hasAttribute(key)) element.removeAttribute(key); }
    else if (element.getAttribute(key) !== value) element.setAttribute(key, value);
  };
  function reconcile(parent, entries, accounts, create, update) {
    const ids = new Set(accounts.map(account => account.id));
    for (const [id, entry] of entries) {
      if (!ids.has(id)) { entry.element.remove(); entries.delete(id); }
    }
    accounts.forEach((account, index) => {
      let entry = entries.get(account.id);
      if (!entry) { entry = create(account); entries.set(account.id, entry); }
      update(entry, account);
      if (parent.children[index] !== entry.element) parent.insertBefore(entry.element, parent.children[index] || null);
    });
  }
  function message(selector, text) {
    const element = $(selector);
    if (!element) return;
    setText(element, text); setProperty(element, 'hidden', !text);
  }
  const canRead = () => active && !document.hidden && session?.paired;
  const sleeping = () => document.body.classList.contains('display-mode') && !awake;
  function today() {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: session?.timezone || 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)?.value).join('-');
  }
  function validScore(value) { return Number.isInteger(value) && value >= 0 && value <= 100; }
  function validCount(value) { return Number.isInteger(value) && value >= 0; }
  function duration(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '—';
    if (seconds > 0 && seconds < 60) return '<1m';
    const minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60);
    return hours ? `${hours}h${minutes % 60 ? ` ${minutes % 60}m` : ''}` : `${minutes}m`;
  }
  function metrics(account) {
    const stages = account.sleep?.epochSeconds === 30 ? '; estimated from 30-second stages' : account.sleep?.epochSeconds === 300 ? '; estimated from 5-minute stages' : '';
    return [
      { key: 'readiness', label: 'readiness', data: account.readiness, value: validScore(account.readiness?.score) ? String(account.readiness.score) : '—' },
      { key: 'steps', label: 'steps', data: account.activity, value: validCount(account.activity?.steps) ? account.activity.steps.toLocaleString('en-US') : '—' },
      { key: 'sleep', label: 'sleep', data: account.sleep, error: account.sleepError, value: duration(account.sleep?.totalSleepSeconds), detail: 'Main-night sleep duration' },
      { key: 'sleep-score', label: 'sleep score', data: account.sleepScore, error: account.sleepScoreError, value: validScore(account.sleepScore?.score) ? String(account.sleepScore.score) : '—' },
      { key: 'wakeups', label: 'wake ups', data: account.sleep, error: account.sleepError, value: validCount(account.sleep?.wakeups) ? String(account.sleep.wakeups) : '—', detail: `Estimated awakenings during the main sleep period${stages}; not an exact count` },
      { key: 'stress', label: 'stressed time', data: account.stress, error: account.stressError, value: duration(account.stress?.stressSeconds), detail: 'Oura daytime physiological stress duration; not a mood score' },
    ];
  }
  function metricState(metric, current) {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(metric.data?.day || '') ? metric.data.day : '';
    const otherDay = Boolean(day && day !== current);
    const stale = Boolean(metric.error || metric.data?.stale || metric.data?.current === false || otherDay);
    const shortDay = otherDay ? new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(`${day}T12:00:00Z`)) : '';
    const title = [metric.detail || metric.label, day || 'No data date', metric.value === '—' ? 'Not available' : '', metric.error ? 'This metric could not refresh; last available value shown' : stale ? 'Last available data' : ''].filter(Boolean).join(' · ');
    return { stale, title, label: shortDay ? `${metric.label} · ${shortDay}` : metric.label };
  }
  function age(account) {
    const current = today(), sync = Date.parse(account.lastSync);
    const values = metrics(account), states = values.map(metric => metricState(metric, current));
    const otherDays = values.map(metric => metric.data?.day).filter(day => /^\d{4}-\d{2}-\d{2}$/.test(day || '') && day !== current);
    const oldSync = Number.isFinite(sync) && Date.now() - sync > 30 * 60000;
    const providerStale = states.some(metric => metric.stale);
    const partial = values.some(metric => metric.value === '—' || metric.error);
    const stamp = Number.isFinite(sync) ? new Intl.DateTimeFormat('en-US', { timeZone: session?.timezone || 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(sync)) : '';
    const note = account.needsReconnect ? 'Reconnect in mirror settings' : account.error ? 'Refresh unavailable · last available data' : otherDays.length ? 'Check data date · sync your ring' : partial ? 'Partial Oura data' : oldSync || providerStale ? 'Last available data · sync your ring' : 'Latest available data';
    const stale = Boolean(account.needsReconnect || account.error || otherDays.length || oldSync || providerStale || partial);
    const notice = account.needsReconnect ? 'Reconnect Oura' : account.error ? 'Refresh unavailable' : otherDays.length ? 'Check data dates' : partial ? 'Partial Oura data' : oldSync || providerStale ? 'Last available data' : stamp ? '' : 'Waiting for Oura';
    const detail = [note, ...values.filter((metric, i) => metric.value === '—' || states[i].stale).map((metric, i) => metricState(metric, current).title)].join('\n');
    return { stale, notice, detail, text: stamp ? `${note} · updated ${stamp}` : account.needsReconnect ? note : `${note} · awaiting an update` };
  }
  function updateTimes() {
    if (sleeping() || document.hidden) return;
    const day = today();
    for (const { account, element: card, label, stats } of cards.values()) {
      const current = age(account);
      if (card.dataset.stale !== String(current.stale)) card.dataset.stale = String(current.stale);
      const text = display ? current.notice : current.text;
      setText(label, text); setProperty(label, 'hidden', !text);
      if (label.title !== current.detail) label.title = current.detail;
      for (const { metric, element, caption } of stats) {
        const value = metricState(metric, day);
        if (element.dataset.stale !== String(value.stale)) element.dataset.stale = String(value.stale);
        if (element.title !== value.title) element.title = value.title;
        setText(caption, value.label);
      }
    }
  }
  function card(account) {
    const item = node('article', 'oura-card'), person = node('h3', 'oura-person', String(account.label || 'Oura'));
    person.title = person.textContent;
    const header = node('div', 'oura-header'), updated = node('p', 'oura-updated'), group = node('div', 'oura-stats');
    header.append(person, updated);
    const stats = metrics(account).map(metric => {
      const element = node('p', 'oura-stat'), caption = node('span', '', metric.label);
      element.dataset.metric = metric.key;
      const value = node('strong', '', metric.value);
      element.append(value, caption); group.append(element);
      return { metric, element, caption, value };
    });
    const meter = node('meter', 'oura-meter');
    meter.min = 0; meter.max = 100;
    item.append(header, group, meter);
    return { account, element: item, person, meter, label: updated, stats };
  }
  function updateCard(entry, account) {
    // Keep fresh account/metric references even when every visible value matches.
    entry.account = account;
    const name = String(account.label || 'Oura'), values = metrics(account);
    setText(entry.person, name); setProperty(entry.person, 'title', name);
    entry.stats.forEach((stat, index) => { stat.metric = values[index]; setText(stat.value, stat.metric.value); });
    const score = account.readiness?.score, valid = validScore(score);
    setProperty(entry.meter, 'value', valid ? score : 0);
    const level = !valid ? 'missing' : score >= 85 ? 'high' : score >= 70 ? 'steady' : score >= 60 ? 'moderate' : 'low';
    if (entry.meter.dataset.level !== level) entry.meter.dataset.level = level;
    setAttribute(entry.meter, 'aria-label', valid ? `${name} readiness` : null);
    setAttribute(entry.meter, 'aria-valuenow', valid ? String(score) : null);
    setAttribute(entry.meter, 'aria-hidden', valid ? null : 'true');
  }
  function updateDisabled() {
    const connect = $('[data-oura-connect-form] button');
    const refresh = new Set(document.querySelectorAll('[data-oura-refresh]'));
    settings?.querySelectorAll('input,button').forEach(element => {
      if (element !== connect && !refresh.has(element)) setProperty(element, 'disabled', busy || !session?.paired);
    });
    const connectLabel = $('[data-oura-connect-form] input')?.value.trim().toLowerCase();
    const reconnecting = state?.accounts?.some(account => String(account.label).toLowerCase() === connectLabel);
    setProperty(connect, 'disabled', Boolean(busy || !session?.paired || !state?.configured || location.hostname !== 'localhost' || (state?.accounts?.length || 0) >= 2 && !reconnecting));
    refresh.forEach(button => setProperty(button, 'disabled', Boolean(busy || !session?.paired || !state?.accounts?.length)));
  }
  function accountRow(account) {
    const element = node('div', 'oura-account'), copy = node('div', 'oura-account-copy');
    const person = node('strong'), label = node('p'), disconnect = node('button', '', 'Disconnect');
    const entry = { account, element, person, label };
    copy.append(person, label); disconnect.type = 'button';
    disconnect.addEventListener('click', () => mutate('/api/oura/disconnect', { accountId: entry.account.id }, 'Oura account disconnected.'));
    element.append(copy, disconnect); return entry;
  }
  function renderSettings() {
    if (!settings) return;
    reconcile($('[data-oura-accounts]'), accountRows, state?.accounts || [], accountRow, (entry, account) => {
      entry.account = account;
      setText(entry.person, String(account.label || 'Oura')); setText(entry.label, age(account).text);
    });
    if (!state) return;
    setText($('[data-oura-configuration]'), state.configured ? 'Oura setup saved. Connect up to two people.' : 'Add the Oura application details to connect your rings.');
    if (!state.configured) setProperty($('[data-oura-setup]'), 'open', true);
    const redirect = $('[data-oura-redirect]');
    if (typeof state.redirectUri === 'string') { setText(redirect, `Redirect URI: ${state.redirectUri}`); setProperty(redirect, 'hidden', false); }
    const localNotice = $('[data-oura-localhost]');
    if (location.hostname !== 'localhost' && typeof state.setupUrl === 'string') {
      const setup = new URL(state.setupUrl);
      if (setup.protocol === 'http:' && setup.hostname === 'localhost' && setup.port === location.port) {
        setProperty($('[data-oura-setup-link]'), 'href', setup.href); setProperty(localNotice, 'hidden', false);
      }
    } else setProperty(localNotice, 'hidden', true);
  }
  function render() {
    renderSettings();
    if (session?.paired && (sleeping() || document.hidden)) return;
    const accounts = session?.paired ? (state?.accounts || []).slice(0, 2) : [];
    reconcile(summary, cards, accounts, card, updateCard);
    setProperty(summary, 'hidden', !accounts.length);
    setProperty(phone, 'hidden', !accounts.length);
    if (display && display.classList.contains('has-oura') !== Boolean(accounts.length)) {
      display.classList.toggle('has-oura', Boolean(accounts.length));
      window.dispatchEvent(new CustomEvent('mirror-oura-layout'));
    }
    updateTimes(); updateDisabled();
  }
  async function request(path, body) {
    if (!session?.paired) throw new Error('Connect to the mirror first.');
    const options = { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(45000) };
    if (body !== undefined) {
      if (!session.csrfToken) throw new Error('Refresh the mirror connection and try again.');
      options.method = 'POST'; options.headers['Content-Type'] = 'application/json'; options.headers['X-CSRF-Token'] = session.csrfToken; options.body = JSON.stringify(body);
    }
    const response = await fetch(path, options), result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Oura is unavailable. Try again shortly.');
    return result;
  }
  async function load() {
    if (!canRead()) { queued = true; return; }
    if (reading || busy) { queued = true; return; }
    queued = false; reading = true; const version = revision;
    try {
      const next = await request('/api/oura');
      if (version !== revision || !session?.paired) return;
      if (!Array.isArray(next.accounts)) throw new Error('Oura returned an unexpected response.');
      state = next; render();
    } catch (error) { if (version === revision) message('[data-oura-error]', error.message); }
    finally { reading = false; if (queued && canRead() && !busy) load(); }
  }
  async function mutate(path, body, success) {
    if (busy) return;
    busy = true; revision++; message('[data-oura-error]', ''); message('[data-oura-message]', ''); updateDisabled();
    try { await request(path, body); message('[data-oura-message]', success); }
    catch (error) { message('[data-oura-error]', error.message); }
    finally { busy = false; updateDisabled(); await load(); }
  }
  $('[data-oura-client-form]')?.addEventListener('submit', async event => {
    event.preventDefault(); const form = event.currentTarget;
    const body = { clientId: form.elements.clientId.value.trim(), clientSecret: form.elements.clientSecret.value.trim() };
    form.elements.clientSecret.value = '';
    await mutate('/api/oura/client', body, 'Oura setup saved. Connect each account below.');
  });
  $('[data-oura-connect-form]')?.addEventListener('submit', async event => {
    event.preventDefault(); if (busy) return;
    const label = event.currentTarget.elements.label.value.trim();
    busy = true; updateDisabled(); message('[data-oura-error]', '');
    try {
      const { url } = await request('/api/oura/connect', { label });
      const target = new URL(url);
      if (target.protocol !== 'https:' || target.hostname !== 'cloud.ouraring.com') throw new Error('The Oura sign-in address was not recognized.');
      location.assign(target.href);
    } catch (error) { message('[data-oura-error]', error.message); busy = false; updateDisabled(); }
  });
  $('[data-oura-connect-form] input')?.addEventListener('input', updateDisabled);
  document.querySelectorAll('[data-oura-refresh]').forEach(button => button.addEventListener('click', () => mutate('/api/oura/refresh', {}, 'Oura refresh requested. Sync your ring in the Oura app to send newer data.')));
  window.addEventListener('mirror-data-session', event => {
    const next = event.detail, changed = session?.csrfToken !== next?.csrfToken || session?.paired !== next?.paired;
    session = next;
    if (!session?.paired) { revision++; state = null; render(); return; }
    if (changed) load(); else { renderSettings(); updateTimes(); updateDisabled(); }
  });
  window.addEventListener('mirror-oura-change', load);
  window.addEventListener('mirror-data-minute', updateTimes);
  window.addEventListener('mirror-display-power', event => { if (typeof event.detail?.awake === 'boolean') { awake = event.detail.awake; if (awake) render(); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); load(); } });
  window.addEventListener('pagehide', () => { active = false; });
  window.addEventListener('pageshow', () => { active = true; if (session?.paired) load(); });
  const url = new URL(location.href), callback = url.searchParams.get('oura');
  if (settings && callback) {
    const messages = { connected: 'Oura account connected.', denied: 'Oura access was not granted. Connect again when ready.', invalid: 'This Oura sign-in expired. Start a new connection.', scope: 'Allow access to your daily Oura data to show readiness and steps.', limit: 'Two people are already connected. Reconnect an existing name or disconnect one first.', failed: 'Oura sign-in could not finish. Check the application setup and try again.' };
    if (messages[callback]) {
      $('#settings-dialog')?.showModal(); message(callback === 'connected' ? '[data-oura-message]' : '[data-oura-error]', messages[callback]);
      url.searchParams.delete('oura'); history.replaceState({}, '', url);
    }
  }
  updateDisabled();
})();
