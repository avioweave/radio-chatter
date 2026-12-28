import test from 'node:test';
import assert from 'node:assert/strict';
import { checkAirspace, AirspaceMonitor, airspaceCalls, horizontal, vertical } from '../src/airspace.js';
import { destination, distanceNm, bearingDeg, insidePolygon, rayToSegment, rayToCircle, turnBetween } from '../src/geo.js';
import { book, testAircraft } from './helpers.mjs';

const C = { lat: 40, lon: -100 };
const circle = { id: 'c', kind: 'restricted', callName: 'test area', shape: { type: 'circle', center: C, radiusNm: 5 }, floorFt: 0, ceilingFt: 10000, altitudeRef: 'MSL' };
const square = { id: 's', kind: 'restricted', callName: 'square', floorFt: 2000, ceilingFt: 8000, altitudeRef: 'MSL', shape: { type: 'polygon', points: [
  destination(C, 315, 7.07), destination(C, 45, 7.07), destination(C, 135, 7.07), destination(C, 225, 7.07)] } };

test('geo basics', () => {
  assert.ok(Math.abs(distanceNm({ lat: 0, lon: 0 }, { lat: 1, lon: 0 }) - 60.04) < 0.1);
  assert.ok(Math.abs(bearingDeg({ lat: 0, lon: 0 }, { lat: 0, lon: 1 }) - 90) < 0.01);
  const sq = [{ x: -1, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 1 }, { x: -1, y: 1 }];
  assert.equal(insidePolygon({ x: 0, y: 0 }, sq), true);
  assert.equal(insidePolygon({ x: 2, y: 0 }, sq), false);
  assert.ok(Math.abs(rayToSegment({ x: -3, y: 0 }, { x: 1, y: 0 }, { x: -1, y: -1 }, { x: -1, y: 1 }) - 2) < 1e-9);
  assert.ok(Math.abs(rayToCircle({ x: -3, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 0 }, 1) - 2) < 1e-9);
  assert.equal(rayToCircle({ x: -3, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 0 }, 1), Infinity);
  assert.equal(turnBetween(350, 10), 20);
  assert.equal(turnBetween(10, 350), -20);
});

test('circle: inside, approaching head-on, flying away, passing abeam', () => {
  const at = (brg, nm) => destination(C, brg, nm);
  const r = (pos, track, alt = 3000) => checkAirspace({ position: pos, altFt: alt, trackTrue: track, groundSpeedKt: 120 }, [circle])[0];
  assert.equal(r(C, 0).status, 'inside');
  const head = r(at(270, 9), 90);          // 4 nm from the edge, 120 kt -> 2 minutes
  assert.equal(head.status, 'approaching');
  assert.ok(Math.abs(head.boundaryNm - 4) < 0.05);
  assert.ok(Math.abs(head.minutes - 2) < 0.1);
  assert.equal(r(at(270, 9), 270).status, 'clear');
  assert.equal(r(at(270, 20), 90).status, 'clear'); // 15 nm away: 7.5 min > 3 min look-ahead
  assert.equal(r(at(180, 7), 90).status, 'clear');  // abeam, 2 nm outside, flying parallel and not closing
});

test('vertical limits: over or under the area is clear', () => {
  const st = (alt) => checkAirspace({ position: C, altFt: alt, trackTrue: 0, groundSpeedKt: 100 }, [square])[0].status;
  assert.equal(st(5000), 'inside');
  assert.equal(st(9000), 'clear');
  assert.equal(st(1000), 'clear');
  assert.equal(vertical({ ...square, altitudeRef: 'AGL' }, 9000, 2500).inside, true);
});

test('polygon: ray to the edge and the escape turn', () => {
  const pos = destination(C, 270, 8); // 3 nm west of the west edge
  const r = checkAirspace({ position: pos, altFt: 4000, trackTrue: 80, groundSpeedKt: 90 }, [square])[0];
  assert.equal(r.status, 'approaching');
  assert.ok(Math.abs(r.boundaryNm - 3) < 0.1, String(r.boundaryNm));
  // Escape points west, away from the edge; from a track of 080 the shorter way round is to the left.
  assert.ok(Math.abs(turnBetween(270, r.escapeTrue)) < 5);
  assert.equal(r.turn, 'left');
  const h = horizontal(square, C, 0);
  assert.equal(h.inside, true);
});

test('escape heading is magnetic (west variation added)', () => {
  const pos = destination(C, 270, 8);
  const r = checkAirspace({ position: pos, altFt: 4000, trackTrue: 80, groundSpeedKt: 90 }, [square], { magVarWest: 10 })[0];
  assert.equal(r.escapeMag, 280);
});

test('monitor announces each approach once and re-arms after a clear spell', () => {
  const m = new AirspaceMonitor([circle], { rearmMs: 60000 });
  const near = { position: destination(C, 270, 7), altFt: 3000, trackTrue: 90, groundSpeedKt: 120 };
  const far = { position: destination(C, 270, 30), altFt: 3000, trackTrue: 270, groundSpeedKt: 120 };
  assert.equal(m.update(near, 0).length, 1);
  assert.equal(m.update(near, 1000).length, 0);
  assert.equal(m.update({ ...near, position: C }, 2000).length, 1); // now inside: escalates once
  m.update(far, 3000);
  assert.equal(m.update(near, 30000).length, 0); // not re-armed yet
  m.update(far, 40000);
  assert.equal(m.update(near, 130000).length, 1);
});

test('calls: approach warns pilots on frequency, guard warns the rest, the instructor handles parks', () => {
  const { pb, loc } = book();
  const ac = testAircraft();
  const restricted = loc.airspace.find((a) => a.kind === 'restricted');
  const pos = { lat: 41.32, lon: -99.63 };
  const alert = checkAirspace({ position: pos, altFt: 4500, trackTrue: 0, groundSpeedKt: 100 }, [restricted], { magVarWest: loc.airport.magVarWest })[0];
  assert.equal(alert.status, 'approaching');
  const onFreq = airspaceCalls(pb, ac, alert, { onFrequency: true, cockpit: 'glass' });
  assert.deepEqual(onFreq.map((c) => c.kind), ['cockpit.airspaceAhead', 'airspace.atc', 'airspace.atcReadback']);
  assert.match(onFreq[1].text, /the North Range restricted area/);
  assert.match(onFreq[1].text, /turn (left|right) heading/);
  const off = airspaceCalls(pb, ac, alert, { onFrequency: false });
  assert.equal(off[0].kind, 'airspace.guard');
  assert.equal(off[0].channel, 121.5);
  const park = loc.airspace.find((a) => a.kind === 'park');
  const pa = checkAirspace({ position: park.shape.center, altFt: loc.airport.elevationFt + 1200, aglFt: 1200, trackTrue: 0, groundSpeedKt: 90 }, [park])[0];
  assert.equal(pa.status, 'inside');
  assert.equal(airspaceCalls(pb, ac, pa)[0].kind, 'airspace.park');
  assert.equal(checkAirspace({ position: park.shape.center, altFt: 0, aglFt: 2500, trackTrue: 0 }, [park])[0].status, 'clear');
});
