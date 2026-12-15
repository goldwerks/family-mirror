import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/surf.js', import.meta.url), 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));

function createClient() {
  let now = Date.parse('2026-12-13T15:55:00Z');
  let response = {
    spot: 'El Porto / MB',
    surf: { minFt: 3, maxFt: 5, localSetsFt: 6, source: 'nws-lox' },
    swell: { heightFt: 2.6, periodS: 14, direction: 'WNW', degrees: 288 },
    wind: { speedKt: 5, direction: 'ENE', degrees: 65 },
    waterTemp: { value: 68.4, unit: 'F', source: 'noaa-9410840' },
    waterQuality: { spot: 'Manhattan Beach', status: 'ok', advisoryActive: false, riskBand: 'Low', rain72hIn: 0, reasons: [] },
    airQuality: { status: 'ok', usAqi: 31, pm25: 5.6, label: 'Good', reason: null },
    tide: { heightFt: 4.0, trend: 'rising', next: { type: 'H', heightFt: 4.9, time: '2026-12-13T18:48:00.000Z' } },
    tides: [
      { time: '2026-12-13T12:37:00.000Z', heightFt: 2.9, type: 'L' },
      { time: '2026-12-13T18:48:00.000Z', heightFt: 4.9, type: 'H' },
      { time: '2026-12-14T02:33:00.000Z', heightFt: 0.1, type: 'L' },
      { time: '2026-12-14T09:47:00.000Z', heightFt: 3.5, type: 'H' }
    ],
    rating: { level: 'excellent', grade: 'blue', label: 'Excellent', accent: true, combo: true },
    ripRisk: 'Moderate',
    updatedAt: '2026-12-13T16:00:00.000Z',
    stale: false,
    error: null,
    nextRefreshAt: '2026-12-13T16:30:00.000Z'
  };

  const writes = [], requests = [], timers = new Map();
  let nextTimerId = 1;

  class Element extends EventTarget {
    constructor(name) {
      super();
      this.name = name;
      this.attributes = new Map();
      this._text = '';
      this.classList = {
        _set: new Set(),
        contains(v) { return this._set.has(v); },
        add(v) { this._set.add(v); },
        remove(v) { this._set.delete(v); }
      };
    }
    get textContent() { return this._text; }
    set textContent(value) {
      writes.push({ target: this.name, type: 'text', value: String(value) });
      this._text = String(value);
    }
    setAttribute(key, value) {
      writes.push({ target: this.name, type: 'attr', key, value: String(value) });
      this.attributes.set(key, String(value));
    }
    getAttribute(key) { return this.attributes.get(key) ?? null; }
    hasAttribute(key) { return this.attributes.has(key); }
    removeAttribute(key) {
      writes.push({ target: this.name, type: 'removeAttr', key });
      this.attributes.delete(key);
    }
    get hidden() { return this.hasAttribute('hidden'); }
    set hidden(value) { value ? this.setAttribute('hidden', '') : this.removeAttribute('hidden'); }
    querySelector(selector) { return children[selector] || null; }
  }

  const pill = new Element('pill');
  const children = {
    '[data-surf-height]': new Element('height'),
    '[data-surf-swell]': new Element('swell'),
    '[data-surf-tide]': new Element('tide'),
    '[data-surf-water-temp]': new Element('waterTemp'),
    '[data-water-alert]': Object.assign(new Element('waterAlert'), { hidden: true }),
    '[data-aqi-alert]': Object.assign(new Element('aqiAlert'), { hidden: true })
  };

  const document = new EventTarget();
  document.hidden = false;
  document.body = new Element('body');
  document.body.classList.add('display-mode');
  document.querySelector = selector => selector === '[data-surf-pill]' ? pill : null;

  const window = new EventTarget();
  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }

  const context = {
    window,
    document,
    Date: FakeDate,
    Intl,
    AbortSignal,
    CustomEvent: class CustomEvent extends Event { constructor(type, init = {}) { super(type); this.detail = init.detail; } },
    setTimeout: (fn, ms) => { const id = nextTimerId++; timers.set(id, { fn, at: now + ms, ms }); return id; },
    clearTimeout: id => { timers.delete(id); },
    fetch: async url => {
      requests.push(String(url));
      return { ok: true, json: async () => structuredClone(response) };
    }
  };
  vm.runInNewContext(source, context);

  return {
    pill,
    children,
    writes,
    requests,
    timers,
    setNow: ms => { now = ms; },
    getResponse: () => response,
    setResponse: next => { response = next; },
    dispatchSession: (detail = { paired: true, timezone: 'America/Los_Angeles', units: 'fahrenheit' }) => {
      window.dispatchEvent(new context.CustomEvent('mirror-data-session', { detail }));
    },
    dispatchMinute: () => window.dispatchEvent(new Event('mirror-data-minute')),
    dispatchSurfChange: () => window.dispatchEvent(new Event('mirror-surf-change')),
    dispatchPower: awake => window.dispatchEvent(new context.CustomEvent('mirror-display-power', { detail: { awake } }))
  };
}

test('surf pill renders clean combo state and avoids redundant DOM writes', async () => {
  const client = createClient();
  client.dispatchSession();
  await settle();

  assert.deepEqual(client.requests, ['/api/surf']);
  assert.equal(client.children['[data-surf-height]'].textContent, '3–5 ft');
  assert.equal(client.children['[data-surf-swell]'].textContent, 'WNW 288° · 14s · Combo');
  assert.equal(client.children['[data-surf-water-temp]'].textContent, '68°');
  assert.equal(client.children['[data-water-alert]'].hidden, true);
  assert.equal(client.children['[data-aqi-alert]'].hidden, true);
  assert.equal(client.children['[data-surf-tide]'].textContent, '↗ H 10:48a · L 6:33p');
  assert.equal(client.pill.getAttribute('data-level'), 'excellent');
  assert.equal(client.pill.getAttribute('data-grade'), 'blue');
  assert.equal(client.pill.getAttribute('data-accent'), 'true');
  assert.equal(client.timers.size, 1);

  // Identical payload via SSE produces zero DOM writes
  client.writes.length = 0;
  client.dispatchSurfChange();
  await settle();
  assert.equal(client.writes.length, 0);

  // Minute tick within same 0.1 ft step produces zero DOM writes and zero network calls
  const countBefore = client.requests.length;
  client.setNow(Date.parse('2026-12-13T15:56:00Z'));
  client.dispatchMinute();
  assert.equal(client.requests.length, countBefore);
  assert.equal(client.writes.length, 0);

  // Crossing past the 10:48a high tide flips locally to falling with next Low then next High
  client.setNow(Date.parse('2026-12-13T19:00:00Z'));
  client.dispatchMinute();
  assert.equal(client.requests.length, countBefore);
  assert.equal(client.children['[data-surf-tide]'].textContent, '↘ L 6:33p · H 1:47a');
  assert.deepEqual(client.writes.map(w => w.target), ['tide', 'pill']);

  // Triggering a Manhattan Beach rain/bacteria warning and unhealthy AQI shows both alert icons
  client.setResponse({
    ...structuredClone(client.getResponse()),
    waterQuality: { spot: 'Manhattan Beach', status: 'warning', advisoryActive: true, riskBand: 'High', rain72hIn: 0.35, reasons: ['Official health advisory (28th Street)'] },
    airQuality: { status: 'caution', usAqi: 122, pm25: 44.1, label: 'Sensitive Groups', reason: 'US AQI 122 (Unhealthy for sensitive groups)' }
  });
  client.dispatchSurfChange();
  await settle();
  assert.equal(client.children['[data-water-alert]'].hidden, false);
  assert.equal(client.children['[data-water-alert]'].getAttribute('data-status'), 'warning');
  assert.equal(client.children['[data-aqi-alert]'].hidden, false);
  assert.equal(client.children['[data-aqi-alert]'].getAttribute('data-status'), 'caution');
});

test('surf pill pauses while display sleeps and catches up on wake', async () => {
  const client = createClient();
  client.dispatchSession();
  await settle();
  assert.equal(client.requests.length, 1);

  client.dispatchPower(false);
  assert.equal(client.timers.size, 0);
  client.writes.length = 0;
  client.setNow(Date.parse('2026-12-13T17:00:00Z'));
  client.dispatchMinute();
  client.dispatchSurfChange();
  await settle();
  assert.equal(client.requests.length, 1);
  assert.equal(client.writes.length, 0);

  // Wake triggers catch-up read and updates DOM
  client.dispatchPower(true);
  await settle();
  assert.equal(client.requests.length, 2);
  assert.equal(client.children['[data-surf-tide]'].textContent, '↗ H 10:48a · L 6:33p');
});
