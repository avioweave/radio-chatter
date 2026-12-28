# Make your own location

The radio chatter library knows nothing about any real place. Everything that belongs to a place (the airport's
name, its frequencies, runways, the airspace around it, landmarks pilots report over, local events, the kinds of
aircraft that fly there) lives in a **location pack**: a folder with one JSON file.

```
locations/
  my-field/
    location.json     the facts (required)
    SOURCES.md        where each fact came from (strongly recommended)
    voices/           clips of the place names (optional)
```

You can try a pack without changing any code: open the demo, press **Load location.json** and pick your file.
If something is wrong the demo tells you which field and why. To add it to the demo's list, put the folder under
`locations/` and add a line to `locations/index.json`.

Two packs ship with the library:

- `locations/example-field/`: a fictional airport. The demo starts here.
- `locations/front-royal-kfrr/`: a real airport built from public FAA data, with every fact cited in its
  `SOURCES.md`. Read it next to this guide as a worked example.

> Not for navigation. A pack is a snapshot. Frequencies and procedures change every 56 days.

## The file, field by field

Required fields are marked **(required)**. Numbers are plain JSON numbers (no quotes). Positions are always
`{ "lat": 38.9175, "lon": -78.2534 }` in decimal degrees, west and south negative.

### Top level

| Field | What it is |
| --- | --- |
| `schema` **(required)** | Always `"avioweave-radio-chatter-location"`. |
| `version` **(required)** | Always `1` for this version of the library. |
| `id` **(required)** | Short name for the folder: lowercase letters, digits and dashes, e.g. `"my-field"`. |
| `title` **(required)** | What the demo's location picker shows. |
| `fictional` **(required)** | `true` if you made the place up, `false` for a real place. |
| `notes` | Anything a reader should know (data dates, "not for navigation"). |
| `speech` | Optional pronunciation help for the voice renderer: `{ "Written Name": "how to say it" }`. |

### `airport` **(required)**

| Field | What it is |
| --- | --- |
| `ident` **(required)** | The identifier, e.g. `"KXYZ"`. Shown in the demo only; never spoken. |
| `name` **(required)** | Full name, e.g. `"Example County Airport"`. |
| `callName` **(required)** | What pilots say on the radio: `"Example"` makes calls like "Example traffic, ...". Usually the town or the short airport name. |
| `position` **(required)** | The airport reference point. |
| `elevationFt` **(required)** | Field elevation in feet. |
| `magVarWest` **(required)** | Magnetic variation in degrees, **west positive**, east negative (10° W = `10`, 7° E = `-7`). Used to turn true bearings into the magnetic headings controllers give. |
| `towered` **(required)** | Must be `false`. This library models non-towered fields: nobody gives landing or takeoff instructions. |
| `patternAltitudeFt` | Traffic pattern altitude in feet MSL. Default: field elevation + 1,000 (AIM 4-3-3). |
| `attended` | Hours someone answers the unicom, local time: `{ "open": "0800", "close": "1700" }`. Outside these hours nobody answers. Leave it out if it is always staffed. |
| `fuel` | List of fuels sold, e.g. `["100LL"]` (spoken "one hundred low lead"), `"Jet A"`, `"MOGAS"`. Leave empty for no fuel. |
| `parking` | Where transients park, said by the unicom: `"east ramp"`. |
| `lighting` | Notes on runway lights (shown, not spoken). |
| `prevailingWindDir` | Usual wind direction in degrees magnetic, for random weather. |
| `calmRunway` | The runway used when the wind is calm. |
| `remarks` | List of notes from the airport's published remarks (shown, not spoken). |
| `runways` **(required)** | At least one runway (below). |

Each entry in `runways`:

| Field | What it is |
| --- | --- |
| `lengthFt` **(required)**, `widthFt`, `surface` | Size and surface. |
| `ends` **(required)** | Exactly two runway ends. |
| `ends[].id` **(required)** | The runway number: `"10"`, `"28"`, `"09L"`. |
| `ends[].headingMag` **(required)** | Magnetic heading of that end, 1-360. Take the true alignment from FAA data and add west variation. |
| `ends[].pattern` **(required)** | `"left"` or `"right"` traffic for that end. |
| `ends[].threshold` | Position of the threshold (where landings begin). Makes the demo scene and the pattern accurate. |
| `ends[].note` | Anything special (shown, not spoken). |

### `frequencies` **(required)**

All in MHz.

| Field | What it is |
| --- | --- |
| `ctaf` **(required)** | The common traffic advisory frequency where pilots self-announce. |
| `unicom` | The airport's unicom. Often the same number as the CTAF. |
| `awos` | `{ "mhz": 121.85, "type": "AWOS-3" }`. Type is one of AWOS-1, AWOS-2, AWOS-3, AWOS-3P, AWOS-3PT, ASOS; it decides what the broadcast includes. |
| `approach` | The radar facility for flight following and emergencies: `{ "mhz": 120.45, "callName": "Example Approach" }`. |

The emergency frequency 121.5 ("guard") is added for you.

### `nearbyFields`

Other airports pilots may divert to. Emergencies send the pilot to the nearest one.

`{ "ident": "KABC", "callName": "Abc", "position": {...}, "awos": 124.85, "awosType": "AWOS-3PT" }`
(`awos` optional).

### `airspace`

Areas the airspace monitor watches. Each entry:

| Field | What it is |
| --- | --- |
| `id` **(required)** | Any unique id, e.g. `"R-1234A"`. |
| `kind` **(required)** | `restricted`, `prohibited`, `moa`, `warning`, `alert`, `class-b`, `class-c`, `class-d`, `mode-c`, `sfra`, `tfr`, or `park`. Restricted-type kinds get "turn immediately" warnings; classes get "remain clear"; a park gets the instructor's 2,000 ft above-ground advice (FAA AC 91-36D). |
| `callName` **(required)** | How a controller says it: `"restricted area one two three four alfa"`, `"the Example Class Bravo"`. |
| `shape` **(required)** | `{ "type": "circle", "center": {...}, "radiusNm": 5 }` or `{ "type": "polygon", "points": [{...}, {...}, {...}] }`. Keep polygons simple (a few dozen points). |
| `floorFt`, `ceilingFt` **(required)** | Vertical limits in feet. |
| `altitudeRef` | `"MSL"` (default) or `"AGL"` (use AGL for parks: floor 0, ceiling 2000). |
| `note` | Where it came from. |

### `landmarks`

Things pilots report over: `{ "callName": "the water tower", "position": {...} }`. Arriving traffic sometimes says
"over the water tower" instead of "ten miles north".

### `events`

Optional local events. The library knows one kind, `target-drop`: aircraft drop a marker on a ground target and a
coordinator on a temporary frequency calls hits and misses. The coordinator never clears anyone; the field is
"clear of people, drop at your discretion".

| Field | What it is |
| --- | --- |
| `id`, `kind` **(required)** | `kind` must be `"target-drop"`. |
| `callName` **(required)** | The event's name on the radio: `"Flour Sack Drop"`. |
| `coordinatorCallName` **(required)** | Who calls the results: `"Drop Boss"`. |
| `mhz` **(required)** | The event frequency. 122.9 is the MULTICOM frequency the AIM lists for temporary activities. |
| `target` **(required)** | Position of the bullseye. |
| `runHeadingTrue` | Direction of the drop runs (true degrees). Decides "long/short" and "left/right". |
| `rings` **(required)** | Scoring rings, smallest first: `[{ "name": "bullseye", "radiusFt": 10 }, ...]`. |
| `fiction` **(required)** | `true` when the event details are made up. Say so in `note` too. |

### `traffic` **(required)**

Who flies around the field.

| Field | What it is |
| --- | --- |
| `density` | `"quiet"`, `"normal"` or `"busy"`. The demo lets you change it. |
| `parachuteOps` | `true` adds an occasional jump plane announcement. |
| `mix` **(required)** | Kinds of aircraft and how often each appears (`weight`). |
| `mix[].prefix` **(required)** | Callsign prefix said on the radio. Use generic words: `"November"` (then the N-number is spelled: "November one two three alfa bravo"), `"Experimental"`, `"Helicopter"`, `"Glider"`. Published packs should not use manufacturer or model names. |
| `mix[].description` **(required)** | How other pilots describe it: `"high-wing"`, `"low-wing"`, `"twin"`, `"helicopter"`. |
| `mix[].cockpit` | `"basic"` (stall horn only), `"glass"` (adds traffic and terrain voices, autopilot tone) or `"advanced"` (adds gear horn and altitude callouts). |
| `mix[].patternKt` **(required)** | Typical pattern speed in knots; sets how long each leg takes. |

Run the schema check from a terminal at any time:

```
node -e "import('./src/index.js').then(m => console.log(m.validateLocation(JSON.parse(require('fs').readFileSync('locations/my-field/location.json')))))"
```

An empty list `[]` means the pack is valid.

## Finding your airport's facts in public FAA data

All of these are free US government sources (public domain). Write each one down in `SOURCES.md` with the date
you looked.

1. **Airport record** (frequencies, elevation, runways, attendance, fuel, remarks): the FAA NFDC airport page,
   `https://nfdc.faa.gov/nfdcApps/services/ajv5/airportDisplay.jsp?airportId=XYZ` (use the three-letter FAA
   identifier, without the K). It lists CTAF, UNICOM, AWOS frequency and type, the approach facility and its
   frequency, runway true alignments, threshold positions, traffic pattern side and the magnetic variation.
2. **Chart Supplement** (the official airport directory, updated every 56 days):
   `https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/dafd/`. Check the record from step 1
   against it. If they disagree, note both in `SOURCES.md`.
3. **Airspace shapes**: the FAA's open data portal, `https://adds-faa.opendata.arcgis.com/`. The layers
   *Special Use Airspace*, *Class Airspace* and *Prohibited Areas* can be queried with a bounding box around your
   field and downloaded as GeoJSON. Simplify big polygons to a few dozen points.
4. **Special rules areas** such as an SFRA are defined in 14 CFR (eCFR, `https://www.ecfr.gov/`), usually as a
   radius around a navaid.
5. **Parks and other noise-sensitive areas**: the National Park Service publishes park boundaries; FAA AC 91-36D
   gives the 2,000 ft above-ground advice.
6. **Landmarks**: navaids from the FAA NAVAID layer; towns from the US Census Bureau (TIGERweb).

Do not copy facts from commercial study material or flight-planning apps; their compilations are not yours to
republish. Do not put personal names or phone numbers from the airport record into a pack.

## Voice clips for your place names

The core voice clips cover numbers, the phonetic alphabet and common radio words, but no place names. Without
clips for your names, the player speaks each word of a name from the core clips when it can, and **spells the
rest letter by letter** ("Example Field" becomes "E. X. A. M. P. L. E. field"). It works, but it sounds odd, so
render clips for your names.

You need Python with the `kokoro` package (the Kokoro-82M speech model, Apache-2.0), `soundfile`, and ffmpeg with
Opus and MP3 support. A CPU is enough: a pack's names take a few minutes.

```
node scripts/build-voice-list.mjs locations/my-field          # writes locations/my-field/voices/voice-names.json
CUDA_VISIBLE_DEVICES= python scripts/render_voices.py \
  --tokens locations/my-field/voices/voice-names.json --out locations/my-field/voices
```

That writes one clip per name per voice plus `voices/manifest.json`. The demo picks them up automatically. If the
model mispronounces a name, add a `speech` entry to `location.json`, for example
`"speech": { "Quogue": "kwog" }`, and render again with `--force`.

Listen to the result before publishing. A free speech recognizer is a useful second opinion (the Ground School
project uses faster-whisper for this), but trust your ears.
