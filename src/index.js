// AvioWeave Radio Chatter (avioweave-radio-chatter), part of the AvioWeave family of browser tools for home flight
// simulation: believable radio traffic for a non-towered airport. Self-announce calls on the common traffic
// frequency, the airport's unicom, automated weather, planes talking to each other, flight following, emergencies,
// airspace warnings, a target-drop event coordinator, cockpit callouts and an instructor who coaches.
// Every place-specific fact lives in a location pack (locations/<id>/location.json); the core has none.
// No dependencies, no build step.
export const VERSION = '0.2.0';

export * as say from './speak.js';
export { createRng, wrapRng } from './rng.js';
export { fill, makeCall, phraseId, slotsOf, phrasesOf, literalWordsOf } from './template.js';
export { TEMPLATES, variants } from './templates.js';
export { validateLocation, loadLocation, collectNames, favoredRunway, isAttended, LOCATION_SCHEMA, LOCATION_VERSION, AIRSPACE_KINDS,
  EVENT_KINDS, COCKPIT_PROFILES } from './location.js';
export { createPhrasebook, channelFor, channelForKind, roleOf, clockOf, fuelWords } from './phrasebook.js';
export { awosBroadcast, atisBroadcast, randomWeather, densityAltitude, skyWords, ceilingOf, flightCategory } from './weather.js';
export { checkAirspace, AirspaceMonitor, airspaceCalls, horizontal, vertical } from './airspace.js';
export { EmergencyFlow, EMERGENCY_STATES, fuelTime } from './emergency.js';
export { scoreDrop, eventCalls, dropRun, roughFeet } from './event.js';
export { CockpitWatcher, COCKPIT_FEATURES, hasFeature } from './cockpit.js';
export { Instructor, COACH_RULES } from './instructor.js';
export { createScheduler, estimateDuration, DENSITY } from './scheduler.js';
export { makeAircraft, randomRegistration, isValidRegistration } from './traffic.js';
export { VOICES, ROLE_VOICES, voiceFor, RADIO_ROLES } from './voices.js';
export { coreVocabulary, vocabularySet, SLOT_WORDS, SAY_AS } from './vocabulary.js';
export { ChatterAudio } from './audio.js';
export { buildIndex, planSpeech, planPhrase, phrasesOfTokens, timeline, TIMING } from './chunks.js';
export * as geo from './geo.js';
