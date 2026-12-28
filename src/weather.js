// Automated weather: build the spoken AWOS (or ATIS) broadcast from a weather state.
//
// Weather state:
//   { time: '1456',                       // zulu hhmm
//     wind: { dir: 270, speed: 8, gust: 0, variable: false },   // dir MAGNETIC, as broadcast (AIM 4-2-10)
//     visibilitySm: 10,
//     sky: [{ cover: 'FEW'|'SCT'|'BKN'|'OVC', baseFt: 4000 }] (AGL; empty = clear),
//     tempC: 12, dewC: 4, altimeter: 30.02, remarks: ['lightning distant west'] }
//
// What each AWOS level reports follows AIM 7-1-10: AWOS-1 altimeter/wind/temperature/dew point/density altitude,
// AWOS-2 adds visibility, AWOS-3 adds sky condition. Density altitude is reported only when it is more than
// 1,000 ft above the field elevation.

import * as say from './speak.js';
import { makeCall } from './template.js';
import { variants } from './templates.js';
import { PHONETIC } from './speak.js';

/** Pressure altitude then density altitude (PHAK rule of thumb: 120 ft per degree C off standard). */
export function densityAltitude(elevationFt, altimeterInHg, tempC) {
  const pa = elevationFt + (29.92 - altimeterInHg) * 1000;
  const isa = 15 - (2 * elevationFt) / 1000;
  return Math.round(pa + 120 * (tempC - isa));
}

const COVER = { FEW: 'few clouds', SCT: 'scattered clouds', BKN: 'broken', OVC: 'overcast' };

/** Spoken sky condition: "sky clear", "few clouds at four thousand", "ceiling one thousand two hundred overcast". */
export function skyWords(sky = []) {
  if (!sky.length) return say.words('sky clear below one two thousand');
  const parts = [];
  let ceilingSaid = false;
  for (const layer of sky) {
    const alt = say.altitude(layer.baseFt);
    if ((layer.cover === 'BKN' || layer.cover === 'OVC') && !ceilingSaid) {
      parts.push(say.join('ceiling', alt, COVER[layer.cover]));
      ceilingSaid = true;
    } else if (layer.cover === 'BKN' || layer.cover === 'OVC') {
      parts.push(say.join(alt, COVER[layer.cover]));
    } else {
      parts.push(say.join(COVER[layer.cover], 'at', alt));
    }
  }
  return say.join(parts);
}

/** The ceiling (lowest broken or overcast base in ft AGL), or Infinity. */
export function ceilingOf(sky = []) {
  const c = sky.filter((l) => l.cover === 'BKN' || l.cover === 'OVC').map((l) => l.baseFt);
  return c.length ? Math.min(...c) : Infinity;
}

/** Flight category from ceiling and visibility (VFR, MVFR, IFR, LIFR). */
export function flightCategory(wx) {
  const c = ceilingOf(wx.sky), v = wx.visibilitySm ?? 10;
  if (c < 500 || v < 1) return 'LIFR';
  if (c < 1000 || v < 3) return 'IFR';
  if (c <= 3000 || v <= 5) return 'MVFR';
  return 'VFR';
}

/**
 * The AWOS broadcast as a list of calls (one per sentence, so a listener can tune in mid-loop).
 * `airportName` is a spoken value from the location pack.
 */
export function awosBroadcast({ airportName, elevationFt, type = 'AWOS-3', channel = null }, wx) {
  const level = type.startsWith('ASOS') ? 4 : Number((type.match(/AWOS-(\d)/) || [0, 3])[1]);
  const t = (kind, slots) => makeCall({ kind, role: 'awos', channel, speaker: { id: 'awos' }, template: variants(kind)[0], slots: { airportName, ...slots } });
  const out = [t('awos.header', { time: say.zulu(wx.time) })];
  out.push(t('awos.wind', { wind: say.wind(wx.wind) }));
  if (level >= 2) out.push(t('awos.visibility', { visibility: say.visibility(wx.visibilitySm ?? 10) }));
  if (level >= 3) out.push(t('awos.sky', { sky: skyWords(wx.sky) }));
  out.push(t('awos.temps', { temperature: say.temperature(wx.tempC), dewpoint: say.temperature(wx.dewC) }));
  out.push(t('awos.altimeter', { altimeter: say.altimeter(wx.altimeter) }));
  const da = densityAltitude(elevationFt, wx.altimeter, wx.tempC);
  if (da > elevationFt + 1000) out.push(t('awos.densityAltitude', { densityAltitude: say.altitude(da) }));
  for (const r of wx.remarks || []) out.push(t('awos.remark', { remark: say.words(r) }));
  return out;
}

/** ATIS variant for towered fields (used by courses; the chatter scheduler sticks to AWOS). */
export function atisBroadcast({ airportName, elevationFt, channel = null }, wx, letter = 'A') {
  const word = { text: PHONETIC[letter.toUpperCase()], tokens: [PHONETIC[letter.toUpperCase()]] };
  const body = awosBroadcast({ airportName, elevationFt, type: 'AWOS-3', channel }, wx).slice(1);
  const t = (kind, slots) => makeCall({ kind, role: 'awos', channel, speaker: { id: 'awos' }, template: variants(kind)[0], slots: { airportName, ...slots } });
  return [t('atis.header', { letter: word, time: say.zulu(wx.time) }), ...body, t('atis.footer', { letter: word })];
}

/** A believable weather state for a location (demo and ambient use). */
export function randomWeather(rng, { prevailingDir = 270, elevationFt = 500, date = new Date() } = {}) {
  const month = date.getUTCMonth();
  const warm = [0, 0, 3, 8, 14, 19, 22, 21, 17, 10, 5, 1][month];
  const temp = Math.round(warm + rng.range(-4, 8) - (2 * elevationFt) / 1000);
  const dew = temp - rng.int(2, 12);
  const speed = rng.weighted([[2, rng.int(0, 2)], [5, rng.int(4, 9)], [3, rng.int(10, 16)]]);
  const gust = speed >= 10 && rng.chance(0.4) ? speed + rng.int(5, 10) : 0;
  const dir = Math.round(((prevailingDir + rng.range(-40, 40)) + 360) % 360 / 10) * 10 || 360;
  const sky = rng.weighted([
    [4, []],
    [3, [{ cover: 'FEW', baseFt: rng.int(30, 60) * 100 }]],
    [2, [{ cover: 'SCT', baseFt: rng.int(35, 55) * 100 }, { cover: 'BKN', baseFt: rng.int(70, 110) * 100 }]],
    [1, [{ cover: 'OVC', baseFt: rng.int(25, 45) * 100 }]],
  ]);
  const now = date;
  return {
    time: String(now.getUTCHours()).padStart(2, '0') + String(now.getUTCMinutes()).padStart(2, '0'),
    wind: { dir, speed, gust, variable: speed > 0 && speed < 6 && rng.chance(0.15) },
    visibilitySm: rng.weighted([[8, 10], [1, 7], [1, 5]]),
    sky, tempC: temp, dewC: dew,
    altimeter: Math.round(rng.range(29.78, 30.28) * 100) / 100,
    remarks: [],
  };
}
