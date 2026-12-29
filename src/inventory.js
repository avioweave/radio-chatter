// The core clip inventory: which sentences the speech model reads ("carriers") and which runs of words are cut out
// of them as clips. Clips are cut from speech read in context, so a clip like "left downwind runway" or the digit
// "two" from the middle of a callsign has the rhythm and pitch it has in a real transmission.
//
//   coreInventory() -> { carriers: [{ id, parts, cuts }], clips: Map(clipId -> { words, at, voices }) }
//
// parts: what the model reads, in order: { tok, say } words and { p: ',' } punctuation.
// cuts:  { id, from, to, key, at, whole } - parts[from..to) become clip `id`, which covers the tokens `key`.
//        whole = a fixed phrase ([[...]] in a template) or a name: cut with its own lead-in/out trimmed.
//
// Template carriers are the templates themselves, filled with made-up sample values (no real places). Slots whose
// values come from a small fixed list (left/right, full stop/touch and go ...) are filled with each value in turn and
// cut together with the words around them; other slots (callsigns, numbers, names) are not cut from templates: they
// get their own carriers (runway designators, altitudes, distances, wind, digits and phonetic letters inside a
// sequence, and single words as a last resort).

import { TEMPLATES, variants } from './templates.js';
import * as say from './speak.js';
import { PHONETIC, DIGIT_WORDS, COUNT_WORDS } from './speak.js';
import { VOICES, ROLE_VOICES } from './voices.js';
import { SLOT_WORDS, ROLE_ONLY_WORDS, SAY_AS } from './vocabulary.js';
import { phraseId } from './template.js';

const ALL_VOICES = VOICES.map((v) => v.id);
const voicesForRole = (role) => (role === 'pilot' ? ALL_VOICES : [ROLE_VOICES[role]]);

/** What the speech model reads for a token. */
export function sayOf(tok) {
  if (/^[0-9]$/.test(tok)) return SAY_AS[DIGIT_WORDS[+tok]] ?? DIGIT_WORDS[+tok];
  return SAY_AS[tok] ?? tok;
}

/** Clip id (file name) for a run of tokens in one form. */
export function clipId(key, at = 'any') {
  const base = key.join('_');
  return at === 'mid' ? `${base}~m` : at === 'end' ? `${base}~e` : base;
}

// ---- Template slots -------------------------------------------------------------------------------------------
// Slots with a small fixed set of values: each value is a mini template (may hold other slots). `kind.slot` keys win.
export const SLOT_CHOICES = {
  side: ['left', 'right'],
  intent: ['full stop', 'touch and go', 'low approach'],
  otherLeg: ['downwind', 'base', 'final', 'crosswind'],
  leg: ['downwind', 'base', 'final'],
  entry: ['the forty five for left downwind', 'the forty five for right downwind'],
  departure: ['remaining in the pattern', 'departing the pattern to the {direction} climbing to {altitude}'],
  trafficNote: ['no reported traffic', '{count} aircraft in the pattern'],
  turnDir: ['left', 'right'],
  turnDirCap: ['Left', 'Right'],
  highLow: ['high', 'low', 'same altitude'],
  longShort: ['long', 'short'],
  nature: ['engine failure', 'rough running engine'],
  intentions: ['looking for a place to land'],
  position: ['{distance} {direction} of {airportName}'],
  facility: ['{approachName}', 'any station'],
  sky: ['sky clear below one two thousand', 'few clouds at {altitude}', 'scattered clouds at {altitude} ceiling {altitude} broken',
    'ceiling {altitude} overcast'],
  fuel: ['one hundred low lead', 'jet a', 'unleaded auto fuel'],
  'emergency.info.fuel': ['{count} minutes', '{count} hour {count} minutes', '{count} hours'],
  souls: ['{count} souls', '{count} soul'],
};

// Made-up sample values for the other slots (never cut from template carriers; no real places).
const pickK = (list, k) => list[k % list.length];
export const SLOT_SAMPLES = {
  airportName: () => say.words('Millbrook'),
  approachName: () => say.words('Millbrook Approach'),
  altimeterSource: () => say.words('Millbrook'),
  landmark: () => say.words('the water tower'),
  destination: () => say.words('Cedar Springs'),
  nearestName: () => say.words('Cedar Springs'),
  nextName: () => say.words('Millbrook Center'),
  areaName: () => say.words('the Ridge restricted area'),
  eventName: () => say.words('Spring Fly In'),
  coordinator: () => say.words('Field Boss'),
  callsign: (k) => say.callsign(pickK(['N123AB', 'N4571K', 'N82TF', 'N6904'], k)),
  otherCallsign: (k) => say.callsign(pickK(['N562CD', 'N31PL', 'N7718'], k)),
  callsignShort: (k) => say.callsign(pickK(['N123AB', 'N4571K', 'N82TF'], k), { short: true }),
  runway: (k) => say.runway(pickK(['28', '9L', '17', '36R'], k)),
  distance: (k) => say.miles(pickK([10, 5, 8, 12], k)),
  direction: (k) => say.compass(pickK([315, 90, 180, 45], k)),
  otherDirection: (k) => say.compass(pickK([0, 270], k)),
  altitude: (k) => say.altitude(pickK([2500, 3500, 1500, 4500], k)),
  otherAltitude: (k) => say.altitude(pickK([3000, 2500], k)),
  densityAltitude: () => say.altitude(3200),
  patternAltitude: () => say.altitude(1700),
  wind: (k) => say.wind(pickK([{ dir: 270, speed: 8 }, { dir: 310, speed: 12, gust: 18 }, { dir: 180, speed: 5 }], k)),
  altimeter: (k) => say.altimeter(pickK([30.02, 29.92, 30.11], k)),
  time: () => say.zulu('1456'),
  visibility: () => say.visibility(10),
  temperature: () => say.temperature(12),
  dewpoint: () => say.temperature(4),
  letter: () => say.letter('C'),
  squawk: () => say.squawk('4521'),
  clock: (k) => say.clock(pickK([2, 10, 11], k)),
  nextFrequency: () => say.frequency(124.65),
  facilityFrequency: () => say.frequency(121.5),
  heading: () => say.heading(240),
  feet: () => say.count(30),
  knots: () => say.count(10),
  count: (k) => say.count(pickK([2, 3, 45], k)),
  ring: () => say.words('inner ring'),
  parking: () => say.words('main ramp'),
  remark: () => say.words('lightning distant west'),
  description: () => say.words('high-wing'),
  otherDescription: () => say.words('low-wing'),
  runFrom: () => say.compass(90),
};

const PIECE = /\{([a-zA-Z][a-zA-Z0-9]*)\}|\[\[([^\]]+)\]\]|([,.!?;:])|([^\s{}[\],.!?;:]+)/g;

function wordParts(text, kind) {
  return say.words(text.replace(/[^A-Za-z0-9' -]/g, ' ')).tokens.map((tok, i) => ({ tok, say: sayOfWord(tok, text, i), kind }));
}
function sayOfWord(tok) { return tok === 'i' ? 'I' : sayOf(tok); }

/** Expand a template into carrier parts. k picks which fixed-list value each slot takes. */
function expand(template, kind, k, depth = 0) {
  const parts = [];
  for (const m of String(template).matchAll(PIECE)) {
    if (m[1]) {
      const choices = SLOT_CHOICES[`${kind}.${m[1]}`] || SLOT_CHOICES[m[1]];
      if (choices && depth < 4) parts.push(...expand(pickK(choices, k), kind, k, depth + 1));
      else {
        const sample = SLOT_SAMPLES[m[1]];
        if (!sample) throw new Error(`inventory: no sample value for slot {${m[1]}} (${kind})`);
        const v = sample(k);
        v.tokens.forEach((tok) => parts.push({ tok, say: sayOfWord(tok), kind: 'var' }));
      }
    } else if (m[2]) {
      const id = phraseId(m[2].trim());
      for (const pm of m[2].matchAll(/([,.!?;:])|([^\s,.!?;:]+)/g)) {
        if (pm[1]) parts.push({ p: pm[1], inPhrase: id });
        else parts.push(...wordParts(pm[2], 'phrase').map((x) => ({ ...x, say: pm[2].replace(/[^A-Za-z0-9'-]/g, ''), phrase: id })));
      }
    } else if (m[3]) parts.push({ p: m[3] });
    else parts.push(...wordParts(m[4], 'lit'));
  }
  return parts;
}

/** Highest number of fixed-list values any slot (also nested) of a template can take. */
function choiceCount(template, kind, depth = 0) {
  let n = 1;
  for (const m of String(template).matchAll(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g)) {
    const choices = SLOT_CHOICES[`${kind}.${m[1]}`] || SLOT_CHOICES[m[1]];
    if (!choices || depth > 3) continue;
    n = Math.max(n, choices.length, ...choices.map((c) => choiceCount(c, kind, depth + 1)));
  }
  return n;
}

/** Cuts for template parts: every run of fixed words between slots/pauses, and every [[phrase]] whole. */
function templateCuts(parts) {
  const cuts = [];
  let i = 0;
  while (i < parts.length) {
    const p = parts[i];
    if (p.phrase) {
      let j = i;
      while (j < parts.length && (parts[j].phrase === p.phrase || parts[j].inPhrase === p.phrase)) j++;
      while (parts[j - 1].p) j--;
      cuts.push({ from: i, to: j, key: [p.phrase], at: 'any', whole: true });
      i = j; continue;
    }
    if (p.kind === 'lit') {
      let j = i;
      while (j < parts.length && parts[j].kind === 'lit') j++;
      const next = parts[j];
      cuts.push({ from: i, to: j, key: parts.slice(i, j).map((x) => x.tok), at: !next || next.p ? 'end' : 'mid' });
      i = j; continue;
    }
    i++;
  }
  return cuts;
}

// ---- Number, letter and word carriers -------------------------------------------------------------------------
// A segment list: { toks, cut: 'run' | 'each' | 'none' } or ',' (a pause). 'run' = one clip, 'each' = one clip per
// token. A clip followed by a pause (or the end) is the 'end' form, otherwise 'mid'.
function segCarrier(segs) {
  const parts = [];
  const cuts = [];
  const flat = segs.map((s) => (s === ',' || s === '.' ? { p: s } : s));
  flat.forEach((s, si) => {
    if (s.p) { parts.push({ p: s.p }); return; }
    const from = parts.length;
    for (const tok of s.toks) parts.push({ tok, say: sayOfWord(tok), kind: s.cut === 'none' ? 'var' : 'lit' });
    const nextIsPause = () => { const n = flat[si + 1]; return !n || Boolean(n.p); };
    if (s.cut === 'run') cuts.push({ from, to: parts.length, key: s.toks, at: s.at || (nextIsPause() ? 'end' : 'mid') });
    if (s.cut === 'each') s.toks.forEach((tok, i) => cuts.push({ from: from + i, to: from + i + 1, key: [tok], at: s.at || (i === s.toks.length - 1 && nextIsPause() ? 'end' : 'mid') }));
  });
  return { parts, cuts };
}

const run = (sp, at) => ({ toks: sp.tokens, cut: 'run', ...(at ? { at } : {}) });
const none = (sp) => ({ toks: typeof sp === 'string' ? say.words(sp).tokens : sp.tokens, cut: 'none' });
const each = (toks) => ({ toks, cut: 'each' });

function batches(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size).flatMap((x, j, a) => [...x, j === a.length - 1 ? '.' : ',']));
  return out;
}

/** Runway numbers 01-36, plus 1-9 without the leading zero (both are written in location packs). */
export function runwayNumbers() {
  const out = [];
  for (let n = 1; n <= 36; n++) out.push(String(n).padStart(2, '0'));
  for (let n = 1; n <= 9; n++) out.push(String(n));
  return out;
}

function numberCarriers() {
  const C = [];
  // Runway numbers, said after "runway": alone before a pause (end), or before left/center/right (mid).
  const rw = [];
  for (const num of runwayNumbers()) {
    rw.push([none('runway'), run(say.digits(num))]);
    rw.push([none('runway'), run(say.digits(num)), run(say.words(['left', 'right', 'center'][(+num) % 3]))]);
  }
  C.push(...batches(rw, 6).map((s) => ({ id: 'runways', segs: s })));
  // Altitudes: "<n> thousand" (mid, before hundreds; end, alone) and "<h> hundred" (end).
  const alt = [];
  for (let n = 1; n <= 17; n++) {
    const th = say.join(say.digits(String(n)), 'thousand');
    alt.push([run(th), run(say.join(say.digits(String((n % 9) + 1)), 'hundred'))]);
    alt.push([run(th)]);
  }
  for (let h = 1; h <= 9; h++) alt.push([none('climbing to'), run(say.join(say.digits(String(h)), 'hundred'))]);
  C.push(...batches(alt, 5).map((s) => ({ id: 'altitudes', segs: s })));
  // Distances: "<n> miles" before a direction (mid) and before a pause (end).
  const dist = [];
  for (let n = 1; n <= 30; n++) { dist.push([run(say.miles(n)), none(say.compass(n * 45))]); if (n <= 20) dist.push([run(say.miles(n))]); }
  C.push(...batches(dist, 6).map((s) => ({ id: 'distances', segs: s })));
  // Clock positions.
  C.push(...batches([...Array(12)].map((_, i) => [none('traffic'), run(say.clock(i + 1))]), 6).map((s) => ({ id: 'clock', segs: s })));
  // Wind: direction (mid, before "at"), "at <speed>" (end, or mid before gusts), "gusts <g>" (end).
  const wind = [];
  for (let i = 0; i < 36; i++) {
    const dir = say.heading((i + 1) * 10);
    const spd = 3 + (i % 33);
    wind.push([none('wind'), run(dir), run(say.join('at', say.digits(String(spd))))]);
  }
  for (let g = 12; g <= 40; g++) wind.push([none('wind'), none(say.heading(((g * 7) % 36 + 1) * 10)), none(say.join('at', say.digits(String(g - 7)))), run(say.join('gusts', say.digits(String(g))))]);
  wind.push([none('wind'), run(say.words('calm'))]);
  for (let s = 3; s <= 6; s++) wind.push([none('wind'), run(say.words('variable')), run(say.join('at', say.digits(String(s))))]);
  C.push(...batches(wind, 4).map((s) => ({ id: 'wind', segs: s })));
  return C;
}

/** Digits and phonetic letters said inside a sequence (callsigns, squawk codes, frequencies). */
function sequenceCarriers() {
  const C = [];
  const L = Object.values(PHONETIC);
  const D = (n) => String(n % 10);
  // Callsigns: prefix + digits + two letters; every letter appears second-to-last (mid) and last (end).
  const prefixes = ['november', 'november', 'experimental', 'november', 'helicopter', 'november', 'glider', 'november'];
  for (let i = 0; i < 26; i++) {
    const a = L[i], b = L[(i + 7) % 26];
    C.push({ id: 'callsigns', segs: [{ toks: [prefixes[i % prefixes.length]], cut: 'run', at: 'mid' }, each([D(i + 1), D(i * 3 + 4), D(i * 7 + 2), a, b]), '.'] });
  }
  // Codes and settings: four digits, every digit appears last (end) and inside (mid); "point" inside frequencies.
  for (let d = 0; d < 10; d++) {
    C.push({ id: 'digits', segs: [none('squawk'), each([D(d + 3), D(d + 6), D(d + 1), D(d)]), ',', none('altimeter'), each([D(d + 2), D(d + 9), D(d + 5), D(d + 7)]), '.'] });
  }
  for (let d = 0; d < 10; d += 2) {
    C.push({ id: 'digits', segs: [none('contact approach on'), each(['1', '2', D(d)]), { toks: ['point'], cut: 'run', at: 'mid' }, each([D(d + 4), D(d + 5)]), '.'] });
  }
  // Letters said alone (ATIS information letter) and the short callsign after a type word.
  return C;
}

/** Single words, read as a short list: the last resort when no longer clip covers a word. */
export function singleWords() {
  const words = new Map(); // tok -> voices
  const add = (w, voices = ALL_VOICES) => { if (!w) return; if (!words.has(w)) words.set(w, new Set()); voices.forEach((v) => words.get(w).add(v)); };
  const roleOnly = new Map(Object.entries(ROLE_ONLY_WORDS).flatMap(([role, ws]) => ws.map((w) => [w, role])));
  for (const w of COUNT_WORDS) add(w);
  for (const w of Object.values(PHONETIC)) add(w);
  for (const w of SLOT_WORDS) add(w, roleOnly.has(w) ? voicesForRole(roleOnly.get(w)) : ALL_VOICES);
  return words;
}

function singleCarriers() {
  const byVoices = new Map();
  for (const [w, vs] of singleWords()) {
    const k = [...vs].sort().join(',');
    if (!byVoices.has(k)) byVoices.set(k, []);
    byVoices.get(k).push(w);
  }
  const C = [];
  for (const [k, ws] of byVoices) {
    for (const segs of batches(ws.map((w) => [{ toks: [w], cut: 'run', at: 'any' }]), 6)) C.push({ id: 'words', segs, voices: k.split(',') });
  }
  return C;
}

/**
 * The whole inventory. carriers: [{ id, parts, cuts: [{ id, from, to, key, at, whole, voices }], voices }].
 * Each clip (voice + id) is cut from the first carrier that has it; later carriers skip it.
 */
export function coreInventory() {
  const carriers = [];
  const clips = new Map(); // clipId -> { words, at, voices:Set }
  const take = (c) => {
    const kept = [];
    for (const cut of c.cuts) {
      const id = cut.whole ? cut.key[0] : clipId(cut.key, cut.at);
      const want = c.voices.filter((v) => !clips.get(id)?.voices.has(v));
      if (!want.length) continue;
      if (!clips.has(id)) clips.set(id, { words: cut.key, at: cut.whole ? 'any' : cut.at, voices: new Set() });
      want.forEach((v) => clips.get(id).voices.add(v));
      kept.push({ ...cut, id, voices: want });
    }
    if (kept.length) carriers.push({ ...c, cuts: kept, voices: [...new Set(kept.flatMap((x) => x.voices))].sort() });
  };
  let n = 0;
  for (const [kind, entry] of Object.entries(TEMPLATES)) {
    variants(kind).forEach((tmpl, vi) => {
      for (let k = 0; k < choiceCount(tmpl, kind); k++) {
        const parts = expand(tmpl, kind, k);
        take({ id: `t${++n}-${kind}.${vi}.${k}`, parts, cuts: templateCuts(parts), voices: voicesForRole(entry.role) });
      }
    });
  }
  for (const c of [...numberCarriers(), ...sequenceCarriers()]) take({ id: `c${++n}-${c.id}`, ...segCarrier(c.segs), voices: ALL_VOICES });
  for (const c of singleCarriers()) take({ id: `c${++n}-${c.id}`, ...segCarrier(c.segs), voices: c.voices });
  return { carriers, clips };
}

/** The text a carrier is read as. */
export function carrierText(parts) {
  let s = '';
  for (const p of parts) s += p.p ? p.p : (s && !s.endsWith(' ') ? ' ' : '') + p.say;
  s = s.replace(/\s+([,.!?;:])/g, '$1').replace(/([,.!?;:])(?=\S)/g, '$1 ');
  if (!/[.!?]$/.test(s)) s = s.replace(/[,;:]$/, '') + '.';
  return s.charAt(0).toUpperCase() + s.slice(1);
}
