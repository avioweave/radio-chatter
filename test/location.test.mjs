import test from 'node:test';
import assert from 'node:assert/strict';
import { validateLocation, loadLocation, favoredRunway, isAttended, collectNames } from '../src/location.js';
import { PACKS, rawPack, pack } from './helpers.mjs';

test('both shipped packs exist', () => {
  assert.ok(PACKS.includes('example-field'));
  assert.ok(PACKS.includes('front-royal-kfrr'));
});

for (const id of PACKS) {
  test(`pack ${id} passes schema validation`, () => {
    assert.deepEqual(validateLocation(rawPack(id)), []);
    const loc = loadLocation(rawPack(id));
    assert.equal(loc.id, id);
    assert.ok(loc.ends.length >= 2);
    assert.ok(loc.names.length > 0);
  });
}

test('the example pack is marked fictional; the real one is not, and its event is marked fiction', () => {
  assert.equal(rawPack('example-field').fictional, true);
  const kfrr = rawPack('front-royal-kfrr');
  assert.equal(kfrr.fictional, false);
  assert.ok(kfrr.events.length > 0 && kfrr.events.every((e) => e.fiction === true));
});

test('the real pack carries the verified FAA facts', () => {
  const k = rawPack('front-royal-kfrr');
  assert.equal(k.frequencies.ctaf, 123.0);
  assert.equal(k.frequencies.unicom, 123.0);
  assert.deepEqual(k.frequencies.awos, { mhz: 121.85, type: 'AWOS-3' });
  assert.equal(k.frequencies.approach.mhz, 120.45);
  assert.equal(k.airport.elevationFt, 704);
  assert.equal(k.airport.magVarWest, 10);
  assert.deepEqual(k.airport.attended, { open: '0800', close: '1700' });
  assert.deepEqual(k.airport.runways[0].ends.map((e) => e.id), ['10', '28']);
  assert.deepEqual(k.nearbyFields.map((n) => [n.ident, n.awos]), [['KOKV', 124.85], ['KLUA', 118.275]]);
});

test('schema problems are reported field by field', () => {
  const bad = structuredClone(rawPack('example-field'));
  bad.frequencies.ctaf = 99;
  bad.airport.runways[0].ends[0].id = '40';
  delete bad.airport.callName;
  bad.airspace[0].kind = 'secret';
  bad.traffic.mix[0].prefix = '';
  const errs = validateLocation(bad);
  for (const f of ['frequencies.ctaf', 'ends[0].id', 'airport.callName', 'airspace[0].kind', 'traffic.mix[0].prefix']) {
    assert.ok(errs.some((e) => e.includes(f)), `expected an error for ${f}: ${errs.join('; ')}`);
  }
  assert.throws(() => loadLocation(bad), /not valid/);
  assert.deepEqual(validateLocation(null), ['location: must be an object']);
});

test('favored runway follows the wind; calm uses the calm runway', () => {
  const loc = pack('example-field');
  assert.equal(favoredRunway(loc, { dir: 170, speed: 10 }).id, '16');
  assert.equal(favoredRunway(loc, { dir: 330, speed: 10 }).id, '34');
  assert.equal(favoredRunway(loc, { dir: 170, speed: 0 }).id, '34');
});

test('attended hours gate the unicom', () => {
  const loc = pack('front-royal-kfrr');
  assert.equal(isAttended(loc, 8 * 60), true);
  assert.equal(isAttended(loc, 17 * 60), false);
  assert.equal(isAttended(loc, 7 * 60 + 59), false);
});

test('names list covers airport, approach, nearby fields, airspace, landmarks and events', () => {
  const names = collectNames(pack('example-field')).map((n) => n.text);
  for (const n of ['Example Field', 'Example Approach', 'Maple Hill', 'the grain elevator', 'Flour Sack Drop', 'Drop Boss']) assert.ok(names.includes(n), n);
});
