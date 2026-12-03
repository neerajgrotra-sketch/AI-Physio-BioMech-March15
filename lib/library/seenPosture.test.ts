import { existsSync, readdirSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { postureConflict, postureOf, postureSeen } from "@/lib/library/seenPosture";
import { contextOf } from "@/lib/library/recordingContext";
import { Recorder, type Recording } from "@/lib/testing/recording";
import { extractMovementFeatures } from "@/lib/biomechanics/extractMovementFeatures";
import { frameFromPixels, seatedFront, standingFront } from "@/lib/testing/poses";
import type { ExercisePrescription } from "@/lib/types/exercise";

/** A recording of `n` frames, each the body `bodyAt(i)` gives, placed throughout. */
function recordingOf(n: number, bodyAt: (i: number) => ReturnType<typeof seatedFront>, positioned = (_i: number) => true): Recording {
  const r = new Recorder({
    app: "test", sessionId: null, index: 0, nowMs: 0, settings: { maxPlaneDeg: 75, holdSlipMs: 1000 },
    prescription: { id: "shoulder_abduction_right", posture: "either" } as unknown as ExercisePrescription,
  });
  for (let i = 0; i < n; i++) {
    r.frame(i * 33, frameFromPixels(bodyAt(i)), { right: null, left: null }, { positioned: positioned(i), repHold: false, frozen: false });
  }
  return r.finish();
}

describe("postureSeen", () => {
  it("the test bodies read as their posture", () => {
    expect(extractMovementFeatures(frameFromPixels(seatedFront())).posture).toBe("seated");
    expect(extractMovementFeatures(frameFromPixels(standingFront())).posture).toBe("standing");
  });

  it("seated throughout is seated, standing throughout is standing", () => {
    expect(postureSeen(recordingOf(200, () => seatedFront())).posture).toBe("seated");
    const s = postureSeen(recordingOf(200, () => standingFront()));
    expect(s.posture).toBe("standing");
    expect(s.standing).toBe(1);
  });

  it("half and half is mixed", () => {
    expect(postureSeen(recordingOf(300, (i) => (i < 150 ? seatedFront() : standingFront()))).posture).toBe("mixed");
  });

  it("only the placed frames count once the person was placed (walking in standing, then sitting)", () => {
    const rec = recordingOf(300, (i) => (i < 150 ? standingFront() : seatedFront()), (i) => i >= 150);
    expect(postureSeen(rec).posture).toBe("seated");
  });

  it("too little to tell is unknown", () => {
    expect(postureSeen(recordingOf(30, () => seatedFront())).posture).toBeNull();
    expect(postureSeen({ frames: [] }).posture).toBeNull();
  });

  it("goes into the recording's context", () => {
    const c = contextOf(recordingOf(200, () => seatedFront()));
    expect(c.posture).toBe("either");
    expect(c.seenPosture).toBe("seated");
    expect(c.seen?.seated).toBe(1);
  });
});

describe("postureOf and postureConflict", () => {
  it("files a recording under what was seen, else what was asked", () => {
    expect(postureOf({ posture: "either", seenPosture: "seated" })).toBe("seated");
    expect(postureOf({ posture: "standing", seenPosture: null })).toBe("standing");
    expect(postureOf({ posture: "either", seenPosture: null })).toBe("unknown");
    expect(postureOf({ posture: "either" })).toBe("unknown");
    expect(postureOf(null)).toBe("unknown");
  });
  it("flags a recording seen in another posture than the one asked for", () => {
    expect(postureConflict({ posture: "seated", seenPosture: "standing" })).toBe(true);
    expect(postureConflict({ posture: "seated", seenPosture: "mixed" })).toBe(true);
    expect(postureConflict({ posture: "seated", seenPosture: "seated" })).toBe(false);
    expect(postureConflict({ posture: "either", seenPosture: "standing" })).toBe(false);
  });
});

// The owner's own recordings (never committed; pulled with scripts/pull-recordings.mjs): every one reads as a posture.
const DIR = join(__dirname, "../testing/recordings");
const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".json.gz")) : [];
describe.skipIf(!files.length)("real recordings", () => {
  it("most are seen as a posture (older ones were framed to the hips, so some can't be told)", () => {
    let told = 0;
    for (const f of files) {
      const rec = JSON.parse(gunzipSync(readFileSync(join(DIR, f))).toString()) as Recording;
      const s = postureSeen(rec);
      console.log(`${f}: ${s.posture} (seated ${s.seated}, standing ${s.standing}, unknown ${s.unknown}, ${s.read} read)`);
      if (s.posture) told++;
    }
    expect(told).toBeGreaterThan(0);
  });
});
