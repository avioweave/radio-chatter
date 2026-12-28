// Small flat-earth and great-circle helpers in nautical miles and degrees. Good to well under 1% over the
// distances radio chatter cares about (a few dozen miles).

const R_NM = 3440.065; // mean Earth radius in nautical miles
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;
export const norm360 = (d) => ((d % 360) + 360) % 360;

/** Great-circle distance in nm between {lat, lon} points. */
export function distanceNm(a, b) {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_NM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial true bearing from a to b, 0..360. */
export function bearingDeg(a, b) {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return norm360(deg(Math.atan2(y, x)));
}

/** Point reached from p going `nm` on true bearing `brg`. */
export function destination(p, brg, nm) {
  const d = nm / R_NM, t = rad(brg), la = rad(p.lat), lo = rad(p.lon);
  const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(t));
  const lo2 = lo + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
  return { lat: deg(la2), lon: ((deg(lo2) + 540) % 360) - 180 };
}

/** Local east/north projection in nm around an origin (fine within ~100 nm). */
export function projector(origin) {
  const k = Math.cos(rad(origin.lat));
  return {
    toXY: (p) => ({ x: (p.lon - origin.lon) * 60 * k, y: (p.lat - origin.lat) * 60 }),
    toLL: (q) => ({ lat: origin.lat + q.y / 60, lon: origin.lon + q.x / (60 * k) }),
  };
}

/** Even-odd point-in-polygon on XY points. */
export function insidePolygon(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Closest point on segment ab to p (XY). */
export function closestOnSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
  return { x: a.x + t * dx, y: a.y + t * dy };
}

/** Distance along a ray (origin o, unit direction d) to segment ab, or Infinity. */
export function rayToSegment(o, d, a, b) {
  const ex = b.x - a.x, ey = b.y - a.y;
  const den = d.x * ey - d.y * ex;
  if (Math.abs(den) < 1e-12) return Infinity;
  const t = ((a.x - o.x) * ey - (a.y - o.y) * ex) / den;
  const u = ((a.x - o.x) * d.y - (a.y - o.y) * d.x) / den;
  return t >= 0 && u >= 0 && u <= 1 ? t : Infinity;
}

/** Distance along a ray to a circle (center c, radius r), or Infinity; 0 when already inside. */
export function rayToCircle(o, d, c, r) {
  const fx = o.x - c.x, fy = o.y - c.y;
  const cc = fx * fx + fy * fy - r * r;
  if (cc <= 0) return 0;
  const b = fx * d.x + fy * d.y;
  const disc = b * b - cc;
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : Infinity;
}

/** Unit vector for a true track (0 = north, 90 = east) in XY. */
export function trackVector(trackDeg) {
  return { x: Math.sin(rad(trackDeg)), y: Math.cos(rad(trackDeg)) };
}

/** Compass bearing of an XY vector. */
export function vectorBearing(v) { return norm360(deg(Math.atan2(v.x, v.y))); }

/** Smallest signed turn from heading a to heading b, -180..180 (positive = right). */
export function turnBetween(a, b) { return ((b - a + 540) % 360) - 180; }

/** True to magnetic with a variation given as degrees WEST positive (east negative). */
export function trueToMagnetic(trueDeg, varWest = 0) { return norm360(trueDeg + varWest); }
export function magneticToTrue(magDeg, varWest = 0) { return norm360(magDeg - varWest); }

/** VHF line-of-sight radio range in nm for an antenna height in feet AGL (both ends summed). */
export function radioRangeNm(heightFtA, heightFtB = 0) {
  return 1.23 * (Math.sqrt(Math.max(0, heightFtA)) + Math.sqrt(Math.max(0, heightFtB)));
}
