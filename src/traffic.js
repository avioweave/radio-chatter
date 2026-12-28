// Ambient traffic: who is flying around the field, and N-numbers that could exist but are random.

import { VOICES } from './voices.js';

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O in US registrations

/**
 * A random US civil registration that follows the rules (14 CFR 47.15): N, a first digit 1-9, up to five
 * characters, at most two letters and only at the end, no I or O. Never starts with N0.
 */
export function randomRegistration(rng) {
  const shape = rng.weighted([[4, 'dddLL'], [3, 'ddddL'], [2, 'dddd'], [2, 'ddLL'], [1, 'ddddd'], [1, 'dddL']]);
  let s = 'N';
  shape.split('').forEach((c, i) => {
    if (c === 'd') s += i === 0 ? rng.int(1, 9) : rng.int(0, 9);
    else s += rng.pick(LETTERS.split(''));
  });
  return s;
}

/** Valid-looking US registration check (used by tests and pack validation of fixed callsigns). */
export function isValidRegistration(reg) {
  return /^N[1-9](?:[0-9]{0,4}|[0-9]{0,3}[A-HJ-NP-Z]|[0-9]{0,2}[A-HJ-NP-Z]{2})$/.test(reg) && reg.length <= 6;
}

let nextId = 1;
/** A new ambient aircraft drawn from the location's traffic mix. */
export function makeAircraft(loc, rng, used = new Set()) {
  const kind = rng.weighted(loc.traffic.mix.map((m) => [m.weight, m]));
  let reg;
  do { reg = randomRegistration(rng); } while (used.has(reg));
  used.add(reg);
  return {
    id: `ac${nextId++}`,
    reg,
    prefix: kind.prefix,
    description: kind.description,
    cockpit: kind.cockpit || 'basic',
    patternKt: kind.patternKt,
    voice: rng.pick(VOICES.map((v) => v.id)),
    souls: rng.weighted([[5, 1], [4, 2], [1, 3], [1, 4]]),
    fuelMinutes: rng.int(50, 200),
  };
}
