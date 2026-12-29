#!/usr/bin/env python3
"""Render voice clips with the Kokoro-82M speech model, cut from whole sentences, and write manifest.json.

Run with a Python that has the `kokoro` package (Kokoro-82M, Apache-2.0) and `soundfile` installed, plus ffmpeg
with libopus and libmp3lame on PATH. CPU is fine (CUDA_VISIBLE_DEVICES empty):

    CUDA_VISIBLE_DEVICES= python scripts/render_voices.py [--voice af_heart]            # core -> audio/
    CUDA_VISIBLE_DEVICES= python scripts/render_voices.py \\
        --tokens locations/my-field/voices/voice-names.json --out locations/my-field/voices   # place names
    python scripts/render_voices.py --manifest [--prune] [--tokens ... --out ...]           # manifest only

How: the clip list (format 2, "carriers", from scripts/build-voice-list.mjs) names sentences for the model to read
and the runs of words to cut out of each one. The model's own word timings place each cut; cut points inside
continuous speech snap to the quietest moment nearby, and a cut next to a pause keeps the word's natural release.
So a clip carries the rhythm and pitch the words have in a real sentence instead of each word's own full stop.
Every clip of one sentence gets the same loudness gain. Clips already on disk are kept (the run resumes); --force
re-renders them. Clips are mono Ogg Opus plus MP3 for browsers without Opus.
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RATE = 24000
TARGET_RMS_DB = -20.0
PEAK_LIMIT = 0.89
FADE_S = 0.005
SNAP_S = 0.025      # search window for a quiet cut point inside speech
OGG_ARGS = ["-c:a", "libopus", "-b:a", "20k", "-application", "voip", "-frame_duration", "20"]
MP3_ARGS = ["-ar", "24000", "-c:a", "libmp3lame", "-b:a", "24k", "-id3v2_version", "0", "-write_xing", "0"]


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def alnum(s):
    s = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", s)
    return re.sub(r"[^a-z0-9]", "", s.lower())


def encode(wav, out_ogg, out_mp3):
    common = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(wav), "-ac", "1", "-map_metadata", "-1"]
    subprocess.run(common + OGG_ARGS + [str(out_ogg)], check=True)
    subprocess.run(common + MP3_ARGS + [str(out_mp3)], check=True)


def probe_seconds(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)],
                         capture_output=True, text=True, check=True)
    return round(float(out.stdout.strip()), 3)


def decode(path):
    import numpy as np
    out = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "1", "-ar", str(RATE), "-"], capture_output=True, check=True)
    return np.frombuffer(out.stdout, dtype=np.float32)


def decoder_delays():
    """Seconds of codec delay at the start of each format (measured once with a click)."""
    import numpy as np
    import soundfile as sf
    a = np.zeros(RATE // 2, dtype=np.float32)
    a[RATE // 10: RATE // 10 + 48] = np.hanning(48) * 0.8
    with tempfile.TemporaryDirectory() as tmp:
        wav, ogg, mp3 = Path(tmp) / "c.wav", Path(tmp) / "c.ogg", Path(tmp) / "c.mp3"
        sf.write(wav, a, RATE, subtype="FLOAT")
        encode(wav, ogg, mp3)
        out = {}
        for fmt, p in (("ogg", ogg), ("mp3", mp3)):
            d = decode(p)
            n = min(len(d), len(a))
            corr = [float(np.dot(a[:n - lag], d[lag:n])) for lag in range(0, 2400)]
            out[fmt] = round(int(np.argmax(corr)) / RATE, 4)
        return out


def frame_energy(a, i, half):
    import numpy as np
    lo, hi = max(0, i - half), min(len(a), i + half)
    return float(np.mean(a[lo:hi] ** 2)) if hi > lo else 0.0


def snap(a, t, window=SNAP_S):
    """Quietest point (5 ms frames) within +-window of time t."""
    c = int(t * RATE)
    w, half = int(window * RATE), int(0.0025 * RATE)
    best, best_e = c, None
    for i in range(max(0, c - w), min(len(a), c + w), int(0.002 * RATE)):
        e = frame_energy(a, i, half)
        if best_e is None or e < best_e:
            best, best_e = i, e
    return best


def onset(a, t, thr, lo_t, before=0.1, after=0.04):
    """First loud sample near t (start of a word after a pause), with a short lead-in, never before lo_t
    (the end of the previous word: a cut must not pick up its tail)."""
    import numpy as np
    floor = max(0, int(lo_t * RATE))
    lo, hi = max(floor, int((t - before) * RATE)), min(len(a), int((t + after) * RATE))
    loud = np.where(np.abs(a[lo:hi]) > thr)[0]
    i = lo + (loud[0] if len(loud) else max(0, int(t * RATE) - lo))
    return max(floor, i - int(0.015 * RATE))


def release(a, t, thr, hi_t, before=0.04, after=0.16):
    """Last loud sample near t (end of a word before a pause), with a short tail, never after hi_t
    (the start of the next word: a cut must not pick up its first sound)."""
    import numpy as np
    ceil = min(len(a), int(hi_t * RATE))
    lo, hi = max(0, int((t - before) * RATE)), min(ceil, int((t + after) * RATE))
    loud = np.where(np.abs(a[lo:hi]) > thr)[0]
    i = lo + (loud[-1] if len(loud) else min(hi, int(t * RATE)) - lo)
    return min(ceil, i + int(0.025 * RATE))


def synth(pipeline, text, voice, speed):
    """Audio plus word tokens [(text, start, end)] with times relative to the whole audio."""
    import numpy as np
    audio, toks, offset = [], [], 0.0
    for r in pipeline(text, voice=voice, speed=speed):
        a = r.audio.numpy() if hasattr(r.audio, "numpy") else np.asarray(r.audio)
        for t in (r.tokens or []):
            if t.start_ts is None or t.end_ts is None or not alnum(t.text):
                continue
            toks.append((t.text, offset + t.start_ts, offset + t.end_ts))
        audio.append(a)
        offset += len(a) / RATE
    return np.concatenate(audio).astype(np.float32), toks


def align(words, toks):
    """Map each carrier word to (start, end) from the model's tokens; None when they don't line up."""
    spans, k = [], 0
    for w in words:
        want, got, start, end = alnum(w), "", None, None
        while k < len(toks) and len(got) < len(want):
            if start is None:
                start = toks[k][1]
            got += alnum(toks[k][0])
            end = toks[k][2]
            k += 1
        if got != want:
            return None
        spans.append((start, end))
    return spans


def cut_clip(a, spans, words_n, cut, thr):
    import numpy as np
    i, j = cut["from"], cut["to"]
    s, e = spans[i][0], spans[j - 1][1]
    gap_before = i == 0 or spans[i][0] - spans[i - 1][1] > 0.04
    gap_after = j == words_n or spans[j][0] - spans[j - 1][1] > 0.04
    if cut.get("whole"):
        gap_before = gap_after = True
    # Bounds: halfway into the pause, at least 30 ms clear of the neighboring word (its timing can be early/late).
    prev_end = spans[i - 1][1] if i > 0 else 0.0
    next_start = spans[j][0] if j < words_n else len(a) / RATE
    lo_t = max(prev_end + 0.03, (prev_end + s) / 2) if i > 0 else 0.0
    hi_t = min(next_start - 0.03, (e + next_start) / 2 + 0.02) if j < words_n else len(a) / RATE
    hi_t = max(hi_t, e + 0.01)
    lo_t = min(lo_t, s - 0.005) if i > 0 else lo_t
    a0 = onset(a, s, thr, lo_t) if gap_before else snap(a, s)
    a1 = release(a, e, thr, hi_t) if gap_after else snap(a, e)
    clip = a[a0:a1].copy()
    f = min(int(FADE_S * RATE), len(clip) // 4)
    if f > 1:
        ramp = np.linspace(0.0, 1.0, f, dtype=np.float32)
        clip[:f] *= ramp
        clip[-f:] *= ramp[::-1]
    return clip


def carrier_gain(a):
    import numpy as np
    peak = float(np.max(np.abs(a))) or 1.0
    speech = a[np.abs(a) > peak * 0.03]
    rms = float(np.sqrt(np.mean(speech ** 2))) if len(speech) else peak
    return min((10 ** (TARGET_RMS_DB / 20)) / rms, PEAK_LIMIT / peak), peak


def render(spec, out_dir, only_voice=None, force=False, only_ids=None, cache=None):
    import numpy as np
    import soundfile as sf
    from kokoro import KPipeline
    pipelines, done, fails = {}, 0, []
    lang = {v["id"]: v["lang"] for v in spec["voices"]}
    speed = spec.get("speed", 1.0)
    pool = ThreadPoolExecutor(max_workers=2)
    jobs = []
    with tempfile.TemporaryDirectory() as tmp:
        for voice in [v["id"] for v in spec["voices"]]:
            if only_voice and voice != only_voice:
                continue
            (out_dir / voice).mkdir(parents=True, exist_ok=True)
            for c in spec["carriers"]:
                if only_ids and c["id"] not in only_ids:
                    continue
                cuts = [k for k in c["cuts"] if voice in k["voices"]]
                todo = [k for k in cuts if force or not ((out_dir / voice / f"{k['id']}.ogg").exists() and (out_dir / voice / f"{k['id']}.mp3").exists())]
                if not todo:
                    continue
                cached = None
                if cache:
                    h = hashlib.sha1(f"{voice}|{speed}|{c['text']}".encode()).hexdigest()[:16]
                    cached = Path(cache) / f"{voice}-{h}.npz"
                if cached and cached.exists():
                    z = np.load(cached, allow_pickle=False)
                    a, toks = z["a"], [(str(t), float(s), float(e)) for t, s, e in zip(z["t"], z["s"], z["e"])]
                else:
                    if lang[voice] not in pipelines:
                        pipelines[lang[voice]] = KPipeline(lang_code=lang[voice], repo_id="hexgrad/Kokoro-82M")
                    a, toks = synth(pipelines[lang[voice]], c["text"], voice, speed)
                    if cached:
                        cached.parent.mkdir(parents=True, exist_ok=True)
                        np.savez(cached, a=a, t=np.array([t[0] for t in toks]), s=np.array([t[1] for t in toks]), e=np.array([t[2] for t in toks]))
                spans = align(c["words"], toks)
                if spans is None:
                    fails.append(f"{voice} {c['id']}: words {c['words']} vs model {[t[0] for t in toks]}")
                    print(f"ALIGN FAIL {voice} {c['id']}", flush=True)
                    continue
                gain, peak = carrier_gain(a)
                a = a * gain
                thr = peak * gain * 0.02
                for k in todo:
                    clip = cut_clip(a, spans, len(c["words"]), k, thr)
                    wav = Path(tmp) / f"{voice}-{k['id']}.wav"
                    sf.write(wav, clip, RATE, subtype="FLOAT")
                    jobs.append(pool.submit(encode, wav, out_dir / voice / f"{k['id']}.ogg", out_dir / voice / f"{k['id']}.mp3"))
                    done += 1
                print(f"{voice} {c['id']}: {len(todo)} clips", flush=True)
        for j in jobs:
            j.result()
    pool.shutdown()
    print(f"rendered {done} clips, {len(fails)} carriers did not align")
    for f in fails:
        print("  " + f)
    return fails


def clip_list(spec):
    """[(voice, id, key, at)] for every clip in the list."""
    out = []
    for c in spec["carriers"]:
        for k in c["cuts"]:
            for v in k["voices"]:
                out.append((v, k["id"], k["key"], k["at"]))
    return out


def write_manifest(spec, out_dir):
    clips, total = {}, 0
    for voice, cid, key, at in clip_list(spec):
        entry = {}
        for fmt in ("ogg", "mp3"):
            p = out_dir / voice / f"{cid}.{fmt}"
            if not p.exists():
                raise SystemExit(f"missing {p.relative_to(ROOT) if p.is_relative_to(ROOT) else p}")
            total += p.stat().st_size
            entry[fmt] = {"file": f"{voice}/{cid}.{fmt}", "bytes": p.stat().st_size, "sha256": sha256(p)}
        entry["seconds"] = probe_seconds(out_dir / voice / f"{cid}.ogg")
        entry["words"] = key
        entry["at"] = at
        clips[f"{voice}/{cid}"] = entry
    manifest = {
        "format": "avioweave-radio-chatter-clips", "version": 2,
        "engine": {"name": "Kokoro-82M", "license": "Apache-2.0", "voices_license": "Apache-2.0", "source": "https://huggingface.co/hexgrad/Kokoro-82M"},
        "sampleRate": RATE, "speed": spec.get("speed", 1.0),
        "encoding": {"ogg": "Opus 20 kbit/s mono", "mp3": "MP3 24 kbit/s mono 24 kHz"},
        "decoderDelay": decoder_delays(),
        "voices": spec["voices"], "totalBytes": total, "clips": clips,
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n")
    print(f"manifest: {len(clips)} clips, {total} bytes")


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--tokens", default=str(ROOT / "scripts" / "voice-tokens.json"))
    ap.add_argument("--out", default=str(ROOT / "audio"))
    ap.add_argument("--voice", help="render only this voice id")
    ap.add_argument("--ids", default="", help="comma-separated carrier ids to render (for trials)")
    ap.add_argument("--cache", default=os.environ.get("RC_CARRIER_CACHE", ""), help="keep each read sentence here (re-cut without re-reading)")
    ap.add_argument("--manifest", action="store_true", help="only rebuild manifest.json")
    ap.add_argument("--force", action="store_true", help="re-render clips that already exist")
    ap.add_argument("--no-manifest", action="store_true", help="render only (parallel runs write the manifest once at the end)")
    ap.add_argument("--prune", action="store_true", help="delete clip files that are no longer in the list")
    args = ap.parse_args()
    spec = json.loads(Path(args.tokens).read_text())
    if spec.get("version") != 2:
        raise SystemExit("clip list is not format 2 (carriers): run node scripts/build-voice-list.mjs")
    out_dir = Path(args.out).resolve()
    if not args.manifest:
        os.environ.setdefault("CUDA_VISIBLE_DEVICES", "")
        render(spec, out_dir, args.voice, args.force, set(filter(None, args.ids.split(","))), args.cache or None)
    if args.prune:
        keep = {f"{v}/{cid}.{ext}" for v, cid, _, _ in clip_list(spec) for ext in ("ogg", "mp3")}
        for f in out_dir.glob("*/*.*"):
            if f.suffix in (".ogg", ".mp3") and f"{f.parent.name}/{f.name}" not in keep:
                f.unlink()
    if not args.no_manifest and not args.ids:
        write_manifest(spec, out_dir)


if __name__ == "__main__":
    sys.exit(main())
