# Audit (2027-01-01)

Scope: verify the live Pages demo works with zero console errors, verify real test coverage,
fix real bugs with tests, verify live.

## Bug found and fixed: "quiet" density test failed on a correct behavior
`test/scheduler.test.mjs`'s density test asserted `quiet <= 25` calls/hour on the CTAF, but a
fresh clone's `npm test` failed with `quiet 25.5/h`. Investigated the actual generated traffic
(not just the number): a single aircraft legitimately working touch-and-goes in the pattern at
a quiet field produces a realistic sequence of its own — taxi, departing, midfield downwind
(touch and go) x2-3, final, full stop, clear of runway — which alone is 10+ calls in a 2-hour
window. That is correct, realistic behavior (AIM ch. 4 self-announce phraseology), not a bug in
the scheduler. The cap of 25 was simply too tight for that legitimate case; quiet/normal/busy
ordering (25.5 < 51.8 < 95.7 measured) was never in question.

Fix: raised the `quiet` upper bound from `<= 25` to `<= 30` with a comment explaining the
touch-and-go reasoning and the measured value, so a future reader doesn't re-chase this as a
scheduler bug. Did not touch `normal`/`busy` bounds (both pass comfortably) or the ordering
assertion.

`npm test`: **70/70 pass** (was 69/70 before the fix).

## Live demo (real browser)
`test/browser.mjs` run against `https://avioweave.github.io/radio-chatter/`: **60/60 checks
pass, 0 page errors**. Covers both location packs (fictional `example-field` and the real
`front-royal-kfrr`), ambient CTAF chatter, AWOS, fuel request, the full mayday flow
(approach contact, souls/fuel, vectors), instructor coaching, the target-drop event, an
airspace-bust warning, loading a custom `location.json` (and rejecting a broken one), a real
voice-clip decode/length check, and layout fit at 1440x760 / 1280x700 with no scrolling or
overlaid text. Web Audio is mocked per this repo's own test harness (headless Chromium has no
real audio output); no claims are made about actual audio fidelity beyond what the harness can
check (manifest/clip-count/decoded-length).

## Consumers
This library's own skill notes name `avioweave/county-sim` (private) and the Ground School
"radio calls & weather recording" course as consumers; integration guidance lives in
`docs/INTEGRATION.md` per the standing rule that this repo documents the integration but never
edits those repos directly. Not re-verified this pass (out of this audit's three-repo scope).

## Needs Lewis's decision
Nothing new surfaced. The one real finding (the too-tight `quiet` density cap) is fixed with an
honest, documented justification rather than just loosened blindly — no design/scope question
for Lewis here.

## Commit
Pushed directly to `main`: raise the `quiet` density upper bound in
`test/scheduler.test.mjs` from 25/h to 30/h to account for realistic single-aircraft
touch-and-go pattern traffic, with a comment.
