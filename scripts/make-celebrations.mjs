// ============================================================
// scripts/make-celebrations.mjs — Leena's celebration sounds (v0.164.0)
// ============================================================
// The owner (29 Dec): "the cheapest option, no special credits; a few different files so each exercise feels
// different in terms of achievements; we can add more files as we go". Every sound here is synthesised from plain
// arithmetic (filtered noise for claps, sine and saw waves for bells, marimba, brass, plucks): no AI, no recordings,
// no downloads, no cost. Deterministic (a seeded random), so running it again makes the same files.
//
//   node scripts/make-celebrations.mjs            writes public/sounds/celebrate/*.wav
//
// Each file follows Leena's cheer (lib/coach/leena.ts cheerAt): four claps as her hands meet (0, 375, 750, 1125 ms),
// then a flourish as her arms go up (1500 ms on). lib/coach/celebrations.ts lists the files and which achievement
// each is for; a new file (made here, or a public-domain recording) is dropped in the folder and listed there.
// ============================================================

import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SR = 22050;
const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "sounds", "celebrate");
const CLAPS = [0, 0.375, 0.75, 1.125]; // Leena's hands meet (cheerAt: four claps in 1.5 s)
const UP = 1.5;                         // her arms go up

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const note = (n) => 440 * Math.pow(2, (n - 69) / 12); // MIDI number to Hz

class Track {
  constructor(seconds, seed) { this.b = new Float32Array(Math.ceil(seconds * SR)); this.r = rng(seed); }
  add(at, samples, gain = 1) {
    const i0 = Math.round(at * SR);
    for (let i = 0; i < samples.length && i0 + i < this.b.length; i++) if (i0 + i >= 0) this.b[i0 + i] += samples[i] * gain;
  }
  // A clap: three quick noise bursts through a band-pass (one pair of hands), a short ring.
  clap(at, gain = 1, freq = 1400, q = 1.2) {
    const n = Math.round(0.16 * SR), s = new Float32Array(n);
    for (const [off, g] of [[0, 1], [0.008, 0.8], [0.017, 0.6]]) {
      const o = Math.round(off * SR);
      for (let i = o; i < n; i++) s[i] += (this.r() * 2 - 1) * g * Math.exp(-(i - o) / (0.012 * SR));
    }
    this.add(at, bandpass(s, freq, q), gain);
  }
  // Applause: many pairs of hands, each its own pitch, over `from`..`to`, swelling in and fading out.
  applause(from, to, gain = 0.5, rate = 45) {
    for (let t = from; t < to; t += -Math.log(1 - this.r()) / rate) {
      const k = (t - from) / (to - from), env = Math.min(1, k * 4) * Math.min(1, (1 - k) * 2.5);
      this.clap(t, gain * env * (0.4 + 0.6 * this.r()), 900 + this.r() * 1500, 0.9 + this.r());
    }
  }
  // A bell: a few inharmonic sine partials, a long fade.
  bell(at, f, gain = 0.3, len = 1.6) {
    const n = Math.round(len * SR), s = new Float32Array(n);
    for (const [m, g, d] of [[1, 1, 1], [2.76, 0.45, 0.5], [5.4, 0.25, 0.3], [8.9, 0.1, 0.2]]) {
      for (let i = 0; i < n; i++) s[i] += g * Math.sin(2 * Math.PI * f * m * i / SR) * Math.exp(-i / (len * d * 0.35 * SR));
    }
    for (let i = 0; i < 60 && i < n; i++) s[i] *= i / 60;
    this.add(at, s, gain);
  }
  // A marimba bar: the fundamental and its fourth harmonic, a quick knock and fade.
  marimba(at, f, gain = 0.35) {
    const n = Math.round(0.7 * SR), s = new Float32Array(n);
    for (let i = 0; i < n; i++) s[i] = (Math.sin(2 * Math.PI * f * i / SR) + 0.35 * Math.sin(2 * Math.PI * f * 4 * i / SR) * Math.exp(-i / (0.03 * SR))) * Math.exp(-i / (0.16 * SR));
    for (let i = 0; i < 40; i++) s[i] *= i / 40;
    this.add(at, s, gain);
  }
  // Brass: a few saw voices slightly apart, a filter that opens as it swells, a little vibrato.
  brass(at, f, len, gain = 0.2) {
    const n = Math.round((len + 0.25) * SR), s = new Float32Array(n);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, att = Math.min(1, t / 0.06), rel = t > len ? Math.max(0, 1 - (t - len) / 0.25) : 1;
      const vib = 1 + 0.004 * Math.sin(2 * Math.PI * 5.5 * t) * Math.min(1, t / 0.3);
      let v = 0;
      for (const d of [0.997, 1, 1.003]) { const ph = (f * d * vib * t) % 1; v += 2 * ph - 1; }
      const cut = 0.04 + 0.22 * att * rel;
      lp += cut * (v / 3 - lp);
      s[i] = lp * att * rel;
    }
    this.add(at, s, gain);
  }
  // A plucked string (Karplus-Strong).
  pluck(at, f, gain = 0.4, len = 1.4) {
    const n = Math.round(len * SR), p = Math.max(2, Math.round(SR / f)), buf = new Float32Array(p), s = new Float32Array(n);
    for (let i = 0; i < p; i++) buf[i] = this.r() * 2 - 1;
    for (let i = 0; i < n; i++) { const j = i % p, nx = (j + 1) % p; s[i] = buf[j]; buf[j] = 0.996 * 0.5 * (buf[j] + buf[nx]); }
    this.add(at, s, gain);
  }
  // A drum roll swelling into a hit, then a soft crash.
  roll(from, to, gain = 0.25) {
    for (let t = from, k = 0; t < to; t += 0.045, k++) this.clap(t, gain * (0.3 + 0.7 * (t - from) / (to - from)) * (k % 2 ? 0.85 : 1), 260, 1.5);
    const n = Math.round(1.8 * SR), s = new Float32Array(n);
    for (let i = 0; i < n; i++) s[i] = (this.r() * 2 - 1) * Math.exp(-i / (0.45 * SR));
    this.add(to, bandpass(s, 5200, 0.5), gain * 0.7);
    this.clap(to, gain * 2, 120, 1.2);
  }
  // Leena's own four claps, closer and crisper than a crowd's.
  leenaClaps(gain = 0.9) { for (const t of CLAPS) this.clap(t, gain, 1500, 1.4); }
  wav() {
    let peak = 0;
    for (const v of this.b) peak = Math.max(peak, Math.abs(v));
    const k = peak > 0 ? 0.89 / peak : 1, n = this.b.length;
    const fade = Math.round(0.3 * SR);
    const out = Buffer.alloc(44 + n * 2);
    out.write("RIFF", 0); out.writeUInt32LE(36 + n * 2, 4); out.write("WAVE", 8); out.write("fmt ", 12);
    out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22); out.writeUInt32LE(SR, 24);
    out.writeUInt32LE(SR * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write("data", 36); out.writeUInt32LE(n * 2, 40);
    for (let i = 0; i < n; i++) {
      const f = i > n - fade ? (n - i) / fade : 1;
      out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, this.b[i] * k * f)) * 32767), 44 + i * 2);
    }
    return out;
  }
}

/** A band-pass filter (RBJ biquad). */
function bandpass(x, f, q) {
  const w = 2 * Math.PI * f / SR, al = Math.sin(w) / (2 * q), a0 = 1 + al;
  const b0 = al / a0, b2 = -al / a0, a1 = -2 * Math.cos(w) / a0, a2 = (1 - al) / a0;
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
  return y;
}

// Each sound: its file, how long, and what plays after Leena's claps.
const SOUNDS = {
  // Finishing a set: five to rotate through.
  "set-chimes.wav": [4.2, (t) => { [72, 76, 79, 84].forEach((n, i) => t.bell(UP + i * 0.12, note(n), 0.32)); t.applause(UP, 3.6, 0.25, 30); }],
  "set-marimba.wav": [4.0, (t) => { [67, 71, 74, 79, 74, 79].forEach((n, i) => t.marimba(UP + i * 0.11, note(n), 0.4)); t.marimba(UP + 0.75, note(83), 0.45); t.applause(UP + 0.2, 3.5, 0.2, 25); }],
  "set-tada.wav": [4.0, (t) => { t.brass(UP, note(67), 0.12, 0.22); t.brass(UP + 0.16, note(72), 1.0, 0.24); t.brass(UP + 0.16, note(76), 1.0, 0.14); t.applause(UP + 0.1, 3.6, 0.22, 30); }],
  "set-sparkle.wav": [4.2, (t) => { t.applause(UP - 0.1, 3.8, 0.4, 50); for (let i = 0; i < 14; i++) t.bell(UP + t.r() * 1.6, 1800 + t.r() * 2600, 0.07, 0.8); }],
  "set-strum.wav": [4.2, (t) => { [55, 59, 62, 67, 71, 79].forEach((n, i) => t.pluck(UP + i * 0.025, note(n), 0.35, 2.2)); [60, 64, 67, 72, 76, 84].forEach((n, i) => t.pluck(UP + 0.55 + i * 0.025, note(n), 0.35, 2.0)); t.applause(UP + 0.3, 3.7, 0.18, 25); }],
  // Every rep counted, nothing missed: a fanfare.
  "perfect-fanfare.wav": [4.6, (t) => {
    [[0, 67, 0.1], [0.13, 67, 0.1], [0.26, 67, 0.1], [0.4, 72, 0.9]].forEach(([d, n, l]) => { t.brass(UP + d, note(n), l, 0.2); t.brass(UP + d, note(n + 4), l, 0.11); });
    [84, 88, 91].forEach((n, i) => t.bell(UP + 0.4 + i * 0.08, note(n), 0.14));
    t.applause(UP + 0.2, 4.1, 0.4, 55);
  }],
  // The session's last exercise: a drum roll, a crash, a big chord and a crowd.
  "final-grand.wav": [5.4, (t) => {
    t.roll(UP, UP + 0.9, 0.22);
    const hit = UP + 0.9;
    for (const n of [60, 64, 67, 72]) t.brass(hit, note(n), 1.6, 0.13);
    [72, 76, 79, 84, 88].forEach((n, i) => t.bell(hit + 0.05 + i * 0.09, note(n), 0.16, 2));
    t.applause(UP + 0.6, 5.0, 0.5, 70);
  }],
};

mkdirSync(OUT, { recursive: true });
let seed = 7;
for (const [file, [secs, make]] of Object.entries(SOUNDS)) {
  const t = new Track(secs, seed++);
  t.leenaClaps();
  make(t);
  const wav = t.wav();
  writeFileSync(join(OUT, file), wav);
  console.log(`made ${file} (${(wav.length / 1024).toFixed(0)} KB, ${secs} s)`);
}
