// A deterministic corpus of calls for coverage tests and listening checks: a busy ambient run plus scripted
// emergency, weather, event, airspace, cockpit and instructor calls, for one location pack.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLocation } from '../src/location.js';
import { createPhrasebook } from '../src/phrasebook.js';
import { createRng } from '../src/rng.js';
import { createScheduler } from '../src/scheduler.js';
import { EmergencyFlow } from '../src/emergency.js';
import { awosBroadcast, randomWeather } from '../src/weather.js';
import { eventCalls } from '../src/event.js';
import { airspaceCalls } from '../src/airspace.js';
import { TEMPLATES } from '../src/templates.js';
import { destination } from '../src/geo.js';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Calls for a pack. nameClips: Set of pack name ids that have clips (default: every name in the pack). */
export function corpus(packId, { seed = 21, hours = 3, nameClips = null } = {}) {
  const loc = loadLocation(JSON.parse(readFileSync(join(ROOT, 'locations', packId, 'location.json'), 'utf8')));
  const rng = createRng(seed);
  const pb = createPhrasebook(loc, { rng, nameClips: nameClips ?? new Set(loc.names.map((n) => n.id)) });
  const s = createScheduler({ loc, pb, rng: createRng(seed), density: 'busy' });
  s.advance(hours * 3600000);
  const calls = s.log.map((t) => t.call);
  const ac = { id: 'test', reg: 'N123AB', prefix: 'November', description: 'high-wing', cockpit: 'glass', patternKt: 80, voice: 'am_michael', souls: 2, fuelMinutes: 75 };
  const flight = { position: destination(loc.airport.position, 10, 8), altFt: 4500, trackTrue: 0 };
  calls.push(...new EmergencyFlow(pb, ac).script(flight, loc.ends[0]).flatMap((x) => x.calls));
  calls.push(...new EmergencyFlow(pb, { ...ac, reg: 'N4571K', voice: 'bf_emma' }, { urgency: true, nature: 'rough running engine' }).script(flight, loc.ends[0]).flatMap((x) => x.calls));
  for (let i = 0; i < 3; i++) calls.push(...awosBroadcast({ airportName: pb.airportName, elevationFt: loc.airport.elevationFt }, randomWeather(createRng(seed + i), {})));
  for (const ev of loc.events) {
    const e = eventCalls(pb, ev);
    calls.push(e.brief(), e.oneMile(ac), e.ready(ac), e.away(ac), e.result(ac, { feet: 22, ring: ev.rings[1].name, bullseye: false }), e.next(ac));
  }
  for (const area of loc.airspace || []) {
    for (const onFrequency of [true, false]) {
      calls.push(...airspaceCalls(pb, ac, { area, status: 'approaching', boundaryNm: 3, fromCenterTrue: 200, escapeMag: 90, turn: 'right' }, { onFrequency, cockpit: 'glass' }));
    }
  }
  // Every other template once with the phrasebook's helpers where they exist.
  const other = { id: 'o', reg: 'N82TF', prefix: 'Experimental', description: 'low-wing', voice: 'bm_fable' };
  const e0 = loc.ends[0];
  calls.push(pb.taxi(ac, e0), pb.departing(ac, e0), pb.departingTo(ac, e0, 270, 3500), pb.inbound(ac, e0, flight.position, 3500),
    pb.leg(ac, e0, 'crosswind'), pb.leg(ac, e0, 'downwind', 'touch and go'), pb.leg(ac, e0, 'base'), pb.leg(ac, e0, 'final', 'low approach'),
    pb.clear(ac, e0), pb.extend(ac, e0), pb.goAround(ac, e0), pb.wrongRunway(ac, other, e0), pb.parachute(ac, 10500),
    pb.inSight(ac, other, 'downwind'), pb.lookingFor(ac, other, 'base'), pb.windCheckAsk(ac), pb.windCheckReply(other, ac, { dir: 250, speed: 11, gust: 17 }, e0),
    pb.thanks(ac), pb.advisoryRequest(ac, flight.position), pb.advisory(ac, { dir: 280, speed: 6 }, e0, { trafficCount: 2 }),
    pb.fuelRequest(ac), pb.fuelReply(ac), pb.carRequest(ac), pb.carReply(ac), pb.parkingRequest(ac), pb.parkingReply(ac), pb.radioCheck(ac), pb.radioCheckReply(ac));
  if (loc.frequencies.approach) {
    calls.push(pb.approachRequest(ac), pb.approachGoAhead(ac), pb.approachDetails(ac, flight.position, 5500, loc.nearbyFields?.[0]?.callName ?? loc.airport.callName),
      pb.approachSquawk(ac, '4521', 30.02), pb.approachReadback(ac, '4521'), pb.radarContact(ac, flight.position, 5500), pb.terminate(ac, flight.position, 200), pb.terminateReply(ac));
  }
  for (const kind of Object.keys(TEMPLATES).filter((k) => k.startsWith('coach.') || k.startsWith('cockpit.'))) {
    const slots = { knots: { text: 'ten', tokens: ['ten'] }, feet: { text: 'two hundred', tokens: ['two', 'hundred'] }, patternAltitude: pb.say.altitude(loc.airport.patternAltitudeFt),
      leg: pb.say.words('downwind'), clock: pb.say.clock(2), highLow: pb.say.words('high'), distance: pb.say.miles(3) };
    calls.push(pb.call(kind, null, slots));
  }
  return { loc, pb, calls: calls.filter(Boolean) };
}
