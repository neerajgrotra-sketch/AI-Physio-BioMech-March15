// ============================================================
// lib/review/clinicalDetail.ts — the why behind a run's flags, in clinical language (v0.91.0, the owner: "give some
// more details to the physio in proper clinical language: why 31% of attempts did not count, or why the plan was
// partly met")
// ============================================================
// `missDetail` reads each exercise's rep timeline: per exercise, the attempts not counted by reason (named as a
// clinician would: plane deviation, loss of isolation, insufficient range, end-range hold not sustained…), the peak
// angles against the target in force, and how many barely left the start line (likely incidental movement or tracking,
// not a real attempt). `planDetail` reads the plan's cycle: per exercise the review's outcome, each focus fault's
// counts (seen, cued, resolved after a cue) and the review's change and next focus. Numbers only from what was saved;
// nothing is guessed. Pure, tested by clinicalDetail.test.ts.
// ============================================================

import { clinicalName } from "@/lib/library/clinicalNames";

/** A miss whose peak came within this of the start line barely left rest. */
export const NEAR_START_DEG = 5;

type Rep = { outcome?: string; failureReason?: string | null; peakRomDeg?: number | null; lines?: { start?: number; target?: number; holdMs?: number } };
export type DetailExercise = { slug: string | null; target_metric_degrees?: number | null; movement_timeline?: unknown };

const kind = (slug: string) =>
  slug.startsWith("shoulder_flexion") ? "flexion" : slug.startsWith("shoulder_abduction") ? "abduction"
  : slug.startsWith("knee_extension") ? "knee" : slug.startsWith("standing_side_bend") ? "bend" : slug === "sit_to_stand" ? "stand" : "other";

/** A failure reason in a clinician's words, for this exercise. */
export function reasonClinical(reason: string, slug: string, holdMs?: number): string {
  const k = kind(slug);
  switch (reason) {
    case "failed_form":
      return k === "flexion" ? "deviation from the sagittal plane (abduction compensation)"
        : k === "abduction" ? "elevation in the sagittal plane rather than the coronal plane"
        : k === "bend" ? "lateral flexion without the contralateral arm elevated overhead (reach component missing)"
        : "movement outside the prescribed plane";
    case "failed_height": return k === "knee" ? "incomplete knee extension (short of target)" : "insufficient range (peak below target)";
    case "failed_hold": return `end-range hold not sustained${holdMs ? ` (${Math.round(holdMs / 100) / 10} s prescribed)` : ""}`;
    case "failed_isolation": return "loss of isolation (contralateral arm elevation)";
    case "failed_balance": return k === "knee" || k === "stand" ? "trunk extension / loss of postural control" : "trunk lean (loss of postural control)";
    case "failed_straight_arm": return "elbow flexion (long lever not maintained)";
    case "failed_bilateral_participation": return "asymmetric participation (one side did not reach range)";
    default: return reason.replace(/^failed_/, "").replace(/_/g, " ");
  }
}

const deg = (v: number) => `${Math.round(v)}°`;
const range = (vs: number[]) => {
  if (!vs.length) return "";
  const lo = Math.min(...vs), hi = Math.max(...vs);
  return Math.round(lo) === Math.round(hi) ? `peak ${deg(lo)}` : `peaks ${deg(lo)}–${deg(hi)}`;
};
const nameOf = (slug: string | null, i: number) => (slug && clinicalName(slug)) || `Exercise ${i + 1}`;

/** Per exercise with misses: one line saying how many attempts did not count, why, and at what peaks. */
export function missDetail(exercises: DetailExercise[]): string[] {
  const out: string[] = [];
  exercises.forEach((e, i) => {
    const tl = (Array.isArray(e.movement_timeline) ? e.movement_timeline : []) as Rep[];
    const misses = tl.filter((r) => r?.outcome === "failed");
    if (!misses.length || !e.slug) return;
    const counted = tl.filter((r) => r?.outcome === "success").length;
    const by = new Map<string, Rep[]>();
    for (const m of misses) { const k = m.failureReason ?? "unknown"; by.set(k, [...(by.get(k) ?? []), m]); }
    const target = misses.find((m) => typeof m.lines?.target === "number")?.lines?.target ?? e.target_metric_degrees ?? null;
    const parts = Array.from(by.entries()).sort((a, b) => b[1].length - a[1].length).map(([reason, ms]) => {
      const peaks = ms.map((m) => m.peakRomDeg).filter((v): v is number => typeof v === "number");
      return `${ms.length} × ${reasonClinical(reason, e.slug!, ms[0]?.lines?.holdMs)}${peaks.length ? ` (${range(peaks)})` : ""}`;
    });
    const near = misses.filter((m) => typeof m.peakRomDeg === "number" && typeof m.lines?.start === "number" && m.peakRomDeg - m.lines.start <= NEAR_START_DEG).length;
    let line = `${nameOf(e.slug, i)}: ${misses.length} of ${misses.length + counted} attempts not counted${target !== null ? ` (target ${deg(target)})` : ""}. ${parts.join("; ")}.`;
    if (near) line += ` ${near === misses.length ? (near === 1 ? "It" : near === 2 ? "Both" : `All ${near}`) : `${near} of these`} barely cleared the start line (within ${NEAR_START_DEG}° of it): more likely incidental movement or tracking noise than a genuine attempt.`;
    out.push(line);
  });
  return out;
}

/** Misses whose peak came within `NEAR_START_DEG` of the start line, over every exercise. */
export function nearStartMisses(exercises: DetailExercise[]): number {
  let n = 0;
  for (const e of exercises) for (const m of (Array.isArray(e.movement_timeline) ? e.movement_timeline : []) as Rep[])
    if (m?.outcome === "failed" && typeof m.peakRomDeg === "number" && typeof m.lines?.start === "number" && m.peakRomDeg - m.lines.start <= NEAR_START_DEG) n++;
  return n;
}

const OUTCOME_WORDS: Record<string, string> = { met: "met", partly: "partly met", not_met: "not met", not_reached: "not reached" };

/** Per planned exercise: the review's outcome, each focus fault's counts, and what to change. */
export function planDetail(planCycle: unknown): string[] {
  const c = (planCycle && typeof planCycle === "object" ? planCycle : null) as any;
  if (!c) return [];
  const reviews: any[] = Array.isArray(c.review?.exercises) ? c.review.exercises : [];
  const tracks: any[] = Array.isArray(c.track) ? c.track : [];
  const slugs = Array.from(new Set([...reviews.map((r) => r?.slug), ...tracks.map((t) => t?.slug)].filter((s): s is string => typeof s === "string")));
  return slugs.map((slug, i) => {
    const r = reviews.find((x) => x?.slug === slug), t = tracks.find((x) => x?.slug === slug);
    const bits: string[] = [];
    const head = `${nameOf(slug, i)}${r && OUTCOME_WORDS[r.outcome] ? `: plan ${OUTCOME_WORDS[r.outcome]}` : ""}`;
    if (t) {
      bits.push(`${t.counted ?? 0} counted of ${t.reps ?? 0} attempts${t.ended === "moved_on" ? ", moved on early" : t.ended === "stopped" ? ", stopped" : ""}`);
      for (const f of Array.isArray(t.focus) ? t.focus : []) {
        if (!f?.label) continue;
        bits.push(f.measured
          ? `${f.label}: observed in ${f.seen} attempt${f.seen === 1 ? "" : "s"}, cued ${f.cued}×, resolved after a cue ${f.fixed}×`
          : `${f.label}: not measured by the camera, cued ${f.cued}×`);
      }
      if (Array.isArray(t.eases) && t.eases.length) bits.push(`progression eased: ${t.eases.map((x: any) => x?.detail).filter(Boolean).join("; ")}`);
    }
    if (r?.change) bits.push(`Change next time: ${r.change}`);
    if (r?.nextFocus) bits.push(`Next focus: ${r.nextFocus}`);
    return `${head}. ${bits.join(". ")}${bits.length ? "." : ""}`.replace(/\.\./g, ".");
  });
}
