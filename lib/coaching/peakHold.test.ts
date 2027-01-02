// v0.167.3: the far arm of a one-arm curl, held at its highest reading (peakHold.ts), and the wrong-arm call it drives.
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "fs";
import { gunzipSync } from "zlib";
import { PeakHold, FAR_ARM_HOLD_MS, FAR_CURL_DEG, farElbowFlexion, farCurlHeld, FarLegWatch, KNEE_RAISE_UP_DEG, KNEE_RAISE_DOWN_DEG, hipFlex, OneLegWatch } from "./peakHold";
import { RepCoach, wrongKneeLine } from "./repCoach";
import { replayRecording } from "@/lib/testing/replay";
import { bothKnees } from "@/lib/biomechanics/legReach";

describe("PeakHold", () => {
  it("keeps the highest reading in the window through frames where it isn't seen", () => {
    const h = new PeakHold(1500);
    expect(h.push(0, null)).toBeNull();
    expect(h.push(100, 80)).toBe(80);
    expect(h.push(200, null)).toBe(80);
    expect(h.push(300, 20)).toBe(80);
    expect(h.push(1700, null)).toBe(20);
    expect(h.push(1900, null)).toBeNull();
  });
});

describe("farElbowFlexion", () => {
  it("reads the other arm's bend only with its hand up near the shoulder", () => {
    expect(farElbowFlexion({ leftElbowAngleDeg: 60, leftWristDrop: 0.1 }, "right")).toBe(120);
    expect(farElbowFlexion({ rightElbowAngleDeg: 70, rightWristDrop: 0.2 }, "left")).toBe(110);
    expect(farElbowFlexion({ leftElbowAngleDeg: 90, leftWristDrop: 0.47 }, "right")).toBeNull();  // a hand on the lap
    expect(farElbowFlexion({ leftElbowAngleDeg: null, leftWristDrop: 0.1 }, "right")).toBeNull();
    expect(farElbowFlexion({ leftElbowAngleDeg: 60, leftWristDrop: null }, "right")).toBeNull();
  });
});

describe("a one-arm curl with the other arm", () => {
  const input = (now: number, opp: number | null, metric = 20) => ({ nowMs: now, phase: metric >= 40 ? "lifting" : "ready", metric, target: 100,
    repCount: 0, repTarget: 8, elbowBent: null, wrongPlane: null, side: "right" as const, movement: "curl" as const,
    oppositeMetric: opp, oppositeLiftDeg: FAR_CURL_DEG, oppositeHidden: true, startThreshold: 40 });
  it("is named with the curl's words once the far arm stays curled, judged on its angle alone (no learned rest)", () => {
    const c = new RepCoach(); const said: string[] = [];
    for (let t = 0; t <= 2000; t += 50) { const l = c.update(input(t, t >= 500 ? 110 : null)); if (l) said.push(l); }
    expect(said).toEqual(["That's your left arm. Rest it down and curl your right arm."]);
  });
  it("isn't while the right arm is curling too, nor below the line", () => {
    const c = new RepCoach(); const said: string[] = [];
    for (let t = 0; t <= 3000; t += 50) { const l = c.update(input(t, 110, 100)); if (l && /left arm|mirror|Just your/.test(l)) said.push(l); }
    for (let t = 3000; t <= 6000; t += 50) { const l = c.update(input(t, 55)); if (l && /left arm|mirror/.test(l)) said.push(l); }
    expect(said).toEqual([]);
  });
});

// The owner's runs (recordings stay local, never in the repository; skipped without them).
const REC = "lib/testing/recordings";
function wrongCalls(file: string): number[] {
  const rec = JSON.parse(gunzipSync(readFileSync(`${REC}/${file}`)).toString());
  const side = rec.prescription.side, st = rec.prescription.startThreshold ?? 40;
  const c = new RepCoach(), hold = new PeakHold(FAR_ARM_HOLD_MS), at: number[] = [];
  replayRecording(rec, { onFrame: (_i, ft, ctx) => {
    if (!ctx.calibrated) return;
    const m = ctx.metric;
    const l = c.update({ nowMs: ctx.now, phase: m !== null && m >= st ? "lifting" : "ready", metric: m, target: 100, repCount: 0, repTarget: 8,
      elbowBent: null, wrongPlane: null, side, movement: "curl", oppositeMetric: farCurlHeld(hold, ctx.now, m, st, farElbowFlexion(ft as never, side)),
      oppositeLiftDeg: FAR_CURL_DEG, oppositeHidden: true, startThreshold: st });
    if (l && /arm\. Rest|like a mirror/.test(l)) at.push(ctx.now / 1000);
  }});
  return at;
}
describe("on the owner's curls", () => {
  const T3 = "A-628E9F97-2-elbow_flexion_right.json.gz", T1 = "A-7A5054F8-2-elbow_flexion_right.json.gz";
  it.skipIf(!existsSync(`${REC}/${T3}`))("Test 003: each of the three left curls is named (about 7 s, 15 s and 27 s)", () => {
    const at = wrongCalls(T3);
    for (const [a, b] of [[5.5, 9], [14, 17.5], [25.5, 29]]) expect(at.some((t) => t >= a && t <= b), `${a}-${b} in ${at}`).toBe(true);
  }, 30000);
  const T5 = "A-26BC1624-6-elbow_flexion_right.json.gz";
  it.skipIf(!existsSync(`${REC}/${T5}`))("Test 005: no call as the first right curl comes down; the left curls (64-90 s) are named", () => {
    const at = wrongCalls(T5);
    expect(at.filter((t) => t < 62), `${at}`).toEqual([]);
    expect(at.some((t) => t >= 62 && t <= 90), `${at}`).toBe(true);
  }, 30000);
  it.skipIf(!existsSync(`${REC}/${T1}`))("Test 001: a hand resting on the lap is not called the wrong arm", () => {
    expect(wrongCalls(T1)).toEqual([]);
  }, 30000);
});

// v0.168.0: the far leg of a one-leg straighten, side on (FarLegWatch).
describe("FarLegWatch", () => {
  it("is up only while the other knee is straight and this one is down, for most of two seconds", () => {
    const w = new FarLegWatch();
    let v = 0;
    for (let t = 0; t <= 2000; t += 100) v = w.push(t, 95, 130);
    expect(v).toBe(1);
    const both = new FarLegWatch();
    for (let t = 0; t <= 2000; t += 100) v = both.push(t, 160, 150);  // both read straight: the near leg's copy
    expect(v).toBe(0);
    const flick = new FarLegWatch();
    for (let t = 0; t <= 2000; t += 100) v = flick.push(t, 95, t % 500 === 0 ? 130 : 80);
    expect(v).toBe(0);
  });
});

function wrongLegCalls(file: string): number[] {
  const rec = JSON.parse(gunzipSync(readFileSync(`${REC}/${file}`)).toString());
  const side = rec.prescription.side as "right" | "left", st = rec.prescription.startThreshold ?? 120;
  const c = new RepCoach(), w = new FarLegWatch(), at: number[] = [];
  replayRecording(rec, { onFrame: (_i, ft, ctx) => {
    if (!ctx.calibrated) return;
    const f = ft as { kneeAngleLeft?: number | null; kneeAngleRight?: number | null };
    const m = ctx.metric;
    const l = c.update({ nowMs: ctx.now, phase: m !== null && m >= st ? "lifting" : "ready", metric: m, target: 160, repCount: 0, repTarget: 8,
      elbowBent: null, wrongPlane: null, side, movement: "knee",
      oppositeMetric: w.push(ctx.now, (side === "left" ? f.kneeAngleLeft : f.kneeAngleRight) ?? null, (side === "left" ? f.kneeAngleRight : f.kneeAngleLeft) ?? null),
      oppositeLiftDeg: 1, oppositeHidden: true, startThreshold: st });
    if (l && /leg\. Rest it down/.test(l)) at.push(ctx.now / 1000);
  }});
  return at;
}
describe("on the owner's one-leg straightens", () => {
  const files = existsSync(REC) ? readdirSync(REC).filter((f) => /knee_extension_(left|right)/.test(f)) : [];
  const REAL: Record<string, [number, number]> = { "A-EFF2B059-7-knee_extension_left.json.gz": [22, 31], "A-80B599BE-9-knee_extension_left.json.gz": [46, 50], "A-26BC1624-7-knee_extension_right.json.gz": [32, 45] };
  for (const f of files) {
    it(REAL[f] ? `${f}: the wrong leg lifted is named` : `${f}: nothing is called`, () => {
      const at = wrongLegCalls(f);
      if (REAL[f]) { expect(at.length, `${at}`).toBeGreaterThan(0); expect(at.every((t) => t >= REAL[f][0] && t <= REAL[f][1]), `${at}`).toBe(true); }
      else expect(at).toEqual([]);
    }, 30000);
  }
});

// v0.170.0: a one-side Knee Raise lifting the other knee (Test 004 did it four times, 28-46 s, and nothing was said).
function wrongKneeCalls(file: string): number[] {
  const rec = JSON.parse(gunzipSync(readFileSync(`${REC}/${file}`)).toString());
  const side = rec.prescription.side as "right" | "left", st = rec.prescription.startThreshold ?? 30;
  const c = new RepCoach(), w = new FarLegWatch(KNEE_RAISE_UP_DEG, KNEE_RAISE_DOWN_DEG), at: number[] = [];
  replayRecording(rec, { onFrame: (_i, ft, ctx) => {
    if (!ctx.calibrated) return;
    const f = ft as { leftHipAngleDeg?: number | null; rightHipAngleDeg?: number | null };
    const m = ctx.metric;
    const l = c.update({ nowMs: ctx.now, phase: m !== null && m >= st ? "lifting" : "ready", metric: m, target: 80, repCount: 0, repTarget: 8,
      elbowBent: null, wrongPlane: null, side, movement: "raise",
      oppositeMetric: w.push(ctx.now, hipFlex(side === "left" ? f.leftHipAngleDeg : f.rightHipAngleDeg), hipFlex(side === "left" ? f.rightHipAngleDeg : f.leftHipAngleDeg)),
      oppositeLiftDeg: 1, oppositeHidden: true, startThreshold: st });
    if (l && /leg\. Rest it down and lift your (left|right) knee/.test(l)) at.push(ctx.now / 1000);
  }});
  return at;
}

describe("Knee Raise: the other knee", () => {
  const WRONG: Record<string, [number, number]> = { "A-EFF2B059-4-hip_flexion_left.json.gz": [27, 47] };
  const files = existsSync(REC) ? readdirSync(REC).filter((f) => /hip_flexion_(left|right)\.json\.gz$/.test(f)) : [];
  it.each(files.length ? files : ["(none)"])("%s", (f) => {
    if (f === "(none)") return;
    const at = wrongKneeCalls(f), win = WRONG[f];
    if (win) {
      expect(at.length, `${at}`).toBeGreaterThan(0);
      expect(at.every((t) => t >= win[0] && t <= win[1]), `${at}`).toBe(true);
    } else expect(at, `${at}`).toEqual([]);
  }, 30000);
  it("says lift your knee, not straighten", () => expect(wrongKneeLine("right")).toBe("That's your left leg. Rest it down and lift your right knee."));
});

// v0.171.0: Both Legs Straight, one leg only ("Straighten both legs together"), through the coach as the screen runs it.
describe("Both Legs Straight: one leg only", () => {
  function bothCalls(file: string): number[] {
    const rec = JSON.parse(gunzipSync(readFileSync(`${REC}/${file}`)).toString());
    const st = rec.prescription.startThreshold ?? 105, c = new RepCoach(), w = new OneLegWatch(), at: number[] = [];
    replayRecording(rec, { onFrame: (_i, ft, ctx) => {
      if (!ctx.calibrated) return;
      const m = ctx.metric, b = bothKnees(ft as never);
      const l = c.update({ nowMs: ctx.now, phase: m !== null && m >= st ? "lifting" : "ready", metric: m, target: 150, repCount: 0, repTarget: 8,
        elbowBent: null, wrongPlane: null, side: "both", movement: "knee", startThreshold: st, oneArmOnly: w.push(ctx.now, b.right, b.left, st) });
      if (c.lastKind === "both" && l) at.push(ctx.now / 1000);
    }});
    return at;
  }
  const T5 = "A-26BC1624-8-knee_extension_bilateral.json.gz", CLEAN = "A-38ECBED2-3-knee_extension_bilateral.json.gz";
  it.skipIf(!existsSync(`${REC}/${T5}`))("Test 005: the left leg alone (19-26 s) is named", () => {
    const at = bothCalls(T5);
    expect(at.some((t) => t >= 19 && t <= 26), `${at}`).toBe(true);
    expect(at.every((t) => t >= 19 && t <= 26), `${at}`).toBe(true);
  }, 30000);
  it.skipIf(!existsSync(`${REC}/${CLEAN}`))("six clean reps: nothing said", () => expect(bothCalls(CLEAN)).toEqual([]), 30000);
  it("a lagging leg for a moment isn't called; held, it is", () => {
    const w = new OneLegWatch();
    let v = false, any = false;
    for (let t = 0; t <= 800; t += 50) v = w.push(t, 170, 168, 105);        // both straight
    for (let t = 850; t <= 1100; t += 50) { v = w.push(t, 170, 100, 105); any ||= v; }   // one drops first, lowering
    expect(any).toBe(false);
    for (let t = 1150; t <= 2500; t += 50) v = w.push(t, 170, 100, 105);    // and stays down
    expect(v).toBe(true);
    const x = new OneLegWatch();
    for (let t = 0; t <= 1500; t += 50) v = x.push(t, 170, t % 300 === 0 ? 100 : 165, 105);
    expect(v).toBe(false);
  });
});
