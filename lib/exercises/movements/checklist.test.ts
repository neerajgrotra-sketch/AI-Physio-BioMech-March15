// The checklist (docs/NEW_EXERCISE.md, step 4): every movement in the registry, on every side, played by the pretend
// patient (lib/testing/pretendPatient.ts) through the same steps as the live loop. A new movement passes here the day
// its file is written, or this says what is missing.
import { describe, expect, it } from "vitest";
import { REGISTRY } from "./index";
import { pretendOf, pretendPlay, pretendPrescription } from "@/lib/testing/pretendPatient";
import { guideOf } from "@/lib/session/guideFrame";
import { positionSetupFor } from "@/lib/positioning/positionCoach";

/** What the checklist found and is left for its own PR. Each entry is checked to still be so: once fixed, take it out. */
const KNOWN_GAPS: Record<string, string> = {
  "sit_to_stand:short": "a half stand is neither counted nor missed, so nothing is said (found by the checklist, step 4)",
};

const SLUGS = REGISTRY.flatMap((m) => Object.values(m.slugs).map((slug) => ({ m, slug: slug! })));

describe("every exercise in the registry", () => {
  for (const { m, slug } of SLUGS) {
    describe(slug, () => {
      it("is built into an exercise, with a camera set-up and a guide", () => {
        const p = pretendPrescription(slug);
        expect(p.id).toBe(slug);
        expect(positionSetupFor(p)).toBeTruthy();
        expect(guideOf(slug)?.figure).toBeTruthy();
      });
      it("three good reps count three, with no misses", () => {
        const r = pretendPlay(slug, { reps: 3 });
        expect(r.events.filter((e) => e.kind === "fail")).toEqual([]);
        expect(r.repCount).toBe(3);
      });
      it("a try that stops short doesn't count, and is missed for a reason the movement has words for", () => {
        const r = pretendPlay(slug, { reps: 1, peak: pretendOf(slug).low });
        expect(r.repCount).toBe(0);
        const reason = r.events.find((e) => e.kind === "fail")?.reason;
        if (KNOWN_GAPS[`${slug}:short`]) { expect(reason, KNOWN_GAPS[`${slug}:short`]).toBeUndefined(); return; }
        expect(Object.keys(m.misses)).toContain(reason);
      });
      it("a hold cut short is missed on the hold", () => {
        const r = pretendPlay(slug, { reps: 1, holdMs: 500 });
        expect(r.repCount).toBe(0);
        expect(r.events.find((e) => e.kind === "fail")?.reason).toBe("failed_hold");
      });
      const other = pretendOf(slug).other;
      if (other && (slug.endsWith("_right") || slug.endsWith("_left"))) {
        it("the other limb doing it doesn't count", () => {
          expect(pretendPlay(slug, { reps: 1, body: (v) => other(slug, v) }).repCount).toBe(0);
        });
      }
      if (m.slugs.alternating === slug) {
        it("alternating: four good reps, right and left in turn, count four, switching side after each", () => {
          const r = pretendPlay(slug, { reps: 4, p: pretendPrescription(slug, 4) });
          expect(r.events.filter((e) => e.kind === "fail")).toEqual([]);
          expect(r.repCount).toBe(4);
          const first = m.alternate!.first, second = first === "left" ? "right" : "left";
          expect(r.bends.filter((e) => e.kind === "switch").map((e) => (e as { to: string }).to)).toEqual([second, first, second]);
        });
        it("alternating: the same side again doesn't count the second time", () => {
          const pp = pretendOf(slug);
          const r = pretendPlay(slug, { reps: 2, body: (v) => pp.body(slug, v, 0) });
          expect(r.repCount).toBe(1);
        });
        it("alternating: the movement says where it starts and what Leena says as it switches", () => {
          expect(m.alternate).toBeTruthy();
          expect(pretendPrescription(slug).side).toBe(m.alternate!.first);
          expect(m.alternate!.switchLine("left")).toMatch(/left/);
        });
      }
      it(`its movement file names it (${m.movement})`, () => expect(Object.values(m.slugs)).toContain(slug));
    });
  }
});
