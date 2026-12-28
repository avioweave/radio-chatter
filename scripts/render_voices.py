#!/usr/bin/env python3
"""Render voice clips with the Kokoro-82M speech model and write a manifest.json next to them.

Run with a Python that has the `kokoro` package (Kokoro-82M, Apache-2.0) and `soundfile` installed, plus ffmpeg
with libopus and libmp3lame on PATH. CPU is fine (set CUDA_VISIBLE_DEVICES to an empty value):

    CUDA_VISIBLE_DEVICES= python scripts/render_voices.py                     # core words -> audio/
    CUDA_VISIBLE_DEVICES= python scripts/render_voices.py \\
        --tokens locations/my-field/voices/voice-names.json --out locations/my-field/voices   # place names
    python scripts/render_voices.py --manifest [--tokens ... --out ...]       # checksums only

Clips already on disk are kept (the run resumes); --force re-renders them. Each clip is trimmed of leading and
trailing silence, scaled to a common loudness and encoded as small mono Ogg Opus plus MP3 for browsers without
Opus.
"""
import argparse
import hashlib
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RATE = 24000
TARGET_RMS_DB = -20.0
PEAK_LIMIT = 0.89
PAD_S = 0.03
FADE_S = 0.008


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def trim_and_level(audio):
    import numpy as np
    a = np.asarray(audio, dtype=np.float32)
    peak = float(np.max(np.abs(a))) or 1.0
    frame = int(RATE * 0.01)
    n = len(a) // frame
    env = np.array([np.max(np.abs(a[i * frame:(i + 1) * frame])) for i in range(n)])
    loud = np.where(env > peak * 0.006)[0]
    if len(loud) == 0:
        raise RuntimeError("clip is silent")
    start = max(0, loud[0] * frame - int(PAD_S * RATE))
    end = min(len(a), (loud[-1] + 1) * frame + int(PAD_S * RATE))
    a = a[start:end].copy()
    speech = a[np.abs(a) > peak * 0.03]
    rms = float(np.sqrt(np.mean(speech ** 2))) if len(speech) else peak
    gain = min((10 ** (TARGET_RMS_DB / 20)) / rms, PEAK_LIMIT / peak)
    a *= gain
    f = int(FADE_S * RATE)
    ramp = np.linspace(0.0, 1.0, f, dtype=np.float32)
    a[:f] *= ramp
    a[-f:] *= ramp[::-1]
    return a


def encode(wav, out_ogg, out_mp3):
    common = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(wav), "-ac", "1", "-map_metadata", "-1"]
    subprocess.run(common + ["-c:a", "libopus", "-b:a", "24k", "-application", "voip", "-frame_duration", "20", str(out_ogg)], check=True)
    subprocess.run(common + ["-ar", "24000", "-c:a", "libmp3lame", "-b:a", "32k", "-id3v2_version", "0", "-write_xing", "0", str(out_mp3)], check=True)


def probe_seconds(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)],
                         capture_output=True, text=True, check=True)
    return round(float(out.stdout.strip()), 3)


def render(spec, out_dir, only_voice=None, force=False):
    import numpy as np
    import soundfile as sf
    from kokoro import KPipeline
    pipelines = {}
    lang = {v["id"]: v["lang"] for v in spec["voices"]}
    speed = spec.get("speed", 1.0)
    done = 0
    with tempfile.TemporaryDirectory() as tmp:
        for voice in [v["id"] for v in spec["voices"]]:
            if only_voice and voice != only_voice:
                continue
            for tok in spec["tokens"]:
                if voice not in tok["voices"]:
                    continue
                folder = out_dir / voice
                folder.mkdir(parents=True, exist_ok=True)
                ogg, mp3 = folder / f"{tok['id']}.ogg", folder / f"{tok['id']}.mp3"
                if ogg.exists() and mp3.exists() and not force:
                    continue
                if lang[voice] not in pipelines:
                    pipelines[lang[voice]] = KPipeline(lang_code=lang[voice], repo_id="hexgrad/Kokoro-82M")
                text = tok["say"]
                if not text.rstrip().endswith((".", "!", "?")):
                    text += "."
                chunks = [a for _, _, a in pipelines[lang[voice]](text, voice=voice, speed=speed)]
                raw = np.concatenate([c.numpy() if hasattr(c, "numpy") else c for c in chunks])
                clip = trim_and_level(raw)
                wav = Path(tmp) / "clip.wav"
                sf.write(wav, clip, RATE, subtype="FLOAT")
                encode(wav, ogg, mp3)
                done += 1
                print(f"{voice} {tok['id']} {len(clip) / RATE:.2f}s", flush=True)
    print(f"rendered {done} clips")


def write_manifest(spec, out_dir):
    clips, total = {}, 0
    for voice in [v["id"] for v in spec["voices"]]:
        for tok in spec["tokens"]:
            if voice not in tok["voices"]:
                continue
            entry = {}
            for fmt in ("ogg", "mp3"):
                p = out_dir / voice / f"{tok['id']}.{fmt}"
                if not p.exists():
                    raise SystemExit(f"missing {p.relative_to(ROOT) if p.is_relative_to(ROOT) else p}")
                total += p.stat().st_size
                entry[fmt] = {"file": f"{voice}/{tok['id']}.{fmt}", "bytes": p.stat().st_size, "sha256": sha256(p)}
            entry["seconds"] = probe_seconds(out_dir / voice / f"{tok['id']}.mp3")
            clips[f"{voice}/{tok['id']}"] = entry
    manifest = {
        "format": "avioweave-radio-chatter-clips", "version": 1,
        "engine": {"name": "Kokoro-82M", "license": "Apache-2.0", "voices_license": "Apache-2.0", "source": "https://huggingface.co/hexgrad/Kokoro-82M"},
        "sampleRate": RATE, "speed": spec.get("speed", 1.0),
        "encoding": {"ogg": "Opus 24 kbit/s mono", "mp3": "MP3 32 kbit/s mono 24 kHz"},
        "voices": spec["voices"], "totalBytes": total, "clips": clips,
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n")
    print(f"manifest: {len(clips)} clips, {total} bytes")


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--tokens", default=str(ROOT / "scripts" / "voice-tokens.json"))
    ap.add_argument("--out", default=str(ROOT / "audio"))
    ap.add_argument("--voice", help="render only this voice id")
    ap.add_argument("--manifest", action="store_true", help="only rebuild manifest.json")
    ap.add_argument("--force", action="store_true", help="re-render clips that already exist")
    ap.add_argument("--no-manifest", action="store_true", help="render only (parallel runs write the manifest once at the end)")
    ap.add_argument("--prune", action="store_true", help="delete clip files that are no longer in the token list")
    args = ap.parse_args()
    spec = json.loads(Path(args.tokens).read_text())
    out_dir = Path(args.out).resolve()
    if not args.manifest:
        os.environ.setdefault("CUDA_VISIBLE_DEVICES", "")
        render(spec, out_dir, args.voice, args.force)
    if args.prune:
        keep = {f"{v}/{t['id']}.{ext}" for t in spec["tokens"] for v in t["voices"] for ext in ("ogg", "mp3")}
        for f in out_dir.glob("*/*.*"):
            if f.suffix in (".ogg", ".mp3") and f"{f.parent.name}/{f.name}" not in keep:
                f.unlink()
                print(f"pruned {f.parent.name}/{f.name}")
    if not args.no_manifest:
        write_manifest(spec, out_dir)


if __name__ == "__main__":
    sys.exit(main())
