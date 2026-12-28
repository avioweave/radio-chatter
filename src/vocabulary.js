// The core clip list: every word and fixed phrase the core can say, and which voices need each one.
// Place names are NOT here: they come from a location pack (its voices/ folder) or are spoken word by word,
// with unknown words spelled letter by letter.

import { TEMPLATES, variants } from './templates.js';
import { phrasesOf, literalWordsOf } from './template.js';
import { PHONETIC, DIGIT_WORDS, COUNT_WORDS } from './speak.js';
import { VOICES, ROLE_VOICES } from './voices.js';

// Words the speak.js helpers and the call builders put into slots.
export const SLOT_WORDS = [
  'point', 'thousand', 'hundred', 'flight', 'level', 'zulu', 'at', 'gusts', 'calm', 'variable', 'oclock', 'mile', 'miles',
  'minus', 'and', 'half', 'quarter', 'quarters', 'left', 'right', 'center', 'north', 'northeast', 'east', 'southeast',
  'south', 'southwest', 'west', 'northwest', 'high', 'low', 'same', 'altitude', 'hour', 'hours', 'minute', 'minutes',
  'long', 'short', 'soul', 'souls', 'board', 'full', 'stop', 'touch', 'go', 'approach', 'remaining', 'in', 'the', 'pattern', 'departing', 'to',
  'climbing', 'for', 'downwind', 'base', 'final', 'crosswind', 'no', 'reported', 'traffic', 'aircraft', 'one', 'of', 'any',
  'station', 'engine', 'failure', 'rough', 'running', 'looking', 'a', 'place', 'land', 'lead', 'jet', 'unleaded', 'auto',
  'fuel', 'main', 'ramp', 'sky', 'clear', 'below', 'ceiling', 'few', 'clouds', 'scattered', 'broken', 'overcast',
  'hit', 'bullseye', 'ring', 'inner', 'outer', 'lightning', 'distant', 'thunderstorm', 'fog', 'mist', 'haze', 'rain',
  'snow', 'drizzle', 'smoke', 'parachute', 'jumping', 'birds', 'deer', 'vicinity', 'airport', 'oil', 'pressure', 'smoke',
  'electrical', 'fire', 'cabin', 'passenger', 'sick', 'low', 'lost', 'ice', 'icing', 'alternator', 'partial', 'power', 'loss',
  // generic aircraft words for callsign prefixes and descriptions (no model names)
  'november', 'experimental', 'helicopter', 'glider', 'high-wing', 'low-wing', 'twin', 'biplane', 'taildragger',
  'light-sport', 'jump', 'plane', 'motorglider', 'gyroplane', 'single', 'retractable', 'trainer', 'tow',
  // ramp words packs commonly use for parking
  'north', 'south', 'east', 'west', 'transient', 'self', 'serve', 'pump', 'tie', 'downs', 'hangar', 'row', 'apron', 'terminal',
];

// Slot words only one ground role ever says: rendered for that role's voice alone (keeps the clip set small).
export const ROLE_ONLY_WORDS = {
  awos: ['sky', 'clear', 'below', 'ceiling', 'few', 'clouds', 'scattered', 'broken', 'overcast', 'minus', 'gusts', 'calm', 'variable',
    'half', 'quarter', 'quarters', 'lightning', 'distant', 'thunderstorm', 'fog', 'mist', 'haze', 'rain', 'snow', 'drizzle', 'smoke',
    'birds', 'deer', 'vicinity'],
  event: ['hit', 'bullseye', 'ring', 'inner', 'outer'],
};

export const LETTER_TOKENS = 'abcdefghijklmnopqrstuvwxyz'.split('').map((c) => `l-${c}`);

/** Spoken text for a word token when it differs from the token (what the speech model reads). */
export const SAY_AS = {
  niner: '[Niner](/nˈInəɹ/)',
  oclock: "o'clock",
  vfr: 'V F R',
  'x-ray': 'X-ray',
  juliett: 'Juliet',
  quebec: '[Quebec](/kəbˈɛk/)',
  unicom: 'Unicom',
  'high-wing': 'high wing',
  'low-wing': 'low wing',
  'light-sport': 'light sport',
  a: 'a',
  ...Object.fromEntries('abcdefghijklmnopqrstuvwxyz'.split('').map((c) => [`l-${c}`, c.toUpperCase() + '.'])),
};

const ALL_VOICES = VOICES.map((v) => v.id);
const voicesForRole = (role) => (role === 'pilot' ? ALL_VOICES : [ROLE_VOICES[role]]);

/**
 * { words: Map<id, { say, voices:Set }>, phrases: Map<id, { text, say, voices:Set, roles:Set }> }
 * Words are needed by every voice (slots can hold them in any call); phrases only by the voices of the roles
 * whose templates use them.
 */
export function coreVocabulary() {
  const words = new Map();
  const phrases = new Map();
  const addWord = (w, voices = ALL_VOICES) => {
    if (!w) return;
    if (!words.has(w)) words.set(w, { say: SAY_AS[w] ?? w, voices: new Set() });
    for (const v of voices) words.get(w).voices.add(v);
  };
  const roleOnly = new Map(Object.entries(ROLE_ONLY_WORDS).flatMap(([role, ws]) => ws.map((w) => [w, role])));
  for (const w of Object.values(PHONETIC)) addWord(w);
  DIGIT_WORDS.forEach((_, d) => addWord(String(d)));
  for (const w of COUNT_WORDS) addWord(w);
  for (const w of SLOT_WORDS) addWord(w, roleOnly.has(w) ? voicesForRole(roleOnly.get(w)) : ALL_VOICES);
  for (const t of LETTER_TOKENS) addWord(t);
  for (const [kind, entry] of Object.entries(TEMPLATES)) {
    for (const tmpl of variants(kind)) {
      // Literal template words: only the voices of the role that says the template.
      for (const w of literalWordsOf(tmpl)) addWord(w, voicesForRole(entry.role));
      for (const p of phrasesOf(tmpl)) {
        const cur = phrases.get(p.id) || { text: p.text, say: p.text, voices: new Set(), roles: new Set() };
        cur.roles.add(entry.role);
        for (const v of voicesForRole(entry.role)) cur.voices.add(v);
        phrases.set(p.id, cur);
      }
    }
  }
  // Digit tokens speak as words.
  DIGIT_WORDS.forEach((w, d) => { words.get(String(d)).say = SAY_AS[w] ?? w; });
  return { words, phrases };
}

/** Set of every clip id in the core (for placeName spelling decisions and coverage tests). */
export function vocabularySet() {
  const v = coreVocabulary();
  return new Set([...v.words.keys(), ...v.phrases.keys()]);
}
