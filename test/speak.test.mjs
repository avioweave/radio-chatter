import test from 'node:test';
import assert from 'node:assert/strict';
import * as say from '../src/speak.js';

test('callsigns: digits and phonetic letters', () => {
  assert.equal(say.callsign('N123AB').text, 'November one two three alfa bravo');
  assert.deepEqual(say.callsign('N123AB').tokens, ['november', '1', '2', '3', 'alfa', 'bravo']);
  assert.equal(say.spell('123AB').text, 'one two three alfa bravo');
  assert.equal(say.callsign('N123AB', { type: 'Experimental' }).text, 'Experimental one two three alfa bravo');
  assert.equal(say.callsign('N123AB', { type: 'Experimental', short: true }).text, 'Experimental three alfa bravo');
  assert.equal(say.callsign('N9X').text, 'November niner x-ray');
});

test('runways', () => {
  assert.equal(say.runway('28').text, 'two eight');
  assert.deepEqual(say.runway('28').tokens, ['2', '8']);
  assert.equal(say.runway('09L').text, 'zero niner left');
  assert.equal(say.runway('4R').text, 'four right');
  assert.throws(() => say.runway('Q'));
});

test('altitudes (AIM 4-2-9)', () => {
  assert.equal(say.altitude(2500).text, 'two thousand five hundred');
  assert.equal(say.altitude(10000).text, 'one zero thousand');
  assert.equal(say.altitude(12500).text, 'one two thousand five hundred');
  assert.equal(say.altitude(800).text, 'eight hundred');
  assert.equal(say.altitude(3000).text, 'three thousand');
  assert.equal(say.altitude(17950).text, 'flight level one eight zero');
  assert.equal(say.altitude(25000).text, 'flight level two five zero');
  assert.equal(say.altitude(1749).text, 'one thousand seven hundred');
});

test('headings, frequencies, squawk, altimeter, time', () => {
  assert.equal(say.heading(270).text, 'two seven zero');
  assert.equal(say.heading(5).text, 'zero zero five');
  assert.equal(say.heading(0).text, 'three six zero');
  assert.equal(say.frequency(122.8).text, 'one two two point eight');
  assert.equal(say.frequency('118.275').text, 'one one eight point two seven five');
  assert.equal(say.frequency(120).text, 'one two zero point zero');
  assert.equal(say.squawk(7700).text, 'seven seven zero zero');
  assert.equal(say.altimeter(29.92).text, 'two niner niner two');
  assert.equal(say.zulu('0456').text, 'zero four five six zulu');
});

test('wind, counts, miles, clock, temperature, visibility, compass', () => {
  assert.equal(say.wind({ dir: 270, speed: 8 }).text, 'two seven zero at eight');
  assert.equal(say.wind({ dir: 270, speed: 12, gust: 20 }).text, 'two seven zero at one two gusts two zero');
  assert.equal(say.wind({ dir: 90, speed: 1 }).text, 'calm');
  assert.equal(say.count(45).text, 'forty five');
  assert.equal(say.count(112).text, 'one hundred twelve');
  assert.equal(say.count(13).text, 'thirteen');
  assert.equal(say.miles(10).text, 'ten miles');
  assert.equal(say.miles(1).text, 'one mile');
  assert.equal(say.clock(2).text, "two o'clock");
  assert.equal(say.clock(0).text, "twelve o'clock");
  assert.equal(say.temperature(-3).text, 'minus three');
  assert.equal(say.visibility(10).text, 'one zero');
  assert.equal(say.visibility(0.5).text, 'one half');
  assert.equal(say.visibility(2.5).text, 'two and one half');
  assert.equal(say.compass(315).text, 'northwest');
});

test('place names: own clip or plain words, never spelled letter by letter', () => {
  const vocab = new Set(['field', 'the']);
  assert.deepEqual(say.placeName('Example Field', { vocabulary: vocab }).tokens, ['example', 'field']);
  assert.ok(!say.placeName('Zyx Field').tokens.some((t) => t.startsWith('l-')));
  assert.deepEqual(say.placeName('Example Field', { vocabulary: vocab, nameClips: new Set(['example-field']) }).tokens, ['name:example-field']);
  assert.equal(say.placeName('Example Field').text, 'Example Field');
});
