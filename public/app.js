'use strict';

(() => {
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const viewPreference = (() => { try { return localStorage.getItem('mirror-view'); } catch { return null; } })();
  const showPreference = (() => { try { return localStorage.getItem('mirror-show-completed') === 'true'; } catch { return false; } })();
  let appState = null;
  let agenda = null;
  let weather = null;
  const calendarViews = ['today', 'today-tomorrow', 'three-days', 'upcoming'];
  let view = calendarViews.includes(viewPreference) ? viewPreference : 'today';
  let showCompleted = showPreference;
  let displayMode = new URL(location.href).searchParams.get('display') === '1';
  let lastChoresSignature = '';
  let lastAgendaSignature = '';
  let renderedAllDay = { events: [], page: -1 };
  let renderedAgenda = { page: -1, show: null };
  const choreLabels = new Map();
  let nextChoreReveal = Infinity;
  let lastAccountSignature = '';
  let calendarSelectionDirty = false;
  let chosenLocation = null;
  let editingChoreId = null;
  let deleteConfirmation = false;
  let toastTimeout;
  let dayWhenRendered = '';
  let stateBusy = false;
  let stateReadVersion = 0, writeVersion = 0;
  let agendaBusy = false;
  let agendaTimer = null, agendaQueued = false, agendaRefreshAt = 0;
  const AGENDA_REFRESH_MS = 5 * 60 * 1000, AGENDA_RETRY_MS = 60000;
  let weatherBusy = false;
  let weatherTimer = null;
  const WEATHER_REFRESH_MS = 12 * 60 * 60 * 1000;
  let mutationCount = 0;
  let agendaPage = 0;
  let allDayPage = 0;
  let chorePage = 0;
  let agendaPages = 1;
  let allDayPages = 1;
  let chorePages = 1;
  let lastPageInteraction = 0;
  let nextAgendaTransition = Infinity;
  let meetingRows = [];

  const node = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };

  const dateFormats = new Map();
  // Public-domain translation: F. Max Müller, The Sacred Books of the East,
  // Volume X, Part I (Oxford: Clarendon Press, 1881).
  // Exact text: https://www.gutenberg.org/cache/epub/2017/pg2017-images.html
  // Translator/licence: https://www.gutenberg.org/ebooks/2017
  // Edition: https://en.wikisource.org/wiki/Sacred_Books_of_the_East/Volume_10
  // Excerpts retain one complete sentence of a longer verse, without rewriting.
  const dailyQuotes = [
    { verse: 5, text: 'For hatred does not cease by hatred at any time: hatred ceases by love, this is an old rule.' },
    { verse: 12, text: 'They who know truth in truth, and untruth in untruth, arrive at truth, and follow true desires.' },
    { verse: 14, text: 'As rain does not break through a well-thatched house, passion will not break through a well-reflecting mind.' },
    { verse: 81, text: 'As a solid rock is not shaken by the wind, wise people falter not amidst blame and praise.' },
    { verse: 82, text: 'Wise people, after they have listened to the laws, become serene, like a deep, smooth, and still lake.' },
    { verse: 133, excerpt: true, text: 'Do not speak harshly to anybody; those who are spoken to will answer thee in the same way.' },
    { verse: 165, excerpt: true, text: 'Purity and impurity belong to oneself, no one can purify another.' },
    { verse: 183, text: "Not to commit any sin, to do good, and to purify one's mind, that is the teaching of (all) the Awakened." },
    { verse: 197, excerpt: true, text: 'Let us live happily then, not hating those who hate us!' },
    { verse: 199, excerpt: true, text: 'Let us live happily then, free from greed among the greedy!' },
    { verse: 200, excerpt: true, text: 'Let us live happily then, though we call nothing our own!' },
    { verse: 236, excerpt: true, text: 'Make thyself an island, work hard, be wise!' },
    { verse: 276, excerpt: true, text: 'You yourself must make an effort.' },
    { verse: 285, excerpt: true, text: 'Cherish the road of peace.' },
    { verse: 300, text: 'The disciples of Gotama are always well awake, and their mind day and night always delights in compassion.' },
    { verse: 301, text: 'The disciples of Gotama are always well awake, and their mind day and night always delights in meditation.' }
  ];
  let quoteDay = '';
  function updateDailyQuote(day) {
    if (day === quoteDay) return;
    // Calendar-day ordinal, rather than elapsed local hours, stays stable over DST.
    const ordinal = Math.floor(Date.parse(`${day}T12:00:00Z`) / 86400000);
    const quote = dailyQuotes[((ordinal % dailyQuotes.length) + dailyQuotes.length) % dailyQuotes.length];
    setText('#daily-quote-text', quote.text);
    setText('#daily-quote-reference', `Dhammapada · ${quote.verse}${quote.excerpt ? ' · excerpt' : ''}`);
    quoteDay = day;
  }
  function dateFormat(options) {
    const key = JSON.stringify(options);
    if (!dateFormats.has(key)) {
      if (dateFormats.size >= 32) dateFormats.delete(dateFormats.keys().next().value);
      dateFormats.set(key, new Intl.DateTimeFormat('en-US', options));
    }
    return dateFormats.get(key);
  }
  function setText(selector, value) {
    const element = $(selector), text = String(value);
    if (element.textContent !== text) element.textContent = text;
  }

  function zone() { return appState?.config?.timezone || 'America/Los_Angeles'; }
  function safeColor(value) { return /^#[0-9a-f]{6}$/i.test(value || '') ? value : '#a7b5cd'; }
  function calendarDay(date = new Date(), timeZone = zone()) {
    const parts = dateFormat({ timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
    return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)?.value).join('-');
  }
  function addDays(key, count) {
    const date = new Date(`${key}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + count);
    return date.toISOString().slice(0, 10);
  }
  function dateLabel(key, options = { weekday: 'long', month: 'short', day: 'numeric' }) {
    return dateFormat({ ...options, timeZone: 'UTC' }).format(new Date(`${key}T12:00:00Z`));
  }
  function timeParts(value) {
    const parts = dateFormat({ timeZone: zone(), hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(new Date(value));
    return { time: parts.filter(part => ['hour', 'minute', 'literal'].includes(part.type)).map(part => part.value).join('').trim(), period: parts.find(part => part.type === 'dayPeriod')?.value || '' };
  }
  function fullTime(value) { const part = timeParts(value); return `${part.time} ${part.period}`; }
  function stamp(value) {
    if (!value || !Number.isFinite(new Date(value).getTime())) return '';
    return fullTime(value);
  }
  function errorText(error) {
    if (typeof error === 'string') return error;
    return error?.message || error?.error || 'Something went wrong. Please try again.';
  }
  function errorsText(errors) {
    if (!Array.isArray(errors)) return errorText(errors);
    return errors.map(error => {
      const message = errorText(error);
      const source = error?.calendarName || error?.email;
      return source ? `${source}: ${message}` : message;
    }).join(' · ');
  }
  function showToast(message, isError = false) {
    clearTimeout(toastTimeout);
    const element = $('#toast');
    element.textContent = message;
    element.classList.toggle('error', isError);
    element.hidden = false;
    toastTimeout = setTimeout(() => { element.hidden = true; }, isError ? 10000 : 4500);
  }
  function setMessage(selector, message) {
    const element = $(selector);
    setText(selector, message || '');
    if (element.hidden !== !message) element.hidden = !message;
    if (selector === '#calendar-notice') $('.calendar-area').classList.toggle('has-notice', Boolean(message));
  }
  async function api(path, body) {
    const options = { credentials: 'same-origin', headers: { Accept: 'application/json' }, cache: 'no-store' };
    if (body !== undefined) {
      if (!appState?.csrfToken) throw new Error('The local connection is not ready. Refresh the page and try again.');
      options.method = 'POST';
      options.headers['Content-Type'] = 'application/json';
      options.headers['X-CSRF-Token'] = appState.csrfToken;
      options.body = JSON.stringify(body);
      writeVersion++;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45000);
    try {
      const response = await fetch(path, { ...options, signal: controller.signal });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.error && path !== '/api/weather') throw new Error(errorText(data));
      return data;
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('This request took too long. Check the connection and try Refresh.');
      if (error instanceof TypeError) throw new Error('Cannot reach the mirror app. Make sure it is running on this computer.');
      throw error;
    } finally { clearTimeout(timeout); }
  }

  function eventOverlapsDay(event, key) {
    if (!event?.start) return false;
    if (event.allDay) return event.start <= key && (event.end || addDays(event.start, 1)) > key;
    const start = new Date(event.start);
    if (!Number.isFinite(start.getTime())) return false;
    const endValue = new Date(event.end).getTime();
    const lastInstant = new Date(Number.isFinite(endValue) && endValue > start.getTime() ? endValue - 1 : start.getTime());
    return calendarDay(start) <= key && calendarDay(lastInstant) >= key;
  }
  function eventsForDay(key) {
    return (agenda?.events || []).filter(event => eventOverlapsDay(event, key)).sort((a, b) => {
      if (Boolean(a.allDay) !== Boolean(b.allDay)) return a.allDay ? -1 : 1;
      const startOrder = a.allDay ? a.start.localeCompare(b.start) : new Date(a.start).getTime() - new Date(b.start).getTime();
      return startOrder || (a.title || '').localeCompare(b.title || '');
    });
  }
  function meetingKey(event) {
    return JSON.stringify([event.accountId, event.calendarId, event.id, event.start, event.end, event.title]);
  }
  function nextMeeting(now) {
    let next = null;
    for (const event of agenda?.events || []) {
      if (event.allDay) continue;
      const startsAt = Date.parse(event.start);
      // An ongoing meeting takes precedence, including one begun yesterday.
      if (startsAt <= now && now < Date.parse(event.end)) return null;
      if (!Number.isFinite(startsAt) || startsAt <= now) continue;
      if (!next || startsAt < next.startsAt) next = { event, startsAt };
    }
    return next;
  }
  function overlappingMeetingKeys(now) {
    const timed = (agenda?.events || [])
      .filter(event => !event.allDay)
      .map(event => ({
        key: meetingKey(event),
        start: Date.parse(event.start),
        end: Date.parse(event.end),
        source: `${event.accountId || ''}|${event.calendarId || event.calendarLabel || event.calendarName || ''}`
      }))
      .filter(item => Number.isFinite(item.start) && Number.isFinite(item.end) && item.end > item.start && item.end > now);
    const overlaps = new Set();
    for (let i = 0; i < timed.length; i++) {
      for (let j = i + 1; j < timed.length; j++) {
        const a = timed[i], b = timed[j];
        if (a.source === b.source) continue;
        if (a.start < b.end && b.start < a.end) {
          overlaps.add(a.key);
          overlaps.add(b.key);
        }
      }
    }
    return overlaps;
  }
  function updateMeetingNotice(now = Date.now()) {
    const next = nextMeeting(now);
    const key = next ? meetingKey(next.event) : null;
    const day = next ? calendarDay(new Date(next.startsAt)) : null;
    const overlaps = overlappingMeetingKeys(now);
    let marked = false;
    for (const entry of meetingRows) {
      const active = !marked && entry.day === day && key !== null && entry.key === key;
      if (entry.row.classList.contains('is-starting-soon') !== active) entry.row.classList.toggle('is-starting-soon', active);
      if (active) marked = true;
      const isOverlap = overlaps.has(entry.key);
      if (entry.row.classList.contains('is-overlap') !== isOverlap) entry.row.classList.toggle('is-overlap', isOverlap);
    }
  }
  function renderEvent(event, key) {
    const row = node('li', 'event-row');
    meetingRows.push({ row, day: key, key: meetingKey(event) });
    const time = node('div', 'event-time');
    const info = node('div', 'event-info');
    info.style.setProperty('--calendar-color', safeColor(event.color));
    const startIsEarlier = event.allDay ? event.start < key : calendarDay(new Date(event.start)) < key;
    if (event.allDay || startIsEarlier) {
      time.classList.add(event.allDay ? 'all-day' : 'continues');
      time.textContent = event.allDay ? 'All day' : 'Continues';
    } else {
      const part = timeParts(event.start);
      time.append(document.createTextNode(part.time), node('span', 'time-period', part.period));
    }
    const title = node('h3', 'event-title', event.title || 'Untitled event');
    title.title = title.textContent;
    const metadata = [];
    const now = Date.now();
    if (!event.allDay && new Date(event.start).getTime() <= now && new Date(event.end).getTime() > now) {
      row.classList.add('is-current');
      metadata.push('Happening now');
    }
    if (event.calendarLabel || event.calendarName) metadata.push(event.calendarLabel || event.calendarName);
    if (!event.allDay && event.end) {
      const end = new Date(event.end);
      if (Number.isFinite(end.getTime())) {
        metadata.push(calendarDay(end) === key ? `Until ${fullTime(end)}` : `Until ${dateLabel(calendarDay(end), { month: 'short', day: 'numeric' })}, ${fullTime(end)}`);
      }
    } else if (event.allDay && event.end && event.end > addDays(key, 1)) {
      metadata.push(`Through ${dateLabel(addDays(event.end, -1), { month: 'short', day: 'numeric' })}`);
    }
    if (event.location) metadata.push(event.location);
    info.append(title);
    if (metadata.length) info.append(node('p', 'event-meta', metadata.join(' · ')));
    if (!event.allDay && new Date(event.end).getTime() <= now) {
      row.classList.add('is-past');
      info.title = [title.textContent, ...metadata].join(' · ');
    }
    row.append(time, info);
    return row;
  }
  function renderEmptyCalendar(message, actionLabel) {
    const box = node('div', 'empty-state');
    box.append(node('p', '', message));
    if (actionLabel && !displayMode) {
      const button = node('button', '', actionLabel);
      button.type = 'button';
      button.addEventListener('click', openSettings);
      box.append(button);
    }
    $('#agenda-content').replaceChildren(box);
  }
  function renderPagination(selector, page, total, label, change) {
    const element = $(selector);
    element.replaceChildren();
    if (total <= 1) return;
    const previous = node('button', 'controls-only', '‹');
    const next = node('button', 'controls-only', '›');
    previous.type = next.type = 'button';
    previous.setAttribute('aria-label', `Previous ${label} page`);
    next.setAttribute('aria-label', `Next ${label} page`);
    previous.addEventListener('click', () => { lastPageInteraction = Date.now(); change((page + total - 1) % total); });
    next.addEventListener('click', () => { lastPageInteraction = Date.now(); change((page + 1) % total); });
    element.append(node('span', 'auto-note', 'Turns automatically'), previous, node('span', 'page-count', `${page + 1} / ${total}`), next);
  }
  function renderAllDay(events, today) {
    const strip = $('#all-day-strip');
    const area = $('.calendar-area');
    strip.hidden = !events.length;
    area.classList.toggle('has-all-day', Boolean(events.length));
    const capacity = 8;
    allDayPages = Math.max(1, Math.ceil(events.length / capacity));
    allDayPage = Math.min(allDayPage, allDayPages - 1);
    renderedAllDay = { events, page: allDayPage };
    const visible = events.slice(allDayPage * capacity, allDayPage * capacity + capacity);
    // Keep timed-event page capacity stable while all-day pages rotate.
    area.style.setProperty('--all-day-rows', String(Math.max(1, Math.min(2, Math.ceil(events.length / 4)))));
    area.style.setProperty('--all-day-footer-height', allDayPages > 1 ? '22px' : '8px');
    $('#all-day-count').textContent = `${events.length} ${events.length === 1 ? 'event' : 'events'}`;
    const list = $('#all-day-list');
    list.replaceChildren();
    visible.forEach(event => {
      const card = node('li', 'all-day-card');
      card.style.setProperty('--calendar-color', safeColor(event.color));
      const title = node('h3', '', event.title || 'Untitled event');
      title.title = title.textContent;
      const metadata = [];
      const lastDay = event.end ? addDays(event.end, -1) : event.start;
      if (view === 'today-tomorrow' || view === 'three-days') {
        const dayCount = view === 'three-days' ? 3 : 2;
        const days = Array.from({length: dayCount}, (_, offset) => ({key: addDays(today, offset), offset}));
        const covered = days.filter(day => eventOverlapsDay(event, day.key));
        metadata.push(covered.length === 3 ? 'All 3 days' : covered.map(({key, offset}) => offset === 0 ? 'Today' : offset === 1 ? 'Tomorrow' : dateLabel(key, {weekday:'long'})).join(' + '));
        if (lastDay > days.at(-1).key) metadata.push(`Through ${dateLabel(lastDay, { month: 'short', day: 'numeric' })}`);
      } else if (view === 'upcoming') {
        const start = dateLabel(event.start, { month: 'short', day: 'numeric' });
        metadata.push(lastDay > event.start ? `${start} – ${dateLabel(lastDay, { month: 'short', day: 'numeric' })}` : event.start === today ? 'Today' : start);
      } else if (lastDay > today) metadata.push(`Through ${dateLabel(lastDay, { month: 'short', day: 'numeric' })}`);
      if (event.calendarLabel || event.calendarName) metadata.push(event.calendarLabel || event.calendarName);
      const detail = node('p', '', metadata.join(' · '));
      detail.title = detail.textContent;
      card.append(title, detail);
      list.append(card);
    });
    renderPagination('#all-day-pagination', allDayPage, allDayPages, 'all-day events', page => { allDayPage = page; renderAgenda(); });
  }
  // Measure unscaled CSS heights in the actual column so wrapped titles get enough room.
  function measureEventRows(days) {
    const content = $('#agenda-content');
    const measured = new Map();
    const container = node('div');
    container.style.visibility = 'hidden';
    for (const day of days) {
      const group = node('section', view !== 'today' ? 'day-group' : '');
      const list = node('ol', 'event-list');
      const rows = new Map();
      for (const event of day.events) {
        const element = renderEvent(event, day.key);
        rows.set(event, { element, height: 0 });
        list.append(element);
      }
      measured.set(day.key, rows);
      group.append(list); container.append(group);
    }
    content.replaceChildren(container);
    for (const rows of measured.values()) {
      for (const row of rows.values()) row.height = Math.ceil(parseFloat(getComputedStyle(row.element).height));
    }
    content.replaceChildren();
    return measured;
  }
  function paginateRows(rows, budget) {
    const pages = [];
    let page = [];
    let used = 0;
    for (const row of rows) {
      if (page.length && used + row.height > budget) { pages.push(page); page = []; used = 0; }
      page.push(row); used += row.height;
    }
    if (page.length) pages.push(page);
    return pages.length ? pages : [[]];
  }
  function renderTimedPage() {
    renderedAgenda.show?.(agendaPage);
    renderedAgenda.page = agendaPage;
    renderPagination('#agenda-pagination', agendaPage, agendaPages, 'schedule', page => { agendaPage = page; renderAgenda(); });
  }
  function renderSplitDays(days, problem) {
    const content = $('#agenda-content');
    const compactWeek = days.length >= 7;
    const columns = node('div', 'day-columns');
    columns.style.visibility = 'hidden';
    const measured = days.map(({key, offset, events}) => {
      const column = node('section', 'day-group day-column');
      if (offset === 0) column.classList.add('is-today');
      if (offset === 1 && days.length === 2) column.classList.add('is-tomorrow');
      const heading = node('h3', 'day-heading', offset === 0 ? 'Today' : compactWeek ? dateLabel(key, {weekday:'short'}) : offset === 1 ? 'Tomorrow' : dateLabel(key, {weekday:'long'}));
      const date = node('span', 'day-column-date', dateLabel(key, {month:'short', day:'numeric'}));
      heading.append(date);
      const viewport = node('div', 'day-column-events');
      const list = node('ol', 'event-list');
      const rows = events.map(event => ({element:renderEvent(event, key), height:0}));
      rows.forEach(row => list.append(row.element));
      viewport.append(list); column.append(heading, viewport); columns.append(column);
      return {key, date, viewport, list, rows};
    });
    // Measure in the final column grid, including each title's actual wrap.
    content.replaceChildren(columns);
    for (const day of measured) {
      for (const row of day.rows) row.height = Math.ceil(parseFloat(getComputedStyle(row.element).height));
      day.pages = paginateRows(day.rows, Math.max(1, day.viewport.clientHeight - 2));
      day.renderedPage = -1;
      if (!day.rows.length) day.viewport.replaceChildren(node('p', 'empty-state', problem ? (compactWeek ? 'Unavailable' : 'Schedule unavailable') : (compactWeek ? 'No events' : 'No timed events')));
    }
    agendaPages = Math.max(...measured.map(day => day.pages.length));
    agendaPage = Math.min(agendaPage, agendaPages - 1);
    renderedAgenda.show = selected => {
      for (const day of measured) {
        const page = selected % day.pages.length;
        if (page === day.renderedPage) continue;
        day.date.textContent = `${dateLabel(day.key, {month:'short', day:'numeric'})}${day.pages.length > 1 ? ` · ${page + 1}/${day.pages.length}` : ''}`;
        if (day.rows.length) day.list.replaceChildren(...day.pages[page].map(row => row.element));
        day.renderedPage = page;
      }
      columns.style.visibility = 'visible';
    };
  }
  // Date headings and empty-day messages keep fixed heights; event rows fit their text.
  function paginateDays(days, budget, heightFor) {
    const pages = [];
    let groups = [];
    let used = 0;
    const flush = () => { if (groups.length) pages.push(groups); groups = []; used = 0; };
    for (const day of days) {
      if (!day.events.length) {
        if (used + 84 > budget) flush();
        groups.push({ ...day, continued: false }); used += 84;
        continue;
      }
      let group;
      day.events.forEach((event, index) => {
        const height = heightFor(event, day.key);
        if (!group || used + height > budget) {
          if (used + 44 + height > budget) flush();
          group = { ...day, events: [], continued: index > 0 };
          groups.push(group); used += 44;
        }
        group.events.push(event); used += height;
      });
    }
    flush();
    return pages.length ? pages : [[]];
  }
  function agendaSignature(today) {
    const now = Date.now(), content = $('#agenda-content');
    const events = agenda?.events || [];
    // Polling settings must not rebuild and remeasure every event. Include each
    // timed event's phase so start/end changes still update on the next poll.
    const phases = events.map(event => event.allDay ? null : [Date.parse(event.start) <= now && Date.parse(event.end) > now, Date.parse(event.end) <= now]);
    return JSON.stringify([today, zone(), view, displayMode,
      document.body.dataset.style, document.body.dataset.motionLevel,
      content.clientWidth, content.clientHeight, Boolean(agenda), events, phases,
      (appState?.accounts || []).map(account => [account.id, (account.calendars || []).filter(calendar => calendar.selected).map(calendar => calendar.id)]),
      agenda?.errors || appState?.sync?.errors || [], Boolean(agenda?.stale)]);
  }
  function renderAgenda() {
    if (mirrorSleeping()) return;
    const today = calendarDay();
    const now = Date.now();
    nextAgendaTransition = (agenda?.events || []).reduce((next, event) => {
      if (event.allDay) return next;
      for (const value of [event.start, event.end]) { const at = Date.parse(value); if (at > now && at < next) next = at; }
      return next;
    }, Infinity);
    // Reminder selection changes one row's class, not its measured layout.
    updateMeetingNotice(now);
    if (dayWhenRendered && today !== dayWhenRendered) {
      agendaPage = 0; allDayPage = 0; chorePage = 0;
      renderChores();
    }
    dayWhenRendered = today;
    renderSyncStatus();
    if (agendaSignature(today) === lastAgendaSignature) {
      // This strip reserves the same height on every page. Keep the timed
      // rows and their running reminder animation when only its page changes.
      if (allDayPage !== renderedAllDay.page) renderAllDay(renderedAllDay.events, today);
      // Rows and page capacities were measured in this same layout. A page turn
      // only moves cached rows; unchanged split columns retain their pulse/DOM.
      if (agendaPage !== renderedAgenda.page) renderTimedPage();
      return;
    }
    meetingRows = [];
    renderedAgenda = { page: -1, show: null };
    setText('#agenda-title', view === 'today' ? 'Today' : view === 'today-tomorrow' ? 'Today + Tomorrow' : view === 'three-days' ? '3 days' : 'Week');
    $$('[data-view]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.view === view)));
    const accounts = appState?.accounts || [];
    const selectedCount = accounts.reduce((sum, account) => sum + (account.calendars || []).filter(calendar => calendar.selected).length, 0);
    const count = $('#agenda-count');
    $('.calendar-area').classList.toggle('upcoming', view !== 'today');
    $('.calendar-area').classList.toggle('split-days', view === 'today-tomorrow' || view === 'three-days' || view === 'upcoming');
    $('.calendar-area').classList.toggle('three-days', view === 'three-days');
    $('.calendar-area').classList.toggle('week-days', view === 'upcoming');
    const errors = agenda?.errors || appState?.sync?.errors || [];
    const problem = Array.isArray(errors) ? errors.length > 0 : Boolean(errors);
    setMessage('#calendar-notice', problem ? `${agenda?.stale ? 'Showing the last available schedule. ' : ''}${errorsText(errors)}` : agenda?.stale ? 'This schedule may be out of date. Try Refresh to reconnect.' : '');
    if (!appState || !accounts.length || !selectedCount || !agenda) {
      count.textContent = '';
      agendaPages = 1; agendaPage = 0;
      renderAllDay([], today);
      $('#agenda-pagination').replaceChildren();
      renderedAgenda.page = 0;
      if (!appState) renderEmptyCalendar('Connecting to the local mirror app…');
      else if (!accounts.length) renderEmptyCalendar('Connect Google Calendar to see your actual schedule here.', 'Set up Google Calendar');
      else if (!selectedCount) renderEmptyCalendar('Choose the calendars you want to see on the mirror.', 'Choose calendars');
      else renderEmptyCalendar('Loading your selected calendars…');
      lastAgendaSignature = agendaSignature(today);
      return;
    }
    const content = $('#agenda-content');
    content.replaceChildren();
    if (view === 'today') {
      const dayEvents = eventsForDay(today);
      const allDay = dayEvents.filter(event => event.allDay);
      const events = dayEvents.filter(event => !event.allDay);
      renderAllDay(allDay, today);
      const rows = measureEventRows([{ key: today, events }]).get(today);
      const pages = paginateRows([...rows.values()], Math.max(1, content.clientHeight - 6));
      agendaPages = pages.length;
      agendaPage = Math.min(agendaPage, agendaPages - 1);
      count.textContent = allDay.length ? `${events.length} timed · ${allDay.length} all day` : `${events.length} ${events.length === 1 ? 'event' : 'events'}`;
      if (!events.length) content.append(node('p', 'empty-state', problem ? 'Your schedule could not be fully loaded.' : allDay.length ? 'No timed appointments today.' : 'Nothing scheduled today. A little room to breathe.'));
      else {
        const list = node('ol', 'event-list');
        content.append(list);
        renderedAgenda.show = page => list.replaceChildren(...pages[page].map(row => row.element));
      }
    } else {
      const dayCount = view === 'today-tomorrow' ? 2 : view === 'three-days' ? 3 : 7;
      count.textContent = dayCount < 7 ? `${dayCount} days` : 'Next 7 days';
      const days = Array.from({ length: dayCount }, (_, offset) => {
        const key = addDays(today, offset);
        return { key, offset, events: eventsForDay(key).filter(event => !event.allDay) };
      });
      const allDay = (agenda.events || []).filter(event => event.allDay && days.some(day => eventOverlapsDay(event, day.key))).sort((a, b) => a.start.localeCompare(b.start) || (a.title || '').localeCompare(b.title || ''));
      renderAllDay(allDay, today);
      renderSplitDays(days, problem);
    }
    renderTimedPage();
    updateMeetingNotice(now);
    lastAgendaSignature = agendaSignature(today);
  }
  function renderSyncStatus() {
    const accounts = appState?.accounts || [];
    const count = accounts.reduce((sum, account) => sum + (account.calendars || []).filter(calendar => calendar.selected).length, 0);
    setText('#calendar-status', !accounts.length ? 'Google Calendar · not connected' : `Google Calendar · ${count} ${count === 1 ? 'calendar' : 'calendars'}`);
    const updated = agenda?.lastSuccess || appState?.sync?.lastSuccess;
    setText('#sync-status', updated ? `${agenda?.stale ? 'Last loaded' : 'Updated'} ${stamp(updated)}` : '');
  }
  function dueLabel(key) {
    if (!key) return '';
    const today = calendarDay();
    if (key === today) return 'Today';
    if (key === addDays(today, 1)) return 'Tomorrow';
    if (key < today) return `Overdue · ${dateLabel(key, { month: 'short', day: 'numeric' })}`;
    return dateLabel(key, { month: 'short', day: 'numeric' });
  }
  function choreInterval(chore) {
    return chore?.repeat === 'daily' ? 1 : chore?.repeat === 'weekly' ? 7 : chore?.repeat === 'interval' ? Number(chore.intervalDays) || 0 : 0;
  }
  function repeatLabel(chore) {
    const days = choreInterval(chore);
    if (!days) return '';
    if (days === 1) return 'Every day';
    if (days === 7) return 'Weekly';
    return days % 7 === 0 ? `Every ${days / 7} weeks` : `Every ${days} days`;
  }
  function waitingChore(chore) { return Boolean(chore.done && choreInterval(chore) && chore.nextDueAt); }
  function deferredChore(chore, now) { return waitingChore(chore) && Date.parse(chore.nextDueAt) - now > 86400000; }
  function countdownDuration(milliseconds) {
    const minutes = Math.max(1, Math.ceil(Math.abs(milliseconds) / 60000));
    if (minutes >= 2880) return `${Math.ceil(minutes / 1440)} days`;
    if (minutes >= 60) { const hours = Math.floor(minutes / 60); const rest = minutes % 60; return `${hours}h${rest ? ` ${rest}m` : ''}`; }
    return `${minutes}m`;
  }
  function choreDueLabel(chore) {
    const next = Date.parse(chore.nextDueAt);
    if (choreInterval(chore) && Number.isFinite(next)) {
      const remaining = next - Date.now();
      if (remaining > 0) return `Next in ${countdownDuration(remaining)}`;
      return remaining > -60000 ? 'Due now' : `Overdue · ${countdownDuration(remaining)}`;
    }
    return chore.done ? 'Done' : dueLabel(chore.due) || (choreInterval(chore) ? 'Ready now' : '');
  }
  function updateChoreLabels() {
    if (mirrorSleeping()) return;
    const now = Date.now(), today = calendarDay();
    if (now >= nextChoreReveal) { renderChores(); return; }
    for (const { chore, detail } of choreLabels.values()) {
      const text = [choreDueLabel(chore), chore.assignee, repeatLabel(chore)].filter(Boolean).join(' · ');
      if (detail.textContent !== text) { detail.textContent = text; detail.title = text; }
      if (detail.hidden !== !text) detail.hidden = !text;
      const overdue = Boolean(chore.nextDueAt ? !chore.done && Date.parse(chore.nextDueAt) < now : !chore.done && chore.due && chore.due < today);
      if (detail.classList.contains('overdue') !== overdue) detail.classList.toggle('overdue', overdue);
    }
  }
  function renderChores(force = false) {
    if (mirrorSleeping()) {
      if (force) lastChoresSignature = '';
      return;
    }
    const chores = appState?.chores || [], now = Date.now();
    // Completed cycles stay out of the mirror until their final 24 hours,
    // including when an older Show finished preference is still selected.
    // The phone's Timers tab retains every running timer for management.
    nextChoreReveal = chores.reduce((next, chore) => deferredChore(chore, now) ? Math.min(next, Date.parse(chore.nextDueAt) - 86400000) : next, Infinity);
    const visible = chores.filter(chore => !deferredChore(chore, now) && (showCompleted || !chore.done || waitingChore(chore))).sort((a, b) => Number(a.done) - Number(b.done) || (a.nextDueAt || a.due || '9999').localeCompare(b.nextDueAt || b.due || '9999'));
    const choresPerPage = 12;
    chorePages = Math.max(1, Math.ceil(visible.length / choresPerPage));
    chorePage = Math.min(chorePage, chorePages - 1);
    const signature = JSON.stringify([chores, visible.map(chore => chore.id), showCompleted, displayMode, zone(), chorePage, choresPerPage]);
    if (!force && signature === lastChoresSignature) { updateChoreLabels(); return; }
    lastChoresSignature = signature;
    const activeId = document.activeElement?.dataset?.choreId;
    const list = $('#chore-list');
    list.replaceChildren();
    choreLabels.clear();
    const remaining = chores.filter(chore => !chore.done).length;
    const timers = visible.filter(waitingChore).length;
    $('#remaining-count').textContent = chores.length ? [remaining ? `${remaining} left` : '', timers ? `${timers} ${timers === 1 ? 'timer' : 'timers'}` : ''].filter(Boolean).join(' · ') || (nextChoreReveal < Infinity ? 'All caught up' : 'All done') : '';
    $('#show-completed').checked = showCompleted;
    $('#chores-empty').hidden = visible.length > 0;
    $('#chores-empty').textContent = chores.length ? 'All caught up.' : displayMode ? 'No chores yet.' : 'No chores yet. Add the first one below.';
    visible.slice(chorePage * choresPerPage, chorePage * choresPerPage + choresPerPage).forEach(chore => {
      const row = node('li', `chore-row${waitingChore(chore) ? ' waiting' : chore.done ? ' completed' : ''}`);
      const label = node('label', 'chore-label');
      const checkbox = node('input');
      checkbox.type = 'checkbox';
      checkbox.checked = Boolean(chore.done);
      checkbox.disabled = displayMode;
      checkbox.dataset.choreId = chore.id;
      const copy = node('span', 'chore-copy');
      copy.title = chore.title;
      copy.append(node('span', 'chore-name', chore.title));
      const detail = node('span', 'chore-meta');
      choreLabels.set(chore.id, {chore, detail});
      copy.append(detail);
      label.append(checkbox, copy);
      row.append(label);
      const edit = node('button', 'chore-edit controls-only', 'Edit');
      edit.type = 'button';
      edit.setAttribute('aria-label', `Edit ${chore.title}`);
      edit.addEventListener('click', () => openChore(chore));
      row.append(edit);
      checkbox.addEventListener('change', async () => {
        const done = checkbox.checked;
        checkbox.disabled = true;
        mutationCount++;
        try {
          await api('/api/chores', { action: 'update', id: chore.id, done });
          await loadState(true);
          const updated = appState?.chores.find(item => item.id === chore.id);
          showToast(done && choreInterval(chore) ? `Completed. ${choreDueLabel(updated || chore)}.` : done ? 'Chore completed.' : 'Chore marked unfinished.');
        } catch (error) { checkbox.checked = Boolean(chore.done); showToast(error.message, true); }
        finally { mutationCount--; checkbox.disabled = false; }
      });
      list.append(row);
    });
    updateChoreLabels();
    renderPagination('#chore-pagination', chorePage, chorePages, 'chores', page => { chorePage = page; renderChores(); });
    if (activeId) [...list.querySelectorAll('[data-chore-id]')].find(element => element.dataset.choreId === activeId)?.focus();
  }

  const weatherNames = {
    0: ['Clear sky', '☀'], 1: ['Mostly clear', '☀'], 2: ['Partly cloudy', '☁'], 3: ['Overcast', '☁'],
    45: ['Fog', '≋'], 48: ['Freezing fog', '≋'], 51: ['Light drizzle', '☂'], 53: ['Drizzle', '☂'], 55: ['Heavy drizzle', '☂'],
    56: ['Freezing drizzle', '☂'], 57: ['Freezing drizzle', '☂'], 61: ['Light rain', '☂'], 63: ['Rain', '☂'], 65: ['Heavy rain', '☂'],
    66: ['Freezing rain', '☂'], 67: ['Freezing rain', '☂'], 71: ['Light snow', '❄'], 73: ['Snow', '❄'], 75: ['Heavy snow', '❄'],
    77: ['Snow grains', '❄'], 80: ['Rain showers', '☂'], 81: ['Rain showers', '☂'], 82: ['Heavy showers', '☂'],
    85: ['Snow showers', '❄'], 86: ['Heavy snow showers', '❄'], 95: ['Thunderstorm', 'ϟ'], 96: ['Thunderstorm with hail', 'ϟ'], 99: ['Thunderstorm with hail', 'ϟ']
  };
  function renderWeather() {
    const place = weather?.location?.name || (typeof weather?.location === 'string' ? weather.location : '') || appState?.config?.location?.name || 'London';
    setText('#weather-location', place);
    if (typeof weather?.temperature !== 'number') {
      setText('#weather-temperature', '—');
      setText('#weather-condition', weather?.error ? 'Weather unavailable' : 'Loading weather');
      setText('#weather-range', '');
    } else {
      const [description, symbol] = weatherNames[weather.code] || ['Current conditions', '☁'];
      setText('#weather-temperature', `${Math.round(weather.temperature)}°`);
      setText('#weather-symbol', symbol);
      setText('#weather-condition', description);
      setText('#weather-range', typeof weather.high === 'number' && typeof weather.low === 'number' ? `H ${Math.round(weather.high)}° · L ${Math.round(weather.low)}°` : '');
    }
    const weatherNotice = weather?.stale ? 'Last available forecast' : weather?.error ? 'Refresh to try again' : '';
    setMessage('#weather-error', displayMode ? '' : weatherNotice);
    const panel = $('.weather'), label = `Weather for ${place}, ${weather?.units || appState?.config?.units || 'fahrenheit'}`;
    if (panel.getAttribute('aria-label') !== label) panel.setAttribute('aria-label', label);
  }
  let clockTimer = null;
  let clockPageActive = true;
  let clockDisplayAwake = true;
  // Physical backlight state must not suspend the ordinary desktop controls.
  function mirrorSleeping() { return displayMode && !clockDisplayAwake; }
  let lastClockMinute = '', clockDay = '';
  function updateClock(now = new Date()) {
    if (!clockDisplayAwake) return;
    const minute = `${Math.floor(now.getTime() / 60000)}|${zone()}`;
    const minuteChanged = minute !== lastClockMinute;
    if (minuteChanged) {
      const part = timeParts(now);
      setText('#clock-hours-minutes', part.time);
      setText('#clock-period', part.period);
      setText('#mirror-date', dateFormat({ timeZone: zone(), weekday: 'long', month: 'long', day: 'numeric' }).format(now));
      clockDay = calendarDay(now);
      updateDailyQuote(clockDay);
      lastClockMinute = minute;
      window.dispatchEvent(new CustomEvent('mirror-data-minute'));
    }
    // Seconds and minutes use this same wall-clock instant before the next paint.
    setText('#clock-seconds', `:${String(now.getSeconds()).padStart(2, '0')}`);
    const today = clockDay;
    if (dayWhenRendered && today !== dayWhenRendered) {
      agendaPage = 0; allDayPage = 0; chorePage = 0;
      renderAgenda(); renderChores(); loadAgenda();
    } else if (now.getTime() >= nextAgendaTransition) renderAgenda();
    if (minuteChanged) updateMeetingNotice(now.getTime());
    if (appState && (minuteChanged || now.getTime() >= nextChoreReveal)) updateChoreLabels();
    if ($('#settings-dialog').open) updatePhoneCodeExpiry();
  }
  function stopClock() {
    if (clockTimer !== null) clearTimeout(clockTimer);
    clockTimer = null;
  }
  function syncClock() {
    stopClock();
    const awake = clockPageActive && clockDisplayAwake && !document.hidden;
    if (!awake) return;
    updateClock(new Date());
    // Recalculate from wall time after each update, including delayed callbacks.
    clockTimer = setTimeout(syncClock, 1000 - (Date.now() % 1000));
  }
  window.addEventListener('mirror-display-power', event => {
    if (typeof event.detail?.awake !== 'boolean') return;
    const wasSleeping = mirrorSleeping();
    clockDisplayAwake = event.detail.awake;
    syncClock();
    if (clockDisplayAwake && appState) { renderAgenda(); renderChores(); }
    if (mirrorSleeping()) {
      document.body.classList.add('mirror-asleep');
      stopAgendaRefresh();
      agendaQueued = true;
    } else {
      if (wasSleeping && typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => { if (!mirrorSleeping()) document.body.classList.remove('mirror-asleep'); });
      } else {
        document.body.classList.remove('mirror-asleep');
      }
      if (wasSleeping && appState && !agendaBusy) loadAgenda();
    }
  });
  window.addEventListener('mirror-oura-layout', () => { if (appState) renderChores(true); });
  document.addEventListener('visibilitychange', syncClock);
  window.addEventListener('pagehide', () => { clockPageActive = false; syncClock(); });
  window.addEventListener('pageshow', () => { clockPageActive = true; syncClock(); });

  function renderSettings(force = false) {
    if (!appState) return;
    const signature = JSON.stringify([appState.setup, appState.accounts]);
    if (!force && signature === lastAccountSignature) return;
    lastAccountSignature = signature;
    const configured = Boolean(appState.setup?.configured);
    $('#google-setup').hidden = configured;
    setMessage('#google-configured', configured ? `Google app configured${appState.setup?.projectId ? ` · ${appState.setup.projectId}` : ''}` : '');
    $('#connect-google-button').disabled = !configured;
    const accounts = appState.accounts || [];
    const list = $('#account-list');
    list.replaceChildren();
    accounts.forEach(account => {
      const row = node('div', 'account-row');
      const label = node('div', 'account-label', account.email || 'Google account');
      if (account.needsReconnect) label.append(node('span', 'account-error', 'Reconnect this account to refresh its calendars.'));
      else if (account.calendarError) label.append(node('span', 'account-error', errorText(account.calendarError)));
      else label.append(node('span', '', 'Connected · read-only access'));
      const remove = node('button', '', 'Disconnect');
      remove.type = 'button';
      let disconnectConfirmation = false;
      remove.addEventListener('click', async () => {
        if (!disconnectConfirmation) {
          disconnectConfirmation = true;
          remove.textContent = 'Confirm disconnect';
          label.append(node('span', 'disconnect-confirmation', 'Click Confirm disconnect to remove this account from the mirror. Close settings to cancel.'));
          return;
        }
        remove.disabled = true;
        try {
          await api('/api/google/disconnect', { accountId: account.id });
          calendarSelectionDirty = false;
          await loadState(true); await loadAgenda();
          showToast('Account disconnected from this mirror.');
        } catch (error) {
          setMessage('#google-action-error', error.message);
          disconnectConfirmation = false;
          remove.textContent = 'Disconnect';
          label.querySelector('.disconnect-confirmation')?.remove();
          remove.disabled = false;
        }
      });
      row.append(label, remove);
      list.append(row);
    });
    if (calendarSelectionDirty && !force) return;
    const options = $('#calendar-options');
    options.replaceChildren();
    $('#calendar-selection-form').hidden = !accounts.length;
    accounts.forEach(account => {
      const group = node('fieldset', 'calendar-group');
      group.append(node('legend', '', account.email || 'Google account'));
      const calendars = account.calendars || [];
      if (!calendars.length) group.append(node('p', 'muted', account.needsReconnect ? 'Reconnect this account to load calendars.' : account.calendarError ? errorText(account.calendarError) : 'No calendars found. Try Refresh.'));
      calendars.forEach(calendar => {
        const label = node('label', 'calendar-option');
        const input = node('input');
        input.type = 'checkbox'; input.checked = Boolean(calendar.selected);
        input.dataset.accountId = account.id; input.dataset.calendarId = calendar.id;
        const disabled = calendar.accessRole === 'freeBusyReader';
        input.disabled = disabled;
        input.addEventListener('change', () => { calendarSelectionDirty = true; $('#calendar-selection-status').textContent = 'Unsaved selection'; });
        const swatch = node('span', 'calendar-swatch'); swatch.style.setProperty('--calendar-color', safeColor(calendar.color));
        const copy = node('span', 'calendar-option-copy', calendar.summary || 'Untitled calendar');
        if (disabled) copy.append(node('small', '', 'Only free/busy is shared. Event details require calendar sharing permission.'));
        else if (calendar.primary) copy.append(node('small', '', 'Primary calendar'));
        label.append(input, swatch, copy); group.append(label);
      });
      options.append(group);
    });
  }
  let phoneRequestBusy = false, phoneDeviceSignature = '', phoneCodeExpires = 0, phoneCodeDeviceCount = 0;
  async function loadPhoneControls() {
    if (phoneRequestBusy) return;
    phoneRequestBusy = true;
    try {
      const phone = await api('/api/phone');
      $('#phone-connect').hidden = !phone.enabled;
      setText('#phone-availability', phone.enabled ? 'Home network · chores and mirror settings' : 'Phone access is unavailable. Connect the mirror to your private home network and restart the mirror app.');
      if (!phone.enabled) return;
      $('#phone-address').href = phone.url;
      $('#phone-address').textContent = phone.url;
      const devices = phone.pairedDevices || [];
      if (phoneCodeExpires && devices.length > phoneCodeDeviceCount) {
        phoneCodeExpires = 0;
        $('#phone-code-box').hidden = true;
        $('#phone-pair-code').textContent = '';
        $('#phone-availability').textContent = 'Phone paired. Use Pair a phone for another device.';
      }
      const signature = JSON.stringify(devices.map(({id,name,createdAt}) => ({id,name,createdAt})));
      if (signature !== phoneDeviceSignature) {
        phoneDeviceSignature = signature;
        const list = $('#phone-devices');
        list.replaceChildren();
        devices.forEach(device => {
          const row = node('div', 'account-row');
          const label = node('div', 'account-label', device.name || 'Phone');
          label.append(node('span', '', 'Paired for chores and mirror settings'));
          const remove = node('button', '', 'Disconnect');
          remove.type = 'button';
          remove.setAttribute('aria-label', `Disconnect ${device.name || 'phone'}`);
          remove.addEventListener('click', async () => {
            remove.disabled = true;
            try { await api('/api/phone/revoke', {id:device.id}); phoneDeviceSignature = ''; await loadPhoneControls(); }
            catch (error) { setMessage('#phone-control-error', error.message); remove.disabled = false; }
          });
          row.append(label, remove); list.append(row);
        });
      }
      setMessage('#phone-control-error', '');
    } catch (error) { setMessage('#phone-control-error', error.message); }
    finally { phoneRequestBusy = false; }
  }
  function updatePhoneCodeExpiry() {
    if (!phoneCodeExpires) return;
    const seconds = Math.max(0, Math.ceil((phoneCodeExpires - Date.now()) / 1000));
    $('#phone-code-expiry').textContent = seconds ? `One phone · expires in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : 'Code expired. Click Pair a phone for a new code.';
    if (!seconds) { $('#phone-pair-code').textContent = 'Expired'; phoneCodeExpires = 0; }
  }
  $('#phone-code-button').addEventListener('click', async () => {
    const button = $('#phone-code-button'); button.disabled = true;
    try {
      const phone = await api('/api/phone/code', {});
      phoneCodeDeviceCount = $('#phone-devices').children.length;
      phoneCodeExpires = Date.parse(phone.expiresAt);
      $('#phone-pair-code').textContent = phone.code;
      $('#phone-code-box').hidden = false;
      updatePhoneCodeExpiry();
      setMessage('#phone-control-error', '');
    } catch (error) { setMessage('#phone-control-error', error.message); }
    finally { button.disabled = false; }
  });
  function openSettings() {
    if (!appState) { showToast('Waiting for the local mirror app.', true); return; }
    chosenLocation = { ...appState.config.location };
    $('#temperature-unit').value = appState.config.units || 'fahrenheit';
    $('#time-zone').value = zone();
    $('#weather-city').value = '';
    $('#location-results').replaceChildren();
    $('#selected-location').textContent = `Selected: ${chosenLocation.name}`;
    $('#display-settings-status').textContent = '';
    calendarSelectionDirty = false;
    $('#calendar-selection-status').textContent = '';
    setMessage('#google-action-error', '');
    renderSettings(true);
    $('#settings-dialog').showModal();
    loadPhoneControls();
  }
  function openChore(chore) {
    editingChoreId = chore?.id || null;
    deleteConfirmation = false;
    $('#chore-dialog-title').textContent = chore ? 'Edit chore' : 'Add a chore';
    $('#save-chore-button').textContent = chore ? 'Save chore' : 'Add chore';
    $('#delete-chore-button').hidden = !chore;
    $('#delete-chore-button').textContent = 'Delete chore';
    $('#chore-name').value = chore?.title || '';
    $('#chore-assignee').value = chore?.assignee || '';
    $('#chore-due').value = chore?.due || '';
    const days = choreInterval(chore);
    $('#chore-repeat').value = days ? 'interval' : 'none';
    $('#chore-repeat-unit').value = days && days % 7 === 0 ? 'weeks' : 'days';
    $('#chore-every').value = days ? days % 7 === 0 ? days / 7 : days : 1;
    updateRepeatFields();
    setMessage('#chore-form-error', '');
    const names = [...new Set((appState?.chores || []).map(item => item.assignee).filter(Boolean))];
    $('#assignee-options').replaceChildren(...names.map(name => { const option = node('option'); option.value = name; return option; }));
    $('#chore-dialog').showModal();
    $('#chore-name').focus();
  }
  function updateRepeatFields() {
    const repeating = $('#chore-repeat').value === 'interval';
    const weekly = $('#chore-repeat-unit').value === 'weeks';
    $('#chore-repeat-fields').hidden = !repeating;
    $('#chore-every').required = repeating;
    $('#chore-every').disabled = !repeating;
    $('#chore-repeat-unit').disabled = !repeating;
    $('#chore-every').max = weekly ? '52' : '365';
    $('#chore-repeat-help').textContent = repeating ? 'Each completion restarts this timer. Leave the first due date blank to make it ready now.' : 'One-off chores stay finished when you check them off.';
    const chore = appState?.chores.find(item => item.id === editingChoreId);
    const running = Boolean(repeating && chore && waitingChore(chore));
    $('#chore-due').disabled = running;
    $('#chore-due-caption').textContent = running ? 'Next due' : 'First due';
    const next = running ? Date.parse(chore.nextDueAt) : NaN;
    setMessage('#chore-timer-status', Number.isFinite(next) ? `Next due ${dateLabel(calendarDay(new Date(next)))} at ${fullTime(next)}. Changing the interval uses the last completion time.` : '');
  }
  function applySharedDisplay() {
    if (!displayMode || !appState) return;
    const next = appState.config.display?.calendarView;
    if (calendarViews.includes(next) && next !== view) {
      view = next; agendaPage = 0; allDayPage = 0;
    }
    window.dispatchEvent(new CustomEvent('mirror-display-settings', {detail:appState.config.display}));
  }
  async function loadState(force = false) {
    if (stateBusy && !force || mutationCount && !force) return false;
    stateBusy = true;
    const version = ++stateReadVersion, writes = writeVersion;
    try {
      const nextState = await api('/api/state');
      if (version !== stateReadVersion || writes !== writeVersion) return false;
      const previousChores = new Map((appState?.chores || []).map(chore => [chore.id, Boolean(chore.done)]));
      appState = nextState;
      window.dispatchEvent(new CustomEvent('mirror-data-session', { detail: { csrfToken: appState.csrfToken, paired: true, timezone: appState.config?.timezone, units: appState.config?.units } }));
      applySharedDisplay();
      const newlyCompleted = appState.chores.filter(chore => chore.done && previousChores.get(chore.id) === false).length;
      setMessage('#connection-alert', '');
      renderChores(); renderSyncStatus(); renderAgenda();
      if ($('#settings-dialog').open) renderSettings();
      updateClock();
      if (newlyCompleted) window.dispatchEvent(new CustomEvent('mirror-chores-completed', { detail: { count: newlyCompleted } }));
      return true;
    } catch (error) { setMessage('#connection-alert', error.message); return false; }
    finally { if (version === stateReadVersion) stateBusy = false; }
  }
  function agendaReadAllowed() { return clockPageActive && !document.hidden && !mirrorSleeping(); }
  function stopAgendaRefresh() {
    if (agendaTimer !== null) clearTimeout(agendaTimer);
    agendaTimer = null;
  }
  function refreshAgendaAtDeadline() {
    agendaTimer = null;
    return loadAgenda();
  }
  function scheduleAgendaRefresh() {
    stopAgendaRefresh();
    if (!agendaReadAllowed()) return;
    agendaTimer = setTimeout(refreshAgendaAtDeadline, Math.max(1000, agendaRefreshAt - Date.now()));
  }
  async function loadAgenda() {
    if (!agendaReadAllowed()) { agendaQueued = true; stopAgendaRefresh(); return; }
    if (agendaBusy) { agendaQueued = true; return; }
    stopAgendaRefresh();
    agendaQueued = false;
    agendaBusy = true;
    try {
      agenda = await api('/api/agenda');
      const next = Date.parse(agenda?.nextRefreshAt), now = Date.now();
      // Old servers get the normal cache cadence. An expired/skewed deadline
      // gets a bounded retry rather than repeatedly polling a stale response.
      agendaRefreshAt = Number.isFinite(next) ? next > now ? next : now + AGENDA_RETRY_MS : now + AGENDA_REFRESH_MS;
      renderAgenda();
    }
    catch (error) {
      agendaRefreshAt = Date.now() + AGENDA_RETRY_MS;
      if (agenda) agenda.stale = true;
      setMessage('#calendar-notice', `${agenda ? 'Showing the last available schedule. ' : ''}${error.message}`);
    } finally {
      agendaBusy = false;
      if (agendaQueued && agendaReadAllowed()) loadAgenda();
      else scheduleAgendaRefresh();
    }
  }
  async function loadWeather() {
    if (weatherBusy) return;
    weatherBusy = true;
    try { weather = await api('/api/weather'); }
    catch (error) { weather = { ...(weather || {}), stale: Boolean(weather?.temperature !== undefined), error: error.message, nextRefreshAt: new Date(Date.now() + WEATHER_REFRESH_MS).toISOString() }; }
    finally {
      weatherBusy = false;
      renderWeather();
      if (weatherTimer !== null) clearTimeout(weatherTimer);
      const next = Date.parse(weather?.nextRefreshAt);
      const delay = Number.isFinite(next) ? Math.max(1000, Math.min(WEATHER_REFRESH_MS, next - Date.now())) : WEATHER_REFRESH_MS;
      weatherTimer = setTimeout(loadWeather, delay);
    }
  }

  // Live notices invalidate only changed data. Recovery polling is deliberately
  // slow, and renews the loopback session before opening a replacement stream.
  let liveSource = null, liveRecoveryTimer = null, liveChangeTimer = null;
  let livePageActive = true, liveDrainBusy = false;
  const pendingLiveDomains = new Set();
  const liveAllowed = () => livePageActive && !document.hidden;
  function stopLiveUpdates() {
    liveSource?.close(); liveSource = null;
    if (liveRecoveryTimer !== null) clearTimeout(liveRecoveryTimer);
    if (liveChangeTimer !== null) clearTimeout(liveChangeTimer);
    liveRecoveryTimer = liveChangeTimer = null;
    pendingLiveDomains.clear();
  }
  function scheduleLiveRecovery() {
    if (!liveAllowed() || liveRecoveryTimer !== null) return;
    liveRecoveryTimer = setTimeout(recoverLiveUpdates, 60000);
  }
  async function recoverLiveUpdates() {
    liveRecoveryTimer = null;
    if (!liveAllowed()) return;
    liveSource?.close(); liveSource = null;
    if (await loadState()) {
      if ($('#settings-dialog').open) loadPhoneControls();
      // Visibility may have cancelled the agenda timer before a failed session
      // renewal. Restore that work even when this browser has no EventSource.
      if (!agendaBusy && (agendaQueued || agendaTimer === null)) await loadAgenda();
      openLiveUpdates();
    }
    if (!liveSource) scheduleLiveRecovery();
  }
  function queueLiveChanges(domains) {
    for (const domain of domains) pendingLiveDomains.add(domain);
    if (liveAllowed() && liveChangeTimer === null) liveChangeTimer = setTimeout(drainLiveChanges, 0);
  }
  async function drainLiveChanges() {
    liveChangeTimer = null;
    if (!liveAllowed() || !pendingLiveDomains.size) return;
    if (stateBusy || agendaBusy || weatherBusy || mutationCount || liveDrainBusy) {
      liveChangeTimer = setTimeout(drainLiveChanges, 250); return;
    }
    const domains = new Set(pendingLiveDomains); pendingLiveDomains.clear();
    liveDrainBusy = true;
    try {
      if (['state','chores','display','settings','calendar','calendars'].some(domain => domains.has(domain))) await loadState();
      const reads = [];
      if (['state','settings','calendar','calendars'].some(domain => domains.has(domain))) reads.push(loadAgenda());
      if (['state','settings','weather'].some(domain => domains.has(domain))) reads.push(loadWeather());
      if (domains.has('phones') && $('#settings-dialog').open) reads.push(loadPhoneControls());
      if (domains.has('oura')) window.dispatchEvent(new CustomEvent('mirror-oura-change'));
      if (domains.has('surf')) window.dispatchEvent(new CustomEvent('mirror-surf-change'));
      await Promise.all(reads);
    } finally {
      liveDrainBusy = false;
      if (pendingLiveDomains.size) queueLiveChanges([]);
    }
  }
  function openLiveUpdates() {
    if (!liveAllowed() || liveSource || liveRecoveryTimer !== null) return;
    if (typeof EventSource !== 'function' || !appState?.csrfToken) { scheduleLiveRecovery(); return; }
    let source;
    try { source = new EventSource('/api/events'); } catch { scheduleLiveRecovery(); return; }
    liveSource = source;
    source.addEventListener('ready', () => {
      if (liveSource !== source) return;
      if (liveRecoveryTimer !== null) clearTimeout(liveRecoveryTimer);
      liveRecoveryTimer = null;
      queueLiveChanges(['state','phones','oura','surf']);
    });
    source.addEventListener('change', event => {
      if (liveSource !== source) return;
      try { const change = JSON.parse(event.data); if (Array.isArray(change.domains)) queueLiveChanges(change.domains); } catch { /* Ignore malformed notices. */ }
    });
    source.addEventListener('error', () => {
      if (liveSource !== source) return;
      source.close(); liveSource = null;
      scheduleLiveRecovery();
      // One immediate read detects a restarted server/session; further attempts
      // wait for the recovery timer rather than entering a reconnect loop.
      queueLiveChanges(['state']);
    });
    scheduleLiveRecovery();
  }
  async function resumeLiveUpdates() {
    if (!liveAllowed()) return;
    if (await loadState()) { openLiveUpdates(); loadAgenda(); } else scheduleLiveRecovery();
  }
  function setDisplayMode(enabled) {
    displayMode = enabled;
    applySharedDisplay();
    document.body.classList.toggle('display-mode', enabled);
    const url = new URL(location.href);
    if (enabled) url.searchParams.set('display', '1'); else url.searchParams.delete('display');
    history.replaceState({}, '', url);
    renderChores(true); renderAgenda();
    document.body.classList.toggle('mirror-asleep', mirrorSleeping());
    if (mirrorSleeping()) { stopAgendaRefresh(); agendaQueued = true; }
    else if (agendaQueued && !agendaBusy) loadAgenda();
    fitMirror();
  }

  function fitMirror() {
    const stage = $('.mirror-stage');
    const frame = $('.mirror-frame');
    const style = getComputedStyle(stage);
    const width = stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const height = stage.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    const scale = Math.max(0.001, Math.min(width / 1080, height / 1920));
    frame.style.width = `${1080 * scale}px`;
    frame.style.height = `${1920 * scale}px`;
    frame.style.setProperty('--mirror-scale', String(scale));
  }
  function turnPages() {
    if (mirrorSleeping() || document.hidden || document.querySelector('dialog[open]') || mutationCount || Date.now() - lastPageInteraction < 20000) return;
    if (!displayMode && document.activeElement?.matches('input, textarea, select')) return;
    if (agendaPages > 1) agendaPage = (agendaPage + 1) % agendaPages;
    if (allDayPages > 1) allDayPage = (allDayPage + 1) % allDayPages;
    if (agendaPages > 1 || allDayPages > 1) renderAgenda();
    if (chorePages > 1) { chorePage = (chorePage + 1) % chorePages; renderChores(); }
  }
  new ResizeObserver(fitMirror).observe($('.mirror-stage'));
  window.addEventListener('resize', fitMirror);
  window.addEventListener('mirror-style-change', () => { fitMirror(); if (appState) { renderAgenda(); renderChores(true); } });
  ['pointerdown', 'keydown'].forEach(type => document.addEventListener(type, () => { lastPageInteraction = Date.now(); }, { passive: true }));
  $$('dialog').forEach(dialog => dialog.addEventListener('close', () => { lastPageInteraction = Date.now(); }));

  $$('[data-view]').forEach(button => button.addEventListener('click', async () => {
    if (displayMode) {
      try { await api('/api/display', {calendarView:button.dataset.view}); await loadState(true); }
      catch (error) { showToast(error.message, true); }
      return;
    }
    view = button.dataset.view;
    agendaPage = 0; allDayPage = 0;
    try { localStorage.setItem('mirror-view', view); } catch { /* Display preference is optional. */ }
    renderAgenda();
  }));
  $('#show-completed').addEventListener('change', event => {
    showCompleted = event.target.checked;
    chorePage = 0;
    try { localStorage.setItem('mirror-show-completed', String(showCompleted)); } catch { /* Display preference is optional. */ }
    renderChores(true);
  });
  $('#settings-button').addEventListener('click', openSettings);
  $('#add-chore-button').addEventListener('click', () => openChore());
  $('#chore-repeat').addEventListener('change', updateRepeatFields);
  $('#chore-repeat-unit').addEventListener('change', updateRepeatFields);
  $$('[data-close]').forEach(button => button.addEventListener('click', () => document.getElementById(button.dataset.close).close()));
  $('#mirror-mode-button').addEventListener('click', () => setDisplayMode(true));
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && displayMode && !document.querySelector('dialog[open]')) setDisplayMode(false); });
  $('#fullscreen-button').addEventListener('click', async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); }
    catch { showToast('Use your browser’s full-screen command instead.', true); }
  });
  document.addEventListener('fullscreenchange', () => { $('#fullscreen-button').textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen'; fitMirror(); });
  $('#refresh-button').addEventListener('click', async () => {
    const button = $('#refresh-button'); button.disabled = true; button.textContent = 'Refreshing…';
    try {
      if (!appState?.csrfToken) await loadState(true);
      await api('/api/refresh', {});
      await loadState(true);
      await Promise.all([loadAgenda(), loadWeather()]);
      window.dispatchEvent(new CustomEvent('mirror-surf-change'));
      showToast(agenda?.errors?.length ? 'Refreshed with calendar errors. Check the message above your schedule.' : 'Mirror refreshed.');
    } catch (error) { showToast(error.message, true); }
    finally { button.disabled = false; button.textContent = 'Refresh'; }
  });

  $('#google-client-file').addEventListener('change', async event => {
    const input = event.target; const file = input.files[0];
    if (!file) return;
    setMessage('#google-action-error', '');
    input.disabled = true;
    try {
      if (file.size > 65536) throw new Error('That file is too large. Choose the Desktop app client JSON downloaded from Google.');
      let credential;
      try { credential = JSON.parse(await file.text()); } catch { throw new Error('Choose a valid Google OAuth client JSON file.'); }
      if (!credential.installed?.client_id) throw new Error('This must be a Desktop app OAuth client JSON. A Web application client will not work with this local app.');
      await api('/api/google/client', { credential }); credential = null;
      await loadState(true); renderSettings(true); showToast('Google app configured. You can now connect your account.');
    } catch (error) { setMessage('#google-action-error', error.message); }
    finally { input.value = ''; input.disabled = false; }
  });
  $('#connect-google-button').addEventListener('click', async () => {
    const button = $('#connect-google-button'); button.disabled = true;
    setMessage('#google-action-error', '');
    try {
      const result = await api('/api/google/connect', {});
      const url = new URL(result.url);
      if (url.protocol !== 'https:' || url.hostname !== 'accounts.google.com') throw new Error('Google sign-in could not be started safely.');
      location.assign(url.href);
    } catch (error) { setMessage('#google-action-error', error.message); button.disabled = false; }
  });
  $('#calendar-selection-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('#save-calendars-button'); button.disabled = true;
    try {
      const selections = $$('#calendar-options input[data-calendar-id]').map(input => ({ accountId: input.dataset.accountId, calendarId: input.dataset.calendarId, selected: input.checked && !input.disabled }));
      await api('/api/calendars', { selections });
      calendarSelectionDirty = false;
      await loadState(true); await loadAgenda();
      $('#calendar-selection-status').textContent = 'Calendar selection saved.';
      showToast('Calendar selection saved.');
    } catch (error) { $('#calendar-selection-status').textContent = error.message; }
    finally { button.disabled = false; }
  });
  $('#weather-search-form').addEventListener('submit', async event => {
    event.preventDefault();
    const query = $('#weather-city').value.trim(); if (!query) return;
    const results = $('#location-results'); results.replaceChildren(node('p', 'small muted', 'Searching…'));
    try {
      const data = await api(`/api/locations?q=${encodeURIComponent(query)}`);
      results.replaceChildren();
      if (!data.locations?.length) results.append(node('p', 'small muted', 'No locations found. Try a nearby city.'));
      (data.locations || []).forEach(place => {
        const button = node('button', '', place.name); button.type = 'button';
        button.addEventListener('click', () => {
          chosenLocation = { name: place.name, latitude: place.latitude, longitude: place.longitude };
          $('#selected-location').textContent = `Selected: ${place.name}`;
          if (place.timezone) $('#time-zone').value = place.timezone;
          results.replaceChildren();
          $('#display-settings-status').textContent = 'Save display settings to use this location.';
        });
        results.append(button);
      });
    } catch (error) { results.replaceChildren(node('p', 'small inline-error', error.message)); }
  });
  $('#display-settings-form').addEventListener('submit', async event => {
    event.preventDefault(); const button = event.submitter; button.disabled = true;
    try {
      const timezone = $('#time-zone').value.trim();
      try { new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date()); } catch { throw new Error('Enter a valid time zone, such as America/Los_Angeles.'); }
      await api('/api/settings', { timezone, units: $('#temperature-unit').value, location: chosenLocation });
      await loadState(true); await Promise.all([loadAgenda(), loadWeather()]);
      $('#display-settings-status').textContent = 'Display settings saved.';
      showToast('Display settings saved.');
    } catch (error) { $('#display-settings-status').textContent = error.message; }
    finally { button.disabled = false; }
  });
  $('#chore-form').addEventListener('submit', async event => {
    event.preventDefault(); const button = $('#save-chore-button'); button.disabled = true; mutationCount++;
    setMessage('#chore-form-error', '');
    try {
      const title = $('#chore-name').value.trim();
      if (!title) throw new Error('Enter a chore name.');
      const repeat = $('#chore-repeat').value;
      const body = { action: editingChoreId ? 'update' : 'add', title, assignee: $('#chore-assignee').value.trim(), repeat };
      if (!$('#chore-due').disabled) body.due = $('#chore-due').value;
      if (repeat === 'interval') {
        const every = Number($('#chore-every').value);
        const max = Number($('#chore-every').max);
        if (!Number.isInteger(every) || every < 1 || every > max) throw new Error(`Choose a whole number from 1 to ${max} for the repeat interval.`);
        body.intervalDays = every * ($('#chore-repeat-unit').value === 'weeks' ? 7 : 1);
      }
      if (editingChoreId) body.id = editingChoreId;
      await api('/api/chores', body);
      $('#chore-dialog').close();
      await loadState(true);
      showToast(editingChoreId ? 'Chore saved.' : 'Chore added.');
    } catch (error) { setMessage('#chore-form-error', error.message); }
    finally { mutationCount--; button.disabled = false; }
  });
  $('#delete-chore-button').addEventListener('click', async () => {
    if (!editingChoreId) return;
    const button = $('#delete-chore-button');
    if (!deleteConfirmation) {
      deleteConfirmation = true;
      button.textContent = 'Confirm delete';
      setMessage('#chore-form-error', 'Click Confirm delete to remove this chore. Close the editor to cancel.');
      return;
    }
    button.disabled = true; mutationCount++;
    try { await api('/api/chores', { action: 'delete', id: editingChoreId }); $('#chore-dialog').close(); await loadState(true); showToast('Chore deleted.'); }
    catch (error) { setMessage('#chore-form-error', error.message); }
    finally { mutationCount--; button.disabled = false; deleteConfirmation = false; button.textContent = 'Delete chore'; }
  });

  async function start() {
    document.body.classList.toggle('display-mode', displayMode);
    fitMirror();
    syncClock();
    await loadState(true);
    await Promise.all([loadAgenda(), loadWeather()]);
    const url = new URL(location.href);
    const oauth = url.searchParams.get('oauth');
    const oauthMessages = {
      invalid: 'This sign-in attempt expired or was not recognized. Click Connect a Google account to start again.',
      denied: 'Google access was not granted. Connect again when you are ready.',
      scope: 'Google did not grant both calendar permissions. Connect again and allow viewing your calendar list and calendar events.',
      refresh: 'Google did not provide ongoing access. Reconnect this account to enable calendar refresh.',
      failed: 'Google sign-in could not be completed. Check the Google app setup and try connecting again.'
    };
    const error = oauthMessages[oauth] || url.searchParams.get('error');
    const connected = oauth === 'connected' || url.searchParams.get('connected');
    if (error || connected) {
      url.searchParams.delete('oauth'); url.searchParams.delete('error'); url.searchParams.delete('connected'); history.replaceState({}, '', url);
      openSettings();
      if (error) setMessage('#google-action-error', error);
      else showToast('Google account connected. Choose the calendars you want to display.');
    }
    setInterval(turnPages, 20000);
    document.addEventListener('visibilitychange', () => { if (document.hidden) { stopLiveUpdates(); stopAgendaRefresh(); agendaQueued = true; } else resumeLiveUpdates(); });
    window.addEventListener('pagehide', () => { livePageActive = false; stopLiveUpdates(); stopAgendaRefresh(); agendaQueued = true; });
    window.addEventListener('pageshow', () => { livePageActive = true; resumeLiveUpdates(); });
    window.addEventListener('online', resumeLiveUpdates);
    openLiveUpdates();
  }
  start();
})();
