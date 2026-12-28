// The voices: Kokoro-82M local voices (Apache-2.0), pre-rendered to small clips so playback needs no network
// speech service. Pilots get any of the four; each ground or cockpit role has a fixed default voice.

export const VOICES = [
  { id: 'af_heart', lang: 'a', label: 'US English, female' },
  { id: 'am_michael', lang: 'a', label: 'US English, male' },
  { id: 'bf_emma', lang: 'b', label: 'UK English, female' },
  { id: 'bm_fable', lang: 'b', label: 'UK English, male' },
];

/** Default voice per role. Pilots pick one per aircraft (traffic.js). */
export const ROLE_VOICES = {
  pilot: null,
  unicom: 'bf_emma',
  awos: 'af_heart',
  approach: 'am_michael',
  guard: 'am_michael',
  event: 'bm_fable',
  cockpit: 'af_heart',
  instructor: 'am_michael',
};

/** Which voice says a call. */
export function voiceFor(call, fallback = 'am_michael') {
  return call.speaker?.voice || ROLE_VOICES[call.role] || fallback;
}

/** Roles whose calls go over the radio (get squelch and static); the rest are cockpit or intercom. */
export const RADIO_ROLES = new Set(['pilot', 'unicom', 'awos', 'approach', 'guard', 'event']);
