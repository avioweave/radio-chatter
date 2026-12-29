// Every token any call can produce must be playable: a core clip or a pack name clip (never spelled letters). The generated clip list must match the code, and when clips are rendered the manifest must cover it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { coreVocabulary, vocabularySet } from '../src/vocabulary.js';
import { coreList } from '../scripts/build-voice-list.mjs';
import { EmergencyFlow } from '../src/emergency.js';
import { awosBroadcast, randomWeather } from '../src/weather.js';
import { eventCalls } from '../src/event.js';
import { TEMPLATES } from '../src/templates.js';
import { createScheduler } from '../src/scheduler.js';
import { createRng } from '../src/rng.js';
import { destination } from '../src/geo.js';
import { ROOT, PACKS, book, testAircraft } from './helpers.mjs';

const VOCAB = vocabularySet();

for (const id of PACKS) {
  test(`${id}: every token from a 3-hour busy run plus scripted calls is in the core vocabulary`, () => {
    const { loc, pb } = book(id, 21);
    const s = createScheduler({ loc, pb, rng: createRng(21), density: 'busy' });
    s.advance(3 * 3600000);
    const calls = s.log.map((t) => t.call);
    const ac = testAircraft();
    calls.push(...new EmergencyFlow(pb, ac).script({ position: destination(loc.airport.position, 10, 8), altFt: 4500, trackTrue: 0 }, loc.ends[0]).flatMap((x) => x.calls));
    calls.push(...awosBroadcast({ airportName: pb.airportName, elevationFt: loc.airport.elevationFt }, randomWeather(createRng(2), {})));
    for (const ev of loc.events) { const e = eventCalls(pb, ev); calls.push(e.brief(), e.ready(ac), e.result(ac, { feet: 22, ring: ev.rings[1].name, bullseye: false })); }
    const missing = new Set();
    for (const c of calls) for (const t of c.tokens) if (!VOCAB.has(t) && !t.startsWith('name:')) missing.add(`${t} (${c.kind})`);
    assert.deepEqual([...missing], []);
  });
}

test('scripts/voice-tokens.json matches the code (run: node scripts/build-voice-list.mjs)', () => {
  const file = JSON.parse(readFileSync(join(ROOT, 'scripts', 'voice-tokens.json'), 'utf8'));
  assert.equal(file.version, 2);
  assert.deepEqual(file, JSON.parse(JSON.stringify(coreList())));
});

test('rendered manifest covers every core clip', { skip: !existsSync(join(ROOT, 'audio', 'manifest.json')) }, () => {
  const m = JSON.parse(readFileSync(join(ROOT, 'audio', 'manifest.json'), 'utf8'));
  const file = JSON.parse(readFileSync(join(ROOT, 'scripts', 'voice-tokens.json'), 'utf8'));
  const missing = [];
  for (const c of file.carriers) for (const k of c.cuts) for (const voice of k.voices) if (!m.clips[`${voice}/${k.id}`]) missing.push(`${voice}/${k.id}`);
  assert.deepEqual(missing, []);
  assert.equal(m.engine.name, 'Kokoro-82M');
  assert.equal(m.version, 2);
  assert.ok(!Object.keys(m.clips).some((k) => /\/l-[a-z]$/.test(k)), 'no spelled-letter clips');
});

for (const id of PACKS) {
  test(`${id}: place-name clips (when rendered) cover every name in the pack`, { skip: !existsSync(join(ROOT, 'locations', id, 'voices', 'manifest.json')) }, () => {
    const { loc } = book(id);
    const m = JSON.parse(readFileSync(join(ROOT, 'locations', id, 'voices', 'manifest.json'), 'utf8'));
    for (const n of loc.names) assert.ok(m.clips[`am_michael/${n.id}`], n.id);
  });
}

test('phrases are rendered only for the voices of the roles that say them', () => {
  const v = coreVocabulary();
  assert.deepEqual([...v.phrases.get('p-mayday-mayday-mayday').voices].sort(), ['af_heart', 'am_michael', 'bf_emma', 'bm_fable']);
  assert.deepEqual([...v.phrases.get('p-say-souls-on-board-and-fuel-remaining').voices], ['am_michael']);
  assert.ok(Object.keys(TEMPLATES).length > 80);
});
