// Speech planning: turns a call's word tokens into the fewest pre-rendered clips.
//
// Clips are cut from whole sentences the speech model read in context (scripts/render_voices.py), so one clip
// can hold a run of words ("left downwind runway", "two eight left", "full stop") with natural rhythm and pitch.
// A clip covers a list of word tokens (`words` in the manifest). Some clips exist in two forms:
//   at: 'mid' - said in the middle of a phrase (no falling pitch at its end), e.g. digits inside a callsign
//   at: 'end' - said at the end of a phrase, just before a comma or the end of the call
//   at: 'any' - one form for both
// planSpeech() splits the tokens at the call's pauses (breaks) and, inside each phrase, picks the cover with the
// fewest clips (dynamic programming), preferring the right form for the position.
//
// Manifest compatibility: version 1 manifests (one clip per token, no `words`) still work: each clip then covers
// just its own token id.

/** A lookup index for one manifest: voice -> Map("w1 w2 ..." -> { mid, end, any }). */
export function buildIndex(manifest, baseUrl = '', format = 'ogg') {
  const byVoice = new Map();
  let maxLen = 1;
  const clips = manifest?.clips || {};
  const delay = manifest?.decoderDelay?.[format] ?? 0;
  for (const [key, c] of Object.entries(clips)) {
    const slash = key.indexOf('/');
    const voice = key.slice(0, slash), id = key.slice(slash + 1);
    const f = c[format] || c.ogg || c.mp3;
    if (!f) continue;
    const words = Array.isArray(c.words) && c.words.length ? c.words : [id];
    const at = c.at === 'mid' || c.at === 'end' ? c.at : 'any';
    const entry = { url: baseUrl + f.file, seconds: c.seconds, offset: delay, words, at, id };
    if (!byVoice.has(voice)) byVoice.set(voice, new Map());
    const map = byVoice.get(voice);
    const k = words.join(' ');
    if (!map.has(k)) map.set(k, {});
    map.get(k)[at] = map.get(k)[at] || entry;
    maxLen = Math.max(maxLen, words.length);
  }
  return { byVoice, maxLen, version: manifest?.version ?? 1 };
}

/** Every voice id an index has clips for. */
export function indexVoices(index) { return [...(index?.byVoice.keys() || [])]; }

function pick(forms, want) {
  if (!forms) return null;
  if (forms[want]) return { entry: forms[want], exact: true };
  if (forms.any) return { entry: forms.any, exact: true };
  const other = forms.mid || forms.end;
  return other ? { entry: other, exact: false } : null;
}

/** Find one clip for a run of tokens in the given indexes (first index wins, e.g. [pack, core]). */
export function lookup(indexes, voice, words, want = 'any') {
  const key = words.join(' ');
  for (const ix of indexes) {
    if (!ix) continue;
    const own = ix.byVoice.get(voice);
    const hit = pick(own?.get(key), want);
    if (hit) return hit;
  }
  return null;
}

/**
 * Plan one phrase (tokens between two pauses): the fewest clips that cover it.
 * Returns { clips: [entry], missing: [token] }.
 */
export function planPhrase(tokens, voice, indexes) {
  const n = tokens.length;
  const maxLen = Math.max(1, ...indexes.filter(Boolean).map((ix) => ix.maxLen));
  const best = new Array(n + 1).fill(Infinity);
  const choice = new Array(n + 1).fill(null);
  best[n] = 0;
  for (let i = n - 1; i >= 0; i--) {
    for (let len = 1; len <= Math.min(maxLen, n - i); len++) {
      const j = i + len;
      const hit = lookup(indexes, voice, tokens.slice(i, j), j === n ? 'end' : 'mid');
      if (!hit) continue;
      const cost = 1 + (hit.exact ? 0 : 0.25) + best[j];
      if (cost < best[i]) { best[i] = cost; choice[i] = { j, entry: hit.entry }; }
    }
    if (!choice[i]) { best[i] = 1000 + best[i + 1]; choice[i] = { j: i + 1, entry: null, token: tokens[i] }; }
  }
  const clips = [], missing = [];
  for (let i = 0; i < n;) {
    const c = choice[i];
    if (c.entry) clips.push(c.entry); else missing.push(c.token);
    i = c.j;
  }
  return { clips, missing };
}

/** Split tokens at break positions: [[...], [...]]. */
export function phrasesOfTokens(tokens, breaks = []) {
  const out = [];
  let from = 0;
  for (const b of [...new Set(breaks)].filter((x) => x > 0 && x < tokens.length).sort((a, b) => a - b)) {
    out.push(tokens.slice(from, b)); from = b;
  }
  out.push(tokens.slice(from));
  return out.filter((p) => p.length);
}

/**
 * Plan a whole call: [{ clips: [entry] }] per phrase, plus the tokens no clip covers.
 *   expand(token) may replace a token by others before planning (place names without their own clip).
 */
export function planSpeech({ tokens, breaks = [] }, voice, indexes, expand = null) {
  const phrases = [];
  const missing = [];
  for (const raw of phrasesOfTokens(tokens, breaks)) {
    const toks = expand ? raw.flatMap((t) => expand(t)) : raw;
    const p = planPhrase(toks, voice, indexes);
    missing.push(...p.missing);
    if (p.clips.length) phrases.push({ clips: p.clips });
  }
  return { phrases, missing };
}

/** Playback timing shared by the browser player and the offline preview renderer. */
export const TIMING = {
  keyS: 0.18,        // mic key-up before speech (radio calls)
  overlapS: 0.012,   // clips inside a phrase overlap by this much, with matching fades (a short crossfade)
  fadeS: 0.012,
  pauseS: 0.15,      // pause at a comma
  pauseJitterS: 0.04,
  tailS: 0.15,       // squelch tail after the last word
};

/**
 * Lay out a plan on a timeline: [{ url, at, offset, seconds, fadeIn, fadeOut }] with times in seconds from the
 * first word, plus the total speech length. `seed` varies the pause lengths a little (deterministic).
 */
export function timeline(plan, { seed = 1, timing = TIMING } = {}) {
  const items = [];
  let t = 0;
  let s = (seed * 2654435761) >>> 0;
  const rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  plan.phrases.forEach((ph, pi) => {
    if (pi > 0) t += timing.pauseS + (rand() - 0.5) * timing.pauseJitterS;
    ph.clips.forEach((c, ci) => {
      const first = ci === 0, last = ci === ph.clips.length - 1;
      if (!first) t -= timing.overlapS;
      items.push({ url: c.url, at: t, offset: c.offset || 0, seconds: c.seconds, fadeIn: first ? 0.004 : timing.fadeS, fadeOut: last ? 0.006 : timing.fadeS });
      t += c.seconds;
    });
  });
  return { items, seconds: t };
}
