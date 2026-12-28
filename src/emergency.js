// Emergency script as a state machine (AIM 6-3-1/6-3-2; JO 7110.65 10-2-1: the controller gets aircraft,
// nature and desires first, then fuel remaining in time and the number of people on board, then helps).
//
//   idle -> declared -> acknowledged -> informed -> vectored -> fieldInSight -> handedOff -> landed -> closed
//                                         \-> canceled (any time before landing) -> closed
//
// Each step returns the calls to play. Steps out of order throw, so a sim can't skip the souls-on-board question.

import * as say from './speak.js';
import { distanceNm, bearingDeg, trueToMagnetic, turnBetween } from './geo.js';
import { clockOf } from './phrasebook.js';

export const EMERGENCY_STATES = ['idle', 'declared', 'acknowledged', 'informed', 'vectored', 'fieldInSight', 'handedOff', 'landed', 'closed', 'canceled'];

const NEXT = {
  idle: ['declared'],
  declared: ['acknowledged', 'canceled'],
  acknowledged: ['informed', 'canceled'],
  informed: ['vectored', 'canceled'],
  vectored: ['fieldInSight', 'canceled'],
  fieldInSight: ['handedOff', 'canceled'],
  handedOff: ['landed'],
  landed: ['closed'],
  canceled: ['closed'],
  closed: [],
};

export class EmergencyFlow {
  /**
   * pb: phrasebook; ac: { reg, prefix, description, voice, souls, fuelMinutes };
   * opts.urgency: true for PAN-PAN instead of MAYDAY; opts.nature: "engine failure", "rough running engine".
   */
  constructor(pb, ac, { urgency = false, nature = 'engine failure', intentions = 'looking for a place to land' } = {}) {
    this.pb = pb; this.ac = ac;
    this.urgency = urgency; this.nature = nature; this.intentions = intentions;
    this.state = 'idle';
    this.history = ['idle'];
    this.squawk = urgency ? null : '7700';
  }
  can(next) { return NEXT[this.state].includes(next); }
  go(next) {
    if (!this.can(next)) throw new Error(`emergency: cannot go from ${this.state} to ${next}`);
    this.state = next; this.history.push(next);
  }
  facility() { return this.pb.approachName ?? say.words('any station'); }

  /** Pilot declares. flight: { position, altFt, trackTrue } */
  declare(flight) {
    this.go('declared');
    this.flight = flight;
    const pb = this.pb, ac = this.ac;
    const rel = pb.relative(flight.position);
    const position = say.join(rel.distance, rel.direction, 'of', pb.airportName);
    return [pb.call(this.urgency ? 'emergency.panpan' : 'emergency.mayday', ac, {
      facility: this.facility(), callsign: pb.cs(ac), nature: say.words(this.nature), position,
      altitude: say.altitude(flight.altFt), intentions: say.words(this.intentions),
    }, { priority: 3 })];
  }

  /** Controller acknowledges and asks for souls on board and fuel remaining. */
  acknowledge() {
    this.go('acknowledged');
    return [this.pb.call('emergency.ack', null, { callsign: this.pb.cs(this.ac), facility: this.facility() }, { priority: 3 })];
  }

  /** Pilot answers souls and fuel (fuel in time, JO 7110.65 10-2-1). */
  inform() {
    this.go('informed');
    const souls = this.ac.souls ?? 1, fuelMin = this.ac.fuelMinutes ?? 90;
    return [this.pb.call('emergency.info', this.ac, { souls: say.join(say.count(souls), souls === 1 ? 'soul' : 'souls'), fuel: fuelTime(fuelMin), callsignShort: this.pb.cs(this.ac, true) }, { priority: 3 })];
  }

  /** Controller points to the nearest field (the home field or a nearby one) and gives a heading. */
  vector(flight = this.flight) {
    this.go('vectored');
    this.flight = flight;
    const pb = this.pb, loc = pb.loc;
    const fields = [{ callName: loc.airport.callName, position: loc.airport.position }, ...loc.nearbyFields];
    let best = null;
    for (const f of fields) {
      const d = distanceNm(flight.position, f.position);
      if (!best || d < best.d) best = { f, d };
    }
    this.nearest = best.f;
    const brgTrue = bearingDeg(flight.position, best.f.position);
    const mag = Math.round(trueToMagnetic(brgTrue, loc.airport.magVarWest) / 5) * 5 || 360;
    const turn = turnBetween(flight.trackTrue ?? 0, brgTrue) >= 0 ? 'right' : 'left';
    this.headingMag = mag;
    const calls = [];
    if (this.squawk) calls.push(pb.call('emergency.squawk', null, { callsign: pb.cs(this.ac, true), squawk: say.squawk(this.squawk) }, { priority: 3 }));
    calls.push(pb.call('emergency.vector', null, {
      callsign: pb.cs(this.ac, true), nearestName: pb.place(best.f.callName), clock: say.clock(clockOf(flight.trackTrue ?? 0, brgTrue)),
      distance: say.miles(best.d), turnDir: say.words(turn), heading: say.heading(mag),
    }, { priority: 3 }));
    calls.push(pb.call('emergency.vectorReadback', this.ac, {
      turnDirCap: say.words(turn === 'left' ? 'Left' : 'Right'), heading: say.heading(mag), callsignShort: pb.cs(this.ac, true),
    }, { priority: 3 }));
    return calls;
  }

  fieldInSight() {
    this.go('fieldInSight');
    return [this.pb.call('emergency.fieldInSight', this.ac, { callsignShort: this.pb.cs(this.ac, true) }, { priority: 3 })];
  }

  /** Controller lets the pilot go to the field's CTAF; the pilot warns local traffic there. */
  handOff(end) {
    this.go('handedOff');
    const pb = this.pb;
    const calls = [pb.call('emergency.handoff', null, { callsign: pb.cs(this.ac, true), nearestName: pb.place(this.nearest.callName) }, { priority: 3 })];
    if (end && this.nearest.callName === pb.loc.airport.callName) calls.push(pb.emergencyLanding(this.ac, end, this.nature));
    return calls;
  }

  landed() {
    this.go('landed');
    return [this.pb.call('emergency.downSafe', this.ac, { facility: this.facility(), callsignShort: this.pb.cs(this.ac, true) })];
  }

  close() {
    const was = this.state;
    this.go('closed');
    return was === 'landed' ? [this.pb.call('emergency.closing', null, { callsignShort: this.pb.cs(this.ac, true) })] : [];
  }

  cancel(destination) {
    this.go('canceled');
    const pb = this.pb;
    return [
      pb.call('emergency.cancel', this.ac, { facility: this.facility(), callsignShort: pb.cs(this.ac, true), destination: pb.place(destination ?? pb.loc.airport.callName) }),
      pb.call('emergency.cancelAck', null, { callsignShort: pb.cs(this.ac, true), squawk: say.squawk('1200') }),
    ];
  }

  /** The whole happy path in order, for demos: returns [{ state, calls }]. */
  script(flight, end) {
    return [
      ['declared', () => this.declare(flight)], ['acknowledged', () => this.acknowledge()], ['informed', () => this.inform()],
      ['vectored', () => this.vector(flight)], ['fieldInSight', () => this.fieldInSight()], ['handedOff', () => this.handOff(end)],
      ['landed', () => this.landed()], ['closed', () => this.close()],
    ].map(([state, fn]) => ({ state, calls: fn() }));
  }
}

/** Fuel remaining in time: 45 -> "forty five minutes", 90 -> "one hour thirty minutes". */
export function fuelTime(minutes) {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60), r = m % 60;
  const parts = [];
  if (h) parts.push(say.count(h), h === 1 ? 'hour' : 'hours');
  if (r || !h) parts.push(say.count(r), r === 1 ? 'minute' : 'minutes');
  return say.join(parts);
}
