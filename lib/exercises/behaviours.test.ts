// Engine step 1: every exercise answers for every coach behaviour, its answers agree with the code, and the matrix in
// docs/EXERCISE_MATRIX.md is up to date (npm run matrix).
import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { allExercises, built, declared, renderMatrix } from "./behaviours";
import { BEHAVIOUR_KEYS } from "@/lib/exercises/movements/types";

const EX = allExercises();

describe("the behaviour contract", () => {
  it("covers every exercise in the registry", () => expect(EX.length).toBe(23));
  for (const e of EX) {
    describe(e.slug, () => {
      it("declares every behaviour, and gives a reason for anything short of working", () => {
        for (const k of BEHAVIOUR_KEYS) {
          const d = declared(e, k);
          expect(d, `${e.slug}: ${k} not declared (behaviours.${e.kind} in its movement file)`).toBeDefined();
          if (d!.s !== "works") expect(d!.why?.length, `${e.slug}: ${k} is ${d!.s} without a reason`).toBeGreaterThan(5);
        }
      });
      it("claims only what the code has, and owns up to what it doesn't", () => {
        for (const k of BEHAVIOUR_KEYS) {
          const b = built(e, k), d = declared(e, k)!;
          if (b === null) continue;
          if (b) expect(["works", "unreliable"], `${e.slug}: the code has ${k}, but it's declared ${d.s}`).toContain(d.s);
          else expect(["missing", "n/a"], `${e.slug}: ${k} is declared ${d.s}, but the code doesn't have it`).toContain(d.s);
        }
      });
    });
  }
});

describe("docs/EXERCISE_MATRIX.md", () => {
  it("is the matrix the movement files give (run npm run matrix after changing one)", () => {
    expect(readFileSync("docs/EXERCISE_MATRIX.md", "utf8")).toBe(renderMatrix());
  });
});
