// ============================================================
// lib/session/setupReport.ts — the coach's own report of placing and calibrating (v0.116.0)
// ============================================================
// The owner (after run A-880C2AA6): "On the session end on the summary screen, I need a user positioning and
// calibration report from leena at the bottom showing me what was happening with user, where leena struggled etc. I
// want to see what Leena is actually trying to do or observe."
//
// Built from the session's own log (the entries SessionRunner writes; the same ones saved with the session), in order:
//   - Placing (each time): what was in the way and for how long (the placement's failures, in plain words), what she
//     said, what her looks at the picture saw, when she noticed she was stuck, and how long it took.
//   - Each calibration (an arm's range check): the rest step, each lift and why one was refused, what she said, waits
//     while the patient was out of place, looks she took and lines she held back, and how it ended (learned or not).
//   - Each exercise: what changed in the set-up mid-way (moved, turned, out of view, placed again) and the reps;
//     v0.126.0: what held the reps and for how long while the patient tried (HEALTH), holds let go (STALL).
//     v0.127.0: where she couldn't get an exercise going, what she said about it (NOT COUNTING).
// Struggles are listed first: anything that took long, gave up, or where her look found nothing to do.
// Pure: no React, no clock. Tested by setupReport.test.ts.
// ============================================================

export type ReportEntry = { t: number; category: string; message: string; detail?: string };
export type ItemTone = "said" | "saw" | "problem" | "good" | "info";
export type ReportItem = { t: number; tone: ItemTone; text: string };
export type SectionKind = "placing" | "calibration" | "exercise";
export type Verdict = "smooth" | "struggled" | "gave_up" | "unfinished";
export type ReportSection = {
  kind: SectionKind;
  title: string;
  /** From the session's start. */
  startT: number;
  endT: number | null;
  verdict: Verdict;
  /** One or two lines: the outcome. */
  summary: string;
  /** What stood in the way, longest first (placing only): plain words and seconds. */
  blockers: { what: string; seconds: number }[];
  items: ReportItem[];
};
export type SetupReport = { headline: string; struggles: string[]; sections: ReportSection[] };

/** v0.126.0: the patient tried this long while the reps were held: a struggle, listed at the top. */
export const HEALTH_TRIED_S = 10;
/** Placing longer than this is a struggle. */
export const SLOW_PLACING_S = 20;
/** A placement failure seen again within this long is the same stretch. */
const SPAN_GAP_MS = 4000;

/** The placement's reasons, in plain words. */
const ISSUE_WORDS: Record<string, string> = {
  setup_close: "too close to the camera", too_close: "too close to the camera", too_close_wide: "too close for the arms to fit",
  tilt_down: "hips or legs out of the bottom of the picture", tilt_up: "head or raised hands out of the top of the picture",
  too_far: "too far from the camera", face_front: "not facing the camera", turned_away: "turned to one side",
  turn_side: "not side on to the camera", wrong_side: "the wrong side toward the camera", arm_lost: "the arm out of the picture",
  no_person: "nobody in view", hold_still: "holding still while she locked on", move_left: "off to one side",
  move_right: "off to one side", shift_left: "off to one side", shift_right: "off to one side", posture_unseen: "legs not in view",
  look_close: "too close to the camera", hands_cut: "hands out of the top of the picture", sit: "standing (sitting needed)",
  stand: "sitting (standing needed)",
};
export const issueWords = (id: string) => ISSUE_WORDS[id] ?? id.replace(/_/g, " ");

const FAIL_WORDS: Record<string, string> = {
  failed_isolation: "other arm moved", failed_height: "not high enough", failed_hold: "hold too short", failed_form: "out of line",
  failed_straight_arm: "arm bent", failed_bilateral_participation: "one arm only",
};

/** Why a calibration gave up, from its log line. */
export function gaveUpWhy(line: string): string {
  const m = line.match(/not learned \(([^)]+)\)/);
  if (m) return m[1];
  if (/took longer than the start allows/.test(line)) return "it ran out of time";
  return "no usable lift";
}
const quoted = (s: string) => { const m = s.match(/"([\s\S]*)"\s*$/) ?? s.match(/"([\s\S]*)"/); return m ? m[1] : null; };
const secs = (ms: number) => Math.round(ms / 100) / 10;

/** The log's entries for this report: SessionRunner's in-memory log (newest first) or a saved one, with times from
 *  the start. The entry id starts with its epoch milliseconds. */
export function entriesFromLog(raw: Array<{ id: string; category: string; message: string; detail?: string }>): ReportEntry[] {
  const withT = raw.map((e) => ({ at: parseInt(e.id, 10), e })).filter((x) => Number.isFinite(x.at)).sort((a, b) => a.at - b.at);
  // The latest session on the page (a page can run more than one).
  const begin = [...withT].reverse().find((x) => x.e.category === "SESSION" && /^Beginning/.test(x.e.message))?.at ?? withT[0]?.at ?? 0;
  return withT.filter((x) => x.at >= begin).map(({ at, e }) => ({ t: at - begin, category: e.category, message: e.message ?? "", detail: e.detail }));
}

export function buildSetupReport(entries: ReportEntry[], coach = "Leena", male = false): SetupReport {
  const sections: ReportSection[] = [];
  let placing: ReportSection | null = null;
  let calib: ReportSection | null = null;
  let exercise: ReportSection | null = null;
  // Placement failures: open stretches by reason.
  let spans = new Map<string, { from: number; to: number }>();
  let blockMs = new Map<string, number>();
  const reps = { counted: 0, missed: new Map<string, number>() };

  const open = (kind: SectionKind, title: string, t: number): ReportSection =>
    ({ kind, title, startT: t, endT: null, verdict: "smooth", summary: "", blockers: [], items: [] });
  const add = (s: ReportSection | null, t: number, tone: ItemTone, text: string) => {
    if (!s) return;
    const last = s.items[s.items.length - 1];
    if (last && last.text === text && t - last.t < 15000) return; // the same thing again at once
    s.items.push({ t, tone, text });
  };
  const closeSpans = () => {
    for (const [id, sp] of spans) blockMs.set(id, (blockMs.get(id) ?? 0) + Math.max(sp.to - sp.from, 2000));
    spans = new Map();
  };
  const startPlacing = (t: number, why: string) => {
    if (placing) return;
    placing = open("placing", why, t);
    blockMs = new Map(); spans = new Map();
    sections.push(placing);
  };
  const endPlacing = (t: number, note: string) => {
    const p = placing as ReportSection | null;
    if (!p) return;
    closeSpans();
    p.endT = t;
    p.blockers = [...blockMs.entries()].map(([id, ms]) => ({ what: issueWords(id), seconds: secs(ms) }))
      .reduce<{ what: string; seconds: number }[]>((acc, b) => { // reasons with the same words add up
        const same = acc.find((x) => x.what === b.what); if (same) same.seconds = secs((same.seconds + b.seconds) * 1000); else acc.push({ ...b });
        return acc;
      }, []).sort((a, b) => b.seconds - a.seconds);
    const took = secs(t - p.startT);
    const main = p.blockers.filter((b) => b.what !== issueWords("hold_still"))[0];
    p.summary = `Placed after ${took} s${main ? `; the main problem: ${main.what} (${main.seconds} s)` : ""}.${note ? ` ${note}` : ""}`;
    if (p.verdict === "smooth" && took > SLOW_PLACING_S) p.verdict = "struggled";
    placing = null;
  };
  const endCalib = (t: number) => {
    const c = calib as ReportSection | null;
    if (!c) return;
    c.endT = t;
    if (c.verdict === "unfinished" && !c.summary) c.summary = "The session moved on before it finished.";
    calib = null;
  };
  const endExercise = (t: number) => {
    const e = exercise as ReportSection | null;
    if (!e) return;
    e.endT = t;
    const missed = [...reps.missed.entries()].sort((a, b) => b[1] - a[1]);
    const nMissed = missed.reduce((n, [, k]) => n + k, 0);
    e.summary = `${reps.counted} rep${reps.counted === 1 ? "" : "s"} counted, ${nMissed} missed${missed.length ? ` (${missed.map(([w, k]) => `${w}${k > 1 ? ` ×${k}` : ""}`).join(", ")})` : ""}.`
      + (e.summary ? ` ${e.summary}` : "");
    const trouble = e.items.filter((i) => i.tone === "problem").length + e.items.filter((i) => /^Corrected/.test(i.text)).length / 3;
    if (e.verdict === "smooth" && ((nMissed > reps.counted && nMissed >= 3) || trouble >= 2)) e.verdict = "struggled";
    exercise = null;
  };
  /** Where a line or a look goes: what is going on now. */
  const now = () => placing ?? calib ?? exercise;

  for (const e of entries) {
    const { t, category: c, message: m } = e;
    const d = e.detail ?? "";

    // ── Where we are ──
    if (c === "SESSION" && /^Framing phase started/.test(m)) { startPlacing(t, "Placing before the first exercise"); continue; }
    if (c === "COACHING" && /^Exercise started: /.test(m)) {
      endPlacing(t, "");
      endExercise(t);
      exercise = open("exercise", m.replace(/^Exercise started: /, "").trim(), t);
      reps.counted = 0; reps.missed = new Map();
      sections.push(exercise);
      continue;
    }
    if (c === "REACH" && /^Range check \d+ of \d+: /.test(m)) {
      endPlacing(t, "");
      endCalib(t);
      const what = m.replace(/^Range check \d+ of \d+: /, "");
      calib = open("calibration", `Calibration: ${what}`, t);
      calib.verdict = "unfinished";
      sections.push(calib);
      continue;
    }
    if ((c === "FRAMING" && m === "recheck") || (c === "REENTRY" && /^placement lost/.test(m))) {
      const why = c === "FRAMING" ? d.replace(/^placement checked again: /, "") : (m.match(/\(([^)]+)\)/)?.[1] ?? "lost");
      startPlacing(t, `Placing again (${why === "lost" ? "placement lost" : why})`);
      continue;
    }
    if (c === "FRAMING" && m === "SETUP" && /^placed: /.test(d)) {
      if (!placing) startPlacing(t, "Placing");
      endPlacing(t, "");
      continue;
    }
    if ((c === "REENTRY" && /^placed again/.test(m)) || (c === "SESSION" && /^(Framing confirmed|Reps carry on)/.test(m))
      || (c === "OPENING" && /^(find|place) -> (confirm|talk)/.test(m))) { endPlacing(t, ""); continue; }

    // ── Placing: what was in the way ──
    if (c === "PREREQ" && /^PREREQ FAIL: /.test(m) && placing) {
      const id = d.match(/\(([a-z_]+)\)/)?.[1] ?? m.replace(/^PREREQ FAIL: /, "");
      const sp = spans.get(id);
      if (sp && t - sp.to <= SPAN_GAP_MS) sp.to = t;
      else { if (sp) blockMs.set(id, (blockMs.get(id) ?? 0) + Math.max(sp.to - sp.from, 2000)); spans.set(id, { from: t, to: t }); }
      continue;
    }

    // ── What she said ──
    if (c === "VOICE" && /^Said \[(position|system|reach)\]/.test(m)) {
      const text = quoted(m);
      if (text) add(now(), t, "said", `Said: “${text}”`);
      continue;
    }
    if (c === "SET" && /^Said \[correction\//.test(m) && calib === null && placing === null) {
      const text = quoted(m);
      if (text && exercise) add(exercise, t, "said", `Corrected: “${text}”`);
      continue;
    }

    // ── What she saw ──
    if (c === "LEARNED" && /^Look \(/.test(m)) {
      const why = m.match(/^Look \(([^)]+)\)/)?.[1] ?? "";
      add(now(), t, "saw", `Looked at the picture (${why}): ${m.replace(/^Look \([^)]+\):\s*/, "")}`);
      continue;
    }
    if (c === "STUCK" && /^Noticed: /.test(m)) {
      const s = now(); if (s && s.verdict === "smooth") s.verdict = "struggled";
      add(s, t, "problem", `Noticed she was stuck: ${m.replace(/^Noticed: /, "").replace(/: (Leena|Shawn|\w+) looks$/, "")}`);
      continue;
    }
    if (c === "STUCK" && /look gave no cause or move/.test(m)) { add(now(), t, "problem", "Her look found nothing she could act on: carried on as before."); continue; }
    if (c === "STUCK" && /Leena's look|'s look:/.test(m)) {
      add(now(), t, "saw", `Her look: ${m.replace(/^.*?'s look:\s*/, "")}${quoted(d) ? ` (she says: “${quoted(d)}”)` : ""}`);
      continue;
    }
    if (c === "OPENING" && /^not said/.test(m)) {
      const text = quoted(m);
      add(now(), t, "problem", `Held back${text ? `: “${text}”` : ""} (${m.match(/^not said \(([^)]+)\)/)?.[1] ?? "busy"} running)`);
      continue;
    }

    // ── Calibration ──
    if (c === "CALIBRATION") {
      const s = calib ?? now();
      if (/^Lift \d+ refused/.test(m)) {
        const why = m.match(/refused \(([^)]+)\)/)?.[1] ?? "";
        add(s, t, "problem", `${m.match(/^Lift \d+/)?.[0]} refused: ${why.replace(/_/g, " ")}`);
        if (s && s.verdict === "smooth") s.verdict = "struggled";
      } else if (/^Waiting: out of place/.test(m)) {
        const id = m.match(/\(([^)]+)\)/)?.[1] ?? "";
        add(s, t, "problem", `Waited: the patient was out of place (${issueWords(id)})`);
      } else if (/^Back in place after/.test(m)) {
        add(s, t, "good", m.replace(/: the check carries on$/, ", carried on"));
      } else if (/^Rest step: /.test(m) || /^Lifts: /.test(m)) {
        add(s, t, /never still|none/.test(m) ? "problem" : "info", m);
      } else if (/: learned\b/.test(m)) {
        if (calib) { calib.verdict = calib.items.some((i) => i.tone === "problem") ? "struggled" : "smooth"; calib.summary = m; }
        endCalib(t);
      } else if (/not learned|took longer than the start allows|the usual settings are used/.test(m)) {
        if (calib) { calib.verdict = "gave_up"; calib.summary = m; }
        endCalib(t);
      }
      continue;
    }
    if (c === "START" && /^Released the arm calibration/.test(m)) { add(calib ?? now(), t, "problem", m); continue; }

    // ── During an exercise ──
    if (c === "SETUP" && /^(rebase|recheck|away)/.test(m) && !/^Set-up plan/.test(m)) {
      const s = exercise ?? now();
      add(s, t, "problem", `Noticed the set-up change: ${m.replace(/^(rebase|recheck): /, "").replace(/^away: /, "turned away: ")}`
        + (/^recheck/.test(m) ? " (checked the arm again)" : /^away/.test(m) ? " (asked them to face the camera, placed them again)" : " (took the resting position again)"));
      continue;
    }
    if (c === "SESSION" && /^Reps paused: /.test(m)) { add(exercise ?? now(), t, "info", m); continue; }
    // v0.126.0 (step 4 of the plan): what held the reps in this exercise, and holds the stall watchdog let go.
    if (c === "HEALTH" && /^Reps held: /.test(m)) {
      const tried = Math.max(0, ...[...m.matchAll(/\(tried (\d+) s\)/g)].map((x) => Number(x[1])));
      const s = exercise ?? now();
      add(s, t, tried >= HEALTH_TRIED_S ? "problem" : "info", m);
      if (s && tried >= HEALTH_TRIED_S && s.verdict === "smooth") s.verdict = "struggled";
      continue;
    }
    if (c === "STALL") { add(exercise ?? now(), t, "problem", `Let go: ${m}`); continue; }
    // v0.127.0 (lib/session/stuckExplain.ts): she couldn't get the exercise going, said why, and it was recorded.
    if (c === "NOT COUNTING" && /^Couldn't get going: /.test(m)) {
      const s = exercise ?? now();
      add(s, t, "problem", m);
      if (s && s.verdict === "smooth") s.verdict = "struggled";
      continue;
    }
    if (c === "COACHING" && /^Rep failed: /.test(m)) { const w = FAIL_WORDS[m.replace(/^Rep failed: /, "")] ?? m.replace(/^Rep failed: failed_/, ""); reps.missed.set(w, (reps.missed.get(w) ?? 0) + 1); continue; }
    if (c === "COACHING" && /^Rep completed event fired/.test(m)) { reps.counted += 1; continue; }
    if (c === "SESSION" && /^(Exercise complete|All exercises complete|Ended)/.test(m)) {
      if (/^Exercise complete/.test(m)) endExercise(t);
      continue;
    }
  }
  const lastT = entries.length ? entries[entries.length - 1].t : 0;
  if (placing) { const p = placing as ReportSection; endPlacing(lastT, "(not placed by the end)"); p.verdict = "unfinished"; p.summary = `Not placed: ${p.summary}`; }
  if (calib) endCalib(lastT);
  endExercise(lastT);

  // Sections with nothing in them (an exercise that went smoothly and quietly) stay, to keep the order readable,
  // but placing that took no time and said nothing is left out.
  const shown = sections.filter((s) => !(s.kind === "placing" && s.verdict === "smooth" && !s.items.length && (s.endT ?? 0) - s.startT < 3000));

  const struggles: string[] = [];
  for (const s of shown) {
    if (s.kind === "placing" && (s.verdict === "struggled" || s.verdict === "unfinished")) struggles.push(`${s.title}: ${s.summary}`);
    if (s.kind === "calibration" && s.verdict === "gave_up") struggles.push(`${s.title}: gave up (${gaveUpWhy(s.summary)}); she used the standard settings.`);
    if (s.kind === "calibration" && s.verdict === "unfinished") struggles.push(`${s.title}: not finished.`);
    for (const h of s.items.filter((i) => i.tone === "problem" && /^Couldn't get going: /.test(i.text))) struggles.push(`${s.title}: couldn't get going, ${h.text.replace(/^Couldn't get going: /, "")}.`);
    for (const h of s.items.filter((i) => i.tone === "problem" && /^Reps held: /.test(i.text))) struggles.push(`${s.title}: ${h.text.replace(/^Reps held: /, "the patient was trying while the reps were held: ")}.`);
    const blind = s.items.filter((i) => /found nothing she could act on/.test(i.text)).length;
    if (blind) struggles.push(`${s.title}: her look at the picture found nothing to act on ${blind === 1 ? "once" : `${blind} times`}.`);
    const held = s.items.filter((i) => /^Held back/.test(i.text));
    for (const h of held) struggles.push(`${s.title}: ${h.text.replace(/^Held back/, "she held back what her look suggested")}.`);
  }
  const placings = shown.filter((s) => s.kind === "placing");
  const calibs = shown.filter((s) => s.kind === "calibration");
  const gaveUp = calibs.filter((s) => s.verdict === "gave_up").length;
  const first = placings[0];
  const parts: string[] = [];
  if (first) parts.push(`Placing took ${secs((first.endT ?? lastT) - first.startT)} s${first.blockers[0] ? ` (mostly ${first.blockers[0].what})` : ""}`);
  if (placings.length > 1) parts.push(`placed again ${placings.length - 1} time${placings.length > 2 ? "s" : ""}`);
  if (calibs.length) parts.push(gaveUp ? `${gaveUp} of ${calibs.length} calibration${calibs.length > 1 ? "s" : ""} gave up` : `${calibs.length} calibration${calibs.length > 1 ? "s" : ""} learned`);
  const headline = parts.length ? `${parts.join("; ")}.` : `${coach} had nothing to report.`;
  // Shawn: his, he (only her own words; what was said aloud stays as said).
  const him = (x: string) => !male || /^(Said|Corrected): /.test(x) ? x
    : x.replace(/\bshe\b/g, "he").replace(/\bShe\b/g, "He").replace(/\bher\b/g, "his").replace(/\bHer\b/g, "His");
  for (const sec of shown) for (const i of sec.items) i.text = him(i.text);
  return { headline: headline.charAt(0).toUpperCase() + headline.slice(1), struggles: struggles.map(him), sections: shown };
}
