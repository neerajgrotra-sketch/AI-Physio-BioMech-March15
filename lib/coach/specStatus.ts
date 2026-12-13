// lib/coach/specStatus.ts
// The coaching status shown on each Exercise Library card (v0.87.1): the exercise's coaching spec (one per movement,
// specKeyOf, shared by every side) from the clinic's coaching_specs rows. Pure, tested in specStatus.test.ts.

import { specKeyOf, SPEC_KEY_NAME } from "@/lib/coach/coachingSpec";
import { starterFor } from "@/lib/coach/starterSpecs";

export type SpecRow = { exercise_key: string; status: "draft" | "approved"; version: number; approved_at: string | null };

export type SpecStatus = {
  /** The movement's spec key, or null when Leena has no coaching spec for this exercise. */
  key: string | null;
  kind: "none" | "missing" | "draft" | "approved";
  /** Short badge text. */
  label: string;
  /** A line under it: what it means and what to do. */
  hint: string;
  /** The movement's name, shared by every side. */
  movement: string | null;
};

export function specsByKey(rows: SpecRow[] | null | undefined): Map<string, SpecRow> {
  const m = new Map<string, SpecRow>();
  for (const r of rows ?? []) if (r && typeof r.exercise_key === "string") m.set(r.exercise_key, r);
  return m;
}

export function specStatusOf(slug: string, specs: Map<string, SpecRow>): SpecStatus {
  const key = specKeyOf(slug);
  if (!key) {
    return { key: null, kind: "none", label: "No coaching spec", hint: "Leena doesn't measure this exercise yet.", movement: null };
  }
  const movement = SPEC_KEY_NAME[key] ?? key;
  const row = specs.get(key);
  if (!row) {
    return {
      key, kind: "missing", label: "Coaching: not set up", movement,
      hint: starterFor(key) ? "Leena has a draft ready. Review and approve it." : "Draft it with Claude, then approve it.",
    };
  }
  if (row.status === "approved") {
    return { key, kind: "approved", label: `Coaching: approved v${row.version}`, movement, hint: "Leena plans and coaches with it in sessions." };
  }
  return { key, kind: "draft", label: `Coaching: draft v${row.version}`, movement, hint: "Not used in sessions until it is approved." };
}
