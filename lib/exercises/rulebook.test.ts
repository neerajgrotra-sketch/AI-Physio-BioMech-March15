// The rulebook (lib/exercises/rulebook.ts, v0.122.0 step R1) must be whole, and a true copy of what the code does:
// each entry is checked against the prescription builder, the calibration, the range check's plan, the watch list,
// the miss words Leena says, and the misses recorded sessions really produced.
import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import { MISS_REASONS, MOVEMENTS, RULEBOOK, missesFor, movementOf, reachOf, ruleFor, ruleForMetric, sideOf, type Rule, type Side, type Words } from "./rulebook";
import { buildPrescription } from "@/lib/sessions/buildSessionPrescription";
import { calibrationKindFor } from "@/lib/engine/calibration";
import { reachChecksFor } from "@/lib/session/scanPlan";
import { WATCH } from "@/lib/brief/watchFor";
import { getFallbackText } from "@/lib/coaching/useCoachingBrain";
import { replayRecording } from "@/lib/testing/replay";
import type { Recording } from "@/lib/testing/recording";

const SIDES: Side[] = ["right", "left", "both"];
const build = (slug: string, strings: Record<string, unknown> = {}) =>
  buildPrescription(slug, slug, 6, 2000, strings, 0, 160, 110, null, null, { cameraPosition: "front", patientPosition: null })!;
const sidesOf = (r: Rule) => SIDES.filter((s) => r.slugs[s]);

/** The gaps the rulebook shows in today's behaviour, each to be closed in R2 (then removed from here). */
// R2 (v0.122.0) gave the other arm and uneven arms and legs their own words; v0.123.0 checks Arm Out's elbow.
const KNOWN_GAPS: string[] = [];

function gaps(): string[] {
  const out: string[] = [];
  for (const m of MOVEMENTS) {
    const r = RULEBOOK[m];
    const all = new Set(sidesOf(r).flatMap((s) => missesFor(r, s)));
    for (const miss of MISS_REASONS) {
      if (!all.has(miss)) continue;
      const w = r.misses[miss];
      if (!w || w.from === "none") out.push(`${m} ${miss}: no words`);
      else if (w.from === "strings" && w.fallback === null) out.push(`${m} ${miss}: no words unless the template has correction_isolation`);
      else if (miss === "failed_bilateral_participation" && w.from === "strings" && w.key === "failedHeight") out.push(`${m} ${miss}: falls back to the height line`);
    }
    for (const f of r.faults) {
      const item = f.watch ? WATCH.find((w) => w.id === f.watch) : null;
      if (item && item.detect.length && f.miss === null) out.push(`${m} ${f.id}: the watch list says ${item.detect.join(", ")}, the counter doesn't check it`);
    }
  }
  return out;
}

describe("every movement has a whole entry", () => {
  it.each(MOVEMENTS)("%s", (m) => {
    const r = RULEBOOK[m];
    expect(r.movement).toBe(m);
    expect(sidesOf(r).length).toBeGreaterThan(0);
    for (const s of sidesOf(r)) {
      expect(r.metric[s], `${m} ${s} metric`).toBeTruthy();
      for (const miss of missesFor(r, s)) expect(r.misses[miss], `${m} ${s} ${miss} words`).toBeTruthy();
    }
    expect(r.faults.find((f) => f.miss === "failed_hold"), `${m}: the hold`).toBeTruthy();
    if (r.direction) expect(r.faults.find((f) => f.id === r.direction!.wrong)?.miss, `${m}: going the wrong way stops the count`).toBe("failed_form");
  });
  it("names every exercise slug, each to its movement and side", () => {
    for (const m of MOVEMENTS) for (const [side, slug] of Object.entries(RULEBOOK[m].slugs)) {
      expect(movementOf(slug)).toBe(m);
      expect(ruleFor(slug)?.movement).toBe(m);
      expect(sideOf(slug!)).toBe(side);
    }
    expect(movementOf("shoulder_flexion")).toBe("shoulder_flexion");
    expect(movementOf("neck_rotation_left")).toBeNull();
  });
  it("lists today's gaps exactly (close one, remove it here)", () => {
    expect(gaps()).toEqual(KNOWN_GAPS);
  });
});

describe("the rulebook says what the code does", () => {
  for (const m of MOVEMENTS) {
    const r = RULEBOOK[m];
    for (const s of sidesOf(r)) {
      const slug = r.slugs[s]!;
      it(`${slug}: the angle, calibration and limits`, () => {
        const p = build(slug);
        expect(p.id).toBe(slug);
        expect(p.target.metric).toBe(r.metric[s]);
        expect(calibrationKindFor(p.target.metric)).toBe(r.calibration.kind);
        if (r.calibration.kind === "arm") expect(reachChecksFor([{ slug, side: p.side }])[0].kind).toBe(r.calibration.reach);
        else expect(reachChecksFor([{ slug, side: p.side }])).toEqual([]);
        const has = (id: string, miss: string) => r.faults.some((f) => f.id === id && f.miss === miss && f.sides.includes(s));
        expect(p.qualityLimits?.maxOppositeArmElevationDeg !== undefined, "other arm").toBe(has("other_arm", "failed_isolation"));
        expect(p.qualityLimits?.maxTorsoLeanDeg !== undefined, "trunk lean").toBe(has("trunk_lean", "failed_balance"));
      });
      it(`${slug}: the miss words are the ones Leena says`, () => {
        const say = (miss: string, strings: Record<string, unknown> = {}) => getFallbackText("rep_failed", build(slug, strings), miss);
        const KEY = { failedHeight: "correction_height", failedHold: "correction_hold", failedBalance: "correction_balance", failedIsolation: "correction_isolation" } as const;
        for (const miss of missesFor(r, s)) {
          const w = r.misses[miss] as Words;
          if (w.from === "code") expect(say(miss), `${slug} ${miss}`).toBe(w.text[s]);
          else if (w.from === "strings") {
            expect(say(miss), `${slug} ${miss} fallback`).toBe(w.fallback);
            expect(say(miss, { [KEY[w.key]]: "From the template." }), `${slug} ${miss} template`).toBe("From the template.");
          } else expect(say(miss)).toBeNull();
        }
      });
    }
    it(`${m}: every fault's watch item is on the watch list for this movement`, () => {
      for (const f of r.faults) {
        if (!f.watch) continue;
        const item = WATCH.find((w) => w.id === f.watch);
        expect(item, f.watch).toBeTruthy();
        expect(item!.for.some((x) => x === m || x.startsWith(`${m}_`)), `${f.watch} for ${m}`).toBe(true);
      }
    });
  }
});

const DIR = join(__dirname, "../testing/recordings");
const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".json.gz")) : [];
describe.skipIf(!files.length)("recorded sessions miss only in ways the rulebook lists", () => {
  it("live and replayed misses are all in the movement's list", () => {
    const off: string[] = [];
    for (const f of files) {
      const rec = JSON.parse(gunzipSync(readFileSync(join(DIR, f))).toString("utf8")) as Recording;
      const r = ruleFor(rec.prescription.id);
      if (!r) continue;
      const side = (rec.prescription.side === "left" || rec.prescription.side === "right" ? rec.prescription.side : "both") as Side;
      const allowed = new Set<string>(missesFor(r, sidesOf(r).includes(side) ? side : sidesOf(r)[0]));
      const seen = [...rec.live.events, ...replayRecording(rec).events].filter((e) => e.kind === "fail").map((e) => e.reason ?? "unknown");
      for (const why of new Set(seen)) if (!allowed.has(why)) off.push(`${f}: ${why}`);
    }
    expect(off).toEqual([]);
  }, 120000);
});

describe("R2 (v0.122.0): Leena's words come from the rulebook", () => {
  const say = (slug: string, miss: string) => getFallbackText("rep_failed", build(slug), miss);
  it("the other arm joining in has words without a template line", () => {
    expect(say("shoulder_flexion_right", "failed_isolation")).toBe("Keep your other arm resting by your side.");
    expect(say("shoulder_abduction_left", "failed_isolation")).toBe("Keep your other arm resting by your side.");
  });
  it("uneven arms and legs have their own words, not the height line", () => {
    expect(say("shoulder_flexion_bilateral", "failed_bilateral_participation")).toBe("Lift both arms together, to the same height.");
    expect(say("shoulder_abduction_bilateral", "failed_bilateral_participation")).toBe("Lift both arms together, to the same height.");
    expect(say("knee_extension_bilateral", "failed_bilateral_participation")).toBe("Straighten both legs together.");
    expect(say("sit_to_stand", "failed_bilateral_participation")).toBe("Push up evenly through both legs.");
  });
  it("the rep coach's direction words are the rule's", async () => {
    const { pathAgainLine } = await import("@/lib/coaching/repCoach");
    expect(pathAgainLine("side", "both")).toBe(RULEBOOK.shoulder_abduction.cues.pathAgain!.both);
    expect(pathAgainLine("forward", "right")).toBe(RULEBOOK.shoulder_flexion.cues.pathAgain!.right);
  });
});

describe("R3 (v0.123.0): counting and calibration read the rulebook", () => {
  it("each angle belongs to one rule", () => {
    for (const m of MOVEMENTS) for (const metric of Object.values(RULEBOOK[m].metric)) expect(ruleForMetric(metric)?.movement).toBe(m);
    expect(ruleForMetric("torsoLeanDeg")).toBeNull();
  });
  it("the body group, the stalled lift and the direction, as they were before R3", () => {
    expect(MOVEMENTS.map((m) => [m, RULEBOOK[m].group, RULEBOOK[m].struggle, RULEBOOK[m].direction?.must ?? null])).toEqual([
      ["shoulder_flexion", "upper", true, "forward"],
      ["shoulder_abduction", "upper", true, "out_to_side"],
      ["knee_extension", "lower", true, null],
      ["standing_side_bend", "upper", false, null],
      ["sit_to_stand", "lower", false, null],
      // v0.158.0, added after R3: an arm exercise, its stalled lift may count at the limit, no direction to judge.
      ["elbow_flexion", "upper", true, null],
      // v0.162.0: the knee raise, side on like the knee exercises.
      ["hip_flexion", "lower", true, null],
      ["mini_squat", "lower", true, null],
      ["elbow_to_knee", "lower", true, null],
    ]);
  });
  it("the counting's helpers answer from the rule", async () => {
    const { scanGroupOf } = await import("@/lib/session/scanPlan");
    const { appliesTo, moveOf } = await import("@/lib/coaching/struggle");
    expect(scanGroupOf("shoulder_abduction_left")).toBe("upper");
    expect(scanGroupOf("sit_to_stand")).toBe("lower");
    expect(scanGroupOf("neck_rotation")).toBeNull();
    expect([appliesTo("knee_extension_left"), appliesTo("standing_side_bend_alternating"), appliesTo("sit_to_stand")]).toEqual([true, false, false]);
    expect([moveOf("shoulder_abduction_both"), moveOf("knee_extension_bilateral"), moveOf("shoulder_flexion_left")]).toEqual(["side", "knee", "forward"]);
  });
});

describe("R4 (v0.123.0): SessionRunner's checks give the same answers from the rulebook", () => {
  // Today's exercise names, and a few that aren't exercises (old answers must hold for them too).
  // (Movements added after R4, like the bicep curl, had no old checks to agree with.)
  const SLUGS = [...MOVEMENTS.filter((m) => m !== "elbow_flexion" && m !== "hip_flexion" && m !== "mini_squat" && m !== "elbow_to_knee").flatMap((m) => Object.values(RULEBOOK[m].slugs) as string[]), "shoulder_flexion", "neck_rotation_left", "", "shoulder_shrug"];
  // The checks as SessionRunner wrote them before R4, word for word.
  const old = {
    reach: (s: string) => (s.startsWith("shoulder_flexion") ? "forward" : s.startsWith("shoulder_abduction") ? "side" : null),
    arm: (s: string) => s.startsWith("shoulder_"),
    flexion: (s: string) => s.startsWith("shoulder_flexion"),
    abduction: (s: string) => s.startsWith("shoulder_abduction"),
    knee: (s: string) => s.startsWith("knee_extension"),
    bend: (s: string) => s.startsWith("standing_side_bend"),
    stand: (s: string) => s === "sit_to_stand",
    coach: (s: string) => (s.startsWith("shoulder_abduction") ? "side" : s.startsWith("knee_extension") ? "knee" : s === "sit_to_stand" ? "stand" : s.startsWith("standing_side_bend") ? "bend" : "forward"),
  };
  it.each(SLUGS)("%s", (s) => {
    expect(reachOf(s)).toBe(old.reach(s));
    // "shoulder_" meant an arm raise: the only shoulder exercises; an unknown shoulder name is not one any more.
    if (s !== "shoulder_shrug") expect(reachOf(s) !== null).toBe(old.arm(s));
    expect(ruleFor(s)?.direction?.must === "forward").toBe(old.flexion(s));
    expect(ruleFor(s)?.direction?.must === "out_to_side").toBe(old.abduction(s));
    expect(movementOf(s) === "knee_extension").toBe(old.knee(s));
    expect(movementOf(s) === "standing_side_bend").toBe(old.bend(s));
    expect(movementOf(s) === "sit_to_stand").toBe(old.stand(s));
    expect(ruleFor(s)?.coach ?? "forward").toBe(old.coach(s));
  });
});
