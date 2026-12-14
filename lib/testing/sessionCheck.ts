// ============================================================
// lib/testing/sessionCheck.ts
// ============================================================
// The session check (docs/OPENING.md): a run as the patient lived it, as a timeline of what Leena said and what the
// session did, and the rules a good session keeps. `fromLog` reads a saved debug log (scripts/pull-logs.mjs); the
// opening's replays will build the same timeline, so one set of rules judges both. Pure; sessionCheck.test.ts.
// ============================================================

export type TEvent =
  | { t: number; kind: "say"; source: string; text: string }
  | { t: number; kind: "end"; source: string; text: string }
  | { t: number; kind: "cut"; source: string; text: string; by: string }
  | { t: number; kind: "drop"; source: string; text: string; why: string }
  | { t: number; kind: "camera" }
  | { t: number; kind: "placed" }
  | { t: number; kind: "unplaced"; why: string }
  | { t: number; kind: "reps"; open: boolean; why: string }
  | { t: number; kind: "rep"; n: number }
  | { t: number; kind: "calibration"; done: boolean }
  | { t: number; kind: "paused"; why: string }
  | { t: number; kind: "resumed" }
  | { t: number; kind: "intro" }
  | { t: number; kind: "fallback" }
  | { t: number; kind: "look_line"; from: string };

export type Timeline = { events: TEvent[]; app: string };

type LogEntry = { id?: string | null; category?: string; message?: string; detail?: string | null };

const tOf = (e: LogEntry, t0: number) => Number(String(e.id).split("-")[0]) - t0;

/** A saved debug log as a timeline (ms from the run's first entry). */
export function fromLog(entries: LogEntry[]): Timeline {
  const es = entries.filter((e) => e.id).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const t0 = es.length ? Number(String(es[0].id).split("-")[0]) : 0;
  const out: TEvent[] = [];
  let app = "";
  for (const e of es) {
    const t = tOf(e, t0), c = e.category ?? "", m = e.message ?? "";
    if (c === "SESSION" && /^Beginning/.test(m)) app = e.detail ?? app;
    let x: RegExpMatchArray | null;
    if (c === "VOICE") {
      if ((x = m.match(/^Said \[(\w+)\]: "([\s\S]*)"$/))) out.push({ t, kind: "say", source: x[1], text: x[2] });
      else if ((x = m.match(/^Ended \[(\w+)\][^"]*"([\s\S]*)"$/))) out.push({ t, kind: "end", source: x[1], text: x[2] });
      else if ((x = m.match(/^Cut \[(\w+)\] \(([^)]*)\): "([\s\S]*)"$/))) out.push({ t, kind: "cut", source: x[1], by: x[2], text: x[3] });
      else if ((x = m.match(/^Dropped \[(\w+)\] \(([^)]*)\): "([\s\S]*)"$/))) out.push({ t, kind: "drop", source: x[1], why: x[2], text: x[3] });
      else if (/natural voice failed/.test(m)) out.push({ t, kind: "fallback" });
    } else if (c === "SESSION") {
      if (/^Framing phase started/.test(m)) out.push({ t, kind: "camera" });
      else if ((x = m.match(/^Reps paused: (.*)$/))) out.push({ t, kind: "reps", open: false, why: x[1] });
      else if (/^Reps carry on/.test(m)) out.push({ t, kind: "reps", open: true, why: "carry on" });
      else if ((x = m.match(/^Paused(?: \((.*)\))?$/))) out.push({ t, kind: "paused", why: x[1] ?? "" });
      else if (/^Resumed/.test(m)) out.push({ t, kind: "resumed" });
    } else if (c === "FLOW") {
      if (m === "placed") out.push({ t, kind: "placed" });
      else if (/^placement lost|^hands out of the top|^placement checked again/.test(m)) out.push({ t, kind: "unplaced", why: m });
    } else if (c === "REP_CYCLE" && (x = m.match(/REP COMPLETE #(\d+)/))) out.push({ t, kind: "rep", n: Number(x[1]) });
    else if (c === "CALIBRATION" && /^Calibration finished/.test(m)) out.push({ t, kind: "calibration", done: true });
    else if (c === "CONDUCTOR" && m === "goal calibrate opened") out.push({ t, kind: "calibration", done: false });
    else if (c === "COACHING" && /^Exercise started:/.test(m)) out.push({ t, kind: "intro" });
    else if (c === "VISION" && (x = m.match(/^Said after calibration/))) out.push({ t, kind: "look_line", from: "held" });
    else if (c === "VISION" && /^Held until calibration ends/.test(m)) out.push({ t, kind: "look_line", from: "held_set" });
  }
  return { events: out, app };
}

export type Fault = { t: number; rule: string; what: string };

/** A placement instruction: asks the patient to move, turn or change the camera. */
export const INSTRUCTS = /\b(step|move|come|sit|stand|turn|tilt|closer|further|back from|back a little|in the picture|out of the|hold still|keep going back)\b/i;
const GREETING = /\b(welcome back|good (morning|afternoon|evening)|hello|hi there)\b/i;

/** The rules (docs/OPENING.md "The session check"). Each fault with its time and what happened. */
export function check(tl: Timeline): Fault[] {
  const f: Fault[] = [];
  const ev = tl.events;
  // What is playing at each moment: the last "say" not yet ended / cut.
  let playing: { source: string; text: string; t: number } | null = null;
  let cameraAt: number | null = null;
  let placed = false;
  let lastPause: { t: number } | null = null;
  let resumedAt: number | null = null, placedSinceResume = true;
  let calibrating = false, calibratedOnce = false;
  let intros = 0, repsSinceIntro = 0;
  let lastInstruction: { t: number; text: string } | null = null;
  let repsSeen = 0;
  const instructing = (src: string, text: string) => src === "position" || (src === "system" && INSTRUCTS.test(text) && !/perfect|that's better|carry on/i.test(text));
  const prefix = (a: string, b: string) => a.startsWith(b.slice(0, 50)) || b.startsWith(a.slice(0, 50));
  for (const e of ev) {
    switch (e.kind) {
      case "camera": cameraAt = e.t; break;
      case "say": {
        if (e.source === "position" || (e.source === "system" && INSTRUCTS.test(e.text) && !/perfect|that's better|carry on/i.test(e.text))) {
          lastInstruction = { t: e.t, text: e.text };
        }
        // Placed, said over an instruction still playing or said just before (it never finished).
        if (/perfect|i can see you clearly|that's better/i.test(e.text) && playing && (playing.source === "position" || INSTRUCTS.test(playing.text)) && !/perfect|better/i.test(playing.text)) {
          f.push({ t: e.t, rule: "placed_over_instruction", what: `"${e.text}" cut "${playing.text}"` });
        }
        if (cameraAt !== null && e.source !== "greeting" && GREETING.test(e.text) && !(e.source === "system" && /paused|window|check i can still see/i.test(e.text))) {
          f.push({ t: e.t, rule: "greeting_mid_session", what: `[${e.source}] "${e.text}"` });
        }
        // Coaching straight after a resume, before she has checked where they are (run A-22AEC991: "Watch me first…"
        // after a pause in which the patient had moved).
        if (resumedAt !== null && !placedSinceResume && ["reach", "intro", "coach", "guide", "ai"].includes(e.source)) {
          f.push({ t: e.t, rule: "coaching_before_replaced_after_resume", what: `[${e.source}] "${e.text}"` });
          placedSinceResume = true; // once per resume
        }
        // docs/OPENING.md step 4 (run A-84145236 round 5): once the set is under way, "fit the outline" is the opening's
        // language: said mid-set it was a part reacting on its own ("You've sat down… Let me fit the outline to you").
        if (repsSeen > 0 && /fit the outline/i.test(e.text)) f.push({ t: e.t, rule: "outline_line_mid_set", what: `[${e.source}] "${e.text}"` });
        playing = { source: e.source, text: e.text, t: e.t };
        break;
      }
      case "end": case "cut": {
        // Two parts giving placement instructions over each other once the set is under way: an instruction cut by
        // another instruction (or by a posture remark), not by "That's better" or a safety question.
        if (e.kind === "cut" && repsSeen > 0 && instructing(e.source, e.text) && !/placed again|session ended|stage|paused/i.test(e.by)) {
          f.push({ t: e.t, rule: "instructions_collide", what: `"${e.text.slice(0, 60)}" cut (${e.by})` });
        }
        if (playing && prefix(playing.text, e.text)) playing = null;
        break;
      }
      case "drop":
        if (repsSeen > 0 && e.why === "replaced" && instructing(e.source, e.text)) f.push({ t: e.t, rule: "instructions_collide", what: `"${e.text.slice(0, 60)}" replaced before it was said` });
        break;
      case "placed": placed = true; if (resumedAt !== null) placedSinceResume = true; break;
      case "unplaced": placed = false; break;
      case "rep": {
        repsSinceIntro++;
        repsSeen++;
        if (playing && (playing.source === "position" || (playing.source === "system" && INSTRUCTS.test(playing.text)))) {
          f.push({ t: e.t, rule: "rep_while_instructing", what: `rep ${e.n} counted while "${playing.text}" played` });
        }
        if (!placed && cameraAt !== null) f.push({ t: e.t, rule: "rep_while_unplaced", what: `rep ${e.n}` });
        if (!placedSinceResume) f.push({ t: e.t, rule: "rep_before_replaced_after_resume", what: `rep ${e.n}, resumed at ${(resumedAt! / 1000).toFixed(1)} s` });
        break;
      }
      case "calibration": calibrating = !e.done; if (e.done) calibratedOnce = true; break;
      case "look_line": if (e.from === "held") f.push({ t: e.t, rule: "look_line_after_calibration", what: "a look's remark held through calibration was said after it" }); break;
      case "paused":
        lastPause = { t: e.t };
        // Paused with no reason given (before v0.104.3 a hidden window paused silently, with nothing on the screen).
        if (!e.why) f.push({ t: e.t, rule: "pause_unexplained", what: "paused without saying or showing why" });
        break;
      case "resumed": resumedAt = e.t; placedSinceResume = false; break;
      case "intro": intros++; if (intros > 1 && repsSinceIntro === 0 || (intros > 1 && resumedAt !== null && e.t - resumedAt < 2000)) f.push({ t: e.t, rule: "intro_repeated", what: `exercise introduced again (${intros})` }); repsSinceIntro = 0; break;
      case "fallback": f.push({ t: e.t, rule: "robotic_voice", what: "the natural voice failed: the browser voice took over" }); break;
      case "reps": {
        if (e.open && playing && (playing.source === "position" || (playing.source === "system" && INSTRUCTS.test(playing.text)))) {
          f.push({ t: e.t, rule: "reps_open_while_instructing", what: `reps opened while "${playing.text}" played` });
        }
        break;
      }
    }
  }
  void lastPause; void calibrating; void calibratedOnce; void lastInstruction;
  return f;
}

/** The timeline in words, for a PR or a person: "  12.3 s  [position] Step back…". */
export function timelineText(tl: Timeline, faults: Fault[] = []): string {
  const at = new Map<number, Fault[]>();
  for (const x of faults) at.set(x.t, [...(at.get(x.t) ?? []), x]);
  const lines: string[] = [];
  for (const e of tl.events) {
    const s = `${(e.t / 1000).toFixed(1).padStart(6)} s  `;
    const w = e.kind === "say" ? `[${e.source}] ${e.text}` : e.kind === "cut" ? `  (cut by ${e.by})` : e.kind === "drop" ? null
      : e.kind === "end" ? null : e.kind === "rep" ? `REP ${e.n}` : e.kind === "reps" ? `reps ${e.open ? "open" : `held: ${e.why}`}`
      : e.kind === "placed" ? "PLACED" : e.kind === "unplaced" ? `NOT PLACED (${e.why})` : e.kind === "calibration" ? (e.done ? "calibration done" : "calibration starts")
      : e.kind === "paused" ? `PAUSED ${e.why}` : e.kind === "resumed" ? "RESUMED" : e.kind === "camera" ? "camera on" : e.kind === "intro" ? "exercise intro" : e.kind === "fallback" ? "ROBOTIC VOICE" : null;
    if (w) lines.push(s + w);
    for (const x of at.get(e.t) ?? []) lines.push(`${s}  ✗ ${x.rule}: ${x.what}`);
  }
  return lines.join("\n");
}
