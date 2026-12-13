import { describe, expect, it } from "vitest";
import { missDetail, planDetail, reasonClinical } from "@/lib/review/clinicalDetail";
import { alertsOf } from "@/lib/review/alerts";
import { REVIEW_SYSTEM } from "@/lib/coach/planReview";

const lines = { start: 67.6, target: 110, holdMs: 2000 };
const ok = { outcome: "success", peakRomDeg: 118, lines };
const miss = (failureReason: string, peakRomDeg: number) => ({ outcome: "failed", failureReason, peakRomDeg, lines });

describe("reasonClinical", () => {
  it("names the fault for the movement", () => {
    expect(reasonClinical("failed_form", "shoulder_flexion_left")).toBe("deviation from the sagittal plane (abduction compensation)");
    expect(reasonClinical("failed_form", "shoulder_abduction_right")).toBe("elevation in the sagittal plane rather than the coronal plane");
    expect(reasonClinical("failed_hold", "shoulder_flexion_left", 3000)).toBe("end-range hold not sustained (3 s prescribed)");
    expect(reasonClinical("failed_height", "knee_extension_right")).toBe("incomplete knee extension (short of target)");
  });
});

describe("missDetail (run A-25DE63B1's left forward raise)", () => {
  const ex = { slug: "shoulder_flexion_left", target_metric_degrees: 110,
    movement_timeline: [ok, miss("failed_form", 69.1), ok, miss("failed_isolation", 132), miss("failed_height", 67.9), ok, ok, ok, ok] };

  it("says how many, why, and at what peaks, and which barely left rest", () => {
    expect(missDetail([ex])).toEqual([
      "Shoulder Flexion (Left): 3 of 9 attempts not counted (target 110°). 1 × deviation from the sagittal plane (abduction compensation) (peak 69°); " +
      "1 × loss of isolation (contralateral arm elevation) (peak 132°); 1 × insufficient range (peak below target) (peak 68°). " +
      "2 of these barely cleared the start line (within 5° of it): more likely incidental movement or tracking noise than a genuine attempt.",
    ]);
  });

  it("leaves out exercises with no misses", () => {
    expect(missDetail([{ slug: "shoulder_flexion_right", movement_timeline: [ok, ok] }])).toEqual([]);
  });

  it("goes into the misses flag", () => {
    const a = alertsOf({ ended: "complete", exercisesDone: 1, exercisesTotal: 1, reps: 6, misses: 3, reach: 105, score: 100, feeling: "great", exercises: [ex] });
    expect(a.find((x) => x.id === "misses")?.more).toHaveLength(1);
  });
});

describe("planDetail", () => {
  it("gives each planned exercise's outcome, focus counts and next step", () => {
    const cycle = {
      track: [{ slug: "shoulder_flexion_right", reps: 8, counted: 6, ended: "done", eases: [],
        focus: [{ label: "Arm drifting out to the side", measured: true, seen: 2, cued: 0, fixed: 0 }, { label: "Shrugging", measured: false, cued: 1 }] }],
      review: { outcome: "partly", exercises: [{ slug: "shoulder_flexion_right", outcome: "partly", change: "Cue 'thumb up' on the first drift.", nextFocus: "plane" }] },
    };
    expect(planDetail(cycle)).toEqual([
      "Shoulder Flexion (Right): plan partly met. 6 counted of 8 attempts. Arm drifting out to the side: observed in 2 attempts, cued 0×, resolved after a cue 0×. " +
      "Shrugging: not measured by the camera, cued 1×. Change next time: Cue 'thumb up' on the first drift. Next focus: plane.",
    ]);
    expect(planDetail(null)).toEqual([]);
  });
});

describe("pain", () => {
  it("the review is told pain isn't recorded (it once wrote 'no pain reported')", () => {
    expect(REVIEW_SYSTEM).toMatch(/does not record pain/);
  });
});

describe("missesWords", () => {
  it("says how many misses were genuine lifts", async () => {
    const { missesWords } = await import("@/lib/review/alerts");
    expect(missesWords(16, 52, 13)).toBe("31% of attempts didn't count. 13 of the 16 barely left the start line, so only 3 were genuine failed lifts; the rest look like small movements at rest or tracking noise.");
    expect(missesWords(4, 10, 0)).toBe("40% of attempts didn't count.");
  });
});
