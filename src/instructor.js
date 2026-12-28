// Instructor coaching: a flight instructor in the right seat watching the flight state and the radio calls.
// Standards come from the FAA Airplane Flying Handbook (FAA-H-8083-3): stabilized approach airspeed, coordination
// (ball centered, right rudder in high-power climbs), pattern altitude, bank angles in the pattern, checklist use,
// taxi speed and wind-corrected control positions; radio advice follows AIM 4-1-9.
//
// state: { phase: 'ground'|'taxi'|'takeoff'|'climb'|'pattern'|'cruise'|'landed', leg: 'crosswind'|'downwind'|'base'|'final'|null,
//          ias, targetIas, altFt, aglFt, bankDeg, slip (ball offset -1..1, + = ball right), powerHigh, flapsDeg, flapLimitKt,
//          groundSpeedKt, centerlineFt, crosswindKt, controlsSetForWind, runupDone, beforeLandingDone, carbHeatOn,
//          powerIdle, carbureted, stable, landingQuality: 'good'|'hard'|null }

import * as say from './speak.js';

const RULES = [
  // ---- on the ground
  { id: 'taxiSpeed', gap: 20000, when: (s) => s.phase === 'taxi' && s.groundSpeedKt > 15, call: (pb) => pb.call('coach.taxiSpeed', null, {}) },
  { id: 'windTaxi', gap: 45000, when: (s) => s.phase === 'taxi' && (s.crosswindKt ?? 0) >= 8 && s.controlsSetForWind === false, call: (pb) => pb.call('coach.windTaxi', null, {}) },
  { id: 'runup', gap: 60000, when: (s) => s.phase === 'takeoff' && s.runupDone === false, call: (pb) => pb.call('coach.runup', null, {}), priority: 3 },
  // ---- coordination
  { id: 'rightRudder', gap: 15000, when: (s) => (s.phase === 'takeoff' || s.phase === 'climb') && s.powerHigh && (s.slip ?? 0) > 0.3, call: (pb) => pb.call('coach.rightRudder', null, {}), priority: 2 },
  { id: 'leftRudder', gap: 20000, when: (s) => s.phase !== 'ground' && s.phase !== 'taxi' && (s.slip ?? 0) < -0.4, call: (pb) => pb.call('coach.leftRudder', null, {}) },
  // ---- airspeed
  { id: 'fast', gap: 15000, when: (s) => isApproach(s) && s.targetIas && s.ias - s.targetIas >= 5,
    call: (pb, s) => pb.call('coach.fast', null, { knots: say.count(Math.round(s.ias - s.targetIas)) }), priority: 2 },
  { id: 'slow', gap: 12000, when: (s) => isApproach(s) && s.targetIas && s.targetIas - s.ias >= 5,
    call: (pb, s) => pb.call('coach.slow', null, { knots: say.count(Math.round(s.targetIas - s.ias)) }), priority: 3 },
  { id: 'flapSpeed', gap: 20000, when: (s) => s.flapsDeg > 0 && s.flapLimitKt && s.ias > s.flapLimitKt, call: (pb) => pb.call('coach.flapSpeed', null, {}), priority: 3 },
  // ---- pattern
  { id: 'patternAlt', gap: 20000, when: (s, loc) => s.phase === 'pattern' && (s.leg === 'downwind' || s.leg === 'crosswind') && Math.abs(s.altFt - loc.airport.patternAltitudeFt) >= 100,
    call: (pb, s, loc) => {
      const dev = Math.round((s.altFt - loc.airport.patternAltitudeFt) / 10) * 10;
      return pb.call(dev > 0 ? 'coach.high' : 'coach.low', null, { feet: say.count(Math.abs(dev)), patternAltitude: say.altitude(loc.airport.patternAltitudeFt) });
    } },
  { id: 'bank', gap: 15000, when: (s) => s.phase === 'pattern' && Math.abs(s.bankDeg ?? 0) > 30, call: (pb) => pb.call('coach.bank', null, {}), priority: 2 },
  { id: 'checklist', gap: 90000, when: (s) => s.phase === 'pattern' && (s.leg === 'base' || s.leg === 'final') && s.beforeLandingDone === false, call: (pb) => pb.call('coach.checklist', null, {}), priority: 2 },
  { id: 'carbHeat', gap: 90000, when: (s) => s.carbureted && s.powerIdle && s.carbHeatOn === false && s.phase === 'pattern', call: (pb) => pb.call('coach.carbHeat', null, {}) },
  { id: 'goAround', gap: 30000, when: (s) => s.leg === 'final' && s.stable === false && (s.aglFt ?? 9999) < 300, call: (pb) => pb.call('coach.goAround', null, {}), priority: 4 },
  { id: 'centerline', gap: 15000, when: (s) => (s.phase === 'takeoff' || s.phase === 'landed') && Math.abs(s.centerlineFt ?? 0) > 15, call: (pb) => pb.call('coach.centerline', null, {}) },
  // ---- praise (rarer, but it matters)
  { id: 'goodLanding', gap: 120000, when: (s) => s.phase === 'landed' && s.landingQuality === 'good', call: (pb) => pb.call('coach.goodLanding', null, {}) },
  { id: 'goodSpeed', gap: 180000, when: (s) => s.leg === 'final' && s.targetIas && Math.abs(s.ias - s.targetIas) <= 2 && (s.aglFt ?? 9999) < 200, call: (pb) => pb.call('coach.goodSpeed', null, {}) },
];

const isApproach = (s) => s.phase === 'pattern' && (s.leg === 'base' || s.leg === 'final' || s.leg === 'downwind');

export const COACH_RULES = RULES.map((r) => r.id);

export class Instructor {
  /** opts.minGapMs: the instructor never talks more often than this (a good CFI doesn't nag). */
  constructor(pb, { minGapMs = 6000, checkRadio = true } = {}) {
    this.pb = pb;
    this.checkRadio = checkRadio;
    this.minGapMs = minGapMs;
    this.lastSaid = -Infinity;
    this.lastByRule = new Map();
    this.legsAnnounced = new Set();
    this.leg = null;
  }

  /** Watch the flight; returns at most one coaching call. */
  update(s, now) {
    // Missed radio call: a new leg started and the player did not announce it within a while.
    // AIM 4-1-9 asks for downwind, base and final; crosswind is optional.
    if (s.leg !== this.leg) {
      const missed = this.leg;
      this.leg = s.leg;
      if (!s.leg) this.legsAnnounced.clear();
      if (this.checkRadio && s.phase === 'pattern' && ['downwind', 'base', 'final'].includes(missed) && !this.legsAnnounced.has(missed) && this.ok('announce', now, 30000)) {
        return this.say(this.pb.call('coach.announce', null, { leg: say.words(missed) }), now);
      }
    }
    if (now - this.lastSaid < this.minGapMs) return null;
    const loc = this.pb.loc;
    const due = RULES.filter((r) => r.when(s, loc) && this.ready(r, now)).sort((a, b) => (b.priority ?? 1) - (a.priority ?? 1));
    if (!due.length) return null;
    const r = due[0];
    this.lastByRule.set(r.id, now);
    return this.say(r.call(this.pb, s, loc), now);
  }

  /** Check a radio call the player made (its transcript); returns coaching or null. */
  onPlayerCall(text, now) {
    const t = String(text).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    for (const leg of ['crosswind', 'downwind', 'base', 'final']) if (t.includes(leg)) this.legsAnnounced.add(leg);
    if (t.includes('active runway') && this.ok('activeRunway', now, 60000)) return this.say(this.pb.call('coach.activeRunway', null, {}), now);
    const name = this.pb.loc.airport.callName.toLowerCase();
    if (t.includes('traffic') && !(t.startsWith(name) && t.endsWith(name)) && this.ok('airportName', now, 120000)) {
      return this.say(this.pb.call('coach.airportName', null, {}), now);
    }
    return null;
  }

  ready(rule, now) {
    const t = this.lastByRule.get(rule.id);
    return t === undefined || now - t >= rule.gap;
  }
  ok(id, now, gap) {
    const t = this.lastByRule.get(id);
    if (t !== undefined && now - t < gap) return false;
    this.lastByRule.set(id, now);
    return true;
  }
  say(call, now) { this.lastSaid = now; return call; }
}
