import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { loadLocation } from '../src/location.js';
import { createPhrasebook } from '../src/phrasebook.js';
import { createRng } from '../src/rng.js';
import { vocabularySet } from '../src/vocabulary.js';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const PACKS = readdirSync(join(ROOT, 'locations'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
export const rawPack = (id) => JSON.parse(readFileSync(join(ROOT, 'locations', id, 'location.json'), 'utf8'));
export const pack = (id) => loadLocation(rawPack(id));
export function book(id = 'example-field', seed = 1) {
  const loc = pack(id);
  const rng = createRng(seed);
  // Packs ship a clip for every name (test/vocabulary checks that), so calls use name tokens.
  return { loc, rng, pb: createPhrasebook(loc, { rng, vocabulary: vocabularySet(), nameClips: new Set(loc.names.map((n) => n.id)) }) };
}
export const testAircraft = (over = {}) => ({ id: 'test', reg: 'N123AB', prefix: 'November', description: 'high-wing', cockpit: 'basic',
  patternKt: 80, voice: 'am_michael', souls: 2, fuelMinutes: 45, ...over });
