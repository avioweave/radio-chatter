// The ambient scheduler: times believable background calls on every frequency.
//
// - Each frequency is one channel: only one transmission at a time, with a human gap between calls
//   (responses follow faster than new calls). Nothing ever overlaps.
// - Ambient aircraft follow simple plans (pattern work, arrivals, departures) and announce each step.
//   Their calls wait for a free channel; a position report that can't get out in time is dropped, as a real
//   pilot would skip a stale call.
// - Density follows the location's traffic level, with quiet stretches when nobody new shows up.
// - It reacts to the player: the player's calls take the channel (or are "stepped on" when it is busy), and
//   UNICOM, approach and other pilots answer what the player said.
// - Everything runs on a clock you pass in (milliseconds), so tests can run hours in a moment.
//
//   const s = createScheduler({ loc, pb, rng });
//   s.advance(nowMs)  -> transmissions that started since the last call: [{ call, start, end, heard }]

import { createRng } from './rng.js';
import { makeAircraft } from './traffic.js';
import { favoredRunway, isAttended } from './location.js';
import { destination, distanceNm, radioRangeNm, magneticToTrue } from './geo.js';
import { awosBroadcast, randomWeather } from './weather.js';

export const DENSITY = {
  quiet: { maxAircraft: 1, spawnMeanMs: 12 * 60000, lullChance: 0.5 },
  normal: { maxAircraft: 2, spawnMeanMs: 6 * 60000, lullChance: 0.35 },
  busy: { maxAircraft: 4, spawnMeanMs: 150000, lullChance: 0.15 },
};

/** Rough spoken length of a call in ms: keying the mic plus about 0.3 s per word. */
export function estimateDuration(call) {
  let words = 0;
  for (const t of call.tokens) words += t.startsWith('p-') ? t.split('-').length - 1 : 1;
  return Math.round(500 + words * 310);
}

export function createScheduler({ loc, pb, rng = createRng(7), density = loc.traffic.density, durationOf = estimateDuration,
  startMs = 0, localMinutes = 10 * 60, weather = null, gapMs = [1200, 3500], replyGapMs = [500, 1400], staleMs = 25000 } = {}) {
  const dens = DENSITY[density] || DENSITY.normal;
  const channels = new Map();   // mhz -> { busyUntil }
  const queue = [];             // pending groups { channel, earliest, latest, calls, reply }
  const agents = [];
  const used = new Set();
  const log = [];
  let wx = weather || randomWeather(rng, { prevailingDir: loc.airport.prevailingWindDir ?? 270, elevationFt: loc.airport.elevationFt });
  let player = null;
  let nextSpawn = startMs + rng.range(5000, 40000);
  let lullUntil = 0;
  let now = startMs;
  let awosNext = startMs;
  const listeners = [];
  const approachState = new Map(); // player id -> step

  const chan = (mhz) => { if (!channels.has(mhz)) channels.set(mhz, { busyUntil: -Infinity }); return channels.get(mhz); };
  const end = () => favoredRunway(loc, wx.wind);
  const minutesNow = () => (localMinutes + Math.floor((now - startMs) / 60000)) % 1440;

  /** Queue calls to go out back to back on their channel. opts: { at, latest, reply } */
  function enqueue(calls, { at = now, latest = at + staleMs, reply = false } = {}) {
    const list = (Array.isArray(calls) ? calls : [calls]).filter(Boolean);
    if (!list.length) return;
    queue.push({ channel: list[0].channel, earliest: at, latest, calls: list, reply });
  }

  function heard(call, from) {
    if (!player || player.tunedMhz === undefined) return false;
    if (call.channel === 'cockpit' || call.channel === 'intercom') return true;
    if (call.channel !== player.tunedMhz) return false;
    if (!from || !player.position) return true;
    const range = radioRangeNm(Math.max(10, player.aglFt ?? 0), Math.max(10, from.aglFt ?? 0)) + 3;
    return distanceNm(player.position, from.position) <= range;
  }

  function start(call, t, from) {
    const dur = durationOf(call);
    const c = chan(call.channel);
    c.busyUntil = t + dur;
    const tx = { call, start: t, end: t + dur, heard: heard(call, from) };
    log.push(tx);
    for (const fn of listeners) fn(tx);
    return tx;
  }

  // ---- ambient aircraft plans ------------------------------------------------------------------------
  function legTimes(ac) {
    const k = 90 / (ac.patternKt || 90);
    return { up: 60000 * k, cross: 35000 * k, down: 75000 * k, base: 35000 * k, final: 45000 * k, roll: 40000 };
  }

  function spawn() {
    if (agents.length >= dens.maxAircraft) return;
    const ac = makeAircraft(loc, rng, used);
    const e = end();
    const plan = [];
    let t = now;
    const T = legTimes(ac);
    const here = { position: loc.airport.position, aglFt: 0 };
    const kind = rng.weighted([[3, 'local'], [3, 'arrival'], [2, 'departure'], [1, 'windcheck'], [loc.traffic.parachuteOps ? 1 : 0, 'jump']]);
    const pos = (agl, brg = 0, nm = 1) => ({ position: nm ? destination(loc.airport.position, brg, nm) : loc.airport.position, aglFt: agl });
    const patternAgl = loc.airport.patternAltitudeFt - loc.airport.elevationFt;
    const laps = (n, intent) => {
      for (let i = 0; i < n; i++) {
        const last = i === n - 1;
        const how = last ? 'full stop' : intent;
        plan.push({ at: t += T.cross, from: pos(patternAgl, e.headingTrue + 180, 1.2), calls: () => [pb.leg(ac, e, 'downwind', how)], leg: 'downwind' });
        plan.push({ at: t += T.down, from: pos(patternAgl * 0.7, e.headingTrue + 180, 1.8), calls: () => [pb.leg(ac, e, 'base')], leg: 'base' });
        plan.push({ at: t += T.base, from: pos(500, e.headingTrue + 180, 1.2), calls: () => [pb.leg(ac, e, 'final', how)], leg: 'final' });
        t += T.final;
        if (!last) t += T.up;
      }
    };
    if (kind === 'local' || kind === 'departure') {
      if (rng.chance(0.25) && loc.frequencies.unicom) {
        plan.push({ at: t, from: here, calls: () => [pb.radioCheck(ac)], reply: () => (isAttended(loc, minutesNow()) ? [pb.radioCheckReply(ac)] : []) });
        t += rng.range(20000, 60000);
      }
      plan.push({ at: t, from: here, calls: () => [pb.taxi(ac, e)] });
      t += rng.range(3, 6) * 60000; // taxi and run-up
      if (kind === 'local') {
        plan.push({ at: t, from: here, calls: () => [pb.departing(ac, e)] });
        t += T.up;
        laps(rng.int(1, 3), rng.pick(['touch and go', 'touch and go', 'low approach']));
        plan.push({ at: t += T.roll, from: here, calls: () => [pb.clear(ac, e)] });
      } else {
        const dir = rng.range(0, 360), alt = Math.round((loc.airport.elevationFt + rng.int(25, 55) * 100) / 500) * 500 + 500;
        plan.push({ at: t, from: here, calls: () => [pb.departingTo(ac, e, dir, alt)] });
      }
    } else if (kind === 'arrival') {
      const brg = rng.range(0, 360);
      const where = destination(loc.airport.position, brg, rng.range(8, 11));
      const alt = Math.round((loc.airport.elevationFt + rng.int(20, 35) * 100) / 500) * 500 + 500;
      const from = { position: where, aglFt: alt - loc.airport.elevationFt };
      if (rng.chance(0.35) && loc.frequencies.unicom) {
        plan.push({ at: t, from, calls: () => [pb.advisoryRequest(ac, where)], reply: () => (isAttended(loc, minutesNow())
          ? [pb.advisory(ac, wx.wind, end(), { altimeter: wx.altimeter, trafficCount: agents.length - 1 })] : []) });
        t += rng.range(30000, 70000);
      }
      if (loc.landmarks.length && rng.chance(0.4)) {
        const lm = rng.pick(loc.landmarks);
        plan.push({ at: t, from: { position: lm.position, aglFt: alt - loc.airport.elevationFt }, calls: () => [pb.inboundLandmark(ac, e, lm, alt)] });
      } else {
        plan.push({ at: t, from, calls: () => [pb.inbound(ac, e, where, alt)] });
      }
      t += rng.range(3, 5) * 60000;
      if (rng.chance(0.3) && loc.frequencies.unicom && loc.airport.fuel.length) {
        plan.push({ at: t - 60000, from, calls: () => [pb.fuelRequest(ac)], reply: () => (isAttended(loc, minutesNow()) ? [pb.fuelReply(ac)] : []) });
      }
      t -= T.cross;
      laps(1, 'full stop');
      plan.push({ at: t += T.roll, from: here, calls: () => [pb.clear(ac, e)] });
    } else if (kind === 'jump') {
      // A jump plane over the field warns traffic before the jumpers leave.
      const alt = Math.round((loc.airport.elevationFt + 9500) / 500) * 500;
      plan.push({ at: t, from: { position: loc.airport.position, aglFt: alt - loc.airport.elevationFt }, calls: () => [pb.parachute(ac, alt)] });
    } else {
      // Someone passing by wants a wind check; a pilot on the ground answers.
      const where = destination(loc.airport.position, rng.range(0, 360), rng.range(4, 9));
      plan.push({ at: t, from: { position: where, aglFt: 2500 }, calls: () => [pb.windCheckAsk(ac)], reply: () => {
        const other = agents.find((a) => a.ac !== ac) || { ac: makeAircraft(loc, rng, used) };
        return [pb.windCheckReply(other.ac, ac, wx.wind, end()), pb.thanks(ac)];
      } });
    }
    agents.push({ ac, plan, step: 0, kind, leg: null });
  }

  function runAgents() {
    for (const ag of agents) {
      while (ag.step < ag.plan.length && ag.plan[ag.step].at <= now) {
        const st = ag.plan[ag.step++];
        ag.leg = st.leg ?? ag.leg;
        ag.from = st.from;
        // Give way to a player on final for the same runway: extend downwind instead of turning base.
        let calls = st.calls();
        if (st.leg === 'base' && player?.leg === 'final' && player?.runway === end().id) {
          calls = [pb.extend(ag.ac, end())];
          for (const later of ag.plan.slice(ag.step)) later.at += 45000;
        }
        const group = { channel: calls[0]?.channel, earliest: st.at, latest: st.at + staleMs, calls, reply: false, from: st.from, then: st.reply };
        if (group.channel !== undefined) queue.push(group);
      }
    }
    for (let i = agents.length - 1; i >= 0; i--) {
      const ag = agents[i];
      if (ag.step >= ag.plan.length && now > ag.plan[ag.plan.length - 1].at + 60000) { agents.splice(i, 1); used.delete(ag.ac.reg); }
    }
  }

  function runAwos() {
    const awos = loc.frequencies.awos;
    if (!awos) return;
    if (now < awosNext || chan(awos.mhz).busyUntil > now) return;
    if (!queue.some((g) => g.channel === awos.mhz)) {
      const parts = awosBroadcast({ airportName: pb.airportName, elevationFt: loc.airport.elevationFt, type: awos.type, channel: awos.mhz }, wx);
      queue.push({ channel: awos.mhz, earliest: now, latest: Infinity, calls: parts, reply: true, awos: true });
      awosNext = now + 1000;
    }
  }

  /** Start whatever can start now. Returns the transmissions started. */
  function dispatch() {
    const started = [];
    queue.sort((a, b) => (b.calls[0].priority - a.calls[0].priority) || (a.earliest - b.earliest));
    for (let i = 0; i < queue.length; i++) {
      const g = queue[i];
      if (g.earliest > now) continue;
      if (now > g.latest) { queue.splice(i--, 1); continue; } // stale: dropped
      const c = chan(g.channel);
      const gap = g.reply ? rng.range(...replyGapMs) : rng.range(...gapMs);
      if (c.busyUntil + (g.awos ? 600 : gap) > now) continue;
      // A higher-priority group waiting on the same channel goes first.
      queue.splice(i--, 1);
      let t = Math.max(now, c.busyUntil + (g.awos ? 600 : gap));
      g.calls.forEach((call, k) => {
        if (k > 0) t = chan(call.channel).busyUntil + (g.awos ? 600 : rng.range(...replyGapMs));
        started.push(start(call, t, k === 0 ? g.from : null));
      });
      if (g.then) {
        const more = g.then();
        if (more.length) queue.push({ channel: more[0].channel, earliest: chan(more[0].channel).busyUntil, latest: Infinity, calls: more, reply: true });
      }
    }
    return started;
  }

  function maybeSpawn() {
    if (now < nextSpawn) return;
    if (now < lullUntil) { nextSpawn = lullUntil; return; }
    spawn();
    nextSpawn = now + -Math.log(1 - rng()) * dens.spawnMeanMs;
    if (rng.chance(dens.lullChance)) lullUntil = now + rng.range(2, 7) * 60000;
  }

  const api = {
    loc, pb,
    get now() { return now; },
    get weather() { return wx; },
    set weather(w) { wx = w; },
    get agents() { return agents; },
    get log() { return log; },
    get queue() { return queue; },
    on(fn) { listeners.push(fn); return () => listeners.splice(listeners.indexOf(fn), 1); },
    busy(mhz, at = now) { return chan(mhz).busyUntil > at; },
    busyUntil(mhz) { return chan(mhz).busyUntil; },

    /** Move the clock forward; returns transmissions started (all frequencies, with `heard` for the player). */
    advance(t) {
      const started = [];
      // Step in 250 ms slices so calls start at believable times even with big jumps.
      while (now < t) {
        now = Math.min(t, now + 250);
        maybeSpawn();
        runAgents();
        runAwos();
        started.push(...dispatch());
      }
      return started;
    },

    /** Tell the scheduler where the player is: { position, altFt, aglFt, onGround, trackTrue, tunedMhz, leg, runway, id } */
    setPlayer(p) { player = { ...(player || {}), ...p }; },
    get player() { return player; },

    /**
     * The player keys the mic. Returns { ok: true, tx } or { ok: false, blocked: true } when someone else is
     * talking (in real life both would be garbled). Others react to what the player said.
     */
    playerTransmit(call) {
      if (chan(call.channel).busyUntil > now) return { ok: false, blocked: true, until: chan(call.channel).busyUntil };
      const tx = start(call, now, player);
      tx.player = true;
      react(call, tx.end);
      return { ok: true, tx };
    },

    /** Queue scripted calls (emergency, event, coaching) to go out in order as soon as their channel allows. */
    inject(calls, { at = now, latest = Infinity } = {}) { enqueue(calls, { at, latest, reply: true }); },
    spawn() { const before = agents.length; spawn(); return agents.length > before ? agents[agents.length - 1] : null; },
  };

  function react(call, after) {
    const me = player?.aircraft;
    if (!me) return;
    const attended = isAttended(loc, minutesNow());
    const reply = (calls, delay = 0) => queue.push({ channel: calls[0].channel, earliest: after + delay, latest: Infinity, calls, reply: true });
    switch (call.kind) {
      case 'unicom.advisoryRequest': if (attended) reply([pb.advisory(me, wx.wind, end(), { altimeter: wx.altimeter, trafficCount: agents.length })]); break;
      case 'unicom.fuelRequest': if (attended) reply([pb.fuelReply(me)]); break;
      case 'unicom.carRequest': if (attended) reply([pb.carReply(me)]); break;
      case 'unicom.parkingRequest': if (attended) reply([pb.parkingReply(me)]); break;
      case 'unicom.radioCheck': if (attended) reply([pb.radioCheckReply(me)]); break;
      case 'traffic.windCheckAsk': {
        const other = agents.find((a) => a.from && (a.from.aglFt ?? 0) < 50) || agents[0];
        if (other) reply([pb.windCheckReply(other.ac, me, wx.wind, end())]);
        break;
      }
      case 'approach.request': if (loc.frequencies.approach) { approachState.set(me.id, 'details'); reply([pb.approachGoAhead(me)]); } break;
      case 'approach.details': if (approachState.get(me.id) === 'details') {
        const code = String(rng.int(1, 7)) + rng.int(0, 7) + rng.int(0, 7) + rng.int(0, 7);
        approachState.set(me.id, 'squawk'); player.squawk = code;
        reply([pb.approachSquawk(me, code, wx.altimeter)]);
      } break;
      case 'approach.readback': if (approachState.get(me.id) === 'squawk') {
        approachState.set(me.id, 'contact'); player.onFrequency = true;
        reply([pb.radarContact(me, player.position, player.altFt ?? 3000)], 4000);
      } break;
      default:
        if (/^ctaf\.(downwind|base|final)$/.test(call.kind)) {
          const rwy = call.meta?.runway;
          const using = end().id;
          const inPattern = agents.filter((a) => a.leg && a.step < a.plan.length);
          if (rwy && rwy !== using && inPattern.length) reply([pb.wrongRunway(me, inPattern[0].ac, end())], 800);
          else if (inPattern.length && rng.chance(0.7)) reply([pb.inSight(inPattern[0].ac, me, call.meta.leg)], 600);
        }
    }
  }

  return api;
}
