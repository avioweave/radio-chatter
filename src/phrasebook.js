// Turns a location pack plus an aircraft into ready-to-play calls. All place-specific words come from the
// pack; templates.js holds only placeholders.

import * as say from './speak.js';
import { makeCall } from './template.js';
import { variants, TEMPLATES } from './templates.js';
import { createRng } from './rng.js';
import { distanceNm, bearingDeg, trueToMagnetic } from './geo.js';

/** Role -> the channel it speaks on, given a location. */
export function channelFor(role, loc, eventMhz) {
  const f = loc.frequencies;
  switch (role) {
    case 'unicom': return f.unicom ?? f.ctaf;
    case 'awos': return f.awos?.mhz ?? null;
    case 'approach': return f.approach?.mhz ?? null;
    case 'guard': return f.guard;
    case 'event': return eventMhz ?? null;
    case 'cockpit': return 'cockpit';
    case 'instructor': return 'intercom';
    default: return f.ctaf;
  }
}

/**
 * A phrasebook bound to one location.
 *   opts.rng        - seeded rng (variety)
 *   opts.vocabulary - accepted for compatibility (names are no longer spelled out letter by letter)
 *   opts.nameClips  - Set of place-name clip ids the pack's voices/ folder supplies
 */
export function createPhrasebook(loc, { rng = createRng(1), vocabulary = null, nameClips = null } = {}) {
  const place = (text) => say.placeName(text, { vocabulary, nameClips });
  const airportName = place(loc.airport.callName);
  const approachName = loc.frequencies.approach ? place(loc.frequencies.approach.callName) : null;

  /** Spoken callsign for an aircraft; short form only after the first contact on a frequency (AIM 4-2-4). */
  const cs = (ac, short = false) => say.callsign(ac.reg, { type: ac.prefix === 'November' ? '' : ac.prefix, short });

  const call = (kind, ac, slots, extra = {}) => {
    const tmpl = extra.template ?? rng.pick(variants(kind));
    const role = extra.role ?? roleOf(kind);
    return makeCall({
      kind, role,
      channel: extra.channel ?? channelForKind(kind, role, loc, extra.eventMhz),
      speaker: ac ? { id: ac.id, callsign: ac.reg, voice: ac.voice } : { id: role, voice: extra.voice },
      template: tmpl,
      slots: { airportName, ...slots },
      priority: extra.priority ?? 0,
      meta: extra.meta ?? {},
    });
  };

  /** Where is a point relative to the field: { distance, direction } spoken, e.g. "ten miles", "northwest". */
  const relative = (pos, from = loc.airport.position) => {
    const d = distanceNm(from, pos);
    return { nm: d, distance: say.miles(d), direction: say.compass(bearingDeg(from, pos)) };
  };

  return {
    loc, place, airportName, approachName, cs, relative, call,
    say,

    // ---- CTAF
    taxi: (ac, end) => call('ctaf.taxi', ac, { callsign: cs(ac), runway: say.runway(end.id) }),
    departing: (ac, end, departure = 'remaining in the pattern') =>
      call('ctaf.departing', ac, { callsign: cs(ac), runway: say.runway(end.id), departure: typeof departure === 'string' ? say.words(departure) : departure }),
    departingTo: (ac, end, dirDeg, alt) => call('ctaf.departing', ac, {
      callsign: cs(ac), runway: say.runway(end.id),
      departure: say.join('departing the pattern to the', say.compass(dirDeg), 'climbing to', say.altitude(alt)),
    }),
    inbound: (ac, end, pos, alt, entry = null) => {
      const r = relative(pos);
      return call('ctaf.inbound', ac, {
        callsign: cs(ac), runway: say.runway(end.id), altitude: say.altitude(alt), ...r,
        entry: entry ?? say.join('the forty five for', end.pattern, 'downwind'),
      });
    },
    inboundLandmark: (ac, end, landmark, alt) => call('ctaf.inboundLandmark', ac, {
      callsign: cs(ac), runway: say.runway(end.id), altitude: say.altitude(alt), landmark: place(landmark.callName),
    }),
    leg: (ac, end, leg, intent = 'full stop') => {
      const kind = { crosswind: 'ctaf.crosswind', downwind: 'ctaf.downwind', base: 'ctaf.base', final: 'ctaf.final' }[leg];
      if (!kind) throw new Error(`unknown pattern leg: ${leg}`);
      return call(kind, ac, { callsign: cs(ac), runway: say.runway(end.id), side: say.words(end.pattern), intent: say.words(intent) },
        { meta: { leg, runway: end.id } });
    },
    clear: (ac, end) => call('ctaf.clear', ac, { callsign: cs(ac), runway: say.runway(end.id) }),
    extend: (ac, end) => call('ctaf.extend', ac, { callsign: cs(ac), runway: say.runway(end.id) }),
    goAround: (ac, end) => call('ctaf.goAround', ac, { callsign: cs(ac), runway: say.runway(end.id) }),
    wrongRunway: (ac, other, end) => call('ctaf.wrongRunway', ac, { callsign: cs(other), otherCallsign: cs(ac), runway: say.runway(end.id) }),
    parachute: (ac, alt) => call('ctaf.parachute', ac, { callsign: cs(ac), altitude: say.altitude(alt) }),
    emergencyLanding: (ac, end, nature) => call('ctaf.emergencyLanding', ac, { callsign: cs(ac), runway: say.runway(end.id), nature: say.words(nature) }, { priority: 2 }),

    // ---- plane to plane
    inSight: (ac, other, otherLeg) => call('traffic.inSight', ac, {
      callsign: cs(ac, true), otherCallsign: cs(other, true), otherDescription: say.words(other.description), otherLeg: say.words(otherLeg),
    }),
    lookingFor: (ac, other, otherLeg) => call('traffic.lookingFor', ac, { callsign: cs(ac, true), otherDescription: say.words(other.description), otherLeg: say.words(otherLeg) }),
    windCheckAsk: (ac) => call('traffic.windCheckAsk', ac, { callsign: cs(ac) }),
    windCheckReply: (ac, asker, wind, end) => call('traffic.windCheckReply', ac, { otherCallsign: cs(asker, true), wind: say.wind(wind), runway: say.runway(end.id) }),
    thanks: (ac) => call('traffic.thanks', ac, { callsign: cs(ac, true) }),

    // ---- UNICOM (advisories only)
    advisoryRequest: (ac, pos) => call('unicom.advisoryRequest', ac, { callsign: cs(ac), ...relative(pos) }),
    advisory: (ac, wind, end, { altimeter = 29.92, trafficCount = 0 } = {}) => call('unicom.advisory', null, {
      callsign: cs(ac), wind: say.wind(wind), runway: say.runway(end.id), altimeter: say.altimeter(altimeter),
      trafficNote: trafficCount ? say.join(say.count(trafficCount), trafficCount === 1 ? 'aircraft' : 'aircraft', 'in the pattern') : say.words('no reported traffic'),
    }, { meta: { to: ac.id } }),
    fuelRequest: (ac) => call('unicom.fuelRequest', ac, { callsign: cs(ac), fuel: fuelWords(loc.airport.fuel[0]) }),
    fuelReply: (ac) => call('unicom.fuelReply', null, { callsign: cs(ac, true), parking: say.words(loc.airport.parking || 'main ramp') }, { meta: { to: ac.id } }),
    carRequest: (ac) => call('unicom.carRequest', ac, { callsign: cs(ac) }),
    carReply: (ac) => call('unicom.carReply', null, { callsign: cs(ac, true) }, { meta: { to: ac.id } }),
    parkingRequest: (ac) => call('unicom.parkingRequest', ac, { callsign: cs(ac) }),
    parkingReply: (ac) => call('unicom.parkingReply', null, { callsign: cs(ac, true), parking: say.words(loc.airport.parking || 'main ramp') }, { meta: { to: ac.id } }),
    radioCheck: (ac) => call('unicom.radioCheck', ac, { callsign: cs(ac) }),
    radioCheckReply: (ac) => call('unicom.radioCheckReply', null, { callsign: cs(ac, true) }, { meta: { to: ac.id } }),

    // ---- flight following
    approachRequest: (ac) => call('approach.request', ac, { callsign: cs(ac), approachName }),
    approachGoAhead: (ac) => call('approach.goAhead', null, { callsign: cs(ac), approachName }),
    approachDetails: (ac, pos, alt, destination) => call('approach.details', ac, {
      callsign: cs(ac), description: say.words(ac.description), altitude: say.altitude(alt), destination: place(destination), ...relative(pos),
    }, { role: 'pilot', channel: loc.frequencies.approach?.mhz }),
    approachSquawk: (ac, code, altimeter) => call('approach.squawk', null, {
      callsign: cs(ac), squawk: say.squawk(code), altimeter: say.altimeter(altimeter), altimeterSource: airportName,
    }),
    approachReadback: (ac, code) => call('approach.readback', ac, { callsignShort: cs(ac, true), squawk: say.squawk(code) }, { channel: loc.frequencies.approach?.mhz }),
    radarContact: (ac, pos, alt) => call('approach.radarContact', null, { callsign: cs(ac), altitude: say.altitude(alt), ...relative(pos) }),
    terminate: (ac, pos, trackTrue) => {
      const brg = bearingDeg(pos, loc.airport.position);
      return call('approach.terminate', null, { callsign: cs(ac, true), clock: say.clock(clockOf(trackTrue, brg)), distance: say.miles(distanceNm(pos, loc.airport.position)) });
    },
    terminateReply: (ac) => call('approach.terminateReply', ac, { callsignShort: cs(ac, true) }, { channel: loc.frequencies.approach?.mhz }),

    magnetic: (trueDeg) => trueToMagnetic(trueDeg, loc.airport.magVarWest),
  };
}

/** The channel a call kind goes out on: pilots answering approach or the event stay on that frequency. */
export function channelForKind(kind, role, loc, eventMhz) {
  const family = kind.split('.')[0];
  if (role === 'pilot' && (family === 'approach' || family === 'emergency' || family === 'airspace')) return loc.frequencies.approach?.mhz ?? loc.frequencies.guard;
  if (role === 'pilot' && family === 'event') return eventMhz ?? null;
  return channelFor(role, loc, eventMhz);
}

/** Which role speaks a call kind. */
export function roleOf(kind) { return TEMPLATES[kind]?.role ?? 'pilot'; }

/** Clock position of a bearing seen from an aircraft on a track (both true degrees). */
export function clockOf(trackDeg, bearing) {
  const rel = (((bearing - trackDeg) % 360) + 360) % 360;
  return Math.round(rel / 30) % 12 || 12;
}

/** "100LL" -> "one hundred low lead"; other fuel names are spoken as written ("jet a"). */
export function fuelWords(name = '100LL') {
  if (/^100\s*LL$/i.test(name)) return say.words('one hundred low lead');
  if (/^jet\s*a$/i.test(name)) return say.words('jet a');
  if (/^(mogas|unleaded)/i.test(name)) return say.words('unleaded auto fuel');
  return say.words(name);
}
