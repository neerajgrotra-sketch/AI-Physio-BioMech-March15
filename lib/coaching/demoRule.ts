// ============================================================
// lib/coaching/demoRule.ts — does the guide demonstrate before the first rep? (v0.145.0)
// ============================================================
// docs/SESSION_SPEC.md, decisions: "Demonstration: new exercises only (the first time, or after a few weeks away)."
// A patient who knows the exercise starts after the announcement, without watching it first (principle 1: moving
// beats talking). The guide still shows it if they don't start (its demonstration after a long pause, and the brain's
// "demonstrate again" when they struggle): this only drops the first showing. Pure; tested by demoRule.test.ts.
// ============================================================

/** Away this long or more, the exercise counts as new again ("a few weeks"). */
export const DEMO_AWAY_DAYS = 21;

export type DemoHistory = { times: number; lastAt: string | null } | null | undefined;
export type DemoDecision = { show: boolean; why: string };

export function demoDue(h: DemoHistory, now: Date, awayDays = DEMO_AWAY_DAYS): DemoDecision {
  if (!h || h.times <= 0 || !h.lastAt) return { show: true, why: "new to this patient" };
  const last = Date.parse(h.lastAt);
  if (Number.isNaN(last)) return { show: true, why: "no date for the last time" };
  const days = Math.floor((now.getTime() - last) / 86400000);
  if (days >= awayDays) return { show: true, why: `last done ${days} days ago` };
  return { show: false, why: `done ${h.times} time${h.times === 1 ? "" : "s"} before, last ${days === 0 ? "today" : `${days} day${days === 1 ? "" : "s"} ago`}` };
}
