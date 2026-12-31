// ============================================================
// lib/exercises/behaviours.ts
// ============================================================
// Engine step 1 (docs/EXERCISE_AUDIT.md): every exercise against every coach behaviour.
// - `declared`: what its movement file says (`behaviours`), with the proof and, short of working, the reason.
// - `built`: what the code actually gives it, worked out from the same functions the session runs. behaviours.test.ts
//   fails when the two disagree, so a behaviour can't go missing (v0.145.0 stopped demonstrations for weeks) or be
//   claimed without being there (Test 003: the curl's wrong-arm check).
// - `renderMatrix`: the table, written to docs/EXERCISE_MATRIX.md by `npm run matrix`; the test fails when the file is
//   out of date.
// Pure.
// ============================================================

import { REGISTRY } from "@/lib/exercises/movements/index";
import { BEHAVIOUR_KEYS, type BehaviourDecl, type BehaviourKey, type Rule, type SideKind } from "@/lib/exercises/movements/types";
import { guideOf, guideYaw, TURN_S } from "@/lib/session/guideFrame";
import { coachChecks, shakeFaults } from "@/lib/coaching/limbChecks";
import { restFirstApplies } from "@/lib/session/scanHold";
import { gradeApplies } from "@/lib/coaching/grade";
import { COACH_DEFAULTS } from "@/lib/coach/coachSettings";
import { MUST_HAVES, whyNotReady } from "@/lib/library/notReady";

export const BEHAVIOUR_NAMES: Record<BehaviourKey, string> = {
  demo: "Demonstrates", turn: "Turns to show", wrongSide: "Wrong side caught", bothTogether: "Both sides together",
  gesture: "Head shake with corrections", restFirst: "Resting caught", graded: "Reps graded", camera: "Camera can see it",
};

export type ExerciseEntry = { slug: string; side: string; kind: SideKind; rule: Rule; name: string };

/** Every exercise in the registry, in its order. */
export function allExercises(): ExerciseEntry[] {
  return REGISTRY.flatMap((rule) => Object.entries(rule.slugs).map(([side, slug]) => ({
    slug: slug!, side, rule,
    kind: (side === "both" ? "both" : side === "alternating" ? "alternating" : "one") as SideKind,
    name: rule.templates?.(side as "right" | "left" | "both" | "alternating")?.display_name
      ?? `${rule.name}, ${side === "both" ? "both sides" : side === "alternating" ? "right and left in turn" : side}`,
  })));
}

export function declared(e: ExerciseEntry, key: BehaviourKey): BehaviourDecl | undefined {
  return e.rule.behaviours[e.kind]?.[key];
}

/** Whether the code gives the exercise this behaviour; null where the code can't say (the camera, judged on recordings). */
export function built(e: ExerciseEntry, key: BehaviourKey): boolean | null {
  const side = e.kind === "alternating" ? "right" : e.side;
  const checks = coachChecks(e.slug, side);
  const g = guideOf(e.slug);
  switch (key) {
    // v0.145.0's "new exercises only" default stopped every demonstration for patients who knew the exercise.
    case "demo": return g !== null && !COACH_DEFAULTS.demoNewOnlyOn;
    case "turn": {
      if (!g) return false;
      if (g.yaw === "orbit") return true;
      const at = (clockT: number) => guideYaw(g, { both: e.kind === "both", wrongPlane: false, clockT, orbit: 40 });
      return at(0) !== at(TURN_S);
    }
    case "wrongSide": return checks.opposite !== null || checks.wrongWay;
    case "bothTogether": return checks.oneSideOnly !== null;
    case "gesture": return shakeFaults(checks).length > 0;
    case "restFirst": return restFirstApplies(e.rule.metric[side as "right" | "left" | "both"] ?? "");
    case "graded": return gradeApplies(e.slug);
    case "camera": return null;
  }
}

const MARK: Record<string, string> = { live: "✅", recordings: "🟢", tests: "🟢", unreliable: "🟡", missing: "❌", "n/a": "—" };
export function mark(d: BehaviourDecl | undefined): string {
  if (!d) return "?";
  return d.s === "works" ? MARK[d.proof] : MARK[d.s];
}

/** The matrix, as docs/EXERCISE_MATRIX.md holds it. */
export function renderMatrix(): string {
  const ex = allExercises();
  const head = `| Exercise | Offered | ${BEHAVIOUR_KEYS.map((k) => BEHAVIOUR_NAMES[k]).join(" | ")} |`;
  const rule = `|---|---|${BEHAVIOUR_KEYS.map(() => "---").join("|")}|`;
  const rows = ex.map((e) => `| ${e.name} | ${whyNotReady(e.slug) === null ? "yes" : "**no**"} | ${BEHAVIOUR_KEYS.map((k) => mark(declared(e, k))).join(" | ")} |`);
  // The reasons, once per movement and kind of side (right and left share theirs).
  const seen = new Set<string>();
  const notes: string[] = [];
  for (const e of ex) {
    const id = `${e.rule.movement}:${e.kind}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const lines = BEHAVIOUR_KEYS.flatMap((k) => {
      const d = declared(e, k);
      if (!d || !d.why) return [];
      const proof = d.s === "works" || d.s === "unreliable" ? `, ${d.proof}` : "";
      return [`  - ${BEHAVIOUR_NAMES[k]} ${mark(d)}${proof}: ${d.why}`];
    });
    if (lines.length) notes.push(`- **${e.rule.name}, ${e.kind === "one" ? "one side" : e.kind === "both" ? "both sides" : "alternating"}**`, ...lines);
  }
  return [
    "# Exercise matrix",
    "",
    "Generated from the movement files by `npm run matrix` (lib/exercises/behaviours.ts). Don't edit it by hand: change",
    "the movement's `behaviours`, then run it. behaviours.test.ts fails when this file is out of date, and when a",
    "declaration disagrees with what the code does. Background, and how it was first worked out: docs/EXERCISE_AUDIT.md.",
    "",
    "✅ works, seen in the owner's live runs · 🟢 works, proven on recordings or tests only · 🟡 unreliable · ❌ missing · — doesn't apply",
    "",
    `Offered: whether the protocol builder offers it (lib/library/notReady.ts: held back by hand, or missing one of the owner's must-haves: ${MUST_HAVES.length ? MUST_HAVES.map((k) => BEHAVIOUR_NAMES[k]).join(", ") : "none chosen yet"}).`,
    "",
    head, rule, ...rows,
    "",
    "## Why",
    "",
    ...notes,
    "",
  ].join("\n");
}
