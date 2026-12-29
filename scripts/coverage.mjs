// Dry run: plan the corpus against the inventory (as if every clip were rendered) and report coverage.
import { coreInventory } from '../src/inventory.js';
import { buildIndex, planSpeech } from '../src/chunks.js';
import { voiceFor } from '../src/voices.js';
import { corpus } from './corpus.mjs';

const { clips } = coreInventory();
const fake = { version: 2, clips: {} };
for (const [id, c] of clips) for (const v of c.voices) fake.clips[`${v}/${id}`] = { ogg: { file: id }, seconds: 0.5, words: c.words, at: c.at };
const core = buildIndex(fake);
let calls = 0, toks = 0, nclips = 0, singles = 0;
const missing = new Map();
for (const pack of ['example-field', 'front-royal-kfrr']) {
  const { calls: cs, loc } = corpus(pack);
  const names = new Map(loc.names.map((n) => [n.id, n.text]));
  for (const call of cs) {
    const voice = voiceFor(call);
    const plan = planSpeech(call, voice, [core], (t) => (t.startsWith('name:') ? [] : [t]));
    calls++; toks += call.tokens.length;
    for (const ph of plan.phrases) for (const c of ph.clips) { nclips++; if (c.words.length === 1 && !c.words[0].startsWith('p-')) singles++; }
    for (const t of plan.missing) { const k = `${t} [${voice}] (${call.kind})`; missing.set(k, (missing.get(k) || 0) + 1); }
  }
}
console.log({ calls, tokensPerCall: +(toks / calls).toFixed(1), clipsPerCall: +(nclips / calls).toFixed(1), singleWordClipShare: +(singles / nclips).toFixed(2) });
console.log('missing:', [...missing].slice(0, 60));
