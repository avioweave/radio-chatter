// Airspace warnings: where the aircraft is against each area in the location pack, and the calls that follow.
//
// checkAirspace(state, loc) looks along the current track and reports, per area, one of:
//   inside      - within the shape and between floor and ceiling
//   approaching - would cross the boundary within the look-ahead time, or is within the buffer and closing
//   clear
// with the distance to the boundary, the time to reach it, and an escape heading (magnetic) with the turn
// direction. AirspaceMonitor adds memory so each approach to an area is announced once.

import { projector, insidePolygon, closestOnSegment, rayToSegment, rayToCircle, trackVector, vectorBearing,
  turnBetween, trueToMagnetic, norm360 } from './geo.js';
import * as say from './speak.js';

const VERTICAL_SLACK_FT = 300; // treat "just under the floor and climbing" as relevant

function shapeXY(area, proj) {
  const s = area.shape;
  if (s.type === 'circle') return { type: 'circle', c: proj.toXY(s.center), r: s.radiusNm };
  return { type: 'polygon', pts: s.points.map((p) => proj.toXY(p)) };
}

/** Distance to the boundary, inside flag, closest boundary point (XY), and ray distance along a track. */
export function horizontal(area, pos, trackTrue) {
  const proj = projector(pos);
  const me = { x: 0, y: 0 };
  const sh = shapeXY(area, proj);
  const dir = trackVector(trackTrue ?? 0);
  if (sh.type === 'circle') {
    const dx = me.x - sh.c.x, dy = me.y - sh.c.y;
    const d = Math.hypot(dx, dy);
    const inside = d <= sh.r;
    const k = d ? sh.r / d : 0;
    const closest = { x: sh.c.x + dx * k, y: sh.c.y + dy * k };
    return { inside, boundaryNm: Math.abs(d - sh.r), closest, center: sh.c, rayNm: inside ? 0 : rayToCircle(me, dir, sh.c, sh.r) };
  }
  const inside = insidePolygon(me, sh.pts);
  let best = Infinity, closest = null, ray = Infinity;
  for (let i = 0; i < sh.pts.length; i++) {
    const a = sh.pts[i], b = sh.pts[(i + 1) % sh.pts.length];
    const c = closestOnSegment(me, a, b);
    const d = Math.hypot(c.x, c.y);
    if (d < best) { best = d; closest = c; }
    ray = Math.min(ray, rayToSegment(me, dir, a, b));
  }
  const cx = sh.pts.reduce((s, p) => s + p.x, 0) / sh.pts.length, cy = sh.pts.reduce((s, p) => s + p.y, 0) / sh.pts.length;
  return { inside, boundaryNm: best, closest, center: { x: cx, y: cy }, rayNm: inside ? 0 : ray };
}

/** Is the altitude inside the area's vertical limits (MSL or AGL as the area says)? */
export function vertical(area, altFt, aglFt) {
  const alt = area.altitudeRef === 'AGL' ? (aglFt ?? altFt) : altFt;
  return { inside: alt >= area.floorFt && alt <= area.ceilingFt, near: alt >= area.floorFt - VERTICAL_SLACK_FT && alt <= area.ceilingFt + VERTICAL_SLACK_FT, alt };
}

/**
 * state: { position: {lat, lon}, altFt (MSL), aglFt?, trackTrue, groundSpeedKt }
 * returns [{ area, status, boundaryNm, minutes, escapeTrue, escapeMag, turn: 'left'|'right' }]
 */
export function checkAirspace(state, areas, { magVarWest = 0, lookaheadMin = 3, bufferNm = 1.5 } = {}) {
  const gs = Math.max(30, state.groundSpeedKt ?? 100);
  const reach = (gs * lookaheadMin) / 60;
  return areas.map((area) => {
    const h = horizontal(area, state.position, state.trackTrue);
    const v = vertical(area, state.altFt, state.aglFt);
    let status = 'clear';
    if (h.inside && v.inside) status = 'inside';
    else if (v.near && !h.inside && (h.rayNm <= reach || (h.boundaryNm <= bufferNm && h.rayNm < Infinity))) status = 'approaching';
    // Escape: away from the nearest boundary point when outside, toward it when inside.
    const away = h.inside ? { x: h.closest.x, y: h.closest.y } : { x: -h.closest.x, y: -h.closest.y };
    const len = Math.hypot(away.x, away.y);
    let escapeTrue = len > 1e-6 ? vectorBearing(away) : norm360((state.trackTrue ?? 0) + 180);
    // Turning straight away from a boundary right ahead is a U-turn; pick the side away from the center.
    const turnRaw = turnBetween(state.trackTrue ?? 0, escapeTrue);
    let turn = turnRaw >= 0 ? 'right' : 'left';
    if (Math.abs(turnRaw) > 170) {
      const side = turnBetween(state.trackTrue ?? 0, vectorBearing({ x: -h.center.x, y: -h.center.y }));
      turn = side >= 0 ? 'right' : 'left';
    }
    const escapeMag = Math.round(trueToMagnetic(escapeTrue, magVarWest) / 10) * 10 || 360;
    return {
      area, status, boundaryNm: h.boundaryNm, inside: h.inside && v.inside,
      minutes: h.rayNm === Infinity ? Infinity : (h.rayNm / gs) * 60,
      escapeTrue, escapeMag, turn,
      fromCenterTrue: vectorBearing({ x: -h.center.x, y: -h.center.y }),
    };
  });
}

/** Remembers which areas were already announced; re-arms after the aircraft has been clear for a while. */
export class AirspaceMonitor {
  constructor(areas, { magVarWest = 0, lookaheadMin = 3, rearmMs = 60000 } = {}) {
    this.areas = areas;
    this.opts = { magVarWest, lookaheadMin };
    this.rearmMs = rearmMs;
    this.state = new Map(); // id -> { announced, clearSince }
  }
  /** Returns the alerts that are new this time (each approach announced once). */
  update(flight, nowMs) {
    const fresh = [];
    for (const r of checkAirspace(flight, this.areas, this.opts)) {
      const s = this.state.get(r.area.id) || { announced: null, clearSince: nowMs };
      if (s.announced && s.lastStatus === 'clear' && nowMs - s.clearSince >= this.rearmMs) s.announced = null;
      if (r.status === 'clear') {
        if (s.lastStatus !== 'clear') s.clearSince = nowMs;
      } else if (!s.announced || (s.announced === 'approaching' && r.status === 'inside')) {
        s.announced = r.status;
        fresh.push(r);
      }
      s.lastStatus = r.status;
      this.state.set(r.area.id, s);
    }
    return fresh;
  }
}

const ATC_KINDS = new Set(['restricted', 'prohibited', 'sfra', 'tfr', 'warning', 'alert', 'moa']);
const CLASS_KINDS = new Set(['class-b', 'class-c', 'class-d', 'mode-c']);

/**
 * Calls for one alert. Who speaks depends on the situation:
 *   on flight following -> approach warns and gives a heading (restricted-type areas) or "remain clear" (classes)
 *   not talking to anyone, restricted-type area -> a broadcast on guard
 *   national park (advisory 2,000 ft AGL, AC 91-36D) -> the instructor
 *   glass or advanced cockpits also chime "airspace ahead"
 */
export function airspaceCalls(pb, ac, alert, { onFrequency = false, cockpit = 'basic' } = {}) {
  const loc = pb.loc;
  const area = alert.area;
  const areaName = pb.place(area.callName);
  const facility = pb.approachName ?? pb.airportName;
  const fromArea = { distance: say.miles(Math.max(1, alert.boundaryNm)), direction: say.compass(norm360(alert.fromCenterTrue)) };
  const heading = say.heading(alert.escapeMag);
  const turnDir = say.words(alert.turn);
  const turnDirCap = say.words(alert.turn === 'left' ? 'Left' : 'Right');
  const out = [];
  if (cockpit !== 'basic' && area.kind !== 'park' && alert.status === 'approaching') out.push(pb.call('cockpit.airspaceAhead', null, {}));
  if (area.kind === 'park') {
    out.push(pb.call('airspace.park', null, { areaName }));
  } else if (ATC_KINDS.has(area.kind)) {
    if (onFrequency && loc.frequencies.approach) {
      out.push(pb.call('airspace.atc', null, { callsign: pb.cs(ac), facility, areaName, heading, turnDir, ...fromArea }, { priority: 1 }));
      out.push(pb.call('airspace.atcReadback', ac, { callsignShort: pb.cs(ac, true), heading, turnDirCap }));
    } else {
      out.push(pb.call('airspace.guard', null, {
        areaName, heading, turnDir, ...fromArea, altitude: say.altitude(alertAltitude(alert, ac)),
        facility, facilityFrequency: say.frequency(loc.frequencies.approach?.mhz ?? loc.frequencies.ctaf),
      }, { priority: 1 }));
    }
  } else if (CLASS_KINDS.has(area.kind) && onFrequency && loc.frequencies.approach) {
    out.push(pb.call('airspace.class', null, { callsign: pb.cs(ac), facility, areaName, ...fromArea }));
  }
  return out;
}

function alertAltitude(alert, ac) { return ac?.altFt ?? 3000; }
