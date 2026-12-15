import test from 'node:test';
import assert from 'node:assert/strict';
import {createMirror} from '../server.mjs';
import {
  SURF_INTERVAL_MS,
  parseNdbcSpec,
  parseNdbcTxt,
  parseNoaaTides,
  computeTideState,
  parseNoaaWind,
  parseNoaaWaterTemp,
  parseNwsSurf,
  estimateSurfFromBuoy,
  detectComboSwell,
  evaluateSurfConditions,
  parseShorelifeMB,
  parseRain72h,
  evaluateWaterQuality,
  parseAirQuality,
  evaluateAirQuality
} from '../surf.mjs';

const START = Date.parse('2026-12-13T16:00:00Z'); // 8:00 AM PST Sun Dec 13

const SAMPLE_SPEC = [
  '#YY  MM DD hh mm WVHT  SwH  SwP  WWH  WWP SwD WWD  STEEPNESS  APD MWD',
  '#yr  mo dy hr mn    m    m  sec    m  sec  -  degT     -      sec degT',
  '2026 12 13 15 56  1.0  0.8 14.3  0.4  6.2 WNW   W      SWELL  8.5 288'
].join('\n');

const SAMPLE_SPEC_DIVERGED_MWD = [
  '#YY  MM DD hh mm WVHT  SwH  SwP  WWH  WWP SwD WWD  STEEPNESS  APD MWD',
  '#yr  mo dy hr mn    m    m  sec    m  sec  -  degT     -      sec degT',
  '2026 12 13 16 56  1.2  0.6 12.5  1.0  4.2 WSW   N VERY_STEEP  4.5   3'
].join('\n');

const SAMPLE_TXT = [
  '#YY  MM DD hh mm WDIR WSPD GST  WVHT   DPD   APD MWD   PRES  ATMP  WTMP  DEWP  VIS PTDY  TIDE',
  '#yr  mo dy hr mn degT m/s  m/s     m   sec   sec degT   hPa  degC  degC  degC  nmi  hPa    ft',
  '2026 12 13 15 56  MM   MM   MM   1.0    14   8.5 288     MM    MM  20.5    MM   MM   MM    MM'
].join('\n');

const SAMPLE_TIDES = {
  predictions: [
    { t: '2026-12-13 01:54', v: '-0.095', type: 'L' },
    { t: '2026-12-13 08:57', v: '3.364', type: 'H' },
    { t: '2026-12-13 12:37', v: '2.863', type: 'L' },
    { t: '2026-12-13 18:48', v: '4.946', type: 'H' },
    { t: '2026-12-14 02:33', v: '0.143', type: 'L' },
    { t: '2026-12-14 09:47', v: '3.463', type: 'H' },
    { t: '2026-12-14 18:55', v: '4.600', type: 'H' }
  ]
};

const SAMPLE_WIND_OFFSHORE = {
  data: [{ t: '2026-12-13 15:54', s: '5.2', d: '65.0', dr: 'ENE', g: '7.1' }]
};

const SAMPLE_PIER_TEMP = {
  data: [{ t: '2026-12-13 15:54', v: '68.4' }]
};

const SAMPLE_SRF_TEXT = `
000
FZUS56 KLOX 130521
SRFLOX

CAZ362-364-140000-
Malibu Coast-
Los Angeles County Beaches-
921 PM PST Sat Dec 12 2026

.REST OF TODAY...
Rip Current Risk*.............Low.
Surf Height...................1 to 3 feet.
Remarks.......................Small west swell.

.SUNDAY...
Rip Current Risk*.............Moderate.
Surf Height...................3 to 5 feet with local sets to 6 feet.
Remarks.......................Mixed west swell and south swell.

&&
$$

CAZ354-140000-
Ventura County Beaches-
.SUNDAY...
Surf Height...................6 to 9 feet.
$$
`;

class MemoryStore {
  constructor(seed = {}) { this.values = structuredClone(seed); }
  read(name, fallback) { return structuredClone(this.values[name] ?? fallback); }
  write(name, value) { this.values[name] = structuredClone(value); }
}

const SAMPLE_SHORELIFE = [
  {
    id: 'ca719054-los-angeles-dockweiler-state-beach-dph-002b',
    station_code: 'DPH 002B',
    station_name: '50 yrds west of Malibu Pier',
    forecast: { risk_band: 'High', official_advisory_active: true }
  },
  {
    id: 'ca641566-los-angeles-manhattan-beach-dph-113',
    station_code: 'DPH 113',
    station_name: '28th Street at storm drain',
    latest_official_sample_at: '2026-12-08T08:10:00',
    forecast: { risk_band: 'Low', official_advisory_active: false, top_drivers: ['Last test Dec 8: within the limit'] }
  },
  {
    id: 'ca641566-los-angeles-manhattan-beach-dph-113b',
    station_code: 'DPH 113B',
    station_name: '28th Street 50 yards south of storm drain',
    latest_official_sample_at: '2026-12-08T08:12:00',
    forecast: { risk_band: 'Low', official_advisory_active: false, top_drivers: [] }
  }
];

const SAMPLE_RAIN_DRY = {
  hourly: {
    time: ['2026-12-10T15:00', '2026-12-11T16:00', '2026-12-13T15:00', '2026-12-13T20:00'],
    precipitation: [10.0, 0.0, 0.0, 12.0] // first is >72h old, last is in the future
  }
};

const SAMPLE_AQI_GOOD = {
  current: { time: '2026-12-13T16:00', us_aqi: 34, pm2_5: 6.2 }
};

function makeFetch({ spec = SAMPLE_SPEC, txt = SAMPLE_TXT, wind = SAMPLE_WIND_OFFSHORE, temp = SAMPLE_PIER_TEMP, tides = SAMPLE_TIDES, srf = SAMPLE_SRF_TEXT, shorelife = SAMPLE_SHORELIFE, rain = SAMPLE_RAIN_DRY, aqi = SAMPLE_AQI_GOOD, fail = new Set(), onCall } = {}) {
  return async url => {
    const href = String(url);
    onCall?.(href);
    const textResponse = body => ({ ok: true, status: 200, text: async () => body });
    const jsonResponse = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
    if (href.includes('46221.spec')) { if (fail.has('spec')) throw new Error('spec'); return textResponse(spec); }
    if (href.includes('46221.txt')) { if (fail.has('txt')) throw new Error('txt'); return textResponse(txt); }
    if (href.includes('product=wind')) { if (fail.has('wind')) throw new Error('wind'); return jsonResponse(wind); }
    if (href.includes('product=water_temperature')) { if (fail.has('temp')) throw new Error('temp'); return jsonResponse(temp); }
    if (href.includes('product=predictions')) { if (fail.has('tides')) throw new Error('tides'); return jsonResponse(tides); }
    if (href.includes('shorelifeca.org')) { if (fail.has('shorelife')) throw new Error('shorelife'); return jsonResponse(shorelife); }
    if (href.includes('air-quality-api.open-meteo.com')) { if (fail.has('aqi')) throw new Error('aqi'); return jsonResponse(aqi); }
    if (href.includes('api.open-meteo.com')) { if (fail.has('rain')) throw new Error('rain'); return jsonResponse(rain); }
    if (href.includes('/products/types/SRF/locations/LOX')) {
      if (fail.has('nws')) throw new Error('nws');
      return jsonResponse({ '@graph': [{ '@id': 'https://api.weather.gov/products/srf-test-1' }] });
    }
    if (href === 'https://api.weather.gov/products/srf-test-1') {
      if (fail.has('nws')) throw new Error('nws');
      return jsonResponse({ productText: srf });
    }
    throw new Error('Unexpected URL: ' + href);
  };
}

test('NDBC parsers preserve groundswell direction when short wind chop skews MWD', () => {
  const clean = parseNdbcSpec(SAMPLE_SPEC);
  assert.equal(clean.swellHeightM, 0.8);
  assert.equal(clean.swellPeriodS, 14.3);
  assert.equal(clean.swellDirText, 'WNW');
  assert.equal(clean.swellDirDeg, 288);

  const diverged = parseNdbcSpec(SAMPLE_SPEC_DIVERGED_MWD);
  assert.equal(diverged.swellDirText, 'WSW');
  assert.equal(diverged.meanWaveDirDeg, 3);
  assert.equal(diverged.swellDirDeg, 247.5);

  const txt = parseNdbcTxt(SAMPLE_TXT);
  assert.equal(txt.waterTempF, 68.9);
  assert.equal(txt.dominantPeriodS, 14);
});

test('NOAA tide interpolation calculates rising and falling heights and next extreme', () => {
  const extremes = parseNoaaTides(SAMPLE_TIDES);
  assert.equal(extremes.length, 7);

  // Midpoint between 12:37 L (2.9 ft) and 18:48 H (4.9 ft) -> ~15:42:30Z -> ~3.9 ft rising
  const midRising = computeTideState(extremes, Date.parse('2026-12-13T15:42:30Z'));
  assert.equal(midRising.trend, 'rising');
  assert.equal(midRising.heightFt, 3.9);
  assert.equal(midRising.next.type, 'H');
  assert.equal(midRising.nextHigh.time, '2026-12-13T18:48:00.000Z');
  assert.equal(midRising.nextLow.time, '2026-12-14T02:33:00.000Z');

  // Falling after 18:48 H (4.9 ft) toward 02:33 L (0.1 ft)
  const falling = computeTideState(extremes, Date.parse('2026-12-13T22:40:30Z'));
  assert.equal(falling.trend, 'falling');
  assert.ok(falling.heightFt > 2 && falling.heightFt < 3);
  assert.equal(falling.next.type, 'L');
  assert.equal(falling.nextLow.time, '2026-12-14T02:33:00.000Z');
  assert.equal(falling.nextHigh.time, '2026-12-14T09:47:00.000Z');
});

test('NWS LOX parser selects LA County Beaches and matches current weekday after late-night issuance', () => {
  const parsed = parseNwsSurf(SAMPLE_SRF_TEXT, { nowMs: START, timeZone: 'America/Los_Angeles' });
  assert.equal(parsed.section, 'SUNDAY');
  assert.equal(parsed.minFt, 3);
  assert.equal(parsed.maxFt, 5);
  assert.equal(parsed.localSetsFt, 6);
  assert.equal(parsed.ripRisk, 'Moderate');
  assert.match(parsed.remarks, /Mixed west swell and south swell/);

  const directional = parseNwsSurf(`
CAZ364-140000-
Los Angeles County Beaches-
.TODAY...
Surf Height...................Northwest Facing Beaches - 7 to 10 feet.
                              Southwest Facing Beaches - 3 to 5 feet.
Remarks.......................West swell.
$$`, { nowMs: START });
  assert.equal(directional.minFt, 3);
  assert.equal(directional.maxFt, 5);
});

test('El Porto / South Bay condition evaluator maps red, yellow, green, and strict blue (4-6 ft, 0-2 kt, perfect direction)', () => {
  const baseSpec = { swellDirDeg: 270, swellDirText: 'W', swellPeriodS: 14, windWaveHeightM: 0.3, windWavePeriodS: 6, windWaveDirText: 'W' };

  // Blue (Excellent): 4-6 ft + 0-2 kt glassy + perfect WSW-WNW/combo + groundswell
  const excellent = evaluateSurfConditions({
    surf: { minFt: 4, maxFt: 6 },
    spec: baseSpec,
    wind: { speedKt: 1.2, directionDeg: 70 },
    tide: { heightFt: 2.5, trend: 'rising' },
    nws: { remarks: 'Mixed west swell and south swell' }
  });
  assert.equal(excellent.level, 'excellent');
  assert.equal(excellent.grade, 'blue');
  assert.equal(excellent.label, 'Excellent');
  assert.equal(excellent.accent, true);
  assert.equal(excellent.combo, true);

  // Classic El Porto 300° WNW/NW winter swell + 1 kt glassy + 4-6 ft -> Blue
  assert.equal(evaluateSurfConditions({
    surf: { minFt: 4, maxFt: 6 },
    spec: { ...baseSpec, swellDirDeg: 300, swellDirText: 'WNW' },
    wind: { speedKt: 1.0, directionDeg: 130 },
    tide: { heightFt: 2.5, trend: 'rising' }
  }).grade, 'blue');

  // Blue gates: 3 kt wind, 3-5 ft size, or PV-shadowed 225° SW downgrade to green (Good)
  assert.equal(evaluateSurfConditions({
    surf: { minFt: 4, maxFt: 6 },
    spec: baseSpec,
    wind: { speedKt: 3.0, directionDeg: 130 },
    tide: { heightFt: 2.5, trend: 'rising' }
  }).grade, 'green');
  assert.equal(evaluateSurfConditions({
    surf: { minFt: 3, maxFt: 5 },
    spec: baseSpec,
    wind: { speedKt: 1.0, directionDeg: 130 },
    tide: { heightFt: 2.5, trend: 'rising' }
  }).grade, 'green');
  assert.equal(evaluateSurfConditions({
    surf: { minFt: 4, maxFt: 6 },
    spec: { ...baseSpec, swellDirDeg: 225, swellDirText: 'SW' },
    wind: { speedKt: 1.0, directionDeg: 130 },
    tide: { heightFt: 2.5, trend: 'rising' }
  }).grade, 'green');

  // Green (Good): 2-7 ft in window with light/offshore wind
  const good = evaluateSurfConditions({
    surf: { minFt: 2, maxFt: 4 },
    spec: { ...baseSpec, swellPeriodS: 12 },
    wind: { speedKt: 8.5, directionDeg: 270 },
    tide: { heightFt: 3.1, trend: 'falling' }
  });
  assert.equal(good.level, 'good');
  assert.equal(good.grade, 'green');
  assert.equal(good.accent, true);

  // Yellow (Fair / average): 2-7 ft with moderate afternoon breeze
  const fair = evaluateSurfConditions({
    surf: { minFt: 2, maxFt: 4 },
    spec: { ...baseSpec, swellPeriodS: 12.5 },
    wind: { speedKt: 12.6, directionDeg: 340 },
    tide: { heightFt: 3.5, trend: 'falling' }
  });
  assert.equal(fair.level, 'fair');
  assert.equal(fair.grade, 'yellow');
  assert.equal(fair.accent, false);

  // Red (Bad): choppy onshore, flat (<2 ft), or heavy (>7 ft)
  const choppy = evaluateSurfConditions({
    surf: { minFt: 3, maxFt: 4 },
    spec: { ...baseSpec, swellPeriodS: 12 },
    wind: { speedKt: 16, directionDeg: 280 },
    tide: { heightFt: 2.5, trend: 'rising' }
  });
  assert.equal(choppy.level, 'choppy');
  assert.equal(choppy.grade, 'red');
  assert.equal(choppy.accent, false);

  const flat = evaluateSurfConditions({
    surf: { minFt: 0, maxFt: 1 },
    spec: baseSpec,
    wind: { speedKt: 2, directionDeg: 60 },
    tide: { heightFt: 2.0, trend: 'rising' }
  });
  assert.equal(flat.level, 'flat');
  assert.equal(flat.grade, 'red');
  assert.equal(flat.accent, false);

  const heavy = evaluateSurfConditions({
    surf: { minFt: 6, maxFt: 9 },
    spec: baseSpec,
    wind: { speedKt: 1, directionDeg: 60 },
    tide: { heightFt: 2.5, trend: 'rising' }
  });
  assert.equal(heavy.level, 'heavy');
  assert.equal(heavy.grade, 'red');
  assert.equal(heavy.accent, false);

  assert.equal(detectComboSwell({
    spec: { swellDirText: 'WNW', windWaveDirText: 'SSW', windWaveHeightM: 0.5, windWavePeriodS: 11 }
  }), true);
  assert.ok(estimateSurfFromBuoy(parseNdbcSpec(SAMPLE_SPEC)).maxFt >= 2);
  assert.equal(parseNoaaWind(SAMPLE_WIND_OFFSHORE).directionText, 'ENE');
  assert.equal(parseNoaaWaterTemp(SAMPLE_PIER_TEMP).tempF, 68.4);
});

test('Manhattan Beach water quality filters strictly to MB stations and enforces 72h rain runoff rules', () => {
  // Unrelated Malibu advisory in SAMPLE_SHORELIFE is ignored
  const mb = parseShorelifeMB(SAMPLE_SHORELIFE);
  assert.equal(mb.length, 2);
  assert.equal(mb.every(s => s.code.startsWith('DPH 113')), true);

  // Older than 72h and future forecast hours are excluded
  const dry = parseRain72h(SAMPLE_RAIN_DRY, START);
  assert.equal(dry.totalIn, 0);
  assert.equal(dry.lastRainAt, null);
  assert.equal(evaluateWaterQuality({ stations: mb, rain: dry }).status, 'ok');

  // 0.15 in within 72h triggers LA County rain-advisory caution (amber)
  const lightRain = parseRain72h({
    hourly: {
      time: ['2026-12-12T10:00', '2026-12-12T11:00'],
      precipitation: [2.0, 1.81] // 3.81 mm = 0.15 in
    }
  }, START);
  assert.equal(lightRain.totalIn, 0.15);
  const caution = evaluateWaterQuality({ stations: mb, rain: lightRain });
  assert.equal(caution.status, 'caution');
  assert.match(caution.reasons[0], /0\.15 in rain/);

  // >= 0.25 in rain or official MB advisory triggers warning (red)
  assert.equal(evaluateWaterQuality({ stations: mb, rain: { totalIn: 0.30, lastRainAt: '2026-12-12T11:00:00Z' } }).status, 'warning');
  const mbAdvisory = structuredClone(mb);
  mbAdvisory[0].advisoryActive = true;
  const warned = evaluateWaterQuality({ stations: mbAdvisory, rain: dry });
  assert.equal(warned.status, 'warning');
  assert.equal(warned.advisoryActive, true);
});

test('Air quality parser and evaluator trigger caution above 100 and warning above 150 US AQI', () => {
  const good = parseAirQuality(SAMPLE_AQI_GOOD);
  assert.equal(good.usAqi, 34);
  assert.equal(evaluateAirQuality(good).status, 'ok');
  assert.equal(evaluateAirQuality({ usAqi: 100, pm25: 35 }).status, 'ok');
  assert.equal(evaluateAirQuality({ usAqi: 101, pm25: 36 }).status, 'caution');
  assert.equal(evaluateAirQuality({ usAqi: 150, pm25: 55 }).status, 'caution');
  assert.equal(evaluateAirQuality({ usAqi: 151, pm25: 56 }).status, 'warning');
});

test('/api/surf caches for 30 minutes across restarts, interpolates tides live, and refreshes tides daily', async () => {
  let now = START;
  const calls = [];
  const store = new MemoryStore();
  const fetchImpl = makeFetch({ onCall: url => calls.push(url) });

  let app = await createMirror({ port: 0, store, surfClock: () => now, fetchImpl });
  try {
    // Rejects unauthenticated requests
    const unauth = await fetch(app.origin + '/api/surf');
    assert.equal(unauth.status, 401);
    await unauth.text();

    const stateRes = await fetch(app.origin + '/api/state');
    const cookie = stateRes.headers.get('set-cookie').split(';')[0];
    const state = await stateRes.json();
    const getSurf = async () => {
      const r = await fetch(app.origin + '/api/surf', { headers: { Cookie: cookie } });
      assert.equal(r.status, 200);
      return r.json();
    };

    const isCelsius = state.config.units === 'celsius';
    const first = await getSurf();
    assert.equal(first.spot, 'El Porto / MB');
    assert.equal(first.surf.minFt, 3);
    assert.equal(first.surf.maxFt, 5);
    assert.equal(first.surf.source, 'nws-lox');
    assert.equal(first.swell.direction, 'WNW');
    assert.equal(first.swell.periodS, 14);
    assert.equal(first.waterTemp.value, isCelsius ? 20.2 : 68.4);
    assert.equal(first.waterTemp.unit, isCelsius ? 'C' : 'F');
    assert.equal(first.rating.level, 'good');
    assert.equal(first.rating.grade, 'green');
    assert.equal(first.rating.accent, true);
    assert.equal(first.rating.combo, true);
    assert.equal(first.tide.trend, 'rising');
    assert.equal(first.stale, false);
    assert.equal(first.nextRefreshAt, new Date(START + SURF_INTERVAL_MS).toISOString());
    const initialCalls = calls.length;
    assert.equal(calls.filter(u => u.includes('product=predictions')).length, 1);

    // 10 minutes later: no upstream call, but tide height advances locally
    now += 10 * 60 * 1000;
    const cached = await getSurf();
    assert.equal(calls.length, initialCalls);
    assert.ok(cached.tide.heightFt >= first.tide.heightFt);

    // Restart server: still served from surf.json without fetching
    await app.close();
    app = await createMirror({ port: 0, store, surfClock: () => now, fetchImpl });
    const stateRes2 = await fetch(app.origin + '/api/state');
    const cookie2 = stateRes2.headers.get('set-cookie').split(';')[0];
    const state2 = await stateRes2.json();
    const afterRestart = await (await fetch(app.origin + '/api/surf', { headers: { Cookie: cookie2 } })).json();
    assert.equal(calls.length, initialCalls);
    assert.equal(afterRestart.surf.maxFt, 5);

    // Switching units converts cached water temp immediately without refetching
    const toggledUnits = isCelsius ? 'fahrenheit' : 'celsius';
    const unitRes = await fetch(app.origin + '/api/settings', {
      method: 'POST',
      headers: { Cookie: cookie2, Origin: app.origin, 'X-CSRF-Token': state2.csrfToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({ units: toggledUnits })
    });
    assert.equal(unitRes.status, 200);
    await unitRes.json();
    const converted = await (await fetch(app.origin + '/api/surf', { headers: { Cookie: cookie2 } })).json();
    assert.equal(calls.length, initialCalls);
    assert.equal(converted.waterTemp.unit, isCelsius ? 'F' : 'C');
    assert.equal(converted.waterTemp.value, isCelsius ? 68.4 : 20.2);

    // After 30 minutes: buoy/wind/NWS refresh, but daily tide table and 6h water quality do NOT refetch
    now = START + SURF_INTERVAL_MS;
    const refreshed = await (await fetch(app.origin + '/api/surf', { headers: { Cookie: cookie2 } })).json();
    assert.equal(refreshed.stale, false);
    assert.equal(refreshed.waterQuality.status, 'ok');
    assert.equal(refreshed.waterQuality.rain72hIn, 0);
    assert.equal(refreshed.airQuality.status, 'ok');
    assert.equal(refreshed.airQuality.usAqi, 34);
    assert.equal(calls.filter(u => u.includes('product=predictions')).length, 1);
    assert.equal(calls.filter(u => u.includes('shorelifeca.org')).length, 1);
    assert.equal(calls.filter(u => u.includes('air-quality-api.open-meteo.com')).length, 1);
    assert.equal(calls.filter(u => u.startsWith('https://api.open-meteo.com/')).length, 1);
    assert.ok(calls.length > initialCalls);

    // Static assets served with expected headers
    for (const [route, type] of [['/surf.js', 'text/javascript'], ['/surf.css', 'text/css']]) {
      const asset = await fetch(app.origin + route);
      assert.equal(asset.status, 200);
      assert.match(asset.headers.get('content-type'), new RegExp(type));
      assert.equal(asset.headers.get('x-content-type-options'), 'nosniff');
      await asset.text();
    }
    assert.ok(state.csrfToken);
  } finally {
    await app.close();
  }
});

test('/api/surf falls back gracefully on partial outages and preserves stale cache during full outages', async () => {
  let now = START;
  const fail = new Set(['nws', 'temp']);
  const store = new MemoryStore();
  const calls = [];
  const app = await createMirror({ port: 0, store, surfClock: () => now, fetchImpl: makeFetch({ fail, onCall: u => calls.push(u) }) });
  try {
    const stateRes = await fetch(app.origin + '/api/state');
    const cookie = stateRes.headers.get('set-cookie').split(';')[0];
    const state = await stateRes.json();
    const expectedTemp = state.config.units === 'celsius' ? 20.5 : 68.9;
    const getSurf = async () => (await fetch(app.origin + '/api/surf', { headers: { Cookie: cookie } })).json();

    // NWS + pier water temp failed -> falls back to buoy estimate and buoy WTMP
    const partial = await getSurf();
    assert.equal(partial.stale, false);
    assert.equal(partial.surf.source, 'buoy-estimate');
    assert.equal(partial.waterTemp.value, expectedTemp);
    assert.equal(partial.waterTemp.source, 'ndbc-46221');

    // Full outage after 30 minutes keeps last-good readings as stale and obeys 30-min retry limit
    for (const key of ['spec', 'txt', 'wind', 'temp', 'nws', 'tides']) fail.add(key);
    now += SURF_INTERVAL_MS;
    const stale = await getSurf();
    assert.equal(stale.stale, true);
    assert.equal(stale.waterTemp.value, expectedTemp);
    const afterOutageCalls = calls.length;

    // Immediate retry does not hammer upstream
    const staleAgain = await getSurf();
    assert.equal(staleAgain.stale, true);
    assert.equal(calls.length, afterOutageCalls);
  } finally {
    await app.close();
  }
});
