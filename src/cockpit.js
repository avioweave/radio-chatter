// Cockpit callouts and warnings. Aircraft-specific: a basic trainer has a stall warning horn and nothing that
// talks; a glass-cockpit single may add traffic and terrain voices and an autopilot disconnect tone; an advanced
// (retractable, autopilot, approach-capable) airplane adds a gear warning and altitude callouts. Everything is
// generic: no particular avionics product is modeled.
//
// Tones are synthesized by audio.js ({ type: 'tone', id }); voices are calls (templates.js "cockpit.*").

import * as say from './speak.js';

export const COCKPIT_FEATURES = {
  basic: { stallHorn: true },
  glass: { stallHorn: true, trafficVoice: true, terrainVoice: true, autopilotTone: true, altitudeAlert: true, airspaceVoice: true },
  advanced: { stallHorn: true, trafficVoice: true, terrainVoice: true, autopilotTone: true, autopilotVoice: true, altitudeAlert: true,
    airspaceVoice: true, gearHorn: true, altitudeCallouts: true },
};

/** Does this cockpit profile have a feature? Lets a sim fit warnings only to planes that would have them. */
export function hasFeature(profile, feature) { return Boolean(COCKPIT_FEATURES[profile]?.[feature]); }

export class CockpitWatcher {
  constructor(pb, profile = 'basic') {
    this.pb = pb;
    this.profile = profile;
    this.f = COCKPIT_FEATURES[profile] || COCKPIT_FEATURES.basic;
    this.last = new Map();
    this.prev = {};
  }
  ready(id, now, gap) {
    const t = this.last.get(id);
    if (t !== undefined && now - t < gap) return false;
    this.last.set(id, now);
    return true;
  }
  /**
   * state: { ias, stallKt, aglFt, vsFpm, onGround, gearDown, powerIdle, apEngaged, altFt, selectedAltFt,
   *          minimumsFt (AGL, on an approach), traffic: [{ clock, relAltFt, nm }], terrainClearanceFt }
   * Returns a list of outputs: { type: 'tone', id } or calls.
   */
  update(s, now) {
    const out = [];
    const pb = this.pb;
    const v = (id) => pb.call(id, null, {});
    // Stall warning: sounds a little before the stall (FAA-H-8083-3: 5-10 knots above).
    if (this.f.stallHorn && !s.onGround && s.ias !== undefined && s.stallKt && s.ias < s.stallKt + 5 && this.ready('stall', now, 900)) {
      out.push({ type: 'tone', id: 'stall-horn' });
    }
    if (this.f.gearHorn && !s.onGround && s.gearDown === false && (s.powerIdle || (s.aglFt ?? 9999) < 500) && this.ready('gear', now, 3000)) {
      out.push({ type: 'tone', id: 'gear-horn' });
    }
    if (this.f.autopilotTone && this.prev.apEngaged && s.apEngaged === false) {
      out.push({ type: 'tone', id: 'autopilot-disconnect' });
      if (this.f.autopilotVoice) out.push(v('cockpit.autopilot'));
    }
    if (this.f.altitudeAlert && s.selectedAltFt !== undefined && s.altFt !== undefined) {
      const dev = Math.abs(s.altFt - s.selectedAltFt), prevDev = this.prev.altDev;
      if (prevDev !== undefined && prevDev > 1000 && dev <= 1000 && this.ready('alt', now, 10000)) out.push({ type: 'tone', id: 'altitude-alert' });
      this.prev.altDev = dev;
    }
    if (this.f.trafficVoice) {
      for (const t of s.traffic || []) {
        if (t.nm <= 2 && Math.abs(t.relAltFt) <= 1000 && this.ready(`traffic-${t.id ?? t.clock}`, now, 20000)) {
          out.push(pb.call('cockpit.traffic', null, {
            clock: say.clock(t.clock),
            highLow: say.words(t.relAltFt > 300 ? 'high' : t.relAltFt < -300 ? 'low' : 'same altitude'),
            distance: say.miles(Math.max(1, t.nm)),
          }));
        }
      }
    }
    if (this.f.terrainVoice && !s.onGround && s.terrainClearanceFt !== undefined) {
      if (s.terrainClearanceFt < 300 && (s.vsFpm ?? 0) < -500 && this.ready('pullup', now, 3000)) out.push(v('cockpit.terrainPullUp'));
      else if (s.terrainClearanceFt < 500 && this.ready('terrain', now, 8000)) out.push(v('cockpit.terrainCaution'));
    }
    if (this.f.altitudeCallouts && !s.onGround && s.aglFt !== undefined && this.prev.aglFt !== undefined) {
      if (this.prev.aglFt > 500 && s.aglFt <= 500) out.push(v('cockpit.fiveHundred'));
      if (s.minimumsFt && this.prev.aglFt > s.minimumsFt && s.aglFt <= s.minimumsFt) out.push(v('cockpit.minimums'));
    }
    this.prev.apEngaged = s.apEngaged;
    this.prev.aglFt = s.aglFt;
    return out;
  }
}
