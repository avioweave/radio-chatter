#!/usr/bin/env python3
"""Mix planned transmissions to audio and listen-check them with Whisper (word error rate on whole calls).

    python scripts/mix_calls.py <timeline.json> <out dir> [--whisper small.en,medium.en] [--radio] [--mp3 ids]

Writes <out dir>/<n>.wav (clean speech, as the clips join), optional radio-effect copies, and
<out dir>/listen.json: per call the text, what each Whisper model heard, word errors, and join statistics
(internal silences of 60 ms or more, and the pitch jump across each clip join where both sides are voiced).
Use the chatterbox venv (faster-whisper, scipy, librosa).
"""
import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

RATE = 24000
NUM = {"0": "zero", "1": "one", "2": "two", "3": "three", "4": "four", "5": "five", "6": "six", "7": "seven", "8": "eight", "9": "nine"}
SAME = {"niner": "nine", "alpha": "alfa", "juliet": "juliett", "xray": "x-ray", "okay": "ok", "oclock": "o'clock"}


def decode(path, cache={}):
    if path not in cache:
        out = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "1", "-ar", str(RATE), "-"], capture_output=True, check=True)
        cache[path] = np.frombuffer(out.stdout, dtype=np.float32).copy()
    return cache[path]


def mix(call):
    pieces, t, joins = [], 0.0, []
    for it in call["items"]:
        a = decode(it["url"])
        off = int(round(it.get("offset", 0) * RATE))
        if it.get("seq"):
            seg = a
            start = t
            t = start + len(seg) / RATE + it.get("gap", 0)
        else:
            n = int(round(it["seconds"] * RATE))
            seg = a[off:off + n].copy()
            start = it["at"]
            fi, fo = int(it["fadeIn"] * RATE), int(it["fadeOut"] * RATE)
            if fi > 1 and len(seg) > fi:
                seg[:fi] *= np.linspace(0, 1, fi)
            if fo > 1 and len(seg) > fo:
                seg[-fo:] *= np.linspace(1, 0, fo)
        joins.append(start)
        pieces.append((start, seg))
    end = max(s + len(x) / RATE for s, x in pieces) + 0.05
    out = np.zeros(int(end * RATE) + 1, dtype=np.float32)
    for s, x in pieces:
        i = int(round(s * RATE))
        out[i:i + len(x)] += x[: len(out) - i]
    return out, joins[1:]


def radio(a):
    from scipy.signal import butter, sosfilt
    sos = butter(2, [350, 2800], btype="bandpass", fs=RATE, output="sos")
    y = np.tanh(1.8 * sosfilt(sos, a) / 0.6) * 0.6 / np.tanh(1.8)
    rng = np.random.default_rng(1)
    hiss = sosfilt(butter(2, [1200, 2400], btype="bandpass", fs=RATE, output="sos"), rng.standard_normal(len(y)).astype(np.float32)) * 0.03
    pad = np.zeros(int(0.18 * RATE), dtype=np.float32)
    return np.concatenate([pad + hiss[: len(pad)] * 0, y + hiss, pad]).astype(np.float32)


def words(text):
    t = text.lower().replace("o'clock", " oclock ").replace("x-ray", "xray").replace("-", " ")
    t = re.sub(r"(\d)", r" \1 ", t)
    t = re.sub(r"[^a-z0-9 ]", " ", t)
    out = []
    for w in t.split():
        w = NUM.get(w, w)
        out.append(SAME.get(w, w))
    return out


def wer(ref, hyp):
    d = list(range(len(hyp) + 1))
    for i, r in enumerate(ref, 1):
        prev, d[0] = d[0], i
        for j, h in enumerate(hyp, 1):
            cur = min(d[j] + 1, d[j - 1] + 1, prev + (r != h))
            prev, d[j] = d[j], cur
    return d[len(hyp)]


def silences(a, min_s=0.06):
    frame = int(0.01 * RATE)
    env = np.array([np.sqrt(np.mean(a[i:i + frame] ** 2)) for i in range(0, len(a) - frame, frame)])
    loud = env > (env.max() * 0.03)
    idx = np.where(loud)[0]
    if len(idx) < 2:
        return 0, 0.0
    inner = loud[idx[0]: idx[-1] + 1]
    gaps, run = [], 0
    for x in inner:
        if not x:
            run += 1
        else:
            if run:
                gaps.append(run)
            run = 0
    long = [g for g in gaps if g * 0.01 >= min_s]
    return len(long), float(sum(long) * 0.01) / max(0.01, (idx[-1] - idx[0]) * 0.01)


def pitch_jumps(a, joins):
    import librosa
    f0, voiced, _ = librosa.pyin(a, fmin=70, fmax=400, sr=RATE, frame_length=1024, hop_length=240)
    hop = 240 / RATE
    jumps = []
    for t in joins:
        i = int(t / hop)
        before = [f for f, v in zip(f0[max(0, i - 6):i], voiced[max(0, i - 6):i]) if v]
        after = [f for f, v in zip(f0[i:i + 6], voiced[i:i + 6]) if v]
        if before and after:
            jumps.append(abs(12 * np.log2(np.median(after) / np.median(before))))
    return jumps


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("timeline")
    ap.add_argument("out")
    ap.add_argument("--whisper", default="small.en")
    ap.add_argument("--radio", action="store_true")
    ap.add_argument("--pitch", action="store_true")
    ap.add_argument("--keep", default="", help="comma-separated call indexes to also save as mp3 (clean + radio)")
    args = ap.parse_args()
    calls = json.loads(Path(args.timeline).read_text())
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    from faster_whisper import WhisperModel
    models = {m: WhisperModel(m, device="cpu", compute_type="int8", cpu_threads=2) for m in args.whisper.split(",")}
    keep = set(int(x) for x in args.keep.split(",") if x)
    rows = []
    for n, c in enumerate(calls):
        a, joins = mix(c)
        wav = out / f"{n:03d}.wav"
        sf.write(wav, a, RATE)
        row = {"n": n, "voice": c["voice"], "kind": c["kind"], "text": c["text"], "clips": c["clips"], "seconds": round(len(a) / RATE, 2)}
        row["gaps60"], row["silenceShare"] = silences(a)
        if args.pitch:
            j = pitch_jumps(a, joins)
            row["pitchJumpSemitones"] = round(float(np.median(j)), 2) if j else None
        ref = words(c["text"])
        row["heard"], row["errors"] = {}, {}
        for name, model in models.items():
            segs, _ = model.transcribe(str(wav), language="en", beam_size=5, vad_filter=False)
            heard = " ".join(s.text for s in segs).strip()
            row["heard"][name] = heard
            row["errors"][name] = wer(ref, words(heard))
        row["words"] = len(ref)
        if n in keep:
            for tag, x in (("clean", a), ("radio", radio(a))):
                tmp = out / f"{n:03d}-{tag}.wav"
                sf.write(tmp, x, RATE)
                subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(tmp), "-c:a", "libmp3lame", "-b:a", "64k", str(out / f"{n:03d}-{tag}.mp3")], check=True)
                tmp.unlink()
        rows.append(row)
        print(f"{n:3d} {c['voice']:10s} err {row['errors']} gaps {row['gaps60']} | {c['text'][:70]}", flush=True)
    summary = {}
    for name in models:
        summary[name] = {"words": sum(r["words"] for r in rows), "errors": sum(r["errors"][name] for r in rows)}
        summary[name]["wer"] = round(summary[name]["errors"] / max(1, summary[name]["words"]), 4)
        for v in sorted({r["voice"] for r in rows}):
            rs = [r for r in rows if r["voice"] == v]
            summary[name][v] = round(sum(r["errors"][name] for r in rs) / max(1, sum(r["words"] for r in rs)), 4)
    summary["calls"] = len(rows)
    summary["clipsPerCall"] = round(sum(r["clips"] for r in rows) / len(rows), 2)
    summary["gaps60PerCall"] = round(sum(r["gaps60"] for r in rows) / len(rows), 2)
    summary["silenceShare"] = round(sum(r["silenceShare"] for r in rows) / len(rows), 3)
    summary["secondsPerWord"] = round(sum(r["seconds"] for r in rows) / sum(r["words"] for r in rows), 3)
    if args.pitch:
        pj = [r["pitchJumpSemitones"] for r in rows if r.get("pitchJumpSemitones") is not None]
        summary["medianJoinPitchJump"] = round(float(np.median(pj)), 2) if pj else None
    (out / "listen.json").write_text(json.dumps({"summary": summary, "rows": rows}, indent=1) + "\n")
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    sys.exit(main())
