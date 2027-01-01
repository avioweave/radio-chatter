import test from 'node:test';
import assert from 'node:assert/strict';
import { createScheduler, estimateDuration } from '../src/scheduler.js';
import { createRng } from '../src/rng.js';
import { book, pack, testAircraft } from './helpers.mjs';
import { createPhrasebook } from '../src/phrasebook.js';
import { favoredRunway } from '../src/location.js';

const HOUR = 3600000;
function run(id, density, hours = 2, seed = 11) {
  const { loc, pb } = book(id, seed);
  const s = createScheduler({ loc, pb, rng: createRng(seed), density, localMinutes: 9 * 60 });
  s.setPlayer({ tunedMhz: loc.frequencies.ctaf, position: loc.airport.position, aglFt: 1000 });
  s.advance(hours * HOUR);
  return { loc, s };
}

for (const id of ['example-field', 'front-royal-kfrr']) {
  test(`${id}: no two transmissions overlap on any frequency, and gaps are human`, () => {
    for (const density of ['quiet', 'normal', 'busy']) {
      const { s } = run(id, density);
      const byChan = new Map();
      for (const tx of s.log) {
        if (!byChan.has(tx.call.channel)) byChan.set(tx.call.channel, []);
        byChan.get(tx.call.channel).push(tx);
      }
      for (const [ch, list] of byChan) {
        list.sort((a, b) => a.start - b.start);
        for (let i = 1; i < list.length; i++) {
          const gap = list[i].start - list[i - 1].end;
          assert.ok(gap >= 0, `${density} ${ch}: overlap of ${-gap} ms between "${list[i - 1].call.text}" and "${list[i].call.text}"`);
          assert.ok(gap >= 400, `${density} ${ch}: only ${gap} ms between calls`);
        }
      }
    }
  });
}

test('density: a small field is believable (quiet < normal < busy) and has quiet stretches', () => {
  const counts = {};
  for (const d of ['quiet', 'normal', 'busy']) {
    let total = 0, longestQuiet = 0;
    for (const seed of [1, 2, 3]) {
      const { loc, s } = run('example-field', d, 2, seed);
      const ctaf = s.log.filter((t) => t.call.channel === loc.frequencies.ctaf).sort((a, b) => a.start - b.start);
      total += ctaf.length;
      for (let i = 1; i < ctaf.length; i++) longestQuiet = Math.max(longestQuiet, ctaf[i].start - ctaf[i - 1].end);
    }
    const perHour = total / 6;
    counts[d] = perHour;
    assert.ok(longestQuiet >= 90000, `${d}: longest quiet stretch only ${Math.round(longestQuiet / 1000)} s`);
  }
  assert.ok(counts.quiet < counts.normal && counts.normal < counts.busy, JSON.stringify(counts));
  // A "quiet" field still has one aircraft working touch-and-goes in the pattern (taxi, departing,
  // downwind/base/final x N, full stop, clear of runway) -- a realistic single-plane pattern session
  // alone produces 10+ calls in two hours, so the per-hour cap has to allow for that, not just a
  // single position report per aircraft. Measured across seeds 1-3 this is 25.5/h; 30 leaves headroom
  // without raising the floor or changing quiet/normal/busy ordering.
  assert.ok(counts.quiet >= 2 && counts.quiet <= 30, `quiet ${counts.quiet}/h`);
  assert.ok(counts.normal >= 10 && counts.normal <= 60, `normal ${counts.normal}/h`);
  assert.ok(counts.busy <= 120, `busy ${counts.busy}/h`);
});

test('AWOS loops on its own frequency', () => {
  const { loc, s } = run('example-field', 'quiet', 0.1);
  const awos = s.log.filter((t) => t.call.channel === loc.frequencies.awos.mhz);
  assert.ok(awos.length > 10);
  assert.match(awos[0].call.text, /automated weather observation/);
});

test('only calls on the tuned frequency (and in radio range) are heard', () => {
  const { loc, s } = run('example-field', 'busy', 0.5);
  assert.ok(s.log.some((t) => t.heard));
  for (const t of s.log) if (t.call.channel !== loc.frequencies.ctaf) assert.equal(t.heard, false);
});

test('the player is stepped on when the channel is busy, and others answer the player', () => {
  const { loc, pb } = book('example-field', 5);
  const s = createScheduler({ loc, pb, rng: createRng(5), density: 'quiet', localMinutes: 10 * 60 });
  const me = testAircraft();
  s.setPlayer({ aircraft: me, tunedMhz: loc.frequencies.ctaf, position: loc.airport.position, aglFt: 0 });
  s.advance(1000);
  const req = pb.fuelRequest(me);
  const r = s.playerTransmit(req);
  assert.equal(r.ok, true);
  assert.equal(s.playerTransmit(pb.radioCheck(me)).blocked, true); // still talking
  const got = s.advance(s.now + 20000);
  const reply = got.find((t) => t.call.kind === 'unicom.fuelReply');
  assert.ok(reply, 'unicom answered the fuel request');
  assert.ok(reply.start >= r.tx.end + 400);
});

test('after hours nobody answers at the unicom', () => {
  const { loc, pb } = book('front-royal-kfrr', 5);
  const s = createScheduler({ loc, pb, rng: createRng(5), density: 'quiet', localMinutes: 20 * 60 });
  const me = testAircraft();
  s.setPlayer({ aircraft: me, tunedMhz: loc.frequencies.ctaf });
  s.advance(1000);
  s.playerTransmit(pb.fuelRequest(me));
  assert.equal(s.advance(s.now + 30000).filter((t) => t.call.kind === 'unicom.fuelReply').length, 0);
});

test('flight following: request -> go ahead -> details -> squawk -> readback -> radar contact', () => {
  const { loc, pb } = book('example-field', 8);
  const s = createScheduler({ loc, pb, rng: createRng(8), density: 'quiet' });
  const me = testAircraft();
  const pos = { lat: loc.airport.position.lat + 0.1, lon: loc.airport.position.lon };
  s.setPlayer({ aircraft: me, tunedMhz: loc.frequencies.approach.mhz, position: pos, altFt: 4500 });
  const kinds = [];
  s.on((tx) => kinds.push(tx.call.kind));
  const say = (make) => { let r; for (let i = 0; i < 200; i++) { r = s.playerTransmit(make()); if (r.ok) break; s.advance(s.now + 250); } assert.ok(r.ok); s.advance(s.now + 20000); };
  say(() => pb.approachRequest(me));
  say(() => pb.approachDetails(me, pos, 4500, 'Maple Hill'));
  say(() => pb.approachReadback(me, s.player.squawk));
  assert.deepEqual(kinds.filter((k) => k.startsWith('approach.')), ['approach.request', 'approach.goAhead', 'approach.details', 'approach.squawk', 'approach.readback', 'approach.radarContact']);
});

test('a player announcing the other runway gets a heads-up from traffic', () => {
  const { loc, pb } = book('example-field', 3);
  const s = createScheduler({ loc, pb, rng: createRng(3), density: 'busy', weather: { wind: { dir: 340, speed: 10 }, time: '1200', visibilitySm: 10, sky: [], tempC: 10, dewC: 0, altimeter: 30 } });
  const me = testAircraft();
  s.setPlayer({ aircraft: me, tunedMhz: loc.frequencies.ctaf });
  for (let i = 0; i < 40 && !s.agents.some((a) => a.leg); i++) s.advance(s.now + 30000);
  assert.ok(s.agents.some((a) => a.leg), 'some traffic in the pattern');
  let r; do { s.advance(s.now + 500); r = s.playerTransmit(pb.leg(me, loc.ends.find((e) => e.id === '16'), 'downwind')); } while (!r.ok);
  const got = s.advance(s.now + 30000);
  assert.ok(got.some((t) => t.call.kind === 'ctaf.wrongRunway'));
});

test('estimateDuration grows with the words in a call', () => {
  const { pb, loc } = book();
  const e = favoredRunway(loc, {});
  const short = pb.clear(testAircraft(), e), long = pb.inbound(testAircraft(), e, loc.nearbyFields[0].position, 4500);
  assert.ok(estimateDuration(long) > estimateDuration(short));
});
