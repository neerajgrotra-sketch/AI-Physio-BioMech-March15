#!/usr/bin/env python3
# ============================================================
# scripts/make-voice.py — records the recorded voice's lines (v0.173.0, lib/voice/library.ts)
# ============================================================
# Reads scripts/voice/lines.json (scripts/voice-lines.ts writes it) and records every line not yet in public/voice/
# with Kokoro (82M, Apache 2.0, runs on this machine: no service, no cost), as small mono mp3s named by the line's
# hash, then writes public/voice/manifest.json. Lines no longer listed are removed (--keep leaves them).
#
# Set up once (the model files are GitHub release assets of kokoro-onnx):
#   python3 -m venv .kokoro && .kokoro/bin/pip install kokoro-onnx soundfile
#   curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx
#   curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin
# Run:  .kokoro/bin/python scripts/make-voice.py --model DIR [--voice af_heart] [--keep]
# Needs ffmpeg. Changing --voice re-records everything.
# ============================================================
import argparse, json, os, subprocess, sys, tempfile

ap = argparse.ArgumentParser()
ap.add_argument("--model", required=True, help="folder with kokoro-v1.0.onnx and voices-v1.0.bin")
ap.add_argument("--voice", default="af_heart")
ap.add_argument("--speed", type=float, default=1.0)
ap.add_argument("--keep", action="store_true")
a = ap.parse_args()

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = os.path.join(root, "public", "voice")
os.makedirs(out, exist_ok=True)
lines = json.load(open(os.path.join(root, "scripts", "voice", "lines.json")))
man_path = os.path.join(out, "manifest.json")
old = json.load(open(man_path)) if os.path.exists(man_path) else {}
fresh = old.get("voice") != a.voice or old.get("speed", 1.0) != a.speed

import soundfile as sf
from kokoro_onnx import Kokoro
k = Kokoro(os.path.join(a.model, "kokoro-v1.0.onnx"), os.path.join(a.model, "voices-v1.0.bin"))
lang = "en-gb" if a.voice.startswith("b") else "en-us"
gender = "male" if a.voice[1] == "m" else "female"

# Trim the silence at each end, keep a short tail, mono 24 kHz 40 kbit/s mp3 (clear speech, about 5 kB a second).
FILTER = "silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,apad=pad_dur=0.06"
made = 0
for i, l in enumerate(lines):
    dst = os.path.join(out, l["hash"] + ".mp3")
    if os.path.exists(dst) and not fresh:
        continue
    samples, sr = k.create(l["speak"], voice=a.voice, speed=a.speed, lang=lang)
    with tempfile.NamedTemporaryFile(suffix=".wav") as w:
        sf.write(w.name, samples, sr)
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", w.name, "-af", FILTER, "-ac", "1", "-ar", "24000",
                        "-b:a", "40k", dst], check=True)
    made += 1
    if made % 50 == 0:
        print(f"{i + 1}/{len(lines)}", file=sys.stderr)

want = {l["hash"] for l in lines}
removed = 0
if not a.keep:
    for f in os.listdir(out):
        if f.endswith(".mp3") and f[:-4] not in want:
            os.remove(os.path.join(out, f)); removed += 1
files = sorted(f[:-4] for f in os.listdir(out) if f.endswith(".mp3"))
json.dump({"voice": a.voice, "gender": gender, "speed": a.speed, "files": files}, open(man_path, "w"), separators=(",", ":"))
print(f"recorded {made}, removed {removed}, {len(files)} clips in public/voice ({a.voice})")
