// How speech is put together: pauses from the template, the fewest clips per phrase, mid/end forms, manifest
// version 1 compatibility, the crossfade timeline, and full coverage of real calls by the rendered clips.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fill } from '../src/template.js';
import { buildIndex, planPhrase, planSpeech, phrasesOfTokens, timeline, TIMING } from '../src/chunks.js';
import { ChatterAudio } from '../src/audio.js';
import { voiceFor } from '../src/voices.js';
import { coreInventory } from '../src/inventory.js';
import { corpus } from '../scripts/corpus.mjs';
import { ROOT, PACKS } from './helpers.mjs';

const fakeManifest = (clips) => ({ version: 2, decoderDelay: { ogg: 0, mp3: 0.046 }, clips: Object.fromEntries(clips.map(([key, words, at, seconds = 0.5]) => [key, { ogg: { file: key + '.ogg' }, mp3: { file: key + '.mp3' }, seconds, words, at }])) });

test('fill() marks a pause at every comma and full stop of the template', () => {
  const r = fill('{a} traffic, {b}, left downwind runway {c}, full stop', { a: 'Sample', b: { text: 'two', tokens: ['2'] }, c: { text: 'one', tokens: ['1'] } });
  assert.deepEqual(r.tokens, ['sample', 'traffic', '2', 'left', 'downwind', 'runway', '1', 'full', 'stop']);
  assert.deepEqual(r.breaks, [2, 3, 7]);
  assert.deepEqual(phrasesOfTokens(r.tokens, r.breaks).map((p) => p.join(' ')), ['sample traffic', '2', 'left downwind runway 1', 'full stop']);
});

test('the planner covers a phrase with the fewest clips and the right mid/end forms', () => {
  const ix = buildIndex(fakeManifest([
    ['v/left_downwind_runway~m', ['left', 'downwind', 'runway'], 'mid'],
    ['v/left', ['left'], 'any'], ['v/downwind', ['downwind'], 'any'], ['v/runway', ['runway'], 'any'],
    ['v/2_8~e', ['2', '8'], 'end'], ['v/2~m', ['2'], 'mid'], ['v/2~e', ['2'], 'end'], ['v/8~e', ['8'], 'end'], ['v/8~m', ['8'], 'mid'],
  ]));
  const p = planPhrase(['left', 'downwind', 'runway', '2', '8'], 'v', [ix]);
  assert.deepEqual(p.clips.map((c) => c.id), ['left_downwind_runway~m', '2_8~e']);
  assert.deepEqual(planPhrase(['8', '2'], 'v', [ix]).clips.map((c) => c.id), ['8~m', '2~e']);
  assert.deepEqual(planPhrase(['left', 'zyx'], 'v', [ix]).missing, ['zyx']);
});

test('version 1 manifests (one clip per word, no words list) still plan', () => {
  const v1 = { version: 1, clips: { 'v/left': { ogg: { file: 'v/left.ogg' }, seconds: 0.4 }, 'v/2': { ogg: { file: 'v/2.ogg' }, seconds: 0.3 }, 'v/p-say-again': { ogg: { file: 'v/p.ogg' }, seconds: 0.8 } } };
  const ix = buildIndex(v1, 'audio/');
  const plan = planSpeech({ tokens: ['left', '2', 'p-say-again'], breaks: [2] }, 'v', [ix]);
  assert.deepEqual(plan.phrases.map((p) => p.clips.map((c) => c.url)), [['audio/v/left.ogg', 'audio/v/2.ogg'], ['audio/v/p.ogg']]);
  assert.deepEqual(plan.missing, []);
});

test('timeline: clips inside a phrase overlap a little, pauses only at breaks', () => {
  const c = (s) => ({ url: 'x', seconds: s, offset: 0.046 });
  const tl = timeline({ phrases: [{ clips: [c(0.5), c(0.4)] }, { clips: [c(0.3)] }] }, { seed: 3 });
  assert.equal(tl.items[0].at, 0);
  assert.ok(Math.abs(tl.items[1].at - (0.5 - TIMING.overlapS)) < 1e-9);
  const pause = tl.items[2].at - (tl.items[1].at + 0.4);
  assert.ok(pause > TIMING.pauseS - TIMING.pauseJitterS && pause < TIMING.pauseS + TIMING.pauseJitterS, String(pause));
  assert.equal(tl.items[0].offset, 0.046);
});

test('ChatterAudio speaks a call it cannot fully voice with the browser voice, never spelled', async () => {
  const m = fakeManifest([['am_michael/radio_check~e', ['radio', 'check'], 'end'], ['am_michael/roger~e', ['roger'], 'end']]);
  const au = new ChatterAudio({ fetchImpl: async () => ({ ok: true, json: async () => m }) });
  await au.load();
  const ok = { role: 'pilot', speaker: { voice: 'am_michael' }, tokens: ['roger', 'radio', 'check'], breaks: [1] };
  assert.equal(au.canVoice(ok), true);
  assert.equal(au.plan(ok).length, 2);
  assert.ok(au.duration(ok) > 1);
  const bad = { ...ok, tokens: ['roger', 'zyxwv'], breaks: [1] };
  assert.equal(au.canVoice(bad), false);
  assert.ok(!au.plan(bad).some((c) => /\/l-/.test(c.url)));
});

test('the clip inventory has no spelled letters and stays a sensible size', () => {
  const { clips, carriers } = coreInventory();
  assert.ok(![...clips.keys()].some((k) => /^l-[a-z]$/.test(k)));
  let n = 0; for (const c of clips.values()) n += c.voices.size;
  assert.ok(n > 1500 && n < 4000, `clips ${n}`);
  assert.ok(carriers.every((c) => c.cuts.length > 0));
});

const manifestPath = join(ROOT, 'audio', 'manifest.json');
for (const id of PACKS) {
  test(`${id}: every call of a busy run is voiced from clips, in phrases (no unknown words)`, { skip: !existsSync(manifestPath) }, () => {
    const m = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const core = buildIndex(m, 'audio/');
    const packManifest = join(ROOT, 'locations', id, 'voices', 'manifest.json');
    const pack = existsSync(packManifest) ? buildIndex(JSON.parse(readFileSync(packManifest, 'utf8')), 'p/') : null;
    const { calls } = corpus(id, { hours: 2 });
    const missing = new Set();
    let tokens = 0, clips = 0;
    for (const call of calls) {
      const voice = voiceFor(call);
      const plan = planSpeech(call, voice, [pack, core].filter(Boolean), (t) => (t.startsWith('name:') ? [t.slice(5)] : [t]));
      for (const t of plan.missing) missing.add(`${voice}: ${t} (${call.kind})`);
      if (call.role !== 'awos') { tokens += call.tokens.length; clips += plan.phrases.reduce((s, p) => s + p.clips.length, 0); }
    }
    assert.deepEqual([...missing], []);
    assert.ok(clips / tokens < 0.7, `clips per word ${(clips / tokens).toFixed(2)}`);
  });
}
