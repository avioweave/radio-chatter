import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreDrop, eventCalls, dropRun, roughFeet } from '../src/event.js';
import { awosBroadcast, atisBroadcast, densityAltitude, skyWords, flightCategory, randomWeather } from '../src/weather.js';
import { CockpitWatcher, hasFeature } from '../src/cockpit.js';
import { Instructor } from '../src/instructor.js';
import { destination } from '../src/geo.js';
import { createRng } from '../src/rng.js';
import { randomRegistration, isValidRegistration } from '../src/traffic.js';
import { book, testAircraft } from './helpers.mjs';
import * as say from '../src/speak.js';

test('target drop scoring: rings, bullseye, long/short and left/right', () => {
  const { loc } = book();
  const ev = loc.events[0];
  const at = (brg, ft) => destination(ev.target, brg, ft / 6076.12);
  assert.equal(scoreDrop(ev, at(0, 4), 0).bullseye, true);
  const inner = scoreDrop(ev, at(90, 25), 0);
  assert.equal(inner.ring, 'inner ring');
  assert.equal(inner.side, 'right');
  const miss = scoreDrop(ev, at(0, 140), 0);
  assert.equal(miss.ring, null);
  assert.equal(miss.longShort, 'long');
  assert.equal(scoreDrop(ev, at(180, 140), 0).longShort, 'short');
  assert.equal(roughFeet(37), 35);
  assert.equal(roughFeet(143), 140);
  assert.equal(roughFeet(3), 3);
});

test('event coordinator calls hit and miss on the event frequency', () => {
  const { pb, loc } = book();
  const ev = loc.events[0];
  const ac = testAircraft();
  const hit = dropRun(pb, ev, ac, destination(ev.target, 0, 20 / 6076.12), ev.runHeadingTrue);
  assert.deepEqual(hit.calls.map((c) => c.kind), ['event.oneMile', 'event.ready', 'event.away', 'event.hit']);
  assert.match(hit.calls[3].text, /inner ring, twenty feet/);
  assert.ok(hit.calls.every((c) => c.channel === ev.mhz));
  const miss = dropRun(pb, ev, ac, destination(ev.target, ev.runHeadingTrue, 200 / 6076.12));
  assert.match(miss.calls[3].text, /miss, about two hundred feet long/);
  const b = eventCalls(pb, ev).brief();
  assert.match(b.text, /Flour Sack Drop aircraft, this is Drop Boss/);
  assert.ok(!/cleared/i.test(b.text), 'the coordinator never clears anyone');
});

test('AWOS text from a weather state (AWOS-3, density altitude only when high)', () => {
  const { pb, loc } = book();
  const wx = { time: '1456', wind: { dir: 340, speed: 12, gust: 18 }, visibilitySm: 10, sky: [{ cover: 'FEW', baseFt: 4000 }, { cover: 'BKN', baseFt: 8000 }], tempC: 31, dewC: 18, altimeter: 29.92 };
  const lines = awosBroadcast({ airportName: pb.airportName, elevationFt: loc.airport.elevationFt, type: 'AWOS-3' }, wx).map((c) => c.text);
  assert.deepEqual(lines, [
    'Example Field automated weather observation, one four five six zulu',
    'Wind three four zero at one two gusts one eight',
    'Visibility one zero',
    'Few clouds at four thousand ceiling eight thousand broken',
    'Temperature thirty one, dew point eighteen',
    'Altimeter two niner niner two',
    'Density altitude four thousand eight hundred',
  ]);
  const a1 = awosBroadcast({ airportName: pb.airportName, elevationFt: 500, type: 'AWOS-1' }, { ...wx, tempC: 10 }).map((c) => c.kind);
  assert.ok(!a1.includes('awos.visibility') && !a1.includes('awos.sky') && !a1.includes('awos.densityAltitude'));
  const atis = atisBroadcast({ airportName: pb.airportName, elevationFt: 500 }, wx, 'C').map((c) => c.text);
  assert.match(atis[0], /information charlie/);
  assert.match(atis.at(-1), /you have information charlie/);
});

test('weather helpers', () => {
  assert.equal(densityAltitude(0, 29.92, 15), 0);
  assert.equal(densityAltitude(5000, 29.92, 25), 5000 + 120 * 20);
  assert.equal(skyWords([]).text, 'sky clear below one two thousand');
  assert.equal(skyWords([{ cover: 'OVC', baseFt: 1200 }]).text, 'ceiling one thousand two hundred overcast');
  assert.equal(flightCategory({ sky: [{ cover: 'OVC', baseFt: 800 }], visibilitySm: 10 }), 'IFR');
  assert.equal(flightCategory({ sky: [], visibilitySm: 10 }), 'VFR');
  const w = randomWeather(createRng(4), { elevationFt: 700, date: new Date(Date.UTC(2026, 6, 1, 15, 4)) });
  assert.equal(w.time, '1504');
  assert.ok(w.dewC <= w.tempC);
});

test('cockpit voices only for planes that would have them', () => {
  const { pb } = book();
  const state = { ias: 50, stallKt: 48, onGround: false, aglFt: 2000, traffic: [{ id: 'x', clock: 2, relAltFt: 400, nm: 1.5 }], terrainClearanceFt: 400, vsFpm: -200 };
  const basic = new CockpitWatcher(pb, 'basic').update(state, 0);
  assert.deepEqual(basic, [{ type: 'tone', id: 'stall-horn' }]);
  const glass = new CockpitWatcher(pb, 'glass').update(state, 0);
  assert.ok(glass.some((o) => o.kind === 'cockpit.traffic' && /two o'clock, high, two miles/.test(o.text)));
  assert.ok(glass.some((o) => o.kind === 'cockpit.terrainCaution'));
  const adv = new CockpitWatcher(pb, 'advanced');
  adv.update({ apEngaged: true, aglFt: 600, onGround: false }, 0);
  const out = adv.update({ apEngaged: false, aglFt: 450, onGround: false, gearDown: false }, 1000);
  assert.ok(out.some((o) => o.id === 'autopilot-disconnect'));
  assert.ok(out.some((o) => o.kind === 'cockpit.autopilot'));
  assert.ok(out.some((o) => o.kind === 'cockpit.fiveHundred'));
  assert.ok(out.some((o) => o.id === 'gear-horn'));
  assert.equal(hasFeature('basic', 'trafficVoice'), false);
});

test('instructor: airspeed, rudder, checklist, pattern altitude, praise, radio habits', () => {
  const { pb, loc } = book();
  const i = new Instructor(pb, { minGapMs: 0, checkRadio: false });
  const p = loc.airport.patternAltitudeFt;
  assert.equal(i.update({ phase: 'pattern', leg: 'final', ias: 75, targetIas: 70, aglFt: 400 }, 0).text, 'Watch your airspeed, you are five knots fast');
  assert.match(i.update({ phase: 'climb', powerHigh: true, slip: 0.6, ias: 75 }, 1000).text, /right rudder/i);
  assert.equal(i.update({ phase: 'pattern', leg: 'base', ias: 70, targetIas: 70, beforeLandingDone: false }, 2000).text, 'You skipped the before landing checklist');
  const hi = new Instructor(pb, { minGapMs: 0 }).update({ phase: 'pattern', leg: 'downwind', altFt: p + 150, ias: 80 }, 0);
  assert.match(hi.text, /You are one hundred fifty feet high, pattern altitude is/);
  assert.match(new Instructor(pb).update({ phase: 'taxi', groundSpeedKt: 20 }, 0).text, /brisk walk/);
  assert.match(new Instructor(pb).update({ phase: 'landed', landingQuality: 'good' }, 0).text, /landing|smooth/);
  const r = new Instructor(pb);
  assert.match(r.onPlayerCall('Example Field traffic, November one two three alfa bravo, entering the active runway', 0).text, /runway number/);
  assert.match(new Instructor(pb).onPlayerCall('Traffic, November one two three alfa bravo, left downwind', 0).text, /airport name/);
  assert.equal(new Instructor(pb).onPlayerCall('Example Field traffic, November one two three alfa bravo, right downwind runway three four, Example Field', 0), null);
  // A missed downwind call is noticed when the next leg starts.
  const m = new Instructor(pb, { minGapMs: 0 });
  m.update({ phase: 'pattern', leg: 'downwind', altFt: p, ias: 80 }, 0);
  assert.match(m.update({ phase: 'pattern', leg: 'base', altFt: p - 200, ias: 70, targetIas: 70 }, 5000).text, /did not announce your downwind/);
});

test('the instructor does not nag: one line per gap', () => {
  const { pb } = book();
  const i = new Instructor(pb, { minGapMs: 6000 });
  const s = { phase: 'pattern', leg: 'final', ias: 80, targetIas: 70, aglFt: 400, bankDeg: 40 };
  assert.ok(i.update(s, 0));
  assert.equal(i.update(s, 3000), null);
  assert.ok(i.update(s, 7000));
});

test('random registrations follow the US rules', () => {
  const rng = createRng(9);
  for (let n = 0; n < 500; n++) {
    const r = randomRegistration(rng);
    assert.ok(isValidRegistration(r), r);
    assert.ok(!/[IO]/.test(r.slice(1)), r);
  }
  assert.equal(isValidRegistration('N0123'), false);
  assert.equal(isValidRegistration('N12ABC'), false);
  assert.equal(isValidRegistration('N1A2'), false);
  assert.ok(say.callsign('N999ZZ').text.startsWith('November niner'));
});
