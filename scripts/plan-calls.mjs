// Plan full transmissions for listening checks and before/after previews.
//
//   node scripts/plan-calls.mjs pick <out calls.json> [perVoice=24]          choose random full calls (seeded)
//   node scripts/plan-calls.mjs new <calls.json> <out timeline.json>         plan with this checkout's clips
//   node scripts/plan-calls.mjs old <calls.json> <out timeline.json> <repo>  plan with a 0.1 checkout (word clips, 35 ms gaps)
//
// A timeline lists, per call, the clip files and where each starts; scripts/mix_calls.py turns it into audio.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { corpus, ROOT } from './corpus.mjs';
import { voiceFor, VOICES } from '../src/voices.js';
import { buildIndex, planSpeech, timeline } from '../src/chunks.js';
import { createRng } from '../src/rng.js';

const [mode, a1, a2, a3] = process.argv.slice(2);
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

if (mode === 'pick') {
  const per = Number(a2 || 24);
  const rng = createRng(2026);
  const byVoice = new Map(VOICES.map((v) => [v.id, []]));
  const seen = new Set();
  for (const pack of ['example-field', 'front-royal-kfrr']) {
    const { calls } = corpus(pack, { seed: pack === 'example-field' ? 31 : 32, hours: 4 });
    for (const c of calls) {
      if (c.role === 'awos' && rng.chance(0.9)) continue;          // the AWOS loop would swamp the sample
      if (c.tokens.length < 4 || seen.has(c.text)) continue;
      seen.add(c.text);
      byVoice.get(voiceFor(c))?.push({ pack, id: c.id, kind: c.kind, role: c.role, voice: voiceFor(c), text: c.text, tokens: c.tokens, breaks: c.breaks || [] });
    }
  }
  const out = [];
  for (const [, list] of byVoice) {
    const pool = [...list];
    for (let i = 0; i < per && pool.length; i++) out.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]);
  }
  writeFileSync(a1, JSON.stringify(out, null, 1));
  console.log(`picked ${out.length} calls`);
} else if (mode === 'new') {
  const calls = readJson(a1);
  const core = buildIndex(readJson(join(ROOT, 'audio/manifest.json')), join(ROOT, 'audio') + '/', 'ogg');
  const packs = {};
  const out = calls.map((c) => {
    const dir = join(ROOT, 'locations', c.pack, 'voices');
    packs[c.pack] ??= buildIndex(readJson(join(dir, 'manifest.json')), dir + '/', 'ogg');
    const plan = planSpeech(c, c.voice, [packs[c.pack], core], (t) => (t.startsWith('name:') ? [t.slice(5)] : [t]));
    const tl = timeline(plan, { seed: c.id });
    return { ...c, missing: plan.missing, clips: tl.items.length, items: tl.items };
  });
  writeFileSync(a2, JSON.stringify(out, null, 1));
  console.log(`planned ${out.length} calls, ${out.reduce((s, c) => s + c.clips, 0)} clips, missing ${out.reduce((s, c) => s + c.missing.length, 0)}`);
} else if (mode === 'old') {
  const calls = readJson(a1);
  const repo = resolve(a3);
  const { ChatterAudio } = await import(join(repo, 'src/audio.js'));
  const fetchImpl = async (u) => { try { const b = readFileSync(u); return { ok: true, json: async () => JSON.parse(b), arrayBuffer: async () => b }; } catch { return { ok: false }; } };
  const out = [];
  for (const c of calls) {
    const au = new ChatterAudio({ baseUrl: join(repo, 'audio') + '/', fetchImpl });
    await au.load();
    const dir = join(repo, 'locations', c.pack, 'voices') + '/';
    await au.usePack({ baseUrl: dir, names: [] });
    const clips = au.plan({ ...c, speaker: { voice: c.voice } }, c.voice);
    out.push({ ...c, clips: clips.length, items: clips.map((x) => ({ url: x.url, seq: true, gap: 0.035, offset: 0, fadeIn: 0, fadeOut: 0 })) });
  }
  writeFileSync(a2, JSON.stringify(out, null, 1));
  console.log(`planned ${out.length} calls (0.1 word clips), ${out.reduce((s, c) => s + c.clips, 0)} clips`);
} else {
  console.error('usage: plan-calls.mjs pick|new|old ...');
  process.exit(64);
}
