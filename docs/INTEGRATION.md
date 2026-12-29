# Integration notes

How to plug the library into two kinds of host: a browser flight sim of a real county (with the player's radio and
position), and a ground-school course that teaches radio calls. These are **notes, not merges**: each host's owner
applies them. Everything below uses only the public API from `src/index.js`.

## Upgrading to 0.2 (phrase-level speech)

0.2.0 changes how speech is assembled; the call API is the same.

- **Calls carry `breaks`.** `makeCall()` / `fill()` now return `{ text, tokens, breaks }`: `breaks` are token
  positions where the speaker pauses (the template's commas). Hosts that build their own calls without `fill()`
  can leave it out (the whole call is then one phrase). `tokens` are still plain words, `name:<id>` place names and
  `p-<slug>` fixed phrases, exactly as in 0.1.
- **Manifest version 2.** `audio/manifest.json` and pack `voices/manifest.json` entries gain `words` (the tokens the
  clip covers, e.g. `["left", "downwind", "runway"]`), `at` (`"mid"`, `"end"` or `"any"`) and a top-level
  `decoderDelay` (`{ ogg, mp3 }` seconds to skip at the start of each decoded clip). Clip ids are no longer one word
  each: `left_downwind_runway~m`, `2_8~e`, `traffic~e`, `p-mayday-mayday-mayday`. `ChatterAudio` still reads version 1
  manifests (each clip then covers its own id), so an old pack `voices/` folder keeps working.
- **Players.** `ChatterAudio.plan(call)` still returns a flat clip list; `planCall(call)` returns
  `{ phrases: [{ clips }], missing }`, and `canVoice(call)` says whether every word has a clip. A host with its own
  player can use the exported `buildIndex(manifest, baseUrl, format)`, `planSpeech(call, voice, [packIndex, coreIndex])`
  and `timeline(plan)` (clip start times with a 12 ms overlap inside phrases and ~150 ms pauses at breaks).
- **No more spelling.** `say.placeName()` never returns `l-<letter>` tokens and the core has no letter clips. A call
  with a word no clip covers is spoken by the browser voice (`speechFallback`), so ship a pack's `voices/` folder
  (render it with `node scripts/build-voice-list.mjs locations/<id>` + `render_voices.py --tokens ... --out ...`).
- **Pack voice lists** (`voices/voice-names.json`) are format 2 too (one carrier sentence per name); re-render packs
  made for 0.1 with the 0.2 renderer to get trimmed clips and the decoder-delay value (old packs still play).
- **Ground School radio course:** `call.tokens` + `call.breaks` + `call.speaker.voice` is all a course needs to hand
  to `ChatterAudio.play`. Courses that played single-word clips by id must switch to `planCall()` (ids changed).

## 1. A flight sim of a real place

### What the sim provides

| The library needs | Where a sim usually has it |
| --- | --- |
| A location pack | Copy `locations/front-royal-kfrr/` (or build your own, see MAKE-YOUR-OWN-LOCATION.md) into the sim. Keep it with the sim's other regional data, not inside the vendored library folder, so the library can be updated without touching it. |
| Player position, altitude MSL and above ground, ground track, ground speed, on-ground flag | The flight model's state each frame. |
| The tuned COM frequency | The sim's radio panel (or a hardware radio panel). |
| Pattern leg and runway, if known | Optional. A simple leg classifier from position relative to the runway is enough (see "Pattern legs" below). |
| Sim time | Any monotonically increasing milliseconds; pass the same clock to the scheduler and audio. |
| A user gesture | Browsers allow sound only after a click or key press; create the audio after one. |

### Wiring sketch

```js
import {
  loadLocation, createPhrasebook, createScheduler, createRng, ChatterAudio, vocabularySet,
  AirspaceMonitor, airspaceCalls, Instructor, CockpitWatcher, EmergencyFlow,
} from './vendor/avioweave-radio-chatter/src/index.js';

const loc = loadLocation(await (await fetch('/data/radio/front-royal-kfrr/location.json')).json());
const audio = new ChatterAudio({ baseUrl: '/vendor/avioweave-radio-chatter/audio/' });
await audio.load();
await audio.usePack({ baseUrl: '/data/radio/front-royal-kfrr/voices/', names: loc.names });

const rng = createRng(Date.now() % 1e6);
const pb = createPhrasebook(loc, { rng, vocabulary: vocabularySet(), nameClips: audio.nameClips() });
const sched = createScheduler({ loc, pb, rng, durationOf: (c) => audio.duration(c) * 1000, startMs: simMs(),
  localMinutes: simLocalMinutes() });           // the unicom only answers during the pack's attended hours
const me = { id: 'player', reg: 'N123AB', prefix: 'November', description: 'high-wing', cockpit: 'basic', voice: 'am_michael' };
const monitor = new AirspaceMonitor(loc.airspace, { magVarWest: loc.airport.magVarWest });
const instructor = new Instructor(pb);
const cockpit = new CockpitWatcher(pb, 'basic'); // match the player's airplane: basic | glass | advanced

sched.on((tx) => {                               // every transmission on every frequency
  const c = tx.call;
  const heard = tx.player || c.channel === radio.com1 || c.channel === 121.5 || c.channel === 'intercom' || c.channel === 'cockpit';
  if (heard && tx.heard !== false) playAt(tx.start, () => audio.play(c));   // tx.heard also applies radio range
  hud.transcript(c.text);
});

function everyFrame() {
  sched.setPlayer({ aircraft: me, position: { lat, lon }, altFt, aglFt, trackTrue, onGround,
    tunedMhz: radio.com1, leg: patternLeg(), runway: runwayInUse() });
  sched.advance(simMs());
}

function everySecond() {
  const flight = { position: { lat, lon }, altFt, aglFt, trackTrue, groundSpeedKt };
  for (const alert of monitor.update(flight, simMs())) {
    sched.inject(airspaceCalls(pb, { ...me, altFt }, alert, { onFrequency: onFlightFollowing, cockpit: me.cockpit }));
  }
  const coach = instructor.update(instructorState(), simMs());   // only when the player turned the instructor on
  if (coach) sched.inject([coach]);
  for (const o of cockpit.update(cockpitState(), simMs())) o.type === 'tone' ? audio.tone(o.id) : sched.inject([o]);
}
```

### The player's own radio calls

Give the player a "push to talk" menu (or key bindings) that builds calls from the phrasebook and sends them
through the scheduler so they take the channel like everyone else:

```js
const r = sched.playerTransmit(pb.leg(me, loc.ends.find((e) => e.id === '28'), 'downwind', 'full stop'));
if (!r.ok) hud.flash('Frequency busy');            // someone else was talking: you were stepped on
else { const tip = instructor.onPlayerCall(r.tx.call.text, simMs()); if (tip) sched.inject([tip]); }
```

The scheduler reacts: the unicom answers fuel, car, parking and advisory requests during attended hours; other
pilots in the pattern say they have you in sight, or warn you when you announce the other runway; approach runs
the flight-following exchange (request, details, squawk, readback, radar contact).

### KFRR specifics (from the pack, nothing in the core)

- CTAF/UNICOM 123.0. The pack's `lighting` notes that keying the mic on 123.0 turns on the runway 10/28 lights
  (AIM 2-1-8: 7 clicks in 5 seconds for high intensity). A sim can count mic clicks on the CTAF and light the
  runway; the library does not model lighting.
- AWOS-3 on 121.85: the scheduler loops the broadcast on that frequency; nearby AWOS (OKV 124.85, LUA 118.275)
  are in `nearbyFields` if the sim wants to loop them too (`awosBroadcast` with a weather state per field).
- Potomac Approach 120.45 handles flight following and emergencies. Emergencies divert to the nearest of the
  field, Winchester or Luray.
- Shenandoah National Park is a `park` area: the instructor reminds the player of the 2,000 ft above-ground advice
  when they are low over it. The Dulles Mode C veil reaches the east edge of the county; the Class B and the DC SFRA
  are outside the county, so an "airspace bust" there means flying east out of the county.
- Glider and parachute operations are in the airport remarks; the pack turns on the jump-plane call
  (`traffic.parachuteOps`) and has a glider in the traffic mix.
- The Pumpkin Drop is fiction in this pack (frequency, coordinator, target and rings made up). A sim event mode
  can start it with `eventCalls(pb, loc.events[0])` and `dropRun(...)`, scoring the player's real impact point
  with `scoreDrop`.

### Suggested patch for a county sim

A minimal, low-risk adoption in a sim like the Warren County one (three.js, no build step, modules under `web/js/`):

1. Vendor the library unchanged: `web/vendor/avioweave-radio-chatter/` (src/, audio/) plus a `VERSION.md` with the
   source tag and commit. The audio folder is about 12 MB (each clip as Opus and MP3).
2. Put the pack in the sim's private data folder (for example `<data>/radio/front-royal-kfrr/`), served by the
   sim's own server, so real-place data stays with the sim.
3. Add one module, `web/js/radio/chatter.js`, that owns the wiring sketch above, with a single hook from the main
   loop (wrap the app's update method from the module, as other add-ons do) and an off-by-default Settings toggle
   ("Radio chatter") plus a COM frequency readout and a push-to-talk menu (key `T`, if free).
4. Feed it the plane's state; for `patternLeg()` classify the player's position in runway coordinates (upwind,
   crosswind, downwind, base, final) with a 0.3 nm hysteresis.
5. Hook the "Pumpkin Drop" event mode (if the sim has one) to `eventCalls` and `scoreDrop`.
6. Tests: a node test that loads the pack and runs the scheduler for an hour of sim time (no overlap, calls heard
   only on the tuned frequency); one browser check that the toggle starts chatter with Web Audio mocked.

## 2. A ground-school radio course

A course that teaches "radio calls and the airport weather recording" can use the library as its question
generator and voice. Ground-school courses plug into the host through its course contract (a course module with
prompts, a `check` function and a `solution` per prompt); the library supplies the content:

| Course item | Library call |
| --- | --- |
| "What runway is this pilot using? Which leg?" | Build a random call with `pb.leg(ac, end, leg)`; the prompt plays `call` audio, the answer is `call.meta.leg` / `call.meta.runway`. |
| "Say this call" (speak or type mode) | Show a situation ("You are on left downwind for runway 16 at Example Field, touch and go"), the expected answer is `pb.leg(...).text`; grade with the course's word-by-word scorer. |
| "Fill in the missing words" | Take any call's `text` and blank out the slot words (`slotsOf(template)` tells you which parts were slots). |
| AWOS listening | `awosBroadcast(...)` from `randomWeather(rng)`: ask for wind, altimeter, ceiling; the weather state is the answer key. `flightCategory(wx)` gives VFR/MVFR/IFR for "can I go?" questions. |
| Numbers by ear | `say.altitude`, `say.heading`, `say.frequency`, `say.callsign` produce the exact wording and the clip tokens. |
| Emergency procedure | Step through `EmergencyFlow`: each state is one question ("What does the controller ask next?" -> souls on board and fuel remaining). |
| Unicom is not a clearance | Present `pb.advisory(...)` and ask whether the pilot was "cleared to land" (no: unicom gives advisories only). |

A course module sketch (the host's course contract: items, levels with `make(ctx)`, prompts with `check` and
`solution`):

```js
import { loadLocation, createPhrasebook, wrapRng, favoredRunway, makeAircraft, awosBroadcast, randomWeather }
  from '../../vendor/avioweave-radio-chatter/src/index.js';
import packJson from './example-field.js';      // the fictional pack, copied in as a JS module
const loc = loadLocation(packJson);

const legLevel = {
  id: 'legs', title: 'Which leg?', pool: 'legs', single: true,
  make(ctx) {
    const rng = wrapRng(() => ctx.rng());       // keep ?seed=N repeatable: all randomness from ctx
    const pb = createPhrasebook(loc, { rng });
    const item = ctx.pick('legs');               // e.g. 'downwind'
    const end = rng.pick(loc.ends);
    const call = pb.leg(makeAircraft(loc, rng), end, item);
    const options = ['crosswind', 'downwind', 'base', 'final'];
    return {
      items: [item], label: 'Self-announce', question: 'Where is this airplane?', hint: 'Press 1-4.',
      scene: { audio: call.tokens, voice: call.speaker.voice, transcriptAfter: call.text },
      answer: { type: 'choose', options }, text: item, solution: options.indexOf(item),
      check: (i) => ({ correct: options[i] === item, expected: item, detail: `"${call.text}"` }),
    };
  },
};
```

Use the fictional `example-field` pack in public course material. Courses that want local flavor can load any pack;
keep real-place packs out of public builds unless their facts are cited and current.

Audio: the course can reuse `ChatterAudio` (radio effect and static) or its own player with the library's clip
manifest (`audio/manifest.json`, same voices: af_heart, am_michael, bf_emma, bm_fable).

## What the library does not do

- No tower operations: no clearances to land or take off at the home field (by design; non-towered only).
- No lighting, transponder or navigation simulation; it only talks.
- No speech recognition of the player's voice: player calls are built from menus. A host can add recognition and map
  the transcript to the nearest call template.
