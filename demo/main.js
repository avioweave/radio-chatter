// Demo: a pretend airport with live chatter. Everything place-specific comes from the selected location pack.
import {
  VERSION, loadLocation, validateLocation, createPhrasebook, createScheduler, createRng, ChatterAudio, vocabularySet,
  favoredRunway, EmergencyFlow, AirspaceMonitor, airspaceCalls, eventCalls, dropRun, Instructor, CockpitWatcher,
  estimateDuration, geo, RADIO_ROLES,
} from '../src/index.js';
import { Scene } from './scene.js';

const params = new URLSearchParams(location.search);
const SPEED = Math.max(0.1, Number(params.get('speed')) || 1);   // sim time multiplier (tests)
const SEED = Number(params.get('seed')) || (Date.now() % 100000);
const $ = (id) => document.getElementById(id);
const VOCAB = vocabularySet();
const fmtMhz = (f) => (Number.isInteger(f) ? f.toFixed(1) : String(f));

const state = {
  loc: null, pb: null, sched: null, rng: null, audio: new ChatterAudio({ baseUrl: 'audio/' }), sound: false,
  tuned: null, player: null, me: null, transcript: [], pending: [], talking: new Map(), monitor: null, instructor: null,
  cockpit: null, mode: 'pattern', event: null, faultsUntil: 0, emergency: null, packId: null, error: '',
  heardCount: 0, played: 0, lastTick: 0,
};
const scene = new Scene($('scene'));
const simNow = () => performance.now() * SPEED;

// ---------------------------------------------------------------- location packs
async function loadPacks() {
  const idx = await (await fetch('locations/index.json')).json();
  const sel = $('location');
  sel.innerHTML = '';
  for (const p of idx.packs) sel.append(new Option(p.title, p.id));
  const want = params.get('location') || idx.packs.find((p) => p.default)?.id || idx.packs[0].id;
  sel.value = want;
  await usePack(want);
}

async function usePack(id, raw = null) {
  try {
    raw ??= await (await fetch(`locations/${id}/location.json`)).json();
    const errs = validateLocation(raw);
    if (errs.length) throw new Error(errs.slice(0, 3).join('; '));
    const loc = loadLocation(raw);
    state.packId = id;
    await state.audio.usePack({ baseUrl: id ? `locations/${id}/voices/` : null, names: loc.names });
    setup(loc);
    status(`${loc.title}${loc.fictional ? '' : ' (real data, not for navigation)'}`);
  } catch (e) {
    status(`Could not load that location: ${e.message}`, true);
  }
}

function setup(loc) {
  state.loc = loc;
  state.rng = createRng(SEED);
  state.pb = createPhrasebook(loc, { rng: state.rng, vocabulary: VOCAB, nameClips: state.audio.nameClips() });
  const dur = (call) => (state.audio.manifest ? state.audio.duration(call) * 1000 : estimateDuration(call));
  const now = new Date();
  state.sched = createScheduler({ loc, pb: state.pb, rng: state.rng, density: $('density').value, durationOf: dur,
    startMs: simNow(), localMinutes: params.has('hour') ? Number(params.get('hour')) * 60 : now.getHours() * 60 + now.getMinutes() });
  state.sched.on(onTransmission);
  state.sched.on(followUp);
  state.me = { id: 'me', reg: `N${state.rng.int(100, 999)}DW`, prefix: 'November', description: 'high-wing', cockpit: 'glass',
    patternKt: 80, voice: 'am_michael', souls: 2, fuelMinutes: 75 };
  state.monitor = new AirspaceMonitor(loc.airspace, { magVarWest: loc.airport.magVarWest });
  state.instructor = new Instructor(state.pb, { minGapMs: 8000 });
  state.cockpit = new CockpitWatcher(state.pb, state.me.cockpit);
  state.transcript = []; state.pending = []; state.talking.clear();
  $('transcript').innerHTML = '';
  state.mode = 'pattern'; state.event = null; state.emergency = null;
  buildPattern();
  state.player = { position: state.path[0], altFt: loc.airport.elevationFt, heading: state.end.headingTrue, s: 0, leg: 'upwind', onFrequency: false };
  buildFreqs();
  tune(loc.frequencies.ctaf);
  scene.view = null;
  info();
}

function buildPattern() {
  const loc = state.loc;
  const end = favoredRunway(loc, state.sched.weather.wind);
  state.end = end;
  const other = end.runway.ends.find((e) => e !== end);
  const A = end.threshold || loc.airport.position, B = other.threshold || geo.destination(A, end.headingTrue, end.runway.lengthFt / 6076);
  const h = end.headingTrue, side = end.pattern === 'left' ? h - 90 : h + 90;
  const p1 = geo.destination(B, h, 0.6), p2 = geo.destination(p1, side, 0.8);
  const p4 = geo.destination(A, h + 180, 0.9), p3 = geo.destination(p4, side, 0.8);
  state.path = [A, p1, p2, p3, p4];
  state.legs = ['upwind', 'crosswind', 'downwind', 'base', 'final'];
  scene.patternPath = state.path;
}

// ---------------------------------------------------------------- radio panel
function buildFreqs() {
  const f = state.loc.frequencies;
  const list = [
    [f.ctaf, f.unicom && f.unicom === f.ctaf ? 'CTAF / Unicom' : 'CTAF'],
    ...(f.unicom && f.unicom !== f.ctaf ? [[f.unicom, 'Unicom']] : []),
    ...(f.awos ? [[f.awos.mhz, f.awos.type]] : []),
    ...(f.approach ? [[f.approach.mhz, f.approach.callName]] : []),
    ...state.loc.events.map((e) => [e.mhz, e.callName]),
    [121.5, 'Guard (always on)'],
  ];
  const box = $('freqs');
  box.innerHTML = '';
  for (const [mhz, name] of list) {
    const b = document.createElement('button');
    b.setAttribute('role', 'radio');
    b.dataset.mhz = mhz;
    b.innerHTML = `<span class="mhz">${fmtMhz(mhz)}</span><span class="name"></span>`;
    b.querySelector('.name').textContent = name;
    b.addEventListener('click', () => tune(mhz));
    box.append(b);
  }
}

function tune(mhz) {
  state.tuned = mhz;
  for (const b of $('freqs').children) b.setAttribute('aria-checked', String(Number(b.dataset.mhz) === mhz));
  state.sched?.setPlayer({ tunedMhz: mhz });
}

// ---------------------------------------------------------------- transmissions
function onTransmission(tx) {
  const c = tx.call;
  const guard = c.channel === 121.5;
  if (c.speaker?.id === 'me') tx = { ...tx, player: true };
  const heard = tx.player || c.channel === 'cockpit' || c.channel === 'intercom' || c.channel === state.tuned || guard;
  state.pending.push({ ...tx, heard });
}

function flushPending(now) {
  state.pending.sort((a, b) => a.start - b.start);
  while (state.pending.length && state.pending[0].start <= now) {
    const tx = state.pending.shift();
    state.talking.set(tx.call.speaker?.id, tx.end);
    if (tx.heard) { state.heardCount++; playTx(tx); }
    addRow(tx);
  }
}

function playTx(tx) {
  if (!state.sound) return;
  state.played++;
  state.audio.play(tx.call).catch(() => {});
}

function addRow(tx, extra = '') {
  const c = tx.call;
  if (!tx.heard && !$('show-all').checked) { state.transcript.push({ ...summary(tx), shown: false }); return; }
  const li = document.createElement('li');
  li.className = [tx.player ? 'player' : '', c.role, tx.heard ? '' : 'other', extra].join(' ');
  const t = new Date(Date.now());
  const ch = typeof c.channel === 'number' ? fmtMhz(c.channel) : c.channel;
  li.innerHTML = `<div class="meta">${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}:${String(t.getSeconds()).padStart(2, '0')}<div>${ch}</div></div><div><div class="who"></div><div class="text"></div></div>`;
  li.querySelector('.who').textContent = whoLabel(tx);
  li.querySelector('.text').textContent = c.text;
  const box = $('transcript');
  const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 30;
  box.append(li);
  while (box.children.length > 200) box.firstChild.remove();
  if (atBottom) box.scrollTop = box.scrollHeight;
  state.transcript.push({ ...summary(tx), shown: true });
}

const summary = (tx) => ({ kind: tx.call.kind, role: tx.call.role, channel: tx.call.channel, text: tx.call.text, heard: tx.heard, player: Boolean(tx.player) });
function whoLabel(tx) {
  const c = tx.call;
  if (tx.player) return 'You';
  return { pilot: 'Pilot', unicom: 'Unicom', awos: 'Automated weather', approach: 'Approach', guard: 'Guard', event: 'Event coordinator', cockpit: 'Cockpit', instructor: 'Instructor' }[c.role] || c.role;
}

/** The player keys the mic; waits for a free channel (a few tries) like a real pilot would. */
function playerSay(call, tries = 16) {
  const r = state.sched.playerTransmit(call);
  if (r.ok) {
    const t = state.instructor.onPlayerCall(call.text, simNow());
    if (t) state.sched.inject([t]);
    return true;
  }
  if (tries > 0) setTimeout(() => playerSay(call, tries - 1), 600 / SPEED);
  return false;
}

// ---------------------------------------------------------------- player flight
function stepPlayer(dt) {
  const p = state.player, loc = state.loc;
  const kt = state.mode === 'bust' || state.mode === 'return' ? 110 : 80;
  const step = (kt / 3600) * dt;
  if (state.mode === 'pattern') {
    let i = Math.floor(p.s) % 5, a = state.path[i], b = state.path[(i + 1) % 5];
    const legLen = geo.distanceNm(a, b);
    p.s += step / Math.max(0.05, legLen);
    i = Math.floor(p.s) % 5; a = state.path[i]; b = state.path[(i + 1) % 5];
    const f = p.s - Math.floor(p.s);
    p.position = geo.destination(a, geo.bearingDeg(a, b), geo.distanceNm(a, b) * f);
    p.heading = geo.bearingDeg(a, b);
    const pat = loc.airport.patternAltitudeFt, el = loc.airport.elevationFt;
    p.altFt = [el + (pat - el) * f * 0.8, el + (pat - el) * (0.8 + 0.2 * f), pat, pat - (pat - el) * 0.4 * f, pat - (pat - el) * (0.4 + 0.6 * f)][i];
    const leg = state.legs[i];
    if (leg !== p.leg) { p.leg = leg; onLeg(leg); }
  } else if (state.mode === 'bust' || state.mode === 'return' || state.mode === 'emergency') {
    const target = state.mode === 'bust' ? null : state.path[4];
    if (target) p.heading = geo.bearingDeg(p.position, target);
    p.position = geo.destination(p.position, p.heading, step);
    if (state.mode === 'emergency') p.altFt = Math.max(loc.airport.elevationFt + 600, p.altFt - dt * 10);
    if (target && geo.distanceNm(p.position, target) < 0.3) { state.mode = 'pattern'; p.s = 4; p.leg = 'final'; onLeg('final'); }
  }
  p.aglFt = p.altFt - loc.airport.elevationFt;
  state.sched.setPlayer({ aircraft: state.me, position: p.position, altFt: p.altFt, aglFt: p.aglFt, trackTrue: p.heading,
    leg: state.mode === 'pattern' ? p.leg : null, runway: state.end.id });
}

function onLeg(leg) {
  if (state.mode !== 'pattern') return;
  if ($('auto-announce').checked && ['downwind', 'base', 'final'].includes(leg)) {
    playerSay(state.pb.leg(state.me, state.end, leg, 'touch and go'));
  }
}

function flightState(now) {
  const p = state.player, loc = state.loc;
  const faults = now < state.faultsUntil;
  const target = { upwind: 75, crosswind: 75, downwind: 85, base: 75, final: 68 }[p.leg] || 80;
  return {
    phase: state.mode === 'pattern' ? (p.leg === 'upwind' ? 'climb' : 'pattern') : 'cruise',
    leg: state.mode === 'pattern' && p.leg !== 'upwind' ? p.leg : null,
    ias: target + (faults && p.leg === 'final' ? 7 : 0), targetIas: target,
    altFt: p.altFt + (faults && p.leg === 'downwind' ? 160 : 0), aglFt: p.aglFt,
    bankDeg: faults && p.leg === 'base' ? 38 : 20, slip: faults && p.leg === 'upwind' ? 0.6 : 0, powerHigh: p.leg === 'upwind',
    beforeLandingDone: !faults, flapsDeg: 0, stallKt: 48, onGround: false, apEngaged: false,
  };
}

// ---------------------------------------------------------------- actions
const ACTIONS = {
  emergency() {
    const loc = state.loc, pb = state.pb, sched = state.sched;
    if (!loc.frequencies.approach) return status('This location has no approach frequency for the emergency.', true);
    if (state.mode === 'emergency') return;
    // Put the player out of the pattern a few miles away, then run the script with believable pauses.
    const p = state.player;
    state.mode = 'emergency';
    p.position = geo.destination(loc.airport.position, state.rng.range(0, 360), 7);
    p.altFt = loc.airport.elevationFt + 3500;
    p.heading = geo.bearingDeg(loc.airport.position, p.position);
    tune(loc.frequencies.approach.mhz);
    const em = state.emergency = new EmergencyFlow(pb, state.me, { nature: 'engine failure', intentions: 'looking for a place to land' });
    const flight = { position: p.position, altFt: p.altFt, trackTrue: p.heading };
    const t0 = simNow();
    const at = (s) => t0 + s * 1000;
    sched.inject(em.declare(flight), { at: at(0) });
    sched.inject(em.acknowledge(), { at: at(1) });
    sched.inject(em.inform(), { at: at(2) });
    sched.inject(em.vector(flight), { at: at(3) });
    sched.inject(em.fieldInSight(), { at: at(30) });
    const hand = em.handOff(state.end);
    sched.inject(hand.slice(0, 1), { at: at(31) });
    setTimeout(() => tune(loc.frequencies.ctaf), 40000 / SPEED);
    if (hand[1]) sched.inject(hand.slice(1), { at: at(44) });
    setTimeout(() => { if (state.emergency === em) { tune(loc.frequencies.approach.mhz); sched.inject([...em.landed(), ...em.close()]); setTimeout(() => tune(loc.frequencies.ctaf), 12000 / SPEED); } }, 110000 / SPEED);
    p.heading = geo.bearingDeg(p.position, state.path[4]);
  },

  airspace() {
    const loc = state.loc;
    const kinds = new Set(['restricted', 'prohibited', 'sfra', 'tfr', 'moa', 'warning', 'alert']);
    const areas = loc.airspace.filter((a) => kinds.has(a.kind));
    if (!areas.length) return status('This location has no restricted-type airspace to bust.', true);
    const p = state.player;
    // Nearest area by boundary distance from the field; start 5 nm outside it, heading in.
    let best = null;
    for (const a of areas) {
      const r = geoCenter(a);
      const brg = geo.bearingDeg(loc.airport.position, r);
      for (let d = 0; d < 80; d += 0.5) {
        const q = geo.destination(loc.airport.position, brg, d);
        if (insideArea(a, q)) { if (!best || d < best.d) best = { a, d, brg }; break; }
      }
    }
    if (!best) return;
    state.mode = 'bust';
    p.position = geo.destination(loc.airport.position, best.brg, Math.max(0, best.d - 5));
    p.heading = best.brg;
    p.altFt = Math.min(best.a.ceilingFt - 500, Math.max(best.a.floorFt + 1500, loc.airport.elevationFt + 3000));
    state.monitor = new AirspaceMonitor(loc.airspace, { magVarWest: loc.airport.magVarWest });
    status(`Heading for ${best.a.callName}${state.player.onFrequency ? '' : ' (not on flight following: the warning comes on guard)'}`);
  },

  drop() {
    const loc = state.loc, ev = loc.events[0];
    if (!ev) return status('This location has no target drop event.', true);
    state.event = { ...ev, drops: [] };
    tune(ev.mhz);
    const pb = state.pb, c = eventCalls(pb, ev), sched = state.sched;
    const pilots = [state.sched.spawn()?.ac, state.me, state.sched.spawn()?.ac].filter(Boolean);
    const t0 = simNow();
    sched.inject([c.brief()], { at: t0 });
    pilots.forEach((ac, i) => {
      const spread = 60;
      const impact = geo.destination(ev.target, state.rng.range(0, 360), Math.abs(gauss(state.rng)) * spread / 6076);
      const run = dropRun(pb, ev, ac, impact, ev.runHeadingTrue);
      sched.inject(run.calls, { at: t0 + (8 + i * 22) * 1000 });
      setTimeout(() => state.event?.drops.push(impact), (14 + i * 22) * 1000 / SPEED);
    });
  },

  instructor() {
    state.faultsUntil = simNow() + 120000;
    state.instructor.lastByRule.clear();
    if (state.mode !== 'pattern') { state.mode = 'pattern'; state.player.s = 1.5; }
    status('Instructor watching: you will fly a sloppy lap (fast, high, steep bank, no checklist).');
  },

  fuel() { if (state.loc.frequencies.unicom || state.loc.frequencies.ctaf) { tune(state.loc.frequencies.unicom ?? state.loc.frequencies.ctaf); playerSay(state.pb.fuelRequest(state.me)); } },
  advisory() { tune(state.loc.frequencies.unicom ?? state.loc.frequencies.ctaf); playerSay(state.pb.advisoryRequest(state.me, state.player.position)); },
  windcheck() { tune(state.loc.frequencies.ctaf); playerSay(state.pb.windCheckAsk(state.me)); },
  following() {
    const f = state.loc.frequencies.approach;
    if (!f) return status('This location has no approach frequency.', true);
    tune(f.mhz);
    state.followStep = 'request';
    playerSay(state.pb.approachRequest(state.me));
  },
};

// Flight-following replies drive the player's next call.
function followUp(tx) {
  const k = tx.call.kind, pb = state.pb;
  if (k === 'approach.goAhead' && state.followStep === 'request') {
    state.followStep = 'details';
    const dest = state.loc.nearbyFields[0]?.callName || state.loc.airport.callName;
    setTimeout(() => playerSay(pb.approachDetails(state.me, state.player.position, Math.max(state.player.altFt, 3500), dest)), 1500 / SPEED);
  } else if (k === 'approach.squawk' && state.followStep === 'details') {
    state.followStep = 'readback';
    setTimeout(() => playerSay(pb.approachReadback(state.me, state.sched.player.squawk)), 1200 / SPEED);
  } else if (k === 'approach.radarContact') {
    state.followStep = 'done';
    state.player.onFrequency = true;
    state.sched.setPlayer({ onFrequency: true });
  }
}

function geoCenter(a) {
  if (a.shape.type === 'circle') return a.shape.center;
  const n = a.shape.points.length;
  return { lat: a.shape.points.reduce((s, p) => s + p.lat, 0) / n, lon: a.shape.points.reduce((s, p) => s + p.lon, 0) / n };
}
function insideArea(a, q) {
  if (a.shape.type === 'circle') return geo.distanceNm(a.shape.center, q) <= a.shape.radiusNm;
  const proj = geo.projector(q);
  return geo.insidePolygon({ x: 0, y: 0 }, a.shape.points.map((p) => proj.toXY(p)));
}
function gauss(rng) { return Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng()); }

// ---------------------------------------------------------------- loop
let lastSec = 0;
function tick() {
  const now = simNow();
  const dt = Math.min(2, (now - (state.lastTick || now)) / 1000);
  state.lastTick = now;
  if (state.loc) {
    stepPlayer(dt);
    state.sched.advance(now);
    flushPending(now);
    if (now - lastSec >= 1000) {
      lastSec = now;
      const fs = flightState(now);
      const coach = state.instructor.update(fs, now);
      if (coach) state.sched.inject([coach]);
      for (const o of state.cockpit.update(fs, now)) { if (o.type === 'tone') { if (state.sound) state.audio.tone(o.id); } else state.sched.inject([o]); }
      const p = state.player;
      for (const alert of state.monitor.update({ position: p.position, altFt: p.altFt, aglFt: p.aglFt, trackTrue: p.heading, groundSpeedKt: 110 }, now)) {
        state.sched.inject(airspaceCalls(state.pb, { ...state.me, altFt: p.altFt }, alert, { onFrequency: p.onFrequency, cockpit: state.me.cockpit }));
        if (state.mode === 'bust') {
          const turn = alert.escapeTrue;
          setTimeout(() => { if (state.mode === 'bust') { state.player.heading = turn; setTimeout(() => { if (state.mode === 'bust') state.mode = 'return'; }, 40000 / SPEED); } }, 6000 / SPEED);
        }
      }
      info();
    }
    const tuned = state.tuned;
    $('tx-light').classList.toggle('on', state.sched.busy(tuned, now));
    const talking = new Set([...state.talking].filter(([, end]) => end > now).map(([id]) => id));
    const traffic = state.sched.agents.map((ag) => agentPos(ag, now)).filter(Boolean);
    scene.draw({ loc: state.loc, player: state.player, traffic, talking, event: state.event, playerTalking: talking.has('me') });
  }
  requestAnimationFrame(tick);
}

function agentPos(ag, now) {
  const plan = ag.plan;
  let i = 0;
  while (i + 1 < plan.length && plan[i + 1].at <= now) i++;
  const a = plan[i]?.from, b = plan[i + 1]?.from;
  if (!a) return null;
  if (plan[0].at > now) return null;
  let pos = a.position, heading = 0;
  if (b) {
    const f = Math.min(1, (now - plan[i].at) / Math.max(1, plan[i + 1].at - plan[i].at));
    const d = geo.distanceNm(a.position, b.position);
    heading = geo.bearingDeg(a.position, b.position);
    pos = geo.destination(a.position, heading, d * f);
  }
  return { id: ag.ac.id, position: pos, heading, nm: geo.distanceNm(state.loc.airport.position, pos) };
}

function info() {
  const loc = state.loc, w = state.sched.weather;
  const f = loc.frequencies;
  $('info').textContent = `${loc.airport.name} (${loc.airport.ident}) · CTAF ${fmtMhz(f.ctaf)} · wind ${String(w.wind.dir).padStart(3, '0')}° ${w.wind.speed} kt · runway ${state.end.id} in use · ` +
    `${state.sched.agents.length} other aircraft · you: ${state.mode === 'pattern' ? state.player.leg : state.mode}, ${Math.round(state.player.altFt)} ft`;
}

function status(msg, err = false) { $('status').textContent = msg; $('status').classList.toggle('error', err); state.error = err ? msg : ''; }

// ---------------------------------------------------------------- wiring
$('version').textContent = `v${VERSION}`;
$('start').addEventListener('click', async () => {
  state.sound = !state.sound;
  $('start').textContent = state.sound ? 'Mute' : 'Start sound';
  $('start').setAttribute('aria-pressed', String(state.sound));
  if (state.sound) { const ctx = state.audio.context(); await ctx?.resume?.(); }
});
$('volume').addEventListener('input', (e) => { state.audio.volume = +e.target.value; if (state.audio.master) state.audio.master.gain.value = +e.target.value; });
$('static').addEventListener('input', (e) => { state.audio.staticLevel = +e.target.value; });
$('density').addEventListener('change', () => setup(state.loc));
$('location').addEventListener('change', (e) => usePack(e.target.value));
$('location-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const raw = JSON.parse(await file.text());
    const errs = validateLocation(raw);
    if (errs.length) return status(`That location.json has problems: ${errs.slice(0, 3).join('; ')}`, true);
    await usePack(null, raw);
  } catch (err) { status(`Could not read that file: ${err.message}`, true); }
});
for (const b of document.querySelectorAll('[data-act]')) b.addEventListener('click', () => ACTIONS[b.dataset.act]());
addEventListener('resize', () => { scene.view = null; });

window.radioChatter = {
  state, ACTIONS, tune, usePack, VERSION,
  get ready() { return Boolean(state.loc); },
};

await state.audio.load();
await loadPacks();
requestAnimationFrame(tick);
