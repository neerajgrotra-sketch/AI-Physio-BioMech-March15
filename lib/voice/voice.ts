// ============================================================
// lib/voice/voice.ts
// ============================================================
// The one voice of a session page: the director (lib/voice/director.ts) on
// the browser's speech synthesis. Every part of the session speaks through
// `voice.say(...)`; nothing else calls speechSynthesis directly (the admin's
// Coach Lab samples aside). The session screen sets the stage, the mute and
// the speaking rate, and gives it a logger.
// ============================================================

import { MouthEnvelope, levelFromRms, rms, wordPulse } from "@/lib/voice/lipSync";
import { SpeechDirector, type VoiceEngine } from "./director";
import { NaturalEngine, type Player } from "./naturalEngine";
import { LibraryEngine } from "./libraryEngine";
import { BEAT_WORDS, hashOf, type Manifest } from "./library";
import { LineVariety } from "./lineVariants";
import { pickVoice, type Gender } from "./pickVoice";

let rate = 0.95;
let current: SpeechSynthesisUtterance | null = null; // kept so the browser doesn't drop its onend

// v0.109.0: a woman's voice for Leena, a man's for Shawn (lib/voice/pickVoice.ts); the first English voice matching
// a short list used to be taken, which on the owner's computer was a man's.
let gender: Gender = "female";
const preferredVoice = () => pickVoice(window.speechSynthesis.getVoices(), gender);
/** The coach's voice: a woman's or a man's (the browser's voice by its name, the natural voice by OpenAI's). */
export function setVoiceGender(g: Gender) { gender = g; }
export function voiceGender(): Gender { return gender; }

import { forSpeech, speechChunks } from "./forSpeech";
import { countdownBeats, beatAt, nextLag, LAG_MAX_MS } from "./countdown";
export { forSpeech };

// ── Leena's mouth (v0.29.0, lib/voice/lipSync.ts) ─────────────────────────────
// `audible` is true only while sound really plays (not while a line's audio is being fetched). The natural
// voice's audio goes through a Web Audio analyser for its loudness; the browser voice reports words.
let audible = false;
let audioCtx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let analysing = false;                       // the playing audio is routed through the analyser
let lastWord = { at: -1e9, chars: 0 };
let wordsSeen = false;                       // this browser voice reports word boundaries
const envelope = new MouthEnvelope();
let lastMouthAt = 0;
const samples = new Uint8Array(512);

/** Call from a click (Begin, Test sound): browsers only start an AudioContext from a user gesture. */
export function primeAudio(): void {
  try {
    if (typeof window === "undefined") return;
    const AC = (window as any).AudioContext ?? (window as any).webkitAudioContext;
    if (!AC) return;
    audioCtx ??= new AC();
    if (audioCtx!.state !== "running") void audioCtx!.resume();
  } catch { /* no Web Audio: the mouth falls back to a speaking rhythm */ }
}

// The first tap or key on the page starts it, so even the line said right after Begin is read from the sound.
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", primeAudio, { once: true, capture: true });
  window.addEventListener("keydown", primeAudio, { once: true, capture: true });
}

/** Route an audio element through the analyser, only when the context is running (else it would play silent). */
function analyse(a: HTMLAudioElement): boolean {
  try {
    if (!audioCtx || audioCtx.state !== "running") return false;
    if (!analyser) {
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.2;
      analyser.connect(audioCtx.destination);
    }
    audioCtx.createMediaElementSource(a).connect(analyser);
    return true;
  } catch { return false; }
}

// v0.108.2: what is being said right now and how far through it the sound is, so the caption follows the audio.
let saying: { text: string; pos: () => number | null } | null = null;
/** The text (one part of a long line) whose sound is playing, and the character it has reached; null when silent
 *  or not known. */
export function sayingNow(): { text: string; at: number } | null {
  if (!audible || !saying) return null;
  const at = saying.pos();
  return at === null ? null : { text: saying.text, at };
}

/** Sound is playing right now. */
export function isAudible(): boolean { return audible; }

/** How open Leena's mouth should be now, 0..1: the audio's loudness, else the browser's words, else a rhythm. */
export function mouthLevel(nowMs: number): number {
  const dt = lastMouthAt ? Math.min(100, nowMs - lastMouthAt) : 16;
  lastMouthAt = nowMs;
  let target = 0;
  if (audible) {
    if (analysing && analyser) {
      analyser.getByteTimeDomainData(samples);
      target = levelFromRms(rms(samples));
    } else if (wordsSeen) {
      target = wordPulse(nowMs - lastWord.at, lastWord.chars);
    } else {
      // No sound to read (an old browser, or Web Audio not started): a talking rhythm while it plays.
      const a = Math.abs(Math.sin(nowMs / 85)), b = Math.abs(Math.sin(nowMs / 143 + 1.3));
      target = 0.2 + 0.8 * a * (0.5 + 0.5 * b);
    }
  }
  return envelope.update(target, dt);
}

// v0.109.1 (run A-635414C9: the first line came in the browser's default voice, a man's, then Leena's): the browser
// loads its voices a moment after the page opens, and a line said before then gets the default voice. The first line
// waits for them, at most VOICES_WAIT_MS.
const VOICES_WAIT_MS = 1200;
let voicesReady = false;
let voicesWaiters: Array<() => void> = [];
function voicesLoaded() {
  if (voicesReady) return;
  voicesReady = true;
  const w = voicesWaiters; voicesWaiters = [];
  w.forEach((f) => f());
}
if (typeof window !== "undefined" && window.speechSynthesis) {
  if (window.speechSynthesis.getVoices().length > 0) voicesReady = true;
  else window.speechSynthesis.addEventListener?.("voiceschanged", () => {
    if (window.speechSynthesis.getVoices().length > 0) voicesLoaded();
  });
}
let speakToken = 0;
/** v0.140.0: how long the browser voice takes from being asked to starting a word (ms), measured as it speaks. */
let lagMs: number | null = null;
const nowMs = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** A countdown's beats still to start (cancel ends it at once). */
let beatWait: { at: number[]; end: () => void } | null = null;
/** v0.123.1 (run A-C6F01AAD): a countdown, each number started on its second from now (`beatAt`), whether or not the
 *  browser has said the one before ended (it says so late; a number still playing just queues the next). The line ends
 *  when the last number has been said. */
function sayBeats(beats: string[], text: string, onEnd: () => void, onStart?: () => void) {
  const snap = speakToken;
  const v = preferredVoice();
  let done = false;
  const end = () => {
    if (done) return; done = true; audible = false;
    if (beatWait?.end === end) { beatWait.at.forEach((h) => window.clearTimeout(h)); beatWait = null; }
    current = null; onEnd();
  };
  const say = (k: number) => {
    if (done) return;
    if (snap !== speakToken) { end(); return; } // cancelled
    const u = new SpeechSynthesisUtterance(beats[k]);
    u.rate = rate; u.pitch = 1; u.volume = 1;
    if (v) u.voice = v;
    const askedAt = nowMs();
    if (k > 0) u.onstart = () => { if (!window.speechSynthesis.pending) lagMs = nextLag(lagMs, nowMs() - askedAt); };
    if (k === 0) u.onstart = () => {
      lagMs = nextLag(lagMs, nowMs() - askedAt);
      plan();
      audible = true; analysing = false;
      const at = typeof performance !== "undefined" ? performance.now() : Date.now();
      saying = { text, pos: () => (((typeof performance !== "undefined" ? performance.now() : Date.now()) - at) / 1000) * 15 * rate };
      onStart?.();
    };
    if (k === beats.length - 1) { u.onend = end; u.onerror = end; }
    current = u;
    window.speechSynthesis.speak(u);
  };
  // The numbers are timed once "Hold" is heard (its delay measured just then), from when the line was handed over;
  // if the browser never says it started, from the last known delay after LAG_MAX_MS.
  const t0 = nowMs();
  let planned = false;
  const plan = () => {
    if (planned || done) return; planned = true;
    const lag = lagMs ?? 350;
    beatWait!.at.push(...beats.slice(1).map((_, i) => window.setTimeout(() => say(i + 1), Math.max(0, t0 + beatAt(i + 1, lag, beats.length - 1) - nowMs()))));
  };
  beatWait = { at: [window.setTimeout(plan, LAG_MAX_MS)], end };
  say(0);
}

const browserEngine: VoiceEngine = {
  speak(text, onEnd, onStart) {
    if (typeof window === "undefined" || !window.speechSynthesis) { onEnd(); return; }
    if (!voicesReady && window.speechSynthesis.getVoices().length > 0) voicesReady = true;
    if (!voicesReady) {
      const token = ++speakToken;
      let gone = false;
      const go = () => {
        if (gone) return; gone = true;
        if (token !== speakToken) { onEnd(); return; } // cancelled while waiting
        voicesReady = true;
        browserEngine.speak(text, onEnd, onStart);
      };
      voicesWaiters.push(go);
      window.setTimeout(go, VOICES_WAIT_MS);
      return;
    }
    // v0.118.0 (run A-22AEC991, the fourth): a long line a sentence or so at a time (speechChunks): Chrome's voice goes
    // quiet on one longer than about 15 s and never says it ended.
    const full = forSpeech(text);
    // v0.123.1: the hold's count is said a beat a second, each number started on its own second (sayBeats).
    const beats = countdownBeats(text);
    if (beats) { sayBeats(beats, text, onEnd, onStart); return; }
    const chunks = speechChunks(full);
    const v = preferredVoice();
    const snap = speakToken;
    let done = false;
    let mine: SpeechSynthesisUtterance | null = null; // this line's chunk being said
    const end = () => { if (!done) { done = true; audible = false; if (current === mine) current = null; onEnd(); } };
    let reached = 0;
    const started = { at: 0 };
    let offset = 0; // characters of `full` before this chunk
    const sayChunk = (k: number) => {
      if (done) return;
      if (snap !== speakToken) { end(); return; } // cancelled
      const u = new SpeechSynthesisUtterance(chunks[k]);
      u.rate = rate;
      u.pitch = 1;
      u.volume = 1;
      if (v) u.voice = v;
      const base = offset;
      u.onend = () => {
        if (done) return;
        offset = base + chunks[k].length + 1;
        // Cut (cancel() moves the token on): the line has ended, as before; otherwise the next chunk.
        if (snap === speakToken && k + 1 < chunks.length) {
          sayChunk(k + 1);
        } else end();
      };
      const askedAt = nowMs();
      if (k === 0) u.onstart = () => {
        lagMs = nextLag(lagMs, nowMs() - askedAt);
        audible = true; analysing = false;
        started.at = typeof performance !== "undefined" ? performance.now() : Date.now();
        saying = { text, pos: () => (wordsSeen ? reached * (text.length / Math.max(1, full.length))
          : (((typeof performance !== "undefined" ? performance.now() : Date.now()) - started.at) / 1000) * 15 * rate) };
        onStart?.();
      };
      u.onboundary = (e) => {
        if (e.name && e.name !== "word") return;
        wordsSeen = true;
        reached = base + (e.charIndex ?? 0) + (e.charLength || 0);
        lastWord = { at: typeof performance !== "undefined" ? performance.now() : Date.now(), chars: e.charLength || 5 };
      };
      u.onerror = end;
      current = u; mine = u;
      // Some browsers stay "speaking" a moment after cancel(); queueing straight
      // after is fine, the director only starts one line at a time.
      window.speechSynthesis.speak(u);
    };
    sayChunk(0);
  },
  cancel() {
    speakToken++;
    // A count waiting for its next beat has ended too.
    if (beatWait) { const w = beatWait; beatWait = null; w.at.forEach((h) => window.clearTimeout(h)); w.end(); }
    current = null;
    audible = false;
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  },
};

function audioPlayer(url: string, speed: number, text?: string): Player {
  const a = new Audio(url);
  a.playbackRate = Math.max(0.7, Math.min(1.3, speed));
  let done = false;
  return {
    play(onStart, onEnd) {
      const end = () => { if (!done) { done = true; audible = false; analysing = false; onEnd(); } };
      a.onplaying = () => {
        audible = true;
        // The sound's own progress: the share played of its length, as a character of the text.
        if (text) saying = { text, pos: () => (Number.isFinite(a.duration) && a.duration > 0 ? (a.currentTime / a.duration) * text.length : null) };
        onStart();
      };
      a.onpause = () => { audible = false; };
      a.onended = end;
      a.onerror = end;
      analysing = analyse(a);
      a.play().catch(end);
    },
    stop() { done = true; audible = false; analysing = false; a.pause(); },
  };
}

// v0.20.0: the natural voice (OpenAI "marin", through /api/tts), with the
// browser's voice as the fallback. On by default; the Coach Lab can turn it off.
let naturalOn = true;
let sessionId: string | null = null;
let onNaturalLog: ((what: string) => void) | undefined;
const refusals = new Set<string>();
const natural = new NaturalEngine({
  fetchAudio: async (text, signal) => {
    const r = await fetch("/api/tts", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal,
      body: JSON.stringify({ text: forSpeech(text), sessionId, voice: gender }),
    });
    if (!r.ok) {
      // v0.108.3: say why, once per reason (run A-66952209: OpenAI was out of credits and the log only said "failed").
      let why = `${r.status}`;
      try { const j = await r.json(); why = `${r.status} ${j?.error ?? ""} ${String(j?.detail ?? "").replace(/\s+/g, " ").slice(0, 160)}`.trim(); } catch { /* not JSON */ }
      if (!refusals.has(why)) { refusals.add(why); onNaturalLog?.(`natural voice refused: ${why}`); }
      return null;
    }
    return URL.createObjectURL(await r.blob());
  },
  player: (url, r, text) => audioPlayer(url, r / 0.95, text), // the Coach Lab's speed: 0.95 is the voice's own pace
  fallback: browserEngine,
  rate: () => rate,
  enabled: () => naturalOn && typeof window !== "undefined" && typeof Audio !== "undefined",
  log: (w) => onNaturalLog?.(w),
});

// v0.173.0: the recorded voice (lib/voice/library.ts): lines recorded once with a free voice, played from
// public/voice/; any line it can't say whole goes to the natural voice (if on) or the browser's voice.
let libraryOn = true;
let manifest: Manifest | null = null;
let recorded = new Set<string>();
let manifestAsked = false;
/** Loads public/voice/manifest.json once (the session page calls it as it opens; lines before it loads go on). */
export function loadVoiceLibrary(): void {
  if (manifestAsked || typeof window === "undefined") return;
  manifestAsked = true;
  fetch(`/voice/manifest.json`).then((r) => (r.ok ? r.json() : null)).then((m: Manifest | null) => {
    if (!m || !Array.isArray(m.files)) return;
    manifest = m;
    recorded = new Set(m.files);
    onNaturalLog?.(`recorded voice ready: ${m.files.length} clips (${m.voice})`);
    // The countdown's words, fetched now, so the first hold's count starts on time.
    for (const w of BEAT_WORDS) { const a = new Audio(`/voice/${hashOf(w)}.mp3`); a.preload = "auto"; }
  }).catch(() => { /* no library: the other voices say everything */ });
}
const library = new LibraryEngine({
  has: (h) => libraryOn && !!manifest && manifest.gender === gender && recorded.has(h),
  url: (h) => `/voice/${h}.mp3`,
  // The recorded voice's own pace is right at the default speed (1.1, set for the browser's slower voice).
  player: (url, r, text) => audioPlayer(url, r / 1.1, text),
  fallback: natural,
  rate: () => rate,
  later: (f, ms) => window.setTimeout(f, ms),
  clear: (h) => window.clearTimeout(h as number),
  log: (w) => onNaturalLog?.(w),
});
/** The recorded voice on or off (Coach Lab). */
export function setVoiceLibrary(on: boolean) { libraryOn = on; }

export const voice = new SpeechDirector(library, () => Date.now());
// v0.42.4: lines said again and again (positioning) take turns with other wordings (lineVariants.ts).
const variety = new LineVariety();
voice.setVariety((t) => variety.next(t));
/** A new session starts each line with its first wording again. */
export function resetVariety() { variety.reset(); }

export function setVoiceRate(r: number) { rate = r; }
/** The natural voice on or off (Coach Lab); off uses the browser's voice. */
export function setNaturalVoice(on: boolean) { naturalOn = on; }
/** The session the page belongs to: /api/tts answers only real sessions (or signed-in staff). */
export function setVoiceSession(id: string | null) { sessionId = id; }
/** Fetch lines ahead, so they play without a wait (positioning, holds, praise). */
export function preloadLines(texts: string[]) { natural.preload(texts); }
/** Where the natural voice reports falling back to the browser voice. */
export function setNaturalLog(f: ((what: string) => void) | undefined) { onNaturalLog = f; }

if (typeof window !== "undefined") {
  window.setInterval(() => voice.tick(), 100);
}

/** For tests (countdown.test.ts): the browser voice's countdown. */
export const _sayBeats = sayBeats;
