<a href="https://avioweave.github.io/"><img src="https://avioweave.github.io/brand/avioweave-icon-rounded.svg" width="32" height="32" alt="AvioWeave" align="left"></a>

# AvioWeave Radio Chatter

<img src="icon.svg" width="72" height="72" alt="icon" align="right">


![AvioWeave Radio Chatter: hear the traffic around you. A trainer plane flies over a small airfield at sunset beside a pilot's headset.](docs/social-preview-640.jpg)

Make the sky in a browser flight sim sound alive. This library writes and voices the radio traffic you hear around a
small airport with no control tower: pilots announcing where they are, the person at the front desk answering on the
radio, the automated weather recording, planes talking to each other, a controller handling flight following and
emergencies, warnings when someone heads into restricted airspace, a fly-in contest calling hits and misses, the
airplane's own warning voices, and a flight instructor in the right seat who tells you when you are five knots fast.

Live demo: https://avioweave.github.io/radio-chatter/

**See the family together:** [AvioWeave Sim](https://github.com/avioweave/sim) is a browser sim where you drive and fly a real county (Warren County, Virginia). Live demo: https://avioweave.github.io/sim/ All AvioWeave libraries: https://github.com/avioweave and https://avioweave.github.io/

![The demo at 1440x760: the airport scene on the left, the radio, buttons and transcript on the right](docs/screenshots/1440-ambient.png)

Part of the AvioWeave family of browser tools for home flight simulation. MIT licensed. No dependencies, no build
step. Not for navigation, and not a substitute for flight training.

## What you hear, and why it sounds like that

At an airport without a tower, **nobody gives permission** to land or take off. Pilots share one radio frequency,
the **CTAF** (common traffic advisory frequency), and simply tell each other where they are and what they will do.
That is called **self-announcing**, and the FAA's Aeronautical Information Manual (AIM 4-1-9) describes how:

> Example Field traffic, November one two three alfa bravo, left downwind runway one six, touch and go, Example Field.

The airport's name comes first and last (so pilots at another airport on the same frequency know it isn't them),
then the call sign, where the plane is, the runway number (never "the active runway"), and the plan.

Other voices you will hear:

| Voice | What it is | Example |
| --- | --- | --- |
| **Pilots** | Self-announcing around the pattern: taxiing, departing, 10 miles out, downwind, base, final, clear of the runway | "Example Field traffic, Experimental five zero seven mike mike, ten miles northwest, three thousand five hundred, inbound for landing runway three four, Example Field" |
| **Unicom** | The person at the airport office with a radio. Gives advice only: wind, which runway people are using, fuel, the courtesy car, where to park. Never a clearance. Silent after hours. | "November one two three alfa bravo, Example Field unicom, wind three four zero at seven, runway three four favored, no reported traffic" |
| **Pilots to pilots** | "I have you in sight", "who's on the ground, can I get a wind check?", "be advised, traffic is using runway three four" | "November three alfa bravo has the high-wing on downwind in sight, number two behind" |
| **Automated weather** | The AWOS loop on its own frequency, built from a weather state | "Example Field automated weather observation, one four five six zulu. Wind three four zero at one two gusts one eight. Visibility one zero..." |
| **Approach** | Radar controller: flight following, traffic alerts, handoffs | "November one two three alfa bravo, squawk four two one three, Example Field altimeter three zero zero one" |
| **Emergency** | MAYDAY or PAN-PAN; the controller asks for souls on board and fuel remaining, points to the nearest field and gives a heading | "Say souls on board and fuel remaining." "Two souls on board, forty five minutes of fuel." |
| **Airspace warnings** | From approach if you are talking to them, otherwise a broadcast on the emergency frequency | "...you are four miles south of the North Range restricted area, which is active, turn left heading two seven zero immediately" |
| **Event coordinator** | A made-up fly-in contest: drop a flour sack on a target, hear the score | "Three alfa bravo, nice drop, inner ring, twenty feet" |
| **Cockpit** | Warning tones and voices, only for airplanes that would have them | stall horn; "Traffic, two o'clock, high, two miles"; autopilot disconnect tone |
| **Instructor** | Coaching from the right seat (no radio static) | "Watch your airspeed, you are five knots fast." "You skipped the before landing checklist." |

## Try the demo

Open the live demo (or serve this folder with any static web server and open `index.html`). Press **Start sound**
(browsers only allow sound after a click).

- The **scene** on the left is a top-down view: the runway, the dashed traffic pattern, other aircraft (green),
  you (yellow), airspace outlines and the drop target. Aircraft that are talking get a red ring. There is no text in
  the scene; the legend and a status line sit underneath it.
- The **radio** on the right is a frequency selector: CTAF and unicom, the weather recording, approach, the event
  frequency, and guard (121.5, always monitored). You only hear what is on your frequency, like a real radio.
- **Make something happen** buttons: an emergency, an airspace bust, the target drop, the instructor, and your own
  calls (fuel, airport advisory, wind check, flight following).
- The **transcript** lists everything you heard. Tick *all frequencies* to see what you are missing elsewhere.
- **Location** switches between location packs; **Load location.json** tries your own.

## Location packs: no real places in the core

The code, the templates and the voice clips contain **no real place names, airport identifiers, frequencies,
runways, landmarks or event names**. Templates only have placeholders such as `{airportName}`, `{runway}`,
`{approachName}`, `{eventName}`, `{landmark}`. Everything about a place lives in `locations/<id>/`:

- `location.json`: the airport, its frequencies, runways, field elevation, magnetic variation, nearby fields,
  airspace areas, landmarks for position reports, events, and the traffic mix
- `voices/`: optional clips of the place names
- `SOURCES.md`: where every fact came from

Two packs ship:

- `locations/example-field/`: **fictional**, the demo's default.
- `locations/front-royal-kfrr/`: a **real** non-towered airport in Virginia, built only from public FAA data with each
  fact cited. It is a worked example of a real place (not part of the core), and its event is marked as fiction.

A test fails if any string from the real pack (names, identifiers, frequencies, runway numbers, landmarks) shows up
in the core. To make your own pack, read [docs/MAKE-YOUR-OWN-LOCATION.md](docs/MAKE-YOUR-OWN-LOCATION.md).

## Using the library

```js
import { loadLocation, createPhrasebook, createScheduler, createRng, ChatterAudio, vocabularySet } from './src/index.js';

const loc = loadLocation(await (await fetch('locations/example-field/location.json')).json());
const audio = new ChatterAudio({ baseUrl: 'audio/' });
await audio.load();
await audio.usePack({ baseUrl: 'locations/example-field/voices/', names: loc.names });

const rng = createRng(42);                     // seeded: the same seed replays the same afternoon
const pb = createPhrasebook(loc, { rng, vocabulary: vocabularySet(), nameClips: audio.nameClips() });
const sched = createScheduler({ loc, pb, rng, durationOf: (call) => audio.duration(call) * 1000 });

sched.setPlayer({ tunedMhz: loc.frequencies.ctaf, position: loc.airport.position, aglFt: 1000 });
sched.on((tx) => { if (tx.heard) audio.play(tx.call); console.log(tx.call.text); });
setInterval(() => sched.advance(performance.now()), 250);
```

Every call is a plain object:

```js
{ kind: 'ctaf.downwind', role: 'pilot', channel: 122.725, speaker: { id, callsign, voice },
  text: 'Example Field traffic, November one two three alfa bravo, left downwind runway one six, full stop, Example Field',
  tokens: ['l-e', ..., 'traffic', 'november', '1', '2', '3', 'alfa', 'bravo', 'left', 'downwind', ...], priority: 0, meta: {...} }
```

`text` goes in a transcript; `tokens` are the words the player voices, and `breaks` the token positions where the
speaker pauses (the template's commas). The player covers each stretch between pauses with the fewest phrase clips.

### The pieces

| Module | What it does |
| --- | --- |
| `speak.js` | How numbers and letters are said on the radio: `callsign('N123AB')` -> "November one two three alfa bravo", `runway('28')` -> "two eight", `altitude(2500)` -> "two thousand five hundred", `altitude(10000)` -> "one zero thousand", headings, frequencies with "point", squawk codes, altimeter, zulu time, wind, clock positions. |
| `template.js`, `templates.js` | The phraseology engine. Every call type is a template with `{slots}`; `[[fixed phrases]]` play from one natural-sounding clip. A missing slot throws, so a broken call never goes out half-said. |
| `location.js` | Validates a location pack (`validateLocation` lists every problem by field) and normalizes it (`loadLocation`). |
| `phrasebook.js` | Builds calls for one location: CTAF (taxi, departing, inbound, each pattern leg, clear, go-around, extending, emergency landing, jump plane), plane to plane, unicom (advisory, fuel, car, parking, radio check), flight following. |
| `weather.js` | Spoken AWOS (and ATIS) from a weather state, by AWOS level; density altitude; ceilings; flight category; random believable weather. |
| `airspace.js` | Geometry: inside / approaching / clear for circles and polygons with floors and ceilings, time to the boundary along your track, an escape heading (magnetic) and turn direction; a monitor that announces each approach once; the warning calls. |
| `emergency.js` | The emergency as a state machine: declared, acknowledged (souls on board and fuel), informed, vectored, field in sight, handed off, landed, closed, or canceled. Out-of-order steps throw. |
| `event.js` | Target drop events: scores an impact (rings, bullseye, long/short, left/right) and the coordinator's calls. |
| `cockpit.js` | Callouts and tones fitted to the airplane: `basic` (stall horn only), `glass` (traffic, terrain, autopilot tone, altitude alert), `advanced` (adds gear horn, "five hundred", "minimums"). |
| `instructor.js` | Coaching rules on the flight state (airspeed, rudder, pattern altitude, bank, checklist, flaps, carb heat, unstable approach, taxi speed, wind, centerline, praise) and on your radio calls (airport name at both ends, runway numbers, missed leg calls), with cooldowns so it doesn't nag. |
| `scheduler.js` | Ambient traffic: aircraft fly pattern work, arrivals, departures and wind checks and announce each step; one transmission at a time per frequency with human gaps; stale position reports are dropped; quiet stretches; the AWOS loops; replies to the player (and the player can be stepped on). |
| `audio.js`, `chunks.js` | Web Audio player: covers each phrase with the fewest clips and joins them with short crossfades, pauses at commas, radio band-limiting and a little distortion, hiss while the mic is keyed, a squelch tail at the end, synthesized cockpit tones, and the browser's own speech as a fallback when no clips are present. |
| `inventory.js`, `vocabulary.js`, `voices.js` | Which sentences the speech model reads and which runs of words are cut from them as clips; the word list; which voice says what. |

## Voices

The voices are pre-rendered with **Kokoro-82M** (Apache-2.0), a small speech model that runs offline on a CPU, so
playback is instant, works without a network speech service and sounds the same in every browser.

| Voice | Description | Used for |
| --- | --- | --- |
| `af_heart` | US English, female | pilots, automated weather, cockpit voice |
| `am_michael` | US English, male | pilots, approach, guard, instructor |
| `bf_emma` | UK English, female | pilots, unicom |
| `bm_fable` | UK English, male | pilots, event coordinator |

### How speech is put together

A transmission is played from a few **phrase clips**, not one clip per word. Version 0.1 joined single words, each
read on its own with its own full stop and silence, which sounded like a robot reading one word at a time.

1. **Clips are cut from whole sentences.** The speech model reads each template as a full sentence (filled with
   made-up sample values), and the fixed runs of words are cut out of it using the model's own word timings:
   "traffic", "left downwind runway", "taxiing to runway", "full stop", "can I get the fuel truck when I land".
   Slots with a short fixed list of values (left/right, full stop/touch and go/low approach, turn left/right) are
   read with each value and cut together with the words around them.
2. **Numbers and callsigns are read in context too.** Runway numbers ("two eight", said after "runway"),
   altitudes ("three thousand" + "five hundred"), distances ("ten miles"), clock positions, wind ("two seven zero" +
   "at eight" + "gusts one eight") come from sentences of that shape. Digits and phonetic letters are cut from
   spelled-out sequences in two forms: inside a sequence (no falling pitch) and at its end. A callsign is
   "November" + digits in the inside form + the last letter in the end form.
3. **The player picks the fewest clips.** `src/chunks.js` splits a call at its commas (the template's own pauses),
   then covers each phrase with the fewest clips, preferring the inside or end form by position. Inside a phrase the
   clips overlap by 12 ms with matching fades; a short pause (about 150 ms, varied a little) falls only at commas.
   The radio effect, hiss and squelch tail are unchanged.
4. **Nothing is spelled letter by letter.** If a call has a word no clip covers (for example a place name in a
   location file you load yourself, without its `voices/` folder), the browser's own voice reads that whole call.
   The tests fail if any call the library makes has a word the clips don't cover.

Fixed lines ("say souls on board and fuel remaining", "traffic, traffic") are cut whole, for the voice of the role
that says them. Place names come from the location pack's `voices/` folder, one clip per full name.

Clips are mono Ogg Opus with an MP3 copy for browsers without Opus. To re-render (Python with `kokoro`,
`soundfile` and ffmpeg):

```
node scripts/build-voice-list.mjs                       # scripts/voice-tokens.json: the sentences and cuts
CUDA_VISIBLE_DEVICES= python scripts/render_voices.py    # audio/<voice>/<clip>.ogg|mp3 + audio/manifest.json
node scripts/coverage.mjs                               # every call covered? clips per call
```

To hear whole calls the way the player joins them, and check them with a speech recognizer:

```
node scripts/plan-calls.mjs pick calls.json 24          # random full calls, 24 per voice
node scripts/plan-calls.mjs new calls.json timeline.json
python scripts/mix_calls.py timeline.json out/ --whisper small.en --pitch   # WAVs + word error rate
```

## Tests

```
npm test                                                 # node --test: phrasing, templates, packs, scheduler, flows, geometry
node test/browser.mjs http://127.0.0.1:PORT/ docs/screenshots   # the demo in headless Chromium, audio mocked
```

The unit tests cover number and callsign phrasing, template filling, schema validation of every pack, the
no-real-places-in-core check, scheduler spacing and no overlap at every traffic level, quiet stretches, replies to
the player, emergency states, airspace geometry, event scoring, cockpit fitting, instructor rules, and that every
word any call produces is covered by the rendered clips (no spelled letters, fewer clips than words). The browser test drives every button with both packs, loads
your own location file, checks there is no page scrolling at 1440x760 and 1280x700 and nothing drawn over the
scene, and decodes one real clip.

## Files

```
index.html, demo/          the demo page (scene.js draws the airport; main.js wires it up)
src/                       the library (index.js exports everything; VERSION lives here)
locations/                 location packs (index.json lists them for the demo)
audio/                     core voice clips + manifest.json
scripts/                   build-voice-list.mjs, render_voices.py, coverage.mjs, plan-calls.mjs, mix_calls.py
test/                      unit tests (*.test.mjs) and the browser test
docs/                      INTEGRATION.md, MAKE-YOUR-OWN-LOCATION.md, SOURCES.md, screenshots, social preview
CHANGELOG.md               what changed in each release
```

## Where the facts come from

FAA public-domain publications only: the Aeronautical Information Manual, JO 7110.65, AC 91-36D, the Airplane
Flying Handbook and the Pilot's Handbook of Aeronautical Knowledge. The full list, the fiction notes and the voice
credits are in [docs/SOURCES.md](docs/SOURCES.md); each location pack cites its own facts. No commercial study
material was used. Aircraft are described generically ("high-wing", "low-wing"), never by brand or model.

## About the name

AvioWeave tools weave small aviation pieces into home flight simulators. This one weaves in the radio.

## License

MIT. Voice model and voices: Apache-2.0 (Kokoro-82M). See [LICENSE](LICENSE) and [docs/SOURCES.md](docs/SOURCES.md).
