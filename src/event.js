// Target drop events: aircraft drop a marker (a sack of flour, a ball) on a ground target while an
// event coordinator on a temporary frequency calls the results. The event itself (name, frequency, target,
// rings) comes from the location pack; this core only knows "a target and some scoring rings".
// The coordinator never clears anyone for anything: it reports the field is clear and calls the score.

import * as say from './speak.js';
import { projector } from './geo.js';

const FT_PER_NM = 6076.12;

/**
 * Score an impact against the event target. Returns { feet, ring (name or null), bullseye, longShort, side }
 * runHeadingTrue: the direction of the drop run, so "long" means past the target and "right" is the run's right.
 */
export function scoreDrop(event, impact, runHeadingTrue = 270) {
  const proj = projector(event.target);
  const p = proj.toXY(impact);
  const ft = Math.hypot(p.x, p.y) * FT_PER_NM;
  const rings = [...event.rings].sort((a, b) => a.radiusFt - b.radiusFt);
  const ring = rings.find((r) => ft <= r.radiusFt) || null;
  const h = (runHeadingTrue * Math.PI) / 180;
  const along = p.x * Math.sin(h) + p.y * Math.cos(h);  // + = past the target
  const across = p.x * Math.cos(h) - p.y * Math.sin(h); // + = right of the run
  return { feet: Math.round(ft), ring: ring ? ring.name : null, bullseye: ring === rings[0], longShort: along >= 0 ? 'long' : 'short', side: across >= 0 ? 'right' : 'left' };
}

/** Round distances the way a person on a field would: 3 -> 3, 37 -> 35, 143 -> 140. */
export function roughFeet(ft) {
  if (ft < 10) return Math.max(1, Math.round(ft));
  if (ft < 100) return Math.round(ft / 5) * 5;
  return Math.round(ft / 10) * 10;
}

/** Calls for one event. */
export function eventCalls(pb, event) {
  const eventName = pb.place(event.callName);
  const coordinator = pb.place(event.coordinatorCallName);
  const opt = { eventMhz: event.mhz };
  return {
    brief: () => pb.call('event.brief', null, { eventName, coordinator, runFrom: say.compass((event.runHeadingTrue ?? 270) + 180) }, opt),
    oneMile: (ac) => pb.call('event.oneMile', ac, { coordinator, callsign: pb.cs(ac) }, opt),
    ready: (ac) => pb.call('event.ready', null, { coordinator, callsignShort: pb.cs(ac, true) }, opt),
    away: (ac) => pb.call('event.away', ac, { callsignShort: pb.cs(ac, true) }, opt),
    next: (ac) => pb.call('event.next', null, { callsignShort: pb.cs(ac, true) }, opt),
    /** The result call for a scored drop. */
    result: (ac, score) => {
      const feet = say.count(roughFeet(score.feet));
      if (score.bullseye) return pb.call('event.bullseye', null, { callsignShort: pb.cs(ac, true), feet }, { ...opt, meta: { score } });
      if (score.ring) return pb.call('event.hit', null, { callsignShort: pb.cs(ac, true), feet, ring: say.words(score.ring) }, { ...opt, meta: { score } });
      return pb.call('event.miss', null, { callsignShort: pb.cs(ac, true), feet, longShort: say.words(score.longShort), side: say.words(score.side) }, { ...opt, meta: { score } });
    },
  };
}

/** One complete drop run as a call list: one mile, ready, away, result. */
export function dropRun(pb, event, ac, impact, runHeadingTrue = event.runHeadingTrue ?? 270) {
  const c = eventCalls(pb, event);
  const score = scoreDrop(event, impact, runHeadingTrue);
  return { score, calls: [c.oneMile(ac), c.ready(ac), c.away(ac), c.result(ac, score)] };
}
