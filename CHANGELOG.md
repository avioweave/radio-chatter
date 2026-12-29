# Changelog

## 0.2.0 (2026-12-29)

- Speech sounds like people talking instead of a robot reading one word at a time. Clips are now cut from whole
  sentences the voice model reads (each template filled with made-up values), so runs like "left downwind runway",
  "two eight", "full stop" keep their natural rhythm and pitch. Digits and phonetic letters come in an inside-a-sequence
  form and an end form; runway numbers, altitudes, distances, clock positions and wind have their own clips.
- The player (new `src/chunks.js`) covers each phrase with the fewest clips, joins them with 12 ms crossfades and
  pauses only at the template's commas (about 150 ms). Calls carry `breaks` (pause positions).
- No more letter-by-letter spelling: a call with a word no clip covers is read by the browser voice; tests fail if any
  call the library makes has an uncovered word.
- Clip manifest version 2 (`words`, `at`, `decoderDelay`); version 1 manifests still load. Clip list format 2
  (carrier sentences + cuts). Opus 20 kbit/s and MP3 24 kbit/s. Core audio 2,709 clips, 11.6 MB (was 1,337 clips,
  7.2 MB). See docs/INTEGRATION.md "Upgrading to 0.2".
- Listening check on 96 random full calls (faster-whisper small.en): word error rate 7.0% -> 5.6%, silent gaps of
  60 ms+ per call 17.0 -> 5.6, clips per call 15.3 -> 10.0, 0.66 -> 0.41 s per word (docs/listen-check-calls.json).
- New scripts: coverage.mjs, plan-calls.mjs, mix_calls.py (whole-call previews and word error rate).

## 0.1.1 (2026-12-29)

- README: added the social preview image (docs/social-preview.jpg, 640x320 copy in docs/social-preview-640.jpg).

## 0.1.0 (2026-12-28)

- First release: radio traffic for a non-towered airport, swappable location packs, demo page.
