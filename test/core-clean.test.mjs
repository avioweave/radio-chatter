// The core must not know any real place. This test collects every name, identifier, frequency, runway pair and
// landmark from the real-place pack (locations/front-royal-kfrr) and fails if any of them shows up in core files:
// src/, the templates, and the core clip list (scripts/voice-tokens.json and audio/manifest.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, rawPack } from './helpers.mjs';

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

function packStrings(k) {
  const words = new Set();
  const idents = new Set();
  const add = (s) => { if (typeof s === 'string' && s.trim()) words.add(s.trim()); };
  const ident = (s) => { if (s) { idents.add(s); if (/^K[A-Z]{3}$/.test(s)) idents.add(s.slice(1)); } };
  ident(k.airport.ident);
  add(k.airport.name); add(k.airport.callName); add(k.frequencies.approach?.callName);
  for (const n of k.nearbyFields || []) { ident(n.ident); add(n.callName); }
  for (const a of k.airspace || []) { ident(a.id); add(a.callName.replace(/^the /i, '')); }
  for (const m of k.landmarks || []) add(m.callName.replace(/^the /i, ''));
  for (const e of k.events || []) { add(e.callName); }
  // Distinctive words inside multi-word names (e.g. a town or a park name on its own).
  for (const w of [...words]) for (const part of w.split(/[\s-]+/)) if (/^[A-Z][a-z]{4,}$/.test(part) && !COMMON.has(part.toLowerCase())) words.add(part);
  const freqs = new Set();
  const f = (mhz) => { if (typeof mhz === 'number') freqs.add(Number.isInteger(mhz) ? mhz.toFixed(1) : String(mhz)); };
  f(k.frequencies.ctaf); f(k.frequencies.unicom); f(k.frequencies.awos?.mhz); f(k.frequencies.approach?.mhz);
  for (const n of k.nearbyFields || []) f(n.awos);
  for (const e of k.events || []) f(e.mhz);
  const runways = k.airport.runways.map((r) => r.ends.map((e) => e.id).join('/'));
  return { words, idents, freqs, runways };
}
// Plain English words that may appear in real names and in the core alike.
const COMMON = new Set(['county', 'airport', 'approach', 'front', 'class', 'bravo', 'special', 'flight', 'rules', 'restricted',
  'area', 'national', 'park', 'veil', 'mode', 'town', 'drop', 'alfa', 'eight', 'zero']);

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('no real-place string from the KFRR pack appears in core files', () => {
  const k = rawPack('front-royal-kfrr');
  const { words, idents, freqs, runways } = packStrings(k);
  const files = [...walk(join(ROOT, 'src')), join(ROOT, 'scripts', 'voice-tokens.json'), join(ROOT, 'audio', 'manifest.json')].filter(existsSync);
  assert.ok(files.length > 10);
  const hits = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const w of words) if (new RegExp(`\\b${esc(w)}\\b`, 'i').test(text)) hits.push(`${file}: name "${w}"`);
    for (const id of idents) if (new RegExp(`\\b${esc(id)}\\b`).test(text)) hits.push(`${file}: identifier "${id}"`);
    for (const fq of freqs) if (new RegExp(`(?<![\\d.])${esc(fq)}(?![\\d])`).test(text)) hits.push(`${file}: frequency "${fq}"`);
    for (const r of runways) if (text.includes(r)) hits.push(`${file}: runway "${r}"`);
  }
  assert.deepEqual(hits, []);
});

test('the check itself catches real strings (guards against a test that always passes)', () => {
  const { words, idents, freqs, runways } = packStrings(rawPack('front-royal-kfrr'));
  assert.ok([...words].some((w) => /Front Royal/.test(w)));
  assert.ok(idents.has('KFRR') && idents.has('FRR'));
  assert.ok(freqs.has('123.0') && freqs.has('121.85') && freqs.has('120.45'));
  assert.deepEqual(runways, ['10/28']);
  assert.ok([...words].some((w) => /Linden/.test(w)));
  assert.ok([...words].some((w) => /Pumpkin/.test(w)));
});
