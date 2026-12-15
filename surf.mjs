// El Porto / Manhattan Beach surf aggregator: NOAA El Segundo tides (9410777),
// Santa Monica Bay buoy (46221), Santa Monica Pier wind/water temp (9410840),
// and NWS LOX Surf Zone Forecast (CAZ364). Caches to surf.json with 30-min
// refresh and daily tide tables so reloads/restarts never spam upstream feeds.

export const SURF_INTERVAL_MS = 30 * 60 * 1000;
export const TIDE_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const WATER_QUALITY_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const AIR_QUALITY_INTERVAL_MS = 60 * 60 * 1000;
export const SURF_SPOT = {
  name: 'El Porto / MB',
  buoyStation: '46221',
  tideStation: '9410777',
  pierStation: '9410840',
  nwsOffice: 'LOX',
  minSweetFt: 2,
  maxSweetFt: 7,
  swimSpot: 'Manhattan Beach',
  mbLatitude: 33.8847,
  mbLongitude: -118.4109,
  mbWaterStations: [
    'ca641566-los-angeles-manhattan-beach-dph-113',
    'ca641566-los-angeles-manhattan-beach-dph-113b'
  ]
};

const USER_AGENT = 'FamilyMirror/1.0 (local display)';
const FETCH_TIMEOUT_MS = 10000;
const MAX_BODY_BYTES = 512 * 1024;
const MAX_WATER_QUALITY_BYTES = 2 * 1024 * 1024;
const METERS_TO_FEET = 3.28084;
const MM_PER_INCH = 25.4;
const HOURS_72_MS = 72 * 60 * 60 * 1000;

const COMPASS_DEGREES = Object.freeze({
  N: 0, NNE: 22.5, NE: 45, ENE: 67.5,
  E: 90, ESE: 112.5, SE: 135, SSE: 157.5,
  S: 180, SSW: 202.5, SW: 225, WSW: 247.5,
  W: 270, WNW: 292.5, NW: 315, NNW: 337.5
});
const COMPASS_POINTS = Object.keys(COMPASS_DEGREES);

const round1 = value => Math.round(value * 10) / 10;
const round2 = value => Math.round(value * 100) / 100;
const num = value => {
  if (value === null || value === undefined || value === '' || value === 'MM') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export function degreesToCompass(degrees) {
  if (!Number.isFinite(degrees)) return null;
  const normalized = ((degrees % 360) + 360) % 360;
  return COMPASS_POINTS[Math.round(normalized / 22.5) % 16];
}

export function compassToDegrees(label) {
  if (typeof label !== 'string') return null;
  const key = label.trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(COMPASS_DEGREES, key) ? COMPASS_DEGREES[key] : null;
}

function angularDiff(a, b) {
  const diff = Math.abs((((a - b) % 360) + 360) % 360);
  return diff > 180 ? 360 - diff : diff;
}

function parseUtcStamp(parts) {
  const [yy, mm, dd, hh, mn] = parts.map(Number);
  if (![yy, mm, dd, hh, mn].every(Number.isInteger)) return null;
  const ms = Date.UTC(yy, mm - 1, dd, hh, mn);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function parseNoaaGmtTime(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) return null;
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]), Number(match[6] || 0));
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export function parseNdbcSpec(text) {
  if (typeof text !== 'string') return null;
  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const cols = line.split(/\s+/);
    if (cols.length < 15) continue;
    const observedAt = parseUtcStamp(cols.slice(0, 5));
    const waveHeightM = num(cols[5]);
    const swellHeightM = num(cols[6]);
    const swellPeriodS = num(cols[7]);
    const windWaveHeightM = num(cols[8]);
    const windWavePeriodS = num(cols[9]);
    const swellDirText = compassToDegrees(cols[10]) !== null ? cols[10].toUpperCase() : null;
    const windWaveDirText = compassToDegrees(cols[11]) !== null ? cols[11].toUpperCase() : null;
    const steepness = cols[12] && cols[12] !== 'MM' ? cols[12] : null;
    const avgPeriodS = num(cols[13]);
    const meanWaveDirDeg = num(cols[14]);
    if (!observedAt || (swellHeightM === null && waveHeightM === null)) continue;
    const swellDirCenter = compassToDegrees(swellDirText);
    // Short-period wind chop can pull MWD far away from the true groundswell.
    // Prefer MWD when it agrees with SwD, otherwise anchor on SwD.
    let swellDirDeg = meanWaveDirDeg;
    if (swellDirCenter !== null) {
      swellDirDeg = meanWaveDirDeg !== null && angularDiff(meanWaveDirDeg, swellDirCenter) <= 35
        ? meanWaveDirDeg
        : swellDirCenter;
    }
    return {
      observedAt,
      waveHeightM,
      swellHeightM,
      swellPeriodS,
      swellDirText: swellDirText || degreesToCompass(swellDirDeg),
      swellDirDeg,
      windWaveHeightM,
      windWavePeriodS,
      windWaveDirText,
      steepness,
      avgPeriodS,
      meanWaveDirDeg
    };
  }
  return null;
}

export function parseNdbcTxt(text) {
  if (typeof text !== 'string') return null;
  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const cols = line.split(/\s+/);
    if (cols.length < 15) continue;
    const observedAt = parseUtcStamp(cols.slice(0, 5));
    const waveHeightM = num(cols[8]);
    const dominantPeriodS = num(cols[9]);
    const meanWaveDirDeg = num(cols[11]);
    const waterTempC = num(cols[14]);
    if (!observedAt) continue;
    if (waterTempC === null && waveHeightM === null) continue;
    return {
      observedAt,
      waveHeightM,
      dominantPeriodS,
      meanWaveDirDeg,
      waterTempF: waterTempC !== null ? round1(waterTempC * 9 / 5 + 32) : null
    };
  }
  return null;
}

export function parseNoaaTides(json) {
  if (!json || !Array.isArray(json.predictions)) return null;
  const extremes = [];
  for (const row of json.predictions) {
    const time = parseNoaaGmtTime(row?.t);
    const heightFt = num(row?.v);
    const type = row?.type === 'H' || row?.type === 'L' ? row.type : null;
    if (!time || heightFt === null || !type) continue;
    extremes.push({ time, heightFt: round1(heightFt), type });
  }
  if (extremes.length < 2) return null;
  extremes.sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  return extremes;
}

export function computeTideState(extremes, nowMs) {
  if (!Array.isArray(extremes) || extremes.length < 2 || !Number.isFinite(nowMs)) return null;
  let prev = null;
  let next = null;
  let nextHigh = null;
  let nextLow = null;
  for (const point of extremes) {
    const ms = Date.parse(point.time);
    if (!Number.isFinite(ms)) continue;
    if (ms <= nowMs) {
      prev = { ...point, ms };
    } else {
      if (!next) next = { ...point, ms };
      if (point.type === 'H' && !nextHigh) nextHigh = { type: 'H', heightFt: round1(point.heightFt), time: point.time };
      if (point.type === 'L' && !nextLow) nextLow = { type: 'L', heightFt: round1(point.heightFt), time: point.time };
      if (next && nextHigh && nextLow) break;
    }
  }
  if (!prev || !next || next.ms <= prev.ms) return null;
  const fraction = (nowMs - prev.ms) / (next.ms - prev.ms);
  const heightFt = prev.heightFt + (next.heightFt - prev.heightFt) * (1 - Math.cos(Math.PI * fraction)) / 2;
  const trend = next.heightFt >= prev.heightFt ? 'rising' : 'falling';
  return {
    heightFt: round1(heightFt),
    trend,
    next: { type: next.type, heightFt: round1(next.heightFt), time: next.time },
    nextHigh,
    nextLow,
    previous: { type: prev.type, heightFt: round1(prev.heightFt), time: prev.time }
  };
}

export function parseNoaaWind(json) {
  const row = Array.isArray(json?.data) ? json.data[0] : null;
  if (!row) return null;
  const observedAt = parseNoaaGmtTime(row.t);
  const speedKt = num(row.s);
  const gustKt = num(row.g);
  const directionDeg = num(row.d);
  const directionText = typeof row.dr === 'string' && compassToDegrees(row.dr) !== null
    ? row.dr.toUpperCase()
    : degreesToCompass(directionDeg);
  if (!observedAt || speedKt === null) return null;
  return {
    observedAt,
    speedKt: round1(speedKt),
    gustKt: gustKt !== null ? round1(gustKt) : null,
    directionDeg: directionDeg !== null ? Math.round(directionDeg) : compassToDegrees(directionText),
    directionText
  };
}

export function parseNoaaWaterTemp(json) {
  const row = Array.isArray(json?.data) ? json.data[0] : null;
  if (!row) return null;
  const observedAt = parseNoaaGmtTime(row.t);
  const tempF = num(row.v);
  if (!observedAt || tempF === null || tempF < 35 || tempF > 95) return null;
  return { observedAt, tempF: round1(tempF) };
}

function extractSurfRange(rawText) {
  if (typeof rawText !== 'string') return null;
  const cleaned = rawText.replace(/\s+/g, ' ').trim();
  const parseSegment = text => {
    const setsMatch = /(?:local\s+)?sets\s+(?:to|up to)\s+(\d+(?:\.\d+)?)\s*(?:feet|ft)/i.exec(text);
    const localSetsFt = setsMatch ? Number(setsMatch[1]) : null;
    const rangeMatch = /(\d+(?:\.\d+)?)\s*(?:to|-|–)\s*(\d+(?:\.\d+)?)\s*(?:feet|ft)/i.exec(text);
    if (rangeMatch) {
      const a = Number(rangeMatch[1]), b = Number(rangeMatch[2]);
      return { minFt: Math.min(a, b), maxFt: Math.max(a, b), localSetsFt };
    }
    const lessMatch = /(?:less than|under|up to)\s+(\d+(?:\.\d+)?)\s*(?:feet|ft)/i.exec(text);
    if (lessMatch) {
      const maxFt = Number(lessMatch[1]);
      return { minFt: Math.max(0, maxFt - 1), maxFt, localSetsFt };
    }
    const aroundMatch = /(?:around|near|about)?\s*(\d+(?:\.\d+)?)\s*(?:feet|ft)/i.exec(text);
    if (aroundMatch) {
      const val = Number(aroundMatch[1]);
      return { minFt: val, maxFt: val, localSetsFt };
    }
    return null;
  };
  // If NWS splits by beach orientation, El Porto / Manhattan Beach face W to
  // WSW (~255°–270°) and pick up West/Northwest energy via the offshore canyon.
  const preferred = /\b(?:west(?:\s+and\s+northwest|\s+and\s+southwest)?|southwest)\s+facing\s+beaches[^.\n]*/i.exec(cleaned);
  if (preferred) {
    const parsed = parseSegment(preferred[0]);
    if (parsed) return parsed;
  }
  return parseSegment(cleaned);
}

export function parseNwsSurf(productText, { nowMs = Date.now(), timeZone = 'America/Los_Angeles' } = {}) {
  if (typeof productText !== 'string' || !productText.trim()) return null;
  const blocks = productText.split(/\$\$/);
  const laBlock = blocks.find(block => /CAZ364|Los Angeles County Beaches/i.test(block));
  if (!laBlock) return null;

  const sections = [];
  const headingRegex = /^\.([A-Z][A-Z0-9 /-]*)\.\.\.\s*$/gm;
  const matches = [...laBlock.matchAll(headingRegex)];
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].index + matches[i][0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : laBlock.length;
    const rawBody = laBlock.slice(start, end).split(/\r?\n&&/)[0];
    sections.push({ heading: matches[i][1].trim().toUpperCase(), body: rawBody });
  }
  if (!sections.length) return null;

  let todayWeekday = '';
  try {
    todayWeekday = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long' }).format(new Date(nowMs)).toUpperCase();
  } catch { todayWeekday = ''; }

  const chosen =
    sections.find(s => s.heading === 'TODAY') ||
    sections.find(s => todayWeekday && s.heading === todayWeekday) ||
    sections.find(s => s.heading === 'REST OF TODAY') ||
    sections.find(s => !s.heading.includes('TONIGHT') && !s.heading.includes('NIGHT')) ||
    sections[0];

  const extractField = (body, fieldName) => {
    const re = new RegExp(`^${fieldName}\\*?\\.{3,}\\s*([\\s\\S]*?)(?=\\r?\\n[A-Z][A-Za-z ]*\\*?\\.{3,}|\\r?\\n\\s*\\r?\\n|$(?![\\s\\S]))`, 'm');
    const found = re.exec(body);
    return found ? found[1].replace(/\s+/g, ' ').trim() : null;
  };

  const surfText = extractField(chosen.body, 'Surf Height');
  const range = extractSurfRange(surfText);
  if (!range) return null;
  const ripRiskRaw = extractField(chosen.body, 'Rip Current Risk');
  const remarksRaw = extractField(chosen.body, 'Remarks');
  return {
    minFt: range.minFt,
    maxFt: range.maxFt,
    localSetsFt: range.localSetsFt,
    ripRisk: ripRiskRaw ? ripRiskRaw.replace(/\.$/, '') : null,
    remarks: remarksRaw ? remarksRaw.replace(/\.$/, '') : null,
    section: chosen.heading,
    source: 'nws-lox'
  };
}

export function estimateSurfFromBuoy(spec) {
  if (!spec) return null;
  const heightM = spec.swellHeightM ?? spec.waveHeightM;
  if (!Number.isFinite(heightM) || heightM < 0) return null;
  const heightFt = heightM * METERS_TO_FEET;
  const period = spec.swellPeriodS ?? spec.avgPeriodS ?? 10;
  const deg = spec.swellDirDeg;

  // El Porto / Manhattan Beach canyon focuses W-WNW-NW (265°–305°) swells;
  // pure SW swells are more shadowed by the Palos Verdes Peninsula.
  let exposure = 0.85;
  if (Number.isFinite(deg)) {
    if (deg >= 265 && deg <= 305) exposure = 1.1;
    else if (deg >= 245 && deg < 265) exposure = 0.95;
    else if (deg > 305 && deg <= 320) exposure = 0.72;
    else if (deg >= 200 && deg < 245) exposure = 0.65;
    else exposure = 0.45;
  }
  const periodFactor = period >= 15 ? 1.25 : period >= 12 ? 1.1 : period >= 9 ? 0.95 : 0.75;
  const mid = heightFt * exposure * periodFactor;
  const minFt = Math.max(0, Math.floor(mid * 0.8));
  const maxFt = Math.max(minFt + (mid >= 1 ? 1 : 0), Math.ceil(mid * 1.15));
  return { minFt, maxFt, localSetsFt: null, source: 'buoy-estimate' };
}

export function detectComboSwell({ spec, nws }) {
  if (nws?.remarks && /\b(mixed|combo)\b/i.test(nws.remarks)) return true;
  if (nws?.remarks && /\bwest\b/i.test(nws.remarks) && /\bsouth\b/i.test(nws.remarks)) return true;
  if (!spec?.swellDirText || !spec?.windWaveDirText) return false;
  if (!Number.isFinite(spec.windWaveHeightM) || spec.windWaveHeightM < 0.4) return false;
  if (!Number.isFinite(spec.windWavePeriodS) || spec.windWavePeriodS < 9) return false;
  const primaryDeg = compassToDegrees(spec.swellDirText);
  const secondaryDeg = compassToDegrees(spec.windWaveDirText);
  if (primaryDeg === null || secondaryDeg === null) return false;
  const primaryWestNorth = primaryDeg >= 260 && primaryDeg <= 315;
  const primarySouth = primaryDeg >= 180 && primaryDeg <= 245;
  const secondaryWestNorth = secondaryDeg >= 260 && secondaryDeg <= 315;
  const secondarySouth = secondaryDeg >= 180 && secondaryDeg <= 245;
  return (primaryWestNorth && secondarySouth) || (primarySouth && secondaryWestNorth);
}

export function evaluateSurfConditions({ surf, spec, wind, tide, nws }) {
  const combo = detectComboSwell({ spec, nws });
  if (!surf || !Number.isFinite(surf.minFt) || !Number.isFinite(surf.maxFt)) {
    return { level: 'unknown', grade: 'unknown', label: '—', accent: false, combo, reasons: [] };
  }

  const reasons = [];
  if (surf.maxFt < SURF_SPOT.minSweetFt) {
    return { level: 'flat', grade: 'red', label: 'Flat', accent: false, combo, reasons: ['Under 2 ft'] };
  }
  if (surf.minFt > SURF_SPOT.maxSweetFt || surf.maxFt >= SURF_SPOT.maxSweetFt + 1.5) {
    return { level: 'heavy', grade: 'red', label: 'Heavy', accent: false, combo, reasons: ['Above 7 ft range'] };
  }

  const deg = spec?.swellDirDeg ?? compassToDegrees(spec?.swellDirText);
  const period = spec?.swellPeriodS ?? spec?.avgPeriodS ?? null;
  // El Porto / Manhattan Beach: prime W-WNW-NW canyon window (260°–305°) or
  // WNW+SW combo swell; pure SW is more PV-shadowed.
  const perfectDirection = combo || (Number.isFinite(deg) && deg >= 260 && deg <= 305);
  const inSweetWindow = combo || (Number.isFinite(deg) && deg >= 250 && deg <= 310);
  const inUsableWindow = inSweetWindow || (Number.isFinite(deg) && deg >= 210 && deg <= 320);
  const groundswell = Number.isFinite(period) && period >= 12;
  const solidPeriod = Number.isFinite(period) && period >= 10;
  const shortChop = Number.isFinite(period) && period < 9;
  const perfectSize = surf.minFt >= 4 && surf.maxFt <= 6;

  if (combo) reasons.push('Combo swell');
  else if (inSweetWindow) reasons.push('Prime W-NW canyon window');
  if (groundswell) reasons.push(`${Math.round(period)}s groundswell`);

  let windQuality = 'unknown';
  const deadGlassy = Boolean(wind && Number.isFinite(wind.speedKt) && wind.speedKt <= 2);
  if (wind && Number.isFinite(wind.speedKt)) {
    const wDeg = wind.directionDeg;
    // South Bay offshore winds range from NE through E to SE (20°–145°).
    const isOffshoreDir = Number.isFinite(wDeg) && wDeg >= 20 && wDeg <= 145;
    const isOnshoreDir = Number.isFinite(wDeg) && wDeg >= 185 && wDeg <= 345;
    if (deadGlassy) { windQuality = 'glassy'; reasons.push('Glassy (0-2 kt)'); }
    else if (wind.speedKt <= 6) { windQuality = 'calm'; reasons.push('Light/calm wind'); }
    else if (isOffshoreDir && wind.speedKt <= 16) { windQuality = 'offshore'; reasons.push('Offshore wind'); }
    else if (wind.speedKt <= 10) { windQuality = 'light'; reasons.push('Light wind'); }
    else if (isOnshoreDir && wind.speedKt >= 14) { windQuality = 'blown'; reasons.push('Onshore chop'); }
    else { windQuality = 'moderate'; }
  }

  let tideQuality = 'unknown';
  if (tide && Number.isFinite(tide.heightFt)) {
    if (tide.heightFt >= 0.8 && tide.heightFt <= 4.2) {
      tideQuality = tide.trend === 'rising' ? 'prime' : 'good';
      if (tideQuality === 'prime') reasons.push('Mid incoming tide');
    } else if (tide.heightFt > 4.8 || tide.heightFt < 0.0) {
      tideQuality = 'poor';
    } else {
      tideQuality = 'ok';
    }
  }

  // Red: blown out or short-period wind chop
  if (windQuality === 'blown' || (shortChop && windQuality !== 'offshore' && windQuality !== 'glassy' && windQuality !== 'calm')) {
    return { level: 'choppy', grade: 'red', label: 'Choppy', accent: false, combo, reasons };
  }

  const tideGood = tideQuality === 'prime' || tideQuality === 'good' || tideQuality === 'ok' || tideQuality === 'unknown';
  const windClean = windQuality === 'glassy' || windQuality === 'calm' || windQuality === 'offshore';
  const windGood = windClean || windQuality === 'light' || windQuality === 'unknown';

  // Blue (Excellent): rare firing conditions — 4–6 ft, 0–2 kt glassy wind,
  // clean El Porto / South Bay swell direction (WSW–WNW / combo) & groundswell.
  if (perfectSize && deadGlassy && perfectDirection && groundswell && tideQuality !== 'poor') {
    return { level: 'excellent', grade: 'blue', label: 'Excellent', accent: true, combo, reasons };
  }

  // Green (Good): 2–7 ft in the South Bay window with good period and light/offshore wind.
  if (inSweetWindow && solidPeriod && windGood && (tideGood || groundswell)) {
    return { level: 'good', grade: 'green', label: 'Good', accent: true, combo, reasons };
  }
  if (inUsableWindow && groundswell && windClean && tideGood) {
    return { level: 'good', grade: 'green', label: 'Good', accent: true, combo, reasons };
  }

  // Yellow (Fair / ok / average): surfable 2–7 ft with moderate wind, off-angle, or marginal tide.
  return { level: 'fair', grade: 'yellow', label: 'Fair', accent: false, combo, reasons };
}

export function parseShorelifeMB(json) {
  if (!Array.isArray(json)) return null;
  const target = new Set(SURF_SPOT.mbWaterStations);
  const matched = [];
  for (const row of json) {
    if (!row || !target.has(row.id)) continue;
    const fc = row.forecast || {};
    const riskRaw = typeof fc.risk_band === 'string' ? fc.risk_band.trim() : null;
    const riskBand = ['Low', 'Moderate', 'High'].includes(riskRaw) ? riskRaw : null;
    matched.push({
      id: row.id,
      code: typeof row.station_code === 'string' ? row.station_code : null,
      station: typeof row.station_name === 'string' ? row.station_name : 'Manhattan Beach',
      riskBand,
      advisoryActive: Boolean(fc.official_advisory_active || row.parent_has_active_advisory),
      lastSampleAt: typeof row.latest_official_sample_at === 'string' ? row.latest_official_sample_at : null,
      drivers: Array.isArray(fc.top_drivers) ? fc.top_drivers.filter(d => typeof d === 'string').slice(0, 3) : []
    });
  }
  return matched.length ? matched : null;
}

export function parseRain72h(json, nowMs = Date.now()) {
  const times = json?.hourly?.time;
  const precip = json?.hourly?.precipitation;
  if (!Array.isArray(times) || !Array.isArray(precip) || !times.length || times.length !== precip.length || !Number.isFinite(nowMs)) {
    return null;
  }
  const cutoff = nowMs - HOURS_72_MS;
  let totalMm = 0;
  let counted = 0;
  let lastRainMs = null;
  for (let i = 0; i < times.length; i++) {
    const rawTime = times[i];
    if (typeof rawTime !== 'string') continue;
    const ms = Date.parse(/Z|[+-]\d{2}:?\d{2}$/.test(rawTime) ? rawTime : rawTime + 'Z');
    const mm = num(precip[i]);
    if (!Number.isFinite(ms) || mm === null || mm < 0) continue;
    if (ms > cutoff && ms <= nowMs) {
      totalMm += mm;
      counted++;
      if (mm >= 0.25 && (lastRainMs === null || ms > lastRainMs)) lastRainMs = ms;
    }
  }
  if (!counted) return null;
  return {
    totalIn: round2(totalMm / MM_PER_INCH),
    lastRainAt: lastRainMs !== null ? new Date(lastRainMs).toISOString() : null
  };
}

export function evaluateWaterQuality({ stations, rain }) {
  const list = Array.isArray(stations) ? stations : [];
  const advisoryStations = list.filter(s => s.advisoryActive);
  const highStations = list.filter(s => s.riskBand === 'High');
  const moderateStations = list.filter(s => s.riskBand === 'Moderate');
  const rain72hIn = Number.isFinite(rain?.totalIn) ? rain.totalIn : null;

  const advisoryActive = advisoryStations.length > 0;
  const riskRank = { Low: 1, Moderate: 2, High: 3 };
  let worstRisk = null;
  for (const s of list) {
    if (s.riskBand && (!worstRisk || riskRank[s.riskBand] > riskRank[worstRisk])) worstRisk = s.riskBand;
  }

  const reasons = [];
  if (advisoryActive) {
    reasons.push(`Official health advisory (${advisoryStations.map(s => s.station).join(', ')})`);
  }
  if (highStations.length && !advisoryActive) {
    reasons.push(`High bacteria risk (${highStations.map(s => s.station).join(', ')})`);
  } else if (moderateStations.length && !advisoryActive) {
    reasons.push(`Moderate bacteria risk (${moderateStations.map(s => s.station).join(', ')})`);
  }
  if (rain72hIn !== null && rain72hIn >= 0.10) {
    reasons.push(`${rain72hIn.toFixed(2)} in rain in past 72h (runoff advisory)`);
  }

  let status = 'ok';
  if (advisoryActive || highStations.length > 0 || (rain72hIn !== null && rain72hIn >= 0.25)) {
    status = 'warning';
  } else if (moderateStations.length > 0 || (rain72hIn !== null && rain72hIn >= 0.10)) {
    status = 'caution';
  }

  return {
    spot: SURF_SPOT.swimSpot,
    status,
    advisoryActive,
    riskBand: worstRisk,
    rain72hIn,
    lastRainAt: rain?.lastRainAt || null,
    reasons
  };
}

export function parseAirQuality(json) {
  const cur = json?.current;
  if (!cur || typeof cur !== 'object') return null;
  const usAqi = num(cur.us_aqi);
  const pm25 = num(cur.pm2_5);
  if (usAqi === null || usAqi < 0 || usAqi > 500) return null;
  const rawTime = typeof cur.time === 'string' ? cur.time : null;
  const parsedMs = rawTime ? Date.parse(/Z|[+-]\d{2}:?\d{2}$/.test(rawTime) ? rawTime : rawTime + 'Z') : NaN;
  const observedAt = Number.isFinite(parsedMs) ? new Date(parsedMs).toISOString() : null;
  return {
    observedAt,
    usAqi: Math.round(usAqi),
    pm25: pm25 !== null && pm25 >= 0 ? round1(pm25) : null
  };
}

export function evaluateAirQuality(aq) {
  const usAqi = Number.isFinite(aq?.usAqi) ? aq.usAqi : null;
  const pm25 = Number.isFinite(aq?.pm25) ? aq.pm25 : null;
  if (usAqi === null) {
    return { status: 'ok', usAqi: null, pm25, label: null, reason: null };
  }
  if (usAqi >= 151) {
    return {
      status: 'warning',
      usAqi,
      pm25,
      label: usAqi >= 201 ? 'Very Unhealthy' : 'Unhealthy',
      reason: `US AQI ${usAqi} (${usAqi >= 201 ? 'Very Unhealthy' : 'Unhealthy'})`
    };
  }
  if (usAqi >= 101) {
    return {
      status: 'caution',
      usAqi,
      pm25,
      label: 'Sensitive Groups',
      reason: `US AQI ${usAqi} (Unhealthy for sensitive groups)`
    };
  }
  return {
    status: 'ok',
    usAqi,
    pm25,
    label: usAqi <= 50 ? 'Good' : 'Moderate',
    reason: null
  };
}

function utcDateCompact(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}

async function fetchBoundedText(fetchImpl, url, headers = {}, maxBytes = MAX_BODY_BYTES, timeoutMs = FETCH_TIMEOUT_MS) {
  const response = await fetchImpl(url, {
    headers: { 'User-Agent': USER_AGENT, ...headers },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response?.ok) throw new Error(`HTTP ${response?.status || 'error'}`);
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const buf = Buffer.from(value);
        total += buf.length;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error('Upstream response exceeded size limit.');
        }
        chunks.push(buf);
      }
    } finally {
      reader.releaseLock();
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  const text = await response.text();
  if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new Error('Upstream response exceeded size limit.');
  }
  return text;
}

async function fetchBoundedJson(fetchImpl, url, headers = {}, maxBytes = MAX_BODY_BYTES, timeoutMs = FETCH_TIMEOUT_MS) {
  const text = await fetchBoundedText(fetchImpl, url, headers, maxBytes, timeoutMs);
  return JSON.parse(text);
}

export function createSurf({ store, fetchImpl = fetch, clock = Date.now, getTimezone = () => 'America/Los_Angeles', getUnits = () => 'fahrenheit', getLocation = () => ({ latitude: SURF_SPOT.mbLatitude, longitude: SURF_SPOT.mbLongitude }), onChange } = {}) {
  let record;
  try { record = store.read('surf.json', null); } catch { record = null; }
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    record = { cache: null, lastAttempt: null, tides: null, lastTideAttempt: null, waterQuality: null, lastWaterQualityAttempt: null, airQuality: null, lastAirQualityAttempt: null };
  }
  let inFlight = null;

  const persist = () => {
    try { store.write('surf.json', record); } catch { /* Best-effort cache write. */ }
  };

  function needsTides(now) {
    const extremes = record.tides?.extremes;
    const fetchedAt = Date.parse(record.tides?.fetchedAt);
    const tideAttemptAt = Date.parse(record.lastTideAttempt);
    const hasBracket = Boolean(computeTideState(extremes, now));
    const hasTomorrowBracket = Boolean(computeTideState(extremes, now + 12 * 60 * 60 * 1000));
    const fresh = hasBracket && hasTomorrowBracket && Number.isFinite(fetchedAt) && now >= fetchedAt && now - fetchedAt < TIDE_INTERVAL_MS;
    if (fresh) return false;
    if (Number.isFinite(tideAttemptAt) && now >= tideAttemptAt && now - tideAttemptAt < SURF_INTERVAL_MS) return false;
    return true;
  }

  function needsWaterQuality(now) {
    const fetchedAt = Date.parse(record.waterQuality?.fetchedAt);
    const attemptAt = Date.parse(record.lastWaterQualityAttempt);
    const complete = Boolean(record.waterQuality?.stations?.length && record.waterQuality?.rain);
    const fresh = complete && Number.isFinite(fetchedAt) && now >= fetchedAt && now - fetchedAt < WATER_QUALITY_INTERVAL_MS;
    if (fresh) return false;
    if (Number.isFinite(attemptAt) && now >= attemptAt && now - attemptAt < SURF_INTERVAL_MS) return false;
    return true;
  }

  function needsAirQuality(now) {
    const fetchedAt = Date.parse(record.airQuality?.fetchedAt);
    const attemptAt = Date.parse(record.lastAirQualityAttempt);
    const fresh = Number.isFinite(record.airQuality?.data?.usAqi) && Number.isFinite(fetchedAt) && now >= fetchedAt && now - fetchedAt < AIR_QUALITY_INTERVAL_MS;
    if (fresh) return false;
    if (Number.isFinite(attemptAt) && now >= attemptAt && now - attemptAt < SURF_INTERVAL_MS) return false;
    return true;
  }

  function buildPayload(now, { stale = false, error = null, nextRefreshAt } = {}) {
    const cache = record.cache;
    const units = getUnits() === 'celsius' ? 'celsius' : 'fahrenheit';
    const tide = computeTideState(record.tides?.extremes, now);
    const spec = cache?.spec || null;
    const nws = cache?.nws || null;
    const wind = cache?.wind || null;
    const surf = nws
      ? { minFt: nws.minFt, maxFt: nws.maxFt, localSetsFt: nws.localSetsFt, source: nws.source }
      : estimateSurfFromBuoy(spec);
    const tempF = cache?.waterTempF ?? null;
    const waterTemp = tempF !== null
      ? { value: units === 'celsius' ? round1((tempF - 32) * 5 / 9) : round1(tempF), unit: units === 'celsius' ? 'C' : 'F', source: cache?.waterTempSource || null }
      : null;
    const swell = spec ? {
      heightFt: spec.swellHeightM !== null ? round1(spec.swellHeightM * METERS_TO_FEET) : (spec.waveHeightM !== null ? round1(spec.waveHeightM * METERS_TO_FEET) : null),
      periodS: spec.swellPeriodS !== null ? Math.round(spec.swellPeriodS) : (spec.avgPeriodS !== null ? Math.round(spec.avgPeriodS) : null),
      direction: spec.swellDirText,
      degrees: spec.swellDirDeg !== null ? Math.round(spec.swellDirDeg) : null,
      windWaveHeightFt: spec.windWaveHeightM !== null ? round1(spec.windWaveHeightM * METERS_TO_FEET) : null,
      windWavePeriodS: spec.windWavePeriodS !== null ? Math.round(spec.windWavePeriodS) : null,
      windWaveDirection: spec.windWaveDirText
    } : null;

    const rating = evaluateSurfConditions({ surf, spec, wind, tide, nws });
    const waterQuality = evaluateWaterQuality({
      stations: record.waterQuality?.stations,
      rain: record.waterQuality?.rain
    });
    const airQuality = evaluateAirQuality(record.airQuality?.data);
    const nextMs = Number.isFinite(nextRefreshAt) ? nextRefreshAt : now + SURF_INTERVAL_MS;
    return {
      spot: SURF_SPOT.name,
      surf,
      swell,
      wind: wind ? { speedKt: wind.speedKt, gustKt: wind.gustKt, direction: wind.directionText, degrees: wind.directionDeg } : null,
      waterTemp,
      waterQuality,
      airQuality,
      tide,
      tides: Array.isArray(record.tides?.extremes) ? record.tides.extremes : [],
      rating,
      ripRisk: nws?.ripRisk || null,
      remarks: nws?.remarks || null,
      updatedAt: cache?.fetchedAt || null,
      stale: Boolean(stale),
      error: error || null,
      nextRefreshAt: new Date(nextMs).toISOString()
    };
  }

  async function fetchNws(now) {
    const listUrl = `https://api.weather.gov/products/types/SRF/locations/${SURF_SPOT.nwsOffice}`;
    const list = await fetchBoundedJson(fetchImpl, listUrl, { Accept: 'application/ld+json' });
    const latestId = list?.['@graph']?.[0]?.['@id'];
    if (typeof latestId !== 'string') throw new Error('Missing NWS SRF list');
    const parsed = new URL(latestId);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'api.weather.gov' || !parsed.pathname.startsWith('/products/')) {
      throw new Error('Unexpected NWS product URL');
    }
    const product = await fetchBoundedJson(fetchImpl, parsed.href, { Accept: 'application/ld+json' });
    return parseNwsSurf(product?.productText, { nowMs: now, timeZone: getTimezone() });
  }

  async function fetchTides(now) {
    const begin = utcDateCompact(now - 24 * 60 * 60 * 1000);
    const end = utcDateCompact(now + 2 * 24 * 60 * 60 * 1000);
    const url = `https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?begin_date=${begin}&end_date=${end}&station=${SURF_SPOT.tideStation}&product=predictions&datum=MLLW&time_zone=gmt&interval=hilo&units=english&format=json`;
    const json = await fetchBoundedJson(fetchImpl, url);
    return parseNoaaTides(json);
  }

  async function fetchWaterQuality(now) {
    const rainUrl = `https://api.open-meteo.com/v1/forecast?latitude=${SURF_SPOT.mbLatitude}&longitude=${SURF_SPOT.mbLongitude}&hourly=precipitation&past_days=3&forecast_days=1&timezone=GMT`;
    const [shorelifeRes, rainRes] = await Promise.allSettled([
      fetchBoundedJson(fetchImpl, 'https://shorelifeca.org/data/api/beaches.json', {}, MAX_WATER_QUALITY_BYTES, 20000).then(parseShorelifeMB),
      fetchBoundedJson(fetchImpl, rainUrl).then(json => parseRain72h(json, now))
    ]);
    const stations = shorelifeRes.status === 'fulfilled' ? shorelifeRes.value : null;
    const rain = rainRes.status === 'fulfilled' ? rainRes.value : null;
    return (stations || rain) ? { stations, rain } : null;
  }

  async function fetchAirQuality() {
    const loc = getLocation() || {};
    const lat = Number.isFinite(loc.latitude) ? loc.latitude : SURF_SPOT.mbLatitude;
    const lon = Number.isFinite(loc.longitude) ? loc.longitude : SURF_SPOT.mbLongitude;
    const url = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=us_aqi,pm2_5&timezone=GMT`;
    const json = await fetchBoundedJson(fetchImpl, url);
    return parseAirQuality(json);
  }

  async function get(force = false) {
    const now = clock();
    const fetchedAt = Date.parse(record.cache?.fetchedAt);
    const attemptedAt = Date.parse(record.lastAttempt);
    const fresh = !force && Number.isFinite(fetchedAt) && now >= fetchedAt && now - fetchedAt < SURF_INTERVAL_MS && !needsTides(now) && !needsWaterQuality(now) && !needsAirQuality(now);
    if (fresh) {
      return buildPayload(now, { stale: false, error: null, nextRefreshAt: fetchedAt + SURF_INTERVAL_MS });
    }
    if (inFlight) return inFlight;
    if (!force && Number.isFinite(attemptedAt) && now >= attemptedAt && now - attemptedAt < SURF_INTERVAL_MS && !needsTides(now) && !needsWaterQuality(now) && !needsAirQuality(now)) {
      return buildPayload(now, {
        stale: true,
        error: 'Surf data could not refresh. Showing last available reading.',
        nextRefreshAt: attemptedAt + SURF_INTERVAL_MS
      });
    }
    if (force && Number.isFinite(attemptedAt) && now >= attemptedAt && now - attemptedAt < 60000) {
      return buildPayload(now, { stale: !fresh, error: null, nextRefreshAt: Math.max(now + 60000, (Number.isFinite(fetchedAt) ? fetchedAt : now) + SURF_INTERVAL_MS) });
    }

    const fetchTidesNow = needsTides(now);
    const fetchWaterQualityNow = needsWaterQuality(now);
    const fetchAirQualityNow = needsAirQuality(now);
    record.lastAttempt = new Date(now).toISOString();
    if (fetchTidesNow) record.lastTideAttempt = record.lastAttempt;
    if (fetchWaterQualityNow) record.lastWaterQualityAttempt = record.lastAttempt;
    if (fetchAirQualityNow) record.lastAirQualityAttempt = record.lastAttempt;
    persist();

    const pending = (async () => {
      const [specRes, txtRes, windRes, pierTempRes, nwsRes, tideRes, wqRes, aqRes] = await Promise.allSettled([
        fetchBoundedText(fetchImpl, `https://www.ndbc.noaa.gov/data/realtime2/${SURF_SPOT.buoyStation}.spec`).then(parseNdbcSpec),
        fetchBoundedText(fetchImpl, `https://www.ndbc.noaa.gov/data/realtime2/${SURF_SPOT.buoyStation}.txt`).then(parseNdbcTxt),
        fetchBoundedJson(fetchImpl, `https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?date=latest&station=${SURF_SPOT.pierStation}&product=wind&time_zone=gmt&units=english&format=json`).then(parseNoaaWind),
        fetchBoundedJson(fetchImpl, `https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?date=latest&station=${SURF_SPOT.pierStation}&product=water_temperature&time_zone=gmt&units=english&format=json`).then(parseNoaaWaterTemp),
        fetchNws(now),
        fetchTidesNow ? fetchTides(now) : Promise.resolve(null),
        fetchWaterQualityNow ? fetchWaterQuality(now) : Promise.resolve(null),
        fetchAirQualityNow ? fetchAirQuality() : Promise.resolve(null)
      ]);

      const spec = specRes.status === 'fulfilled' ? specRes.value : null;
      const txt = txtRes.status === 'fulfilled' ? txtRes.value : null;
      const wind = windRes.status === 'fulfilled' ? windRes.value : null;
      const pierTemp = pierTempRes.status === 'fulfilled' ? pierTempRes.value : null;
      const nws = nwsRes.status === 'fulfilled' ? nwsRes.value : null;
      const extremes = tideRes.status === 'fulfilled' ? tideRes.value : null;
      const wq = wqRes.status === 'fulfilled' ? wqRes.value : null;
      const aq = aqRes.status === 'fulfilled' ? aqRes.value : null;

      const updatedAt = new Date(clock()).toISOString();
      let updatedAux = false;
      if (extremes) {
        record.tides = { fetchedAt: updatedAt, extremes };
        updatedAux = true;
      }
      if (wq) {
        const prevWq = record.waterQuality || {};
        record.waterQuality = {
          fetchedAt: updatedAt,
          stations: wq.stations || prevWq.stations || null,
          rain: wq.rain || prevWq.rain || null
        };
        updatedAux = true;
      }
      if (aq) {
        record.airQuality = { fetchedAt: updatedAt, data: aq };
        updatedAux = true;
      }

      const anyLive = Boolean(spec || txt || wind || pierTemp || nws);
      if (anyLive) {
        const prev = record.cache || {};
        const waterTempF = pierTemp?.tempF ?? txt?.waterTempF ?? prev.waterTempF ?? null;
        const waterTempSource = pierTemp?.tempF !== undefined && pierTemp?.tempF !== null
          ? 'noaa-9410840'
          : (txt?.waterTempF !== undefined && txt?.waterTempF !== null ? 'ndbc-46221' : (prev.waterTempSource || null));
        const nextSpec = spec || (txt && txt.waveHeightM !== null
          ? {
            observedAt: txt.observedAt,
            waveHeightM: txt.waveHeightM,
            swellHeightM: txt.waveHeightM,
            swellPeriodS: txt.dominantPeriodS,
            swellDirText: degreesToCompass(txt.meanWaveDirDeg),
            swellDirDeg: txt.meanWaveDirDeg,
            windWaveHeightM: null,
            windWavePeriodS: null,
            windWaveDirText: null,
            steepness: null,
            avgPeriodS: txt.dominantPeriodS,
            meanWaveDirDeg: txt.meanWaveDirDeg
          }
          : prev.spec || null);
        record.cache = {
          fetchedAt: updatedAt,
          spec: nextSpec,
          nws: nws || prev.nws || null,
          wind: wind || prev.wind || null,
          waterTempF,
          waterTempSource
        };
        persist();
        onChange?.();
        return buildPayload(clock(), { stale: false, error: null, nextRefreshAt: Date.parse(updatedAt) + SURF_INTERVAL_MS });
      }

      if (updatedAux) {
        persist();
        onChange?.();
      }
      return buildPayload(clock(), {
        stale: true,
        error: 'Surf data could not refresh. Check the internet connection.',
        nextRefreshAt: now + SURF_INTERVAL_MS
      });
    })().finally(() => {
      if (inFlight === pending) inFlight = null;
    });
    inFlight = pending;
    return pending;
  }

  return { get };
}
