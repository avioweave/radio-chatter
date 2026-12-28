# Sources and credits

Written white-room from US government publications (public domain). No commercial study material, flight-training
books or third-party phraseology lists were used. Wording in the templates is our own, following the forms these
documents describe.

## Phraseology and procedures

| Topic | Source |
| --- | --- |
| Self-announce calls at airports without an operating control tower: airport name at the start and end, runway numbers instead of "active runway", when to call (10 miles out, entering downwind, base, final, leaving the runway, before taxi and before entering the runway) | FAA Aeronautical Information Manual (AIM) 4-1-9 and Table 4-1-1 |
| UNICOM is a non-government station that may give weather, wind, recommended runway and other information on request (advisories, never clearances) | AIM 4-1-9 |
| UNICOM and MULTICOM frequency uses (122.9 for temporary activities) | AIM Table 4-1-2 |
| Air-to-air frequency | AIM Table 4-1-3 |
| Radar services for VFR aircraft (flight following) | AIM 4-1-18 |
| Contact procedures, call signs (abbreviated after contact), phonetic alphabet, figures, altitudes, directions, frequencies spoken with "point" | AIM 4-2-3, 4-2-4, 4-2-7, 4-2-8, 4-2-9, 4-2-10 |
| Traffic pattern altitude (1,000 ft above ground for propeller aircraft) | AIM 4-3-3 |
| Pilot control of airport lighting (mic clicks) | AIM 2-1-8 |
| Distress and urgency: MAYDAY / PAN-PAN said three times, message contents including fuel remaining in minutes and number of people on board | AIM 6-3-1, 6-3-2 |
| Emergency information controllers obtain (aircraft, nature, desires, then fuel remaining in time, number of people on board, and more) | FAA Order JO 7110.65, 10-2-1 |
| Automated weather broadcasts: the "automated weather observation" announcement, what AWOS-1/2/3 report, density altitude only when more than 1,000 ft above field elevation | AIM 7-1-10 |
| Categorical ceiling and visibility (VFR, MVFR, IFR, LIFR) | AIM 7-1-7 |
| National parks and other noise-sensitive areas: fly not less than 2,000 ft above ground, weather permitting | FAA Advisory Circular AC 91-36D |
| US civil aircraft registration marks (N, digits, up to two letters, no I or O) | 14 CFR 47.15 |
| Density altitude rule of thumb (about 120 ft per degree Celsius off standard) | FAA Pilot's Handbook of Aeronautical Knowledge (FAA-H-8083-25) |
| Instructor coaching: stabilized approach airspeed, coordination and right rudder in climbs, pattern altitude and bank angles, checklist use, taxi speed and control positions for wind, go-arounds | FAA Airplane Flying Handbook (FAA-H-8083-3), chapters 2, 3, 6, 8 and 9 |

Links:

- AIM: https://www.faa.gov/air_traffic/publications/atpubs/aim_html/
- JO 7110.65: https://www.faa.gov/air_traffic/publications/atpubs/atc_html/
- AC 91-36D: https://www.faa.gov/documentLibrary/media/Advisory_Circular/AC_91-36D.pdf
- Airplane Flying Handbook: https://www.faa.gov/regulations_policies/handbooks_manuals/aviation/airplane_handbook
- Pilot's Handbook of Aeronautical Knowledge: https://www.faa.gov/regulations_policies/handbooks_manuals/aviation/phak
- 14 CFR: https://www.ecfr.gov/current/title-14

Each location pack has its own `SOURCES.md` for place facts.

## Fiction

- The target drop event kind, its coordinator and its calls are plausible fiction: there is no FAA phraseology for
  event coordinators. The coordinator never issues clearances.
- Ambient traffic (who flies when, callsigns, aircraft mix) is made up. Generated registrations follow the US rules
  but are random; any match with a real aircraft is coincidence.
- Cockpit callouts are generic. They are not modeled on any particular avionics product.

## Voices

- Speech: Kokoro-82M by hexgrad, Apache-2.0 (model and voices), https://huggingface.co/hexgrad/Kokoro-82M.
  Voices used: af_heart, am_michael, bf_emma, bm_fable. Clips were rendered offline on a CPU; the browser never
  calls a speech service.
- Pronunciation pins for "niner" and "Quebec" follow the AvioWeave Ground School voice set.
- Radio static, squelch tails and cockpit tones are synthesized with the Web Audio API (no recordings).

## License

MIT for the code and the rendered clips' arrangement. The voice model and voices are Apache-2.0; see the Kokoro
link above.
