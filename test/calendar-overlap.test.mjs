import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const appSource = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));

function runApp({ initialTime, events }) {
  let now = Date.parse(initialTime);
  const rows = [];
  class Element extends EventTarget {
    constructor() {
      super();
      this.children = []; this.dataset = {}; this.attributes = {}; this.open = false;
      this.selectedOptions = []; this.clientWidth = 1080; this.clientHeight = 1920;
      this.textContent = '';
      this.style = { properties: {}, setProperty(n, v) { this.properties[n] = v; }, getPropertyValue(n) { return this.properties[n] ?? ''; } };
      const classes = new Set();
      this.classList = {
        contains: name => classes.has(name),
        add: (...names) => names.forEach(n => classes.add(n)),
        remove: (...names) => names.forEach(n => classes.delete(n)),
        toggle: (name, enabled = !classes.has(name)) => { enabled ? classes.add(name) : classes.delete(name); return enabled; }
      };
      Object.defineProperty(this, 'className', {
        get: () => [...classes].join(' '),
        set: value => {
          classes.clear(); value.split(/\s+/).filter(Boolean).forEach(n => classes.add(n));
          if (classes.has('event-row')) rows.push(this);
        }
      });
    }
    setAttribute(n, v) { this.attributes[n] = String(v); if (n === 'class') this.className = v; }
    getAttribute(n) { return this.attributes[n] ?? null; }
    append(...c) { this.children.push(...c); }
    get childElementCount() { return this.children.length; }
    replaceChildren(...c) { this.children = c; }
    querySelectorAll() { return []; }
    querySelector(sel) {
      return this.children.find(c => c.classList?.contains(sel.slice(1))) ||
        this.children.map(c => c.querySelector?.(sel)).find(Boolean) || null;
    }
  }
  const elements = new Map();
  const el = sel => { if (!elements.has(sel)) elements.set(sel, new Element()); return elements.get(sel); };
  const document = new EventTarget();
  document.hidden = false;
  document.body = new Element();
  Object.assign(document.body.dataset, { style: 'base-style-1', motion: 'on', motionLevel: 'subtle' });
  document.querySelector = sel => sel === 'dialog[open]' ? null : el(sel);
  document.querySelectorAll = () => [];
  document.createElement = () => new Element();
  document.createTextNode = text => Object.assign(new Element(), { textContent: text });
  const window = new EventTarget();
  class FakeDate extends Date {
    constructor(...a) { super(...(a.length ? a : [now])); }
    static now() { return now; }
  }
  const responses = {
    '/api/state': {
      csrfToken: 'tok',
      config: { timezone: 'America/Los_Angeles', units: 'fahrenheit', location: { name: 'Example city' }, display: { calendarView: 'today', style: 'base-style-1' } },
      accounts: [{ id: 'a1', calendars: [{ id: 'c1', selected: true }] }, { id: 'a2', calendars: [{ id: 'c2', selected: true }] }],
      chores: [],
      sync: { errors: [] }
    },
    '/api/agenda': { events, timezone: 'America/Los_Angeles', stale: false, errors: [], nextRefreshAt: new Date(now + 300000).toISOString() },
    '/api/weather': { temperature: 66, code: 0, high: 68, low: 52, nextRefreshAt: new Date(now + 43200000).toISOString() }
  };
  const ctx = {
    window, document, Date: FakeDate, Intl, URL, AbortController,
    CustomEvent: class CustomEvent extends Event { constructor(t, i = {}) { super(t); this.detail = i.detail; } },
    ResizeObserver: class { observe() {} },
    location: { href: 'http://127.0.0.1:8792/?display=1' },
    history: { replaceState() {} },
    getComputedStyle: () => ({ height: '60px', paddingLeft: '0', paddingRight: '0', paddingTop: '0', paddingBottom: '0' }),
    setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {},
    fetch: async url => ({ ok: true, json: async () => structuredClone(responses[url] || {}) })
  };
  vm.runInNewContext(appSource, ctx);
  return { rows, setNow: ms => { now = ms; } };
}

test('cross-calendar overlapping timed meetings are marked is-overlap while back-to-back, same-calendar, and all-day events are not', async () => {
  const { rows } = runApp({
    initialTime: '2026-12-13T17:00:00Z', // 9:00 AM PST
    events: [
      // All-day event should never trigger overlap
      { id: 'ad', accountId: 'a1', calendarId: 'c1', calendarName: 'Parent A', title: 'All Day', start: '2026-12-13', end: '2026-12-14', allDay: true },
      // Overlapping pair across two calendars (10:00-11:00 and 10:30-11:30 PST)
      { id: 'm1', accountId: 'a1', calendarId: 'c1', calendarName: 'Parent A', title: 'Standup A', start: '2026-12-13T18:00:00Z', end: '2026-12-13T19:00:00Z', allDay: false },
      { id: 'm2', accountId: 'a2', calendarId: 'c2', calendarName: 'Parent B', title: 'Design Review B', start: '2026-12-13T18:30:00Z', end: '2026-12-13T19:30:00Z', allDay: false },
      // Back-to-back with m2 (11:30-12:00 PST) -> NOT overlapping
      { id: 'm3', accountId: 'a1', calendarId: 'c1', calendarName: 'Parent A', title: 'Lunch Sync A', start: '2026-12-13T19:30:00Z', end: '2026-12-13T20:00:00Z', allDay: false },
      // Same-calendar double booking (1:00-2:00 and 1:30-2:30 PST both on c1) -> NOT a two-parent conflict
      { id: 'm4', accountId: 'a1', calendarId: 'c1', calendarName: 'Parent A', title: 'Hold 1', start: '2026-12-13T21:00:00Z', end: '2026-12-13T22:00:00Z', allDay: false },
      { id: 'm5', accountId: 'a1', calendarId: 'c1', calendarName: 'Parent A', title: 'Hold 2', start: '2026-12-13T21:30:00Z', end: '2026-12-13T22:30:00Z', allDay: false }
    ]
  });
  await settle();
  await settle();
  await settle();

  const byTitle = title => rows.filter(r => r.querySelector('.event-title')?.textContent === title).at(-1);
  assert.equal(byTitle('Standup A').classList.contains('is-overlap'), true);
  assert.equal(byTitle('Design Review B').classList.contains('is-overlap'), true);
  assert.equal(byTitle('Lunch Sync A').classList.contains('is-overlap'), false);
  assert.equal(byTitle('Hold 1').classList.contains('is-overlap'), false);
  assert.equal(byTitle('Hold 2').classList.contains('is-overlap'), false);
});
