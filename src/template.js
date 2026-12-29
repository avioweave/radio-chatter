// The phraseology engine: templates with {slots} become a transcript line plus a list of clip tokens.
//
//   fill('{airportName} traffic, {callsign}, left downwind runway {runway}, {airportName}', slots)
//
// Slot values are spoken values from speak.js ({ text, tokens }) or plain strings (spoken word by word).
// Text inside [[double brackets]] is a fixed phrase: it is shown without the brackets and played from one
// whole-phrase clip ("p-<slug>") so set lines sound natural instead of word by word.
// Templates never contain place names, identifiers or frequencies: those always come from slots, which the
// location pack fills.

import { words } from './speak.js';

const SLOT = /\{([a-zA-Z][a-zA-Z0-9]*)\}/g;
const PHRASE = /\[\[([^\]]+)\]\]/g;

export function phraseId(text) {
  return 'p-' + String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** Slot names a template uses. */
export function slotsOf(template) {
  return [...String(template).matchAll(SLOT)].map((m) => m[1]);
}

/** Fixed phrases in a template, as { id, text }. */
export function phrasesOf(template) {
  return [...String(template).matchAll(PHRASE)].map((m) => ({ id: phraseId(m[1]), text: m[1].trim() }));
}

/** Plain literal words a template speaks outside slots and phrases (the word clips it needs). */
export function literalWordsOf(template) {
  const bare = String(template).replace(PHRASE, ' ').replace(SLOT, ' ');
  return words(bare.replace(/[^A-Za-z0-9' -]/g, ' ')).tokens;
}

/**
 * Fill a template. Throws when a slot is missing, so a broken call never reaches the air half-said.
 * Returns { text, tokens, breaks }: breaks are token positions where the speaker pauses (a comma or a full stop in
 * the template), so the voice player can join the words between them without gaps and pause only there.
 */
export function fill(template, slots = {}) {
  const textParts = [];
  const tokens = [];
  const breaks = new Set();
  const src = String(template);
  // Split into literal / slot / phrase pieces in order.
  const re = /\{([a-zA-Z][a-zA-Z0-9]*)\}|\[\[([^\]]+)\]\]/g;
  let last = 0, m;
  const literal = (s) => {
    if (!s) return;
    textParts.push(s);
    for (const piece of s.split(/([,.!?;:])/)) {
      if (/^[,.!?;:]$/.test(piece)) { if (tokens.length) breaks.add(tokens.length); continue; }
      tokens.push(...words(piece.replace(/[^A-Za-z0-9' -]/g, ' ')).tokens);
    }
  };
  while ((m = re.exec(src))) {
    literal(src.slice(last, m.index));
    if (m[1]) {
      const v = slots[m[1]];
      if (v === undefined || v === null) throw new Error(`template slot {${m[1]}} has no value: ${template}`);
      const sp = typeof v === 'string' || typeof v === 'number' ? words(String(v)) : v;
      textParts.push(sp.text);
      tokens.push(...sp.tokens);
    } else {
      const text = m[2].trim();
      textParts.push(m[2]);
      tokens.push(phraseId(text));
    }
    last = re.lastIndex;
  }
  literal(src.slice(last));
  const text = textParts.join('').replace(/\s+/g, ' ').replace(/\s+([,.!?])/g, '$1').replace(/,\s*,/g, ',').trim();
  return { text: text.charAt(0).toUpperCase() + text.slice(1), tokens, breaks: [...breaks].filter((b) => b > 0 && b < tokens.length).sort((a, b) => a - b) };
}

let serial = 0;
/**
 * One radio transmission (or cockpit / intercom line).
 *   kind     - call type id, e.g. "ctaf.downwind"
 *   role     - who speaks: pilot | unicom | awos | approach | guard | event | cockpit | instructor
 *   channel  - frequency in MHz for radio calls, or "cockpit" / "intercom"
 *   speaker  - { id, callsign?, voice? } so one aircraft keeps one voice
 */
export function makeCall({ kind, role, channel, speaker = {}, template, slots, priority = 0, meta = {} }) {
  const { text, tokens, breaks } = fill(template, slots);
  return { id: ++serial, kind, role, channel, speaker, text, tokens, breaks, priority, meta };
}
