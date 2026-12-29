// Browser test: drives the demo in headless Chromium with Web Audio mocked. Covers ambient chatter, the
// frequency selector, every action button, both location packs, loading your own location.json, the fit at
// 1440x760 and 1280x700 (no page scrolling, no text over the scene), a real decode of one voice clip, and saves
// screenshots.
//
//   node test/browser.mjs http://127.0.0.1:PORT/ [screenshot-dir]
//
// Needs the playwright package (NODE_PATH may point at another checkout's node_modules).
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const base = process.argv[2] || 'http://127.0.0.1:8000/';
const shots = process.argv[3] || '';
if (shots) mkdirSync(shots, { recursive: true });

let passed = 0, failed = 0;
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log('ok   ' + name); }
  else { failed++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); }
}

// Web Audio replaced by a recorder; the real OfflineAudioContext is kept for one true decode.
const MOCKS = `
(() => {
  window.__audio = { sources: 0, decodes: 0, oscillators: 0 };
  class Param { constructor(v=0){ this.value=v; } setValueAtTime(){} linearRampToValueAtTime(){} exponentialRampToValueAtTime(){} }
  class Node { connect(){} disconnect(){} }
  class FakeCtx {
    constructor(){ this.state='running'; this.sampleRate=48000; this.destination=new Node(); }
    get currentTime(){ return performance.now()/1000; }
    resume(){ return Promise.resolve(); }
    createGain(){ const n=new Node(); n.gain=new Param(1); return n; }
    createBiquadFilter(){ const n=new Node(); n.frequency=new Param(); n.Q=new Param(); return n; }
    createWaveShaper(){ return new Node(); }
    createOscillator(){ window.__audio.oscillators++; const n=new Node(); n.frequency=new Param(); n.start=()=>{}; n.stop=()=>{}; return n; }
    createBufferSource(){ window.__audio.sources++; const n=new Node(); n.start=()=>{}; n.stop=()=>{}; return n; }
    createBuffer(ch, len, rate){ const d=new Float32Array(len); return { duration: len/rate, getChannelData: () => d }; }
    decodeAudioData(buf){ window.__audio.decodes++; return Promise.resolve({ duration: 0.3 }); }
  }
  window.AudioContext = FakeCtx;
  window.webkitAudioContext = FakeCtx;
})();`;

const texts = (page) => page.evaluate(() => window.radioChatter.state.transcript.map((t) => t.text));
const kinds = (page) => page.evaluate(() => window.radioChatter.state.transcript.map((t) => t.kind));
async function waitFor(page, fn, arg, ms = 20000) {
  try { await page.waitForFunction(fn, arg, { timeout: ms }); return true; } catch { return false; }
}

async function fitChecks(page, label) {
  const m = await page.evaluate(() => {
    const d = document.documentElement;
    const c = document.getElementById('scene').getBoundingClientRect();
    // Sample a grid over the scene: the top element must be the canvas itself (no text drawn over it).
    let covered = 0;
    for (let i = 1; i < 10; i++) for (let j = 1; j < 10; j++) {
      const el = document.elementFromPoint(c.left + (c.width * i) / 10, c.top + (c.height * j) / 10);
      if (el && el.id !== 'scene') covered++;
    }
    const tr = document.getElementById('transcript');
    const side = document.querySelector('.side-col').getBoundingClientRect();
    const bar = document.querySelector('.bar h1').getBoundingClientRect();
    return { sh: d.scrollHeight, ih: innerHeight, sw: d.scrollWidth, iw: innerWidth, covered, cw: c.width, ch: c.height,
      buttonsVisible: [...document.querySelectorAll('[data-act]')].every((b) => { const r = b.getBoundingClientRect(); return r.bottom <= innerHeight && r.right <= innerWidth && r.height > 0; }),
      transcriptH: tr.getBoundingClientRect().height, sideRight: side.right, titleLeft: bar.left,
      scrolled: (document.scrollingElement.scrollLeft || 0) + (document.scrollingElement.scrollTop || 0) };
  });
  check(`${label}: no vertical page scrolling`, m.sh <= m.ih, `${m.sh} > ${m.ih}`);
  check(`${label}: no horizontal page scrolling`, m.sw <= m.iw, `${m.sw} > ${m.iw}`);
  check(`${label}: nothing drawn over the scene`, m.covered === 0, `${m.covered} sample points covered`);
  check(`${label}: scene is a usable size`, m.cw > 400 && m.ch > 300, `${m.cw}x${m.ch}`);
  check(`${label}: every action button is on screen`, m.buttonsVisible);
  check(`${label}: the side panel and the title are fully on screen`, m.sideRight <= m.iw && m.titleLeft >= 0 && m.scrolled === 0, JSON.stringify(m));
  check(`${label}: transcript has room`, m.transcriptH > 120, String(m.transcriptH));
}

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 760 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(MOCKS);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(base + '?seed=4&speed=8&hour=10', { waitUntil: 'load' });
  check('page loads and the demo is ready', await waitFor(page, () => window.radioChatter?.ready));
  check('version shown matches package.json', (await page.textContent('#version')) === `v${VERSION}`);
  check('demo VERSION matches package.json', (await page.evaluate(() => window.radioChatter.VERSION)) === VERSION);
  check('example field is the default location', (await page.inputValue('#location')) === 'example-field');
  const freqs = await page.$$eval('#freqs .mhz', (els) => els.map((e) => e.textContent));
  check('radio offers CTAF, AWOS, approach, event and guard', ['122.725', '119.025', '125.35', '122.9', '121.5'].every((f) => freqs.includes(f)), freqs.join(','));

  await page.click('#start');
  check('ambient CTAF chatter is heard', await waitFor(page, () => window.radioChatter.state.transcript.filter((t) => t.heard && /traffic/.test(t.text)).length >= 2, null, 60000));
  const hasClips = await page.evaluate(() => Boolean(window.radioChatter.state.audio.manifest));
  check('voice clip manifest loaded', hasClips);
  check('sound plays through Web Audio once started', await waitFor(page, () => window.__audio.sources > 0 && window.__audio.decodes > 0));
  await fitChecks(page, '1440x760');
  if (shots) await page.screenshot({ path: join(shots, '1440-ambient.png') });

  // AWOS
  await page.click('#freqs button:nth-child(2)');
  check('tuning the AWOS plays the automated weather', await waitFor(page, () => window.radioChatter.state.transcript.some((t) => t.heard && /automated weather observation/.test(t.text))));
  check('the AWOS gives wind and altimeter', await waitFor(page, () => window.radioChatter.state.transcript.some((t) => t.heard && /^Altimeter/.test(t.text))));

  // Player calls: fuel
  await page.click('[data-act=fuel]');
  check('asking for fuel gets a unicom reply', await waitFor(page, () => window.radioChatter.state.transcript.some((t) => t.kind === 'unicom.fuelReply' && t.heard)));

  // Emergency
  await page.click('[data-act=emergency]');
  check('emergency: mayday on approach', await waitFor(page, () => window.radioChatter.state.transcript.some((t) => /^Mayday, mayday, mayday, Example Approach/.test(t.text) && t.heard)));
  check('emergency: controller asks souls on board and fuel', await waitFor(page, () => window.radioChatter.state.transcript.some((t) => /say souls on board and fuel remaining/.test(t.text))));
  check('emergency: pilot answers souls and fuel', await waitFor(page, () => window.radioChatter.state.transcript.some((t) => /souls? on board, .* of fuel/.test(t.text))));
  check('emergency: vectors to the nearest field', await waitFor(page, () => window.radioChatter.state.transcript.some((t) => /nearest airport is .* heading/.test(t.text))));
  if (shots) await page.screenshot({ path: join(shots, '1440-emergency.png') });

  // Instructor
  await page.click('[data-act=instructor]');
  check('instructor coaches on the intercom', await waitFor(page, () => window.radioChatter.state.transcript.some((t) => t.role === 'instructor'), null, 60000));

  // Target drop
  await page.click('[data-act=drop]');
  check('target drop: coordinator briefing on the event frequency', await waitFor(page, () => window.radioChatter.state.transcript.some((t) => /Flour Sack Drop aircraft, this is Drop Boss/.test(t.text) && t.heard)));
  check('target drop: hit or miss called', await waitFor(page, () => window.radioChatter.state.transcript.some((t) => /^(event\.hit|event\.miss|event\.bullseye)$/.test(t.kind)), null, 40000));
  if (shots) await page.screenshot({ path: join(shots, '1440-drop.png') });

  // Airspace bust
  await page.click('[data-act=airspace]');
  check('airspace bust: warning to turn away', await waitFor(page, () => window.radioChatter.state.transcript.some((t) => /^airspace\.(atc|guard)$/.test(t.kind) && /turn (left|right) heading/.test(t.text)), null, 60000));
  if (shots) await page.screenshot({ path: join(shots, '1440-airspace.png') });

  // Real decode of one clip (the true OfflineAudioContext was not mocked).
  const decoded = await page.evaluate(async () => {
    const m = window.radioChatter.state.audio.manifest;
    if (!m) return { skipped: true };
    const key = Object.keys(m.clips).find((k) => k.endsWith('/p-mayday-mayday-mayday')) || Object.keys(m.clips)[0];
    const buf = await (await fetch('audio/' + m.clips[key].ogg.file)).arrayBuffer();
    const oc = new OfflineAudioContext(1, 24000, 24000);
    const b = await oc.decodeAudioData(buf);
    return { seconds: b.duration, want: m.clips[key].seconds };
  });
  check('one real voice clip decodes to the manifest length', decoded.skipped || Math.abs(decoded.seconds - decoded.want) < 0.08, JSON.stringify(decoded));
  // Calls heard so far are voiced from phrase clips: no uncovered words, fewer clips than words.
  const planned = await page.evaluate(() => {
    const st = window.radioChatter.state;
    const calls = (st.sched?.log || []).map((t) => t.call).filter((c) => c && c.tokens);
    let words = 0, clips = 0, missing = 0;
    for (const c of calls) { const p = st.audio.planCall(c); words += c.tokens.length; clips += p.phrases.reduce((s, x) => s + x.clips.length, 0); missing += p.missing.length; }
    return { calls: calls.length, words, clips, missing };
  });
  check('heard calls are voiced from phrase clips (no missing words, fewer clips than words)', planned.calls > 0 && planned.missing === 0 && planned.clips < planned.words, JSON.stringify(planned));

  // 1280x700
  await page.setViewportSize({ width: 1280, height: 700 });
  await page.waitForTimeout(400);
  await fitChecks(page, '1280x700');
  if (shots) await page.screenshot({ path: join(shots, '1280-example.png') });

  // Real-place pack
  await page.selectOption('#location', 'front-royal-kfrr');
  check('real-place pack loads', await waitFor(page, () => window.radioChatter.state.loc?.id === 'front-royal-kfrr'));
  const kf = await page.$$eval('#freqs .mhz', (els) => els.map((e) => e.textContent));
  check('real pack frequencies on the radio', ['123.0', '121.85', '120.45', '122.9', '121.5'].every((f) => kf.includes(f)), kf.join(','));
  check('real pack chatter uses the real airport name', await waitFor(page, () => window.radioChatter.state.transcript.some((t) => /^Front Royal traffic/.test(t.text)), null, 60000));
  check('real pack status says not for navigation', /not for navigation/.test(await page.textContent('#status')));
  await page.click('[data-act=emergency]');
  check('real pack emergency goes to its approach facility', await waitFor(page, () => window.radioChatter.state.transcript.some((t) => /^Mayday, mayday, mayday, Potomac Approach/.test(t.text))));
  await page.click('[data-act=drop]');
  check('real pack event (fiction) runs', await waitFor(page, () => window.radioChatter.state.transcript.some((t) => /Pumpkin Drop aircraft/.test(t.text))));
  await fitChecks(page, '1280x700 real pack');
  if (shots) await page.screenshot({ path: join(shots, '1280-front-royal.png') });
  await page.setViewportSize({ width: 1440, height: 760 });
  await page.click('[data-act=airspace]');
  check('real pack airspace bust warns', await waitFor(page, () => window.radioChatter.state.transcript.filter((t) => /^airspace\./.test(t.kind)).length > 0, null, 90000));
  await page.waitForTimeout(500);
  await fitChecks(page, '1440x760 real pack');
  if (shots) await page.screenshot({ path: join(shots, '1440-front-royal.png') });

  // Your own location.json
  const own = JSON.parse(readFileSync(new URL('../locations/example-field/location.json', import.meta.url), 'utf8'));
  own.id = 'my-field'; own.airport.callName = 'My Test Field'; own.airport.name = 'My Test Field'; own.airport.ident = 'XMTF';
  const tmp = join(process.env.TMPDIR || '.', 'my-location.json');
  writeFileSync(tmp, JSON.stringify(own));
  await page.setInputFiles('#location-file', tmp);
  check('loading your own location.json works', await waitFor(page, () => window.radioChatter.state.loc?.id === 'my-field'));
  check('own location chatter uses its name', await waitFor(page, () => window.radioChatter.state.transcript.some((t) => /^My Test Field traffic/.test(t.text)) || window.radioChatter.state.sched.log.some((t) => /^My Test Field traffic/.test(t.call.text)), null, 60000));
  own.frequencies.ctaf = 5;
  writeFileSync(tmp, JSON.stringify(own));
  await page.setInputFiles('#location-file', tmp);
  check('a broken location.json is refused with a clear message', await waitFor(page, () => /frequencies\.ctaf/.test(document.getElementById('status').textContent)));

  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
