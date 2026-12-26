// The registry (docs/NEW_EXERCISE.md, step 1): every movement is one file, and each says what the code does.
import { describe, expect, it } from "vitest";
import { REGISTRY, type MovementDef, type Side } from "./index";
import { RULEBOOK, MOVEMENTS } from "@/lib/exercises/rulebook";
import { buildPrescription } from "@/lib/sessions/buildSessionPrescription";
import { positionSetupFor } from "@/lib/positioning/positionCoach";

const SIDES = ["right", "left", "both"] as const;
const slugsOf = (d: MovementDef) => Object.values(d.slugs).filter((s): s is string => !!s);
const build = (slug: string, cameraPosition: "front" | "side" | null, patientPosition: "seated" | "standing" | null) =>
  buildPrescription(slug, slug, 6, 2000, {}, 0, 160, 110, null, null, { cameraPosition, patientPosition })!;

describe("the movement registry", () => {
  it("has one entry per movement, and the rulebook is built from it", () => {
    const ids = REGISTRY.map((d) => d.movement);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...MOVEMENTS]).toEqual(ids);
    for (const d of REGISTRY) expect(RULEBOOK[d.movement]).toBe(d);
  });
  it("no two movements share an exercise name or an angle", () => {
    const slugs = REGISTRY.flatMap(slugsOf);
    expect(new Set(slugs).size).toBe(slugs.length);
    const metrics = REGISTRY.flatMap((d) => Object.values(d.metric));
    expect(new Set(metrics).size).toBe(metrics.length);
  });
  it("every movement is whole: a name, a kind, a camera, an angle for each side it has", () => {
    for (const d of REGISTRY) {
      expect(d.name.length).toBeGreaterThan(0);
      expect(["rep", "speed", "timed"]).toContain(d.kind);
      expect(d.camera.view).toMatch(/^(front|side)$/);
      for (const s of SIDES) if (d.slugs[s]) expect(d.metric[s as Side], `${d.movement} ${s}`).toBeTruthy();
    }
  });
  it("an arm movement's review angle is the angle it counts", () => {
    for (const d of REGISTRY) {
      const a = d.review.angles;
      if (a.kind === "arm") expect(d.metric.right, d.movement).toBe(`right${a.feature}`);
    }
  });
  // The camera part must be what the placement really uses (lib/positioning/positionCoach.ts `setupOf`).
  for (const d of REGISTRY) {
    for (const slug of slugsOf(d)) {
      it(`${slug}: the camera set-up matches the placement`, () => {
        for (const posture of ["seated", "standing"] as const) {
          const cams = d.camera.physioPicksView ? [null, "front", "side"] as const : [null] as const;
          for (const cam of cams) {
            const setup = positionSetupFor(build(slug, cam, posture));
            expect(setup.view).toBe(cam ?? d.camera.view);
            expect(setup.coverage).toBe(d.camera.coverage);
            expect(setup.reach).toBe(d.camera.reach);
            expect(setup.side === "center").toBe(d.camera.centered);
            expect(setup.posture).toBe(d.camera.posture === "prescribed" ? posture : d.camera.posture);
          }
        }
      });
    }
  }
});
