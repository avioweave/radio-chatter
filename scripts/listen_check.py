#!/usr/bin/env python3
"""Listen-check rendered clips with a speech recognizer (faster-whisper on the CPU).

    CUDA_VISIBLE_DEVICES= python scripts/listen_check.py --whisper small.en [--only phrases|words|all] [--limit N]

Writes docs/listen-check.json: what the recognizer heard for each clip and whether every expected word was heard.
Isolated words fool recognizers (aviation spellings like "niner" are often written as "nine"); judge misses by ear
before re-rendering.
"""
import argparse
import json
import re
import sys
from difflib import SequenceMatcher
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SAME = {"niner": "nine", "x-ray": "xray", "oclock": "oclock", "alfa": "alpha", "juliett": "juliet"}
NUMERALS = {"0": "zero", "1": "one", "2": "two", "3": "three", "4": "four", "5": "five", "6": "six", "7": "seven", "8": "eight",
            "9": "nine", "10": "ten", "500": "five hundred"}


def norm(text):
    t = text.lower().replace("o'clock", "oclock").replace("x-ray", "xray")
    t = re.sub(r"[^a-z0-9 ]", " ", t)
    t = " ".join(NUMERALS.get(w, w) for w in t.split())
    return [SAME.get(w, w) for w in t.split()]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--whisper", default="small.en")
    ap.add_argument("--only", default="phrases", choices=["phrases", "words", "all"])
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--ids", default="", help="comma-separated token ids to check (overrides --only)")
    ap.add_argument("--out", default=str(ROOT / "docs" / "listen-check.json"))
    args = ap.parse_args()
    from faster_whisper import WhisperModel
    model = WhisperModel(args.whisper, device="cpu", compute_type="int8", cpu_threads=2)
    spec = json.loads((ROOT / "scripts" / "voice-tokens.json").read_text())
    rows = []
    ids = set(filter(None, args.ids.split(",")))
    for tok in spec["tokens"]:
        is_phrase = tok["id"].startswith("p-")
        if ids:
            if tok["id"] not in ids:
                continue
        elif args.only == "phrases" and not is_phrase:
            continue
        elif args.only == "words" and (is_phrase or tok["id"].startswith("l-")):
            continue
        for voice in tok["voices"]:
            clip = ROOT / "audio" / voice / f"{tok['id']}.ogg"
            if not clip.exists():
                continue
            segs, _ = model.transcribe(str(clip), language="en", beam_size=5, vad_filter=False)
            heard = " ".join(s.text for s in segs).strip()
            want = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", tok["say"])
            if tok["id"].isdigit():
                want = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"][int(tok["id"])]
            w, h = norm(want), norm(heard)
            ratio = SequenceMatcher(None, " ".join(w), " ".join(h)).ratio()
            ok = all(x in h for x in w) or ratio >= 0.8
            rows.append({"voice": voice, "token": tok["id"], "want": want, "heard": heard, "ratio": round(ratio, 2), "ok": ok})
            print(f"{'ok  ' if ok else 'MISS'} {voice} {tok['id']}: {heard!r}", flush=True)
            if args.limit and len(rows) >= args.limit:
                break
        if args.limit and len(rows) >= args.limit:
            break
    passed = sum(r["ok"] for r in rows)
    Path(args.out).write_text(json.dumps({"model": args.whisper, "only": args.ids or args.only, "checked": len(rows), "heard": passed, "rows": rows}, indent=1) + "\n")
    print(f"{passed}/{len(rows)} heard as expected")


if __name__ == "__main__":
    sys.exit(main())
