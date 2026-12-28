import test from 'node:test';
import assert from 'node:assert/strict';
import { fill, slotsOf, phrasesOf, literalWordsOf, phraseId } from '../src/template.js';
import { TEMPLATES, variants } from '../src/templates.js';
import * as say from '../src/speak.js';

test('fill puts callsign, runway and altitude in the right places', () => {
  const c = fill('{airportName} traffic, {callsign}, left downwind runway {runway}, {altitude}, {airportName}', {
    airportName: say.words('Test Field'), callsign: say.callsign('N123AB'), runway: say.runway('28'), altitude: say.altitude(1500),
  });
  assert.equal(c.text, 'Test Field traffic, November one two three alfa bravo, left downwind runway two eight, one thousand five hundred, Test Field');
  assert.deepEqual(c.tokens, ['test', 'field', 'traffic', 'november', '1', '2', '3', 'alfa', 'bravo', 'left', 'downwind', 'runway', '2', '8',
    '1', 'thousand', '5', 'hundred', 'test', 'field']);
});

test('fixed phrases become one clip token', () => {
  const c = fill('{callsign}, roger, [[say souls on board and fuel remaining]]', { callsign: say.callsign('N1') });
  assert.equal(c.text, 'November one, roger, say souls on board and fuel remaining');
  assert.equal(c.tokens.at(-1), phraseId('say souls on board and fuel remaining'));
  assert.equal(c.tokens.at(-1), 'p-say-souls-on-board-and-fuel-remaining');
});

test('a missing slot throws instead of going out half-said', () => {
  assert.throws(() => fill('{airportName} traffic, {callsign}', { airportName: 'X' }), /callsign/);
});

test('slot, phrase and literal helpers', () => {
  assert.deepEqual(slotsOf('{a} and {b}'), ['a', 'b']);
  assert.deepEqual(phrasesOf('x [[Traffic, traffic]]').map((p) => p.id), ['p-traffic-traffic']);
  assert.deepEqual(literalWordsOf('{a} traffic, [[x y]] runway {b}'), ['traffic', 'runway']);
});

test('every template parses and uses only placeholder slots', () => {
  for (const kind of Object.keys(TEMPLATES)) {
    for (const t of variants(kind)) {
      const slots = Object.fromEntries(slotsOf(t).map((s) => [s, say.words('x')]));
      const c = fill(t, slots);
      assert.ok(c.text.length > 0, kind);
      assert.ok(!/[{}[\]]/.test(c.text), `${kind}: leftover brackets in "${c.text}"`);
    }
  }
});

test('CTAF self-announce templates start and end with the airport name (AIM 4-1-9)', () => {
  for (const kind of Object.keys(TEMPLATES).filter((k) => k.startsWith('ctaf.') && !['ctaf.wrongRunway'].includes(k))) {
    for (const t of variants(kind)) {
      assert.match(t, /^\{airportName\} traffic/, kind);
      assert.match(t, /\{airportName\}$/, kind);
      assert.ok(!/active runway/i.test(t), kind);
    }
  }
});
