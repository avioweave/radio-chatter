import test from 'node:test';
import assert from 'node:assert/strict';
import { EmergencyFlow, fuelTime } from '../src/emergency.js';
import { destination } from '../src/geo.js';
import { book, testAircraft } from './helpers.mjs';

const flight = (loc) => ({ position: destination(loc.airport.position, 45, 12), altFt: 4500, trackTrue: 90 });

test('mayday flow goes through every state in order and asks souls on board and fuel', () => {
  const { pb, loc } = book();
  const em = new EmergencyFlow(pb, testAircraft({ souls: 3, fuelMinutes: 45 }));
  const steps = em.script(flight(loc), loc.ends[0]);
  assert.deepEqual(steps.map((s) => s.state), ['declared', 'acknowledged', 'informed', 'vectored', 'fieldInSight', 'handedOff', 'landed', 'closed']);
  const all = steps.flatMap((s) => s.calls);
  assert.match(all[0].text, /^Mayday, mayday, mayday, Example Approach, November one two three alfa bravo, engine failure/);
  assert.match(all[1].text, /say souls on board and fuel remaining/);
  assert.match(all[2].text, /^Three souls on board, forty five minutes of fuel/);
  assert.ok(all.some((c) => /squawk seven seven zero zero/.test(c.text)));
  assert.ok(all.some((c) => /nearest airport is .*turn (left|right) heading/.test(c.text)));
  assert.equal(em.state, 'closed');
  assert.deepEqual(em.history, ['idle', ...steps.map((s) => s.state)]);
  // Emergency talk goes to approach; distress has top priority.
  assert.equal(all[0].channel, loc.frequencies.approach.mhz);
  assert.equal(all[0].priority, 3);
});

test('steps out of order throw', () => {
  const { pb, loc } = book();
  const em = new EmergencyFlow(pb, testAircraft());
  assert.throws(() => em.acknowledge(), /cannot go from idle/);
  em.declare(flight(loc));
  assert.throws(() => em.vector(), /cannot go from declared to vectored/);
  assert.throws(() => em.landed());
});

test('pan-pan for urgency, and cancel path', () => {
  const { pb, loc } = book();
  const em = new EmergencyFlow(pb, testAircraft(), { urgency: true, nature: 'rough running engine' });
  assert.match(em.declare(flight(loc))[0].text, /^Pan pan, pan pan, pan pan/);
  em.acknowledge();
  const c = em.cancel();
  assert.match(c[0].text, /cancel the emergency/);
  assert.equal(em.state, 'canceled');
  em.close();
  assert.equal(em.state, 'closed');
});

test('vector heads to the nearest field with a magnetic heading', () => {
  const { pb, loc } = book();
  const em = new EmergencyFlow(pb, testAircraft());
  const f = { position: destination(loc.airport.position, 0, 5), altFt: 4000, trackTrue: 0 };
  em.declare(f); em.acknowledge(); em.inform();
  const calls = em.vector(f);
  assert.equal(em.nearest.callName, 'Example Field');
  // Field is due south (true 180); magnetic = true + west variation (this pack is 7 east) -> 173 -> rounded to 175.
  assert.equal(em.headingMag, 175);
  assert.match(calls.find((c) => c.kind === 'emergency.vector').text, /six o'clock, five miles, turn (left|right) heading one seven five/);
});

test('handoff to the home field also warns local traffic on the CTAF', () => {
  const { pb, loc } = book();
  const em = new EmergencyFlow(pb, testAircraft());
  const f = { position: destination(loc.airport.position, 90, 3), altFt: 3500, trackTrue: 270 };
  em.declare(f); em.acknowledge(); em.inform(); em.vector(f); em.fieldInSight();
  const h = em.handOff(loc.ends[0]);
  assert.equal(h[1].kind, 'ctaf.emergencyLanding');
  assert.equal(h[1].channel, loc.frequencies.ctaf);
});

test('fuel in time', () => {
  assert.equal(fuelTime(45).text, 'forty five minutes');
  assert.equal(fuelTime(90).text, 'one hour thirty minutes');
  assert.equal(fuelTime(120).text, 'two hours');
  assert.equal(fuelTime(1).text, 'one minute');
});
