// How pilots and controllers say numbers, letters and callsigns on the radio (FAA AIM 4-2-4 to 4-2-11).
//
// Every helper returns a "spoken" value: { text, tokens }.
//   text   - what the transcript shows ("two eight")
//   tokens - the clip ids the voice player strings together (["2", "8"])
// Clip ids are lowercase words; digits are "0".."9"; spelled letters are "l-a".."l-z".

export const PHONETIC = {
  A: 'alfa', B: 'bravo', C: 'charlie', D: 'delta', E: 'echo', F: 'foxtrot', G: 'golf', H: 'hotel', I: 'india',
  J: 'juliett', K: 'kilo', L: 'lima', M: 'mike', N: 'november', O: 'oscar', P: 'papa', Q: 'quebec', R: 'romeo',
  S: 'sierra', T: 'tango', U: 'uniform', V: 'victor', W: 'whiskey', X: 'x-ray', Y: 'yankee', Z: 'zulu',
};
// US radio practice: "three", "five" and "niner" (AIM 4-2-7 shows tree/fife as the ICAO pronunciation).
export const DIGIT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'];
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
export const COUNT_WORDS = [...ONES, ...TENS.slice(2), 'hundred'];

const tokenOfWord = (w) => w.toLowerCase().replace(/[^a-z0-9-]/g, '');

/** A spoken value from plain words: "left downwind" -> tokens ["left", "downwind"]. */
export function words(text) {
  const clean = String(text).trim();
  if (!clean) return { text: '', tokens: [] };
  return { text: clean, tokens: clean.split(/\s+/).map(tokenOfWord).filter(Boolean) };
}

/** Join spoken values (strings become words). */
export function join(...parts) {
  const list = parts.flat().filter((p) => p !== null && p !== undefined && p !== '');
  const sp = list.map((p) => (typeof p === 'string' ? words(p) : p));
  return { text: sp.map((s) => s.text).filter(Boolean).join(' '), tokens: sp.flatMap((s) => s.tokens) };
}

/** Digit by digit: "123" -> "one two three". Non-digits are dropped. */
export function digits(value) {
  const ds = String(value).replace(/[^0-9]/g, '').split('');
  return { text: ds.map((d) => DIGIT_WORDS[+d]).join(' '), tokens: ds };
}

/** One letter in the phonetic alphabet: "A" -> "alfa". */
export function letter(ch) {
  const w = PHONETIC[String(ch).toUpperCase()];
  if (!w) throw new Error(`not a letter: ${ch}`);
  return { text: w, tokens: [w] };
}

/** Letters and digits spelled out: "N123AB" -> "november one two three alfa bravo". */
export function spell(value) {
  return join(String(value).toUpperCase().replace(/[^A-Z0-9]/g, '').split('')
    .map((c) => (/[0-9]/.test(c) ? digits(c) : letter(c))));
}

/** Plain English counting for casual speech and counts: 45 -> "forty five", 112 -> "one hundred twelve". */
export function count(n) {
  n = Math.round(Math.abs(Number(n)));
  if (n >= 1000) return digits(String(n));
  const out = [];
  if (n >= 100) { out.push(ONES[Math.floor(n / 100)], 'hundred'); n %= 100; if (!n) return words(out.join(' ')); }
  if (n < 20) out.push(ONES[n]);
  else { out.push(TENS[Math.floor(n / 10)]); if (n % 10) out.push(ONES[n % 10]); }
  return words(out.join(' '));
}

/**
 * US civil registrations (N-numbers) and other callsigns.
 *   callsign('N123AB')                              -> november one two three alfa bravo
 *   callsign('N123AB', { type: 'Experimental' })     -> Experimental one two three alfa bravo (type replaces the N)
 *   callsign('N123AB', { type: 'Experimental', short: true }) -> Experimental three alfa bravo (AIM 4-2-4: after contact)
 */
export function callsign(reg, { type = '', short = false } = {}) {
  let body = String(reg).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const hasType = Boolean(type);
  if (hasType && body.startsWith('N')) body = body.slice(1);
  if (short) body = body.slice(-3);
  const spelled = spell(body);
  const out = hasType ? join(words(type), spelled) : spelled;
  return { ...out, text: out.text.charAt(0).toUpperCase() + out.text.slice(1) };
}

/** Runway designators: "28" -> "two eight", "9L" -> "niner left", "04R" -> "zero four right". */
export function runway(id) {
  const m = String(id).toUpperCase().match(/^(\d{1,2})([LCR]?)$/);
  if (!m) throw new Error(`bad runway: ${id}`);
  const side = { L: 'left', C: 'center', R: 'right' }[m[2]];
  return join(digits(m[1]), side || '');
}

/**
 * Altitudes (AIM 4-2-9): below 18,000 ft the thousands digits then "thousand", plus hundreds.
 * 2500 -> two thousand five hundred, 10000 -> one zero thousand, 800 -> eight hundred,
 * 18000 and up -> flight level one eight zero. Rounded to the nearest 100 ft.
 */
export function altitude(feet) {
  const ft = Math.max(0, Math.round(Number(feet) / 100) * 100);
  if (ft >= 18000) return join('flight level', digits(String(Math.round(ft / 100)).padStart(3, '0')));
  const th = Math.floor(ft / 1000), hu = (ft % 1000) / 100;
  const parts = [];
  if (th) parts.push(digits(String(th)), 'thousand');
  if (hu || !th) parts.push(digits(String(hu)), 'hundred');
  return join(parts);
}

/** Headings and courses: three digits (AIM 4-2-10). 5 -> zero zero five, 0 -> three six zero. */
export function heading(deg) {
  let h = Math.round(Number(deg)) % 360;
  if (h <= 0) h += 360;
  return digits(String(h).padStart(3, '0'));
}

/** Frequencies with "point" (AIM 4-2-9 / 4-2-11): "122.8" -> one two two point eight. */
export function frequency(mhz) {
  let s = typeof mhz === 'number' ? mhz.toFixed(3) : String(mhz);
  let [a, b = ''] = s.split('.');
  b = b.replace(/0+$/, '');
  if (!b) b = '0';
  return join(digits(a), 'point', digits(b));
}

/** Transponder codes: digit by digit. */
export function squawk(code) { return digits(String(code).padStart(4, '0')); }

/** Altimeter setting: 29.92 -> two niner niner two. */
export function altimeter(inHg) { return digits((Number(inHg) * 100).toFixed(0).padStart(4, '0')); }

/** Zulu time: "1456" or Date -> one four five six zulu. */
export function zulu(time) {
  const s = time instanceof Date
    ? String(time.getUTCHours()).padStart(2, '0') + String(time.getUTCMinutes()).padStart(2, '0')
    : String(time).padStart(4, '0');
  return join(digits(s), 'zulu');
}

/** Wind (AIM 4-2-10, AWOS style): direction digits "at" speed, gusts, calm, variable. */
export function wind({ dir = 0, speed = 0, gust = 0, variable = false } = {}) {
  if (speed < 3 && !gust) return words('calm');
  const d = variable ? words('variable') : heading(Math.round(dir / 10) * 10 || 360);
  return join(d, 'at', digits(String(Math.round(speed))), gust ? join('gusts', digits(String(Math.round(gust)))) : '');
}

/** Traffic clock position: 2 -> "two o'clock", 11 -> "eleven o'clock". */
export function clock(hour) {
  let h = Math.round(Number(hour)) % 12;
  if (h <= 0) h += 12;
  const w = ONES[h];
  return { text: `${w} o'clock`, tokens: [w, 'oclock'] };
}

/** Distance in miles as pilots say it: 10 -> "ten miles", 1 -> "one mile". */
export function miles(n) {
  const r = Math.max(1, Math.round(Number(n)));
  return join(count(r), r === 1 ? 'mile' : 'miles');
}

/** Temperatures for weather: -3 -> "minus three". */
export function temperature(c) {
  const v = Math.round(Number(c));
  return v < 0 ? join('minus', count(-v)) : count(v);
}

/** Visibility in statute miles: 10 -> "one zero", 0.5 -> "one half", 2.5 -> "two and one half". */
export function visibility(sm) {
  const v = Number(sm);
  const whole = Math.floor(v), frac = v - whole;
  const fracWords = frac >= 0.7 ? 'three quarters' : frac >= 0.4 ? 'one half' : frac >= 0.2 ? 'one quarter' : '';
  if (!whole) return words(fracWords || 'zero');
  return join(digits(String(whole)), fracWords ? join('and', fracWords) : '');
}

/** Eight compass points: 0..359 degrees -> "north", "northeast", ... */
export function compass(deg) {
  const names = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  return words(names[Math.round((((deg % 360) + 360) % 360) / 45) % 8]);
}

/**
 * A place name. Uses the name's own clip when the location pack supplies one (token "name:<id>"),
 * otherwise each word is spoken from the core vocabulary, and words the vocabulary lacks are spelled
 * letter by letter ("l-f", "l-r", ...). The voice player resolves which of these it actually has.
 */
export function placeName(name, { vocabulary = null, nameClips = null } = {}) {
  const text = String(name).trim();
  const id = nameId(text);
  if (nameClips && nameClips.has(id)) return { text, tokens: [`name:${id}`] };
  const tokens = [];
  for (const w of text.split(/\s+/)) {
    const t = tokenOfWord(w);
    if (!t) continue;
    if (!vocabulary || vocabulary.has(t)) tokens.push(t);
    else for (const ch of t.replace(/[^a-z]/g, '')) tokens.push(`l-${ch}`);
  }
  return { text, tokens };
}

/** Stable clip id for a place name: "Example Field" -> "example-field". */
export function nameId(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
