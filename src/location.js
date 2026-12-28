// Location packs: everything about a real or made-up place lives in locations/<id>/location.json, never in the
// core. This file checks a pack (validateLocation) and turns it into the model the rest of the library uses
// (loadLocation). The field-by-field guide is docs/MAKE-YOUR-OWN-LOCATION.md.

import { distanceNm, bearingDeg, magneticToTrue, norm360 } from './geo.js';
import { nameId } from './speak.js';

export const LOCATION_SCHEMA = 'avioweave-radio-chatter-location';
export const LOCATION_VERSION = 1;
export const AIRSPACE_KINDS = ['restricted', 'prohibited', 'moa', 'warning', 'alert', 'class-b', 'class-c', 'class-d',
  'mode-c', 'sfra', 'tfr', 'park'];
export const EVENT_KINDS = ['target-drop'];
export const COCKPIT_PROFILES = ['basic', 'glass', 'advanced'];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
const isPos = (p) => p && isNum(p.lat) && isNum(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
const isFreq = (f) => isNum(f) && f >= 108 && f <= 137;
const isRunwayId = (s) => typeof s === 'string' && /^(0[1-9]|[12][0-9]|3[0-6])[LCR]?$/.test(s);
const isHHMM = (s) => typeof s === 'string' && /^([01][0-9]|2[0-3])[0-5][0-9]$/.test(s);

/** Returns a list of problems ("airport.elevationFt: must be a number"); empty means the pack is valid. */
export function validateLocation(loc) {
  const errs = [];
  const need = (ok, path, msg) => { if (!ok) errs.push(`${path}: ${msg}`); };
  if (!loc || typeof loc !== 'object') return ['location: must be an object'];
  need(loc.schema === LOCATION_SCHEMA, 'schema', `must be "${LOCATION_SCHEMA}"`);
  need(loc.version === LOCATION_VERSION, 'version', `must be ${LOCATION_VERSION}`);
  need(isStr(loc.id) && /^[a-z0-9-]+$/.test(loc.id), 'id', 'lowercase letters, digits and dashes');
  need(isStr(loc.title), 'title', 'required text');
  need(typeof loc.fictional === 'boolean', 'fictional', 'true or false');
  const a = loc.airport || {};
  need(loc.airport && typeof loc.airport === 'object', 'airport', 'required object');
  need(isStr(a.ident), 'airport.ident', 'required text');
  need(isStr(a.name), 'airport.name', 'required text');
  need(isStr(a.callName), 'airport.callName', 'required text (the name said on the radio)');
  need(isPos(a.position), 'airport.position', '{ "lat": number, "lon": number }');
  need(isNum(a.elevationFt), 'airport.elevationFt', 'must be a number');
  need(isNum(a.magVarWest) && Math.abs(a.magVarWest) <= 30, 'airport.magVarWest', 'degrees, west positive');
  need(a.towered === false, 'airport.towered', 'only non-towered fields are supported (false)');
  if (a.patternAltitudeFt !== undefined) need(isNum(a.patternAltitudeFt), 'airport.patternAltitudeFt', 'number (MSL)');
  if (a.attended !== undefined) {
    need(isHHMM(a.attended?.open) && isHHMM(a.attended?.close), 'airport.attended', '{ "open": "0800", "close": "1700" } local time');
  }
  if (a.fuel !== undefined) need(Array.isArray(a.fuel) && a.fuel.every(isStr), 'airport.fuel', 'list of fuel names');
  need(Array.isArray(a.runways) && a.runways.length > 0, 'airport.runways', 'at least one runway');
  (a.runways || []).forEach((r, i) => {
    const p = `airport.runways[${i}]`;
    need(Array.isArray(r.ends) && r.ends.length === 2, `${p}.ends`, 'two runway ends');
    (r.ends || []).forEach((e, j) => {
      need(isRunwayId(e.id), `${p}.ends[${j}].id`, 'runway number like "16" or "09L"');
      need(isNum(e.headingMag) && e.headingMag > 0 && e.headingMag <= 360, `${p}.ends[${j}].headingMag`, 'magnetic heading 1-360');
      need(e.pattern === 'left' || e.pattern === 'right', `${p}.ends[${j}].pattern`, '"left" or "right"');
      if (e.threshold !== undefined) need(isPos(e.threshold), `${p}.ends[${j}].threshold`, 'position');
    });
    need(isNum(r.lengthFt), `${p}.lengthFt`, 'number');
  });
  const f = loc.frequencies || {};
  need(loc.frequencies && typeof loc.frequencies === 'object', 'frequencies', 'required object');
  need(isFreq(f.ctaf), 'frequencies.ctaf', 'MHz between 108 and 137');
  if (f.unicom !== undefined) need(isFreq(f.unicom), 'frequencies.unicom', 'MHz');
  if (f.awos !== undefined) {
    need(isFreq(f.awos?.mhz), 'frequencies.awos.mhz', 'MHz');
    need(['AWOS-1', 'AWOS-2', 'AWOS-3', 'AWOS-3P', 'AWOS-3PT', 'ASOS'].includes(f.awos?.type), 'frequencies.awos.type', 'AWOS-1/2/3/3P/3PT or ASOS');
  }
  if (f.approach !== undefined) {
    need(isFreq(f.approach?.mhz), 'frequencies.approach.mhz', 'MHz');
    need(isStr(f.approach?.callName), 'frequencies.approach.callName', 'e.g. "Example Approach"');
  }
  (loc.nearbyFields || []).forEach((n, i) => {
    const p = `nearbyFields[${i}]`;
    need(isStr(n.ident) && isStr(n.callName) && isPos(n.position), p, 'ident, callName and position');
    if (n.awos !== undefined) need(isFreq(n.awos), `${p}.awos`, 'MHz');
  });
  (loc.airspace || []).forEach((s, i) => {
    const p = `airspace[${i}]`;
    need(isStr(s.id), `${p}.id`, 'required');
    need(isStr(s.callName), `${p}.callName`, 'required (said on the radio)');
    need(AIRSPACE_KINDS.includes(s.kind), `${p}.kind`, AIRSPACE_KINDS.join(', '));
    const sh = s.shape || {};
    if (sh.type === 'circle') {
      need(isPos(sh.center) && isNum(sh.radiusNm) && sh.radiusNm > 0, `${p}.shape`, 'circle needs center and radiusNm');
    } else if (sh.type === 'polygon') {
      need(Array.isArray(sh.points) && sh.points.length >= 3 && sh.points.every(isPos), `${p}.shape`, 'polygon needs 3+ positions');
    } else need(false, `${p}.shape.type`, '"circle" or "polygon"');
    need(isNum(s.floorFt) && isNum(s.ceilingFt) && s.ceilingFt > s.floorFt, `${p}.floorFt/ceilingFt`, 'numbers, ceiling above floor');
    need(s.altitudeRef === undefined || s.altitudeRef === 'MSL' || s.altitudeRef === 'AGL', `${p}.altitudeRef`, '"MSL" (default) or "AGL"');
  });
  (loc.landmarks || []).forEach((m, i) => need(isStr(m.callName) && isPos(m.position), `landmarks[${i}]`, 'callName and position'));
  (loc.events || []).forEach((e, i) => {
    const p = `events[${i}]`;
    need(EVENT_KINDS.includes(e.kind), `${p}.kind`, EVENT_KINDS.join(', '));
    need(isStr(e.id) && isStr(e.callName) && isStr(e.coordinatorCallName), p, 'id, callName and coordinatorCallName');
    need(isFreq(e.mhz), `${p}.mhz`, 'MHz');
    need(isPos(e.target), `${p}.target`, 'position');
    need(Array.isArray(e.rings) && e.rings.length > 0 && e.rings.every((r) => isStr(r.name) && isNum(r.radiusFt)), `${p}.rings`, 'list of { name, radiusFt }');
    need(e.fiction === true || e.fiction === false, `${p}.fiction`, 'true when the event details are made up');
  });
  const t = loc.traffic || {};
  need(loc.traffic && Array.isArray(t.mix) && t.mix.length > 0, 'traffic.mix', 'at least one aircraft kind');
  (t.mix || []).forEach((m, i) => {
    const p = `traffic.mix[${i}]`;
    need(isNum(m.weight) && m.weight > 0, `${p}.weight`, 'positive number');
    need(isStr(m.prefix), `${p}.prefix`, 'callsign prefix said on the radio, e.g. "November"');
    need(isStr(m.description), `${p}.description`, 'e.g. "high-wing"');
    need(COCKPIT_PROFILES.includes(m.cockpit || 'basic'), `${p}.cockpit`, COCKPIT_PROFILES.join(', '));
    need(isNum(m.patternKt), `${p}.patternKt`, 'pattern speed in knots');
  });
  if (t.density !== undefined) need(['quiet', 'normal', 'busy'].includes(t.density), 'traffic.density', 'quiet, normal or busy');
  return errs;
}

/**
 * Normalize a valid pack: runway ends get true headings and thresholds, the field gets a pattern altitude,
 * every name gets a clip id, nearby fields get distance and bearing from the airport.
 */
export function loadLocation(raw) {
  const errs = validateLocation(raw);
  if (errs.length) throw new Error(`location "${raw?.id ?? '?'}" is not valid:\n  ${errs.join('\n  ')}`);
  const loc = structuredClone(raw);
  const a = loc.airport;
  a.patternAltitudeFt ??= Math.round((a.elevationFt + 1000) / 100) * 100;
  a.fuel ??= [];
  loc.frequencies.unicom ??= null;
  loc.frequencies.guard = 121.5;
  loc.ends = [];
  for (const r of a.runways) {
    for (const e of r.ends) {
      e.headingTrue = magneticToTrue(e.headingMag, a.magVarWest);
      loc.ends.push({ ...e, runway: r });
    }
  }
  loc.nearbyFields = (loc.nearbyFields || []).map((n) => ({
    ...n,
    distanceNm: distanceNm(a.position, n.position),
    bearingTrue: bearingDeg(a.position, n.position),
  }));
  loc.airspace = (loc.airspace || []).map((s) => ({ altitudeRef: 'MSL', ...s }));
  loc.landmarks = loc.landmarks || [];
  loc.events = loc.events || [];
  loc.traffic.density ??= 'normal';
  loc.names = collectNames(loc);
  return loc;
}

/** Every place name a pack can put on the air, as { id, text } (the clip list for the pack's voices/). */
export function collectNames(loc) {
  const out = new Map();
  const add = (text) => { if (isStr(text)) out.set(nameId(text), text.trim()); };
  add(loc.airport.callName);
  add(loc.frequencies?.approach?.callName);
  for (const n of loc.nearbyFields || []) add(n.callName);
  for (const s of loc.airspace || []) add(s.callName);
  for (const m of loc.landmarks || []) add(m.callName);
  for (const e of loc.events || []) { add(e.callName); add(e.coordinatorCallName); }
  return [...out].map(([id, text]) => ({ id, text }));
}

/** Runway end best aligned with the wind (calm: the pack's calmRunway or the first end). */
export function favoredRunway(loc, wind = {}) {
  if (!wind.speed || wind.speed < 3) {
    return loc.ends.find((e) => e.id === loc.airport.calmRunway) || loc.ends[0];
  }
  let best = null, bestHead = -Infinity;
  for (const e of loc.ends) {
    const head = Math.cos(((norm360(wind.dir - e.headingMag)) * Math.PI) / 180);
    if (head > bestHead) { bestHead = head; best = e; }
  }
  return best;
}

/** Is the airport's front desk (UNICOM) staffed at this local hour/minute? */
export function isAttended(loc, localMinutes) {
  const at = loc.airport.attended;
  if (!at) return true;
  const m = (s) => +s.slice(0, 2) * 60 + +s.slice(2);
  return localMinutes >= m(at.open) && localMinutes < m(at.close);
}
