import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/oura.js', import.meta.url), 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));

// Run the actual client with synthetic health data and a DOM that records writes,
// including redundant assignments. No live account, server, or browser is used.
function createClient({phone = false, withSettings = false} = {}) {
  let now = Date.parse('2026-12-11T18:00:00Z');
  let response = {configured:true, accounts:[]};
  const writes = [], requests = [], selectors = new Map();
  function record(target, type, name, value) { writes.push({target, type, name, value}); }
  function matches(element, selector) {
    if (selector.startsWith('.')) return element.classList.contains(selector.slice(1));
    if (selector.startsWith('[')) {
      const match = selector.match(/^\[([^=\]]+)(?:=["']?([^"'\]]+)["']?)?\]$/);
      return Boolean(match && element.hasAttribute(match[1]) && (match[2] === undefined || element.getAttribute(match[1]) === match[2]));
    }
    return element.tagName.toLowerCase() === selector.toLowerCase();
  }
  class Element extends EventTarget {
    constructor(tag = 'div') {
      super(); this.tagName = tag.toUpperCase(); this.children = []; this.parentNode = null;
      this.attributes = new Map(); this._text = '';
      this.dataset = new Proxy({}, {
        get: (_, key) => this.getAttribute('data-' + String(key).replace(/[A-Z]/g, letter => '-' + letter.toLowerCase())) ?? undefined,
        set: (_, key, value) => { this.setAttribute('data-' + String(key).replace(/[A-Z]/g, letter => '-' + letter.toLowerCase()), value); return true; },
      });
      this.classList = {
        contains: name => this.className.split(/\s+/).includes(name),
        toggle: (name, enabled = !this.classList.contains(name)) => {
          const names = new Set(this.className.split(/\s+/).filter(Boolean));
          enabled ? names.add(name) : names.delete(name); this.className = [...names].join(' '); return enabled;
        },
        add: (...names) => names.forEach(name => this.classList.toggle(name, true)),
        remove: (...names) => names.forEach(name => this.classList.toggle(name, false)),
      };
    }
    get textContent() { return this._text + this.children.map(child => child.textContent).join(''); }
    set textContent(value) {
      record(this, 'text', 'textContent', String(value)); this._text = String(value);
      for (const child of this.children) child.parentNode = null;
      this.children = [];
    }
    get className() { return this.getAttribute('class') || ''; }
    set className(value) { this.setAttribute('class', value); }
    get title() { return this.getAttribute('title') || ''; }
    set title(value) { this.setAttribute('title', value); }
    get href() { return this.getAttribute('href') || ''; }
    set href(value) { this.setAttribute('href', value); }
    get type() { return this.getAttribute('type') || ''; }
    set type(value) { this.setAttribute('type', value); }
    get value() { return this.tagName === 'METER' ? Number(this.getAttribute('value') || 0) : this.getAttribute('value') || ''; }
    set value(value) { this.setAttribute('value', value); }
    get min() { return Number(this.getAttribute('min') || 0); }
    set min(value) { this.setAttribute('min', value); }
    get max() { return Number(this.getAttribute('max') || 1); }
    set max(value) { this.setAttribute('max', value); }
    get hidden() { return this.hasAttribute('hidden'); }
    set hidden(value) { value ? this.setAttribute('hidden', '') : this.removeAttribute('hidden'); }
    get disabled() { return this.hasAttribute('disabled'); }
    set disabled(value) { value ? this.setAttribute('disabled', '') : this.removeAttribute('disabled'); }
    get open() { return this.hasAttribute('open'); }
    set open(value) { value ? this.setAttribute('open', '') : this.removeAttribute('open'); }
    get childElementCount() { return this.children.length; }
    get firstElementChild() { return this.children[0] || null; }
    get firstChild() { return this.firstElementChild; }
    get nextSibling() { return this.parentNode?.children[this.parentNode.children.indexOf(this) + 1] || null; }
    get nextElementSibling() { return this.nextSibling; }
    setAttribute(name, value) { record(this, 'attribute', name, String(value)); this.attributes.set(name, String(value)); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    hasAttribute(name) { return this.attributes.has(name); }
    removeAttribute(name) { record(this, 'attribute', name, null); this.attributes.delete(name); }
    contains(element) { return element === this || this.children.some(child => child.contains(element)); }
    insertBefore(element, reference = null) {
      if (element === reference) return element;
      if (element.parentNode) element.parentNode.removeChild(element);
      const index = reference === null ? this.children.length : this.children.indexOf(reference);
      assert.ok(index >= 0, 'insertBefore reference is a child');
      this.children.splice(index, 0, element); element.parentNode = this;
      record(this, 'children', 'insert', element); return element;
    }
    append(...elements) { for (const element of elements) this.insertBefore(element); }
    appendChild(element) { return this.insertBefore(element); }
    removeChild(element) {
      const index = this.children.indexOf(element); assert.ok(index >= 0);
      this.children.splice(index, 1); element.parentNode = null;
      record(this, 'children', 'remove', element); return element;
    }
    remove() { this.parentNode?.removeChild(this); }
    replaceChildren(...elements) {
      for (const child of [...this.children]) this.removeChild(child);
      this._text = ''; this.append(...elements);
    }
    querySelectorAll(selector) {
      const choices = selector.split(',').map(value => value.trim()), found = [];
      for (const child of this.children) {
        if (choices.some(choice => matches(child, choice))) found.push(child);
        found.push(...child.querySelectorAll(selector));
      }
      return found;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  }
  const make = (selector, tag = 'div') => {
    const element = new Element(tag); selectors.set(selector, element);
    if (selector.startsWith('[data-') && !selector.includes(' ')) element.setAttribute(selector.slice(1, -1), '');
    return element;
  };
  const summary = make('[data-oura-summary]', 'section'); summary.hidden = true;
  const display = phone ? null : make('.mirror-display');
  const phonePanel = phone ? make('[data-oura-phone]') : null;
  const settings = withSettings ? make('[data-oura-settings]') : null;
  if (settings) {
    for (const key of ['configuration', 'setup', 'redirect', 'localhost', 'setup-link', 'accounts', 'error', 'message']) settings.append(make(`[data-oura-${key}]`));
    const connect = make('[data-oura-connect-form]', 'form');
    connect.append(make('[data-oura-connect-form] input', 'input'), make('[data-oura-connect-form] button', 'button'));
    settings.append(connect, make('[data-oura-refresh]', 'button'));
  }
  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const document = new EventTarget(), window = new EventTarget();
  document.hidden = false; document.body = new Element('body');
  if (!phone) document.body.classList.add('display-mode');
  document.querySelector = selector => selectors.get(selector) || null;
  document.querySelectorAll = selector => selectors.has(selector) ? [selectors.get(selector)] : [];
  document.createElement = tag => new Element(tag);
  const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, {detail}));
  vm.runInNewContext(source, {
    window, document, Date:FakeDate, Intl, URL, Event, CustomEvent, AbortSignal,
    location:new URL('http://localhost:8792/'), history:{replaceState() {}},
    fetch:async (path, options) => {
      requests.push({path, options});
      return {ok:true, json:async () => structuredClone(response)};
    },
  }, {filename:'public/oura.js'});
  return {
    summary, settings, display, phonePanel, document, requests, selectors, emit,
    setTime: value => { now = Date.parse(value); },
    reset: () => { writes.length = 0; },
    writes: root => writes.filter(write => root.contains(write.target)),
    async connect(accounts) {
      response = {configured:true, accounts:structuredClone(accounts)};
      emit('mirror-data-session', {paired:true, csrfToken:'synthetic-session', timezone:'America/Los_Angeles'});
      await settle();
    },
    async refresh(accounts) {
      response = {configured:true, accounts:structuredClone(accounts)};
      emit('mirror-oura-change'); await settle();
    },
  };
}

function account(id, label) {
  const day = '2026-12-11';
  return {
    id, label, lastSync:'2026-12-11T18:00:00Z',
    readiness:{day, score:80}, activity:{day, steps:1234},
    sleep:{day, totalSleepSeconds:27000, wakeups:5, epochSeconds:30},
    sleepScore:{day, score:82}, stress:{day, stressSeconds:1800},
  };
}
const fixtures = () => [account('person-a', 'Person A'), account('person-b', 'Person B')];
const metric = (card, key) => card.querySelector(`[data-metric="${key}"]`);
const value = (card, key) => metric(card, key).querySelector('strong');
const note = card => card.querySelector('.oura-updated');

test('unchanged and lastSync-only snapshots do not mutate either mirror card', async () => {
  const client = createClient(), accounts = fixtures(); await client.connect(accounts);
  const cards = [...client.summary.children], nodes = cards.flatMap(card => card.querySelectorAll('strong,span,meter'));
  client.reset(); await client.refresh(accounts); client.emit('mirror-data-minute');
  assert.equal(client.writes(client.summary).length, 0);
  client.setTime('2026-12-11T18:05:00Z');
  accounts.forEach(item => { item.lastSync = '2026-12-11T18:05:00Z'; });
  await client.refresh(accounts);
  assert.equal(client.writes(client.summary).length, 0, 'invisible freshness update is retained without DOM writes');
  assert.deepEqual(client.summary.children, cards);
  assert.deepEqual(cards.flatMap(card => card.querySelectorAll('strong,span,meter')), nodes);
});

test('one changed step count updates only that number and preserves both cards', async () => {
  const client = createClient(), accounts = fixtures(); await client.connect(accounts);
  const cards = [...client.summary.children], stepNumber = value(cards[0], 'steps');
  accounts[0].activity.steps = 2345;
  client.reset(); await client.refresh(accounts);
  assert.deepEqual(client.summary.children, cards);
  assert.equal(stepNumber.textContent, '2,345');
  assert.deepEqual(client.writes(client.summary).map(({target,type,name}) => ({target,type,name})), [{target:stepNumber,type:'text',name:'textContent'}]);
});

test('readiness changes preserve the meter and update accessibility in both directions', async () => {
  const client = createClient(), accounts = fixtures(); await client.connect(accounts);
  const card = client.summary.children[0], meter = card.querySelector('meter');
  accounts[0].readiness.score = 91; await client.refresh(accounts);
  assert.equal(card.querySelector('meter'), meter);
  assert.equal(meter.value, 91); assert.equal(meter.dataset.level, 'high');
  assert.equal(meter.getAttribute('aria-valuenow'), '91');
  assert.equal(meter.getAttribute('aria-label'), 'Person A readiness');
  assert.notEqual(meter.getAttribute('aria-hidden'), 'true');
  accounts[0].readiness = null; await client.refresh(accounts);
  assert.equal(value(card, 'readiness').textContent, '—');
  assert.equal(meter.dataset.level, 'missing'); assert.equal(meter.value, 0);
  assert.equal(meter.getAttribute('aria-hidden'), 'true');
  assert.equal(meter.getAttribute('aria-valuenow'), null);
  accounts[0].readiness = {day:'2026-12-11', score:72}; accounts[0].label = 'Renamed';
  await client.refresh(accounts);
  assert.equal(client.summary.children[0], card);
  assert.equal(meter.getAttribute('aria-valuenow'), '72');
  assert.equal(meter.getAttribute('aria-label'), 'Renamed readiness');
  assert.notEqual(meter.getAttribute('aria-hidden'), 'true');
  assert.equal(card.querySelector('.oura-person').title, 'Renamed');
});

test('freshness retains new lastSync references, and minute ticks update stale labels without rebuilding', async () => {
  const client = createClient(), accounts = fixtures(); await client.connect(accounts);
  const card = client.summary.children[0], stepNumber = value(card, 'steps');
  client.setTime('2026-12-11T18:20:00Z'); accounts[0].lastSync = '2026-12-11T18:20:00Z';
  await client.refresh(accounts);
  client.setTime('2026-12-11T18:31:00Z'); client.emit('mirror-data-minute');
  assert.equal(card.dataset.stale, 'false', 'freshness uses the newer invisible timestamp');
  assert.equal(client.summary.children[1].dataset.stale, 'true');
  client.setTime('2026-12-11T18:51:00Z'); client.emit('mirror-data-minute');
  assert.equal(card.dataset.stale, 'true'); assert.equal(note(card).textContent, 'Last available data');
  client.setTime('2026-12-12T08:00:00Z'); client.emit('mirror-data-minute');
  assert.equal(client.summary.children[0], card); assert.equal(value(card, 'steps'), stepNumber);
  assert.equal(metric(card, 'steps').dataset.stale, 'true');
  assert.equal(metric(card, 'steps').querySelector('span').textContent, 'steps · Dec 11');
  assert.equal(note(card).textContent, 'Check data dates');
  client.reset(); client.emit('mirror-data-minute');
  assert.equal(client.writes(client.summary).length, 0, 'repeated stale minute produces no writes');
});

test('metric errors and reconnect status update in place even when all numeric values are unchanged', async () => {
  const client = createClient(), accounts = fixtures(); await client.connect(accounts);
  const card = client.summary.children[0], numbers = card.querySelectorAll('strong');
  accounts[0].stressError = 'unavailable'; accounts[0].needsReconnect = true;
  client.reset(); await client.refresh(accounts);
  assert.equal(client.summary.children[0], card);
  assert.deepEqual(card.querySelectorAll('strong'), numbers);
  assert.equal(note(card).textContent, 'Reconnect Oura');
  assert.equal(metric(card, 'stress').dataset.stale, 'true');
  assert.match(metric(card, 'stress').title, /could not refresh/);
  assert.equal(client.writes(client.summary).filter(write => numbers.includes(write.target)).length, 0);
  delete accounts[0].stressError; accounts[0].needsReconnect = false; await client.refresh(accounts);
  assert.equal(metric(card, 'stress').dataset.stale, 'false'); assert.equal(note(card).hidden, true);
});

test('account reorder, removal, addition and unpairing reconcile by identity, including while asleep', async () => {
  const client = createClient(), accounts = fixtures(); await client.connect(accounts);
  const [first, second] = client.summary.children;
  await client.refresh([accounts[1], accounts[0]]);
  assert.deepEqual(client.summary.children, [second, first]);
  await client.refresh([accounts[1]]); assert.deepEqual(client.summary.children, [second]);
  const thirdAccount = account('person-c', 'Person C'); await client.refresh([accounts[1], thirdAccount]);
  assert.equal(client.summary.children[0], second);
  assert.notEqual(client.summary.children[1], first);
  client.emit('mirror-display-power', {awake:false});
  client.emit('mirror-data-session', {paired:false}); await settle();
  assert.equal(client.summary.children.length, 0); assert.equal(client.summary.hidden, true);
  assert.equal(client.display.classList.contains('has-oura'), false);
  client.emit('mirror-display-power', {awake:true});
  await client.connect(accounts); assert.equal(client.summary.children.length, 2);
});

test('phone refresh timestamps change in place without replacing either card', async () => {
  const client = createClient({phone:true}), accounts = fixtures(); await client.connect(accounts);
  const cards = [...client.summary.children], updated = note(cards[0]);
  client.setTime('2026-12-11T18:05:00Z'); accounts[0].lastSync = '2026-12-11T18:05:00Z';
  client.reset(); await client.refresh(accounts);
  assert.deepEqual(client.summary.children, cards);
  assert.match(updated.textContent, /10:05 AM/);
  assert.deepEqual(client.writes(client.summary).map(({target,type,name}) => ({target,type,name})), [{target:updated,type:'text',name:'textContent'}]);
});

test('settings rows and controls remain stable on unchanged and metric-only updates', async () => {
  const client = createClient({withSettings:true}), accounts = fixtures(); await client.connect(accounts);
  const list = client.selectors.get('[data-oura-accounts]'), rows = [...list.children];
  client.reset(); await client.refresh(accounts);
  assert.equal(client.writes(client.settings).length, 0, 'unchanged controls and settings are not rewritten');
  accounts[0].activity.steps++; await client.refresh(accounts);
  assert.deepEqual(list.children, rows);
  assert.equal(client.writes(client.settings).length, 0, 'numeric changes do not rebuild settings rows');
  client.setTime('2026-12-11T18:05:00Z'); accounts[0].lastSync = '2026-12-11T18:05:00Z';
  await client.refresh(accounts);
  assert.deepEqual(list.children, rows);
  assert.match(rows[0].textContent, /10:05 AM/);
});
