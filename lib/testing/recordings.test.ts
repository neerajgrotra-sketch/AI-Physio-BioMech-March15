import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import { buildPrescription } from "@/lib/sessions/buildSessionPrescription";
import { frameFromPixels, flexionFront } from "@/lib/testing/poses";
import { hold, ramp, replay, replayRecording, timeline } from "@/lib/testing/replay";
import { Recorder, type Recording } from "@/lib/testing/recording";
import { MAX_PLANE_DEG_FLEXION } from "@/lib/interpreter/movementInterpreter";
import { HOLD_SLIP_GRACE_MS } from "@/lib/interpreter/repStateMachine";

const slug = "shoulder_flexion_right";
const build = () => buildPrescription(slug, slug, 6, 2000, {}, 0, 160, 110, null, null, { cameraPosition: "front", patientPosition: null })!;

/** Records synthetic frames the way the live loop does, with live events from a plain replay. */
function record(pts: Array<{ t: number; v: number }>, gates: (t: number) => { positioned: boolean; repHold: boolean; frozen: boolean }) {
  const p = build();
  const frames = pts.map(({ t, v }) => frameFromPixels(flexionFront(v), 1280, 720, { timestamp: t }));
  const rec = new Recorder({ app: "test", sessionId: null, index: 0, prescription: p,
    settings: { maxPlaneDeg: MAX_PLANE_DEG_FLEXION, holdSlipMs: HOLD_SLIP_GRACE_MS }, nowMs: 0 });
  frames.forEach((f, i) => rec.frame(f.timestamp, f, { right: null, left: null }, gates(pts[i].t)));
  const live = replay(p, frames, {
    positioned: (i) => gates(pts[i].t).positioned, repHold: (i) => gates(pts[i].t).repHold, frozen: (i) => gates(pts[i].t).frozen,
  });
  for (const e of live.events) if (e.kind !== "hold") rec.event(e.t, e.kind, e.reason ?? null, 0);
  const out = JSON.parse(JSON.stringify(rec.finish())) as Recording; // as stored
  out.live.repCount = live.repCount;
  return out;
}

const rep = (peak: number): Array<[number, (u: number) => number]> =>
  [[1000, ramp(3, peak)], [2600, hold(peak)], [1000, ramp(peak, 3)], [800, hold(3)]];
const open = () => ({ positioned: true, repHold: false, frozen: false });

describe("recordings replay as they were counted", () => {
  it("a recorded session gives the same reps and misses after encoding", () => {
    const rec = record(timeline([[3500, hold(3)], ...rep(140), ...rep(90), ...rep(140)]), open);
    expect(rec.live.repCount).toBe(2);
    const r = replayRecording(rec);
    expect(r.repCount).toBe(rec.live.repCount);
    expect(r.events.map((e) => e.kind + (e.reason ? `:${e.reason}` : ""))).toEqual(
      rec.live.events.map((e) => e.kind + (e.reason ? `:${e.reason}` : "")));
  });

  it("the gates are replayed: a rep hold (range check) and a freeze (away) count nothing", () => {
    const pts = timeline([[3500, hold(3)], ...rep(140), ...rep(140)]);
    const firstRepEnd = 3500 + 5400;
    const rec = record(pts, (t) => ({ positioned: true, repHold: t < firstRepEnd, frozen: t > firstRepEnd + 500 && t < firstRepEnd + 2500 }));
    const r = replayRecording(rec);
    expect(r.repCount).toBe(rec.live.repCount);
    expect(r.repCount).toBe(0);
  });
});

// Real sessions (lib/testing/recordings/README.md), pulled from the database by
// scripts/pull-recordings.mjs and never committed. A file whose outcome was
// meant to change with a fix gets its new expectation here, keyed by file name.
type Refs = { right: number | null; left: number | null };
// `review`: the replay is accepted as it is, but it may be wrong; the test says so each run, until it is looked at.
const EXPECT: Record<string, { repCount: number; fails?: string[]; why: string; review?: string }> = {
  // v0.171.0: the alternating raise is graded; its one try at 90% of the way is a partial rep, counted (not a miss).
  "A-EFF2B059-2-shoulder_flexion_alternating.json.gz": { repCount: 4, fails: [], why: "v0.171.0: graded; the 90% try counts as partial instead of failing on height" },
  // v0.169.0 (the owner's Test 005: "if the user was struggling and not able to hit 100% … I did not see that behaviour"):
  // a side bend held steady short of the target is eased while it is held, so the hold starts instead of a miss.
  "A-26BC1624-3-standing_side_bend_alternating.json.gz": { repCount: 4, fails: ["failed_form", "failed_form", "failed_form"], why: "v0.169.0: the last left lean, held at 13-14.4 of 15 for 20 s and missed, is eased to 13.4 as she holds it" },
  "A-80B599BE-7-standing_side_bend_left.json.gz": { repCount: 6, fails: [], why: "v0.169.0: the lean held at about 12.4 of 15 is eased to 11.9 while held, instead of a miss" },
  "A-E8A38423-6-standing_side_bend_right.json.gz": { repCount: 6, fails: ["failed_hold", "failed_height", "failed_height", "failed_hold", "failed_height", "failed_form"], why: "v0.169.0: the patient who couldn't reach 15 (held 13) is eased live twice (12, then 11.3): two misses fewer" },
  // v0.168.0 (the owner's Test 004: "even slight bends while standing was counted"): Sit to Stand counts only back on the chair.
  "A-EFF2B059-6-sit_to_stand.json.gz": { repCount: 0, fails: [], why: "v0.168.0: stood once, then three dips (knees 134-160°, hips half way) and never sat back down" },
  "A-38ECBED2-8-sit_to_stand.json.gz": { repCount: 0, fails: [], why: "v0.168.0: half sits, knees to 128-139° (sitting read 99-109°) and the hips 40-67% of the way down" },
  "A-AF4BADA2-12-sit_to_stand.json.gz": { repCount: 5, fails: [], why: "v0.168.0: the first 'rep' (39 s) was a dip to knee 140° and hips a third of the way; the five real sits count" },
  // v0.167.1 (the owner's Test 001): a curl starts only after the arm is seen hanging (rest-first), and a short try
  // counts as partial only if held near its peak for the hold's floor.
  "A-7A5054F8-2-elbow_flexion_right.json.gz": { repCount: 4, fails: ["failed_height", "failed_height", "failed_hold"],
    why: "v0.167.1: the arm resting bent on the lap (18 s) and a flick back to it (60 s) aren't reps, nor a 0 s curl at 85 s; the 4 real curls count" },
  "A-38ECBED2-7-elbow_flexion_bilateral.json.gz": { repCount: 8, fails: ["failed_hold", "failed_bilateral_participation", "failed_bilateral_participation"],
    why: "v0.167.1: the arms hovered at 41-64° (never hanging) with a one-frame 158° blip at 24 s: no longer a hold miss, held until rest; same 8 reps" },
  // v0.164.1 (the owner: "when user is doing flexion and they raise their hand very high, why does coach say no?"):
  // overhead the sideways reading means nothing, so it is no longer judged there (formSettings OVERHEAD_DEG).
  "A-38ECBED2-3-shoulder_flexion_right.json.gz": { repCount: 6, fails: ["failed_form"], why: "v0.164.1: two reps raised past 145°, missed for form overhead, count" },
  "A-38ECBED2-5-shoulder_flexion_bilateral.json.gz": { repCount: 6, fails: ["failed_bilateral_participation"], why: "v0.164.1: the first try still misses (now for one arm, judged sooner); the next rep counts at 14 s, not 18 s" },
  "A-A80A615E-5-shoulder_flexion_bilateral.json.gz": { repCount: 6, fails: ["failed_hold"], why: "v0.164.1: the 33-36 s miss is a hold let go, not form overhead" },
  // v0.162.1: the run that confused Leena (the owner, 29 Dec). Live, the side switched after every miss; now a miss is
  // tried again on the same side, two in a row move on. The patient's movements answered the old switching, so the
  // same frames are judged on other sides: the same one rep, its misses now on the side she asked for.
  "A-38ECBED2-9-standing_side_bend_alternating.json.gz": { repCount: 1, fails: ["failed_form", "failed_hold", "failed_form", "failed_hold", "failed_form", "failed_form", "failed_form"],
    why: "v0.162.1: misses are retried on the same side (live switched after each, which confused the patient)" },
  // Step 3 (19 Dec, main green): seven recordings that had failed on main since later rules changed them. Each checked
  // against what the live session did.
  "A-635414C9-0d-shoulder_flexion_right.json.gz": { repCount: 6, fails: ["failed_height", "failed_height", "failed_height", "failed_height", "failed_form", "failed_form", "failed_isolation", "failed_isolation"], why: "v0.117 live: two height misses 1 s apart are now one; a short lift said as height, not form; one more form miss" },
  "A-880C2AA6-0-shoulder_flexion_left.json.gz": { repCount: 0, fails: ["failed_height", "failed_isolation", "failed_isolation"], why: "v0.113 live: two misses before the reps opened are no longer said" },
  "A-880C2AA6-0b-shoulder_flexion_left.json.gz": { repCount: 0, fails: ["failed_height", "failed_isolation", "failed_form", "failed_isolation"], why: "v0.113 live: two height misses on lifts while the reps were held are no longer said" },
  "A-880C2AA6-0c-shoulder_flexion_left.json.gz": { repCount: 1, fails: ["failed_height", "failed_height", "failed_form", "failed_height", "failed_height", "failed_height"], why: "v0.114 live said nothing on five short lifts; they are now height misses" },
  "A-C6F01AAD-6-knee_extension_right.json.gz": { repCount: 0, fails: ["failed_hold"], why: "v0.63 live: the first hold, started during the scan, no longer judged (v0.63.3 starts from rest)" },
  "A-22AEC991-0d-shoulder_flexion_left.json.gz": { repCount: 1, fails: ["failed_straight_arm", "failed_form", "failed_isolation"], why: "v0.117 live counted the 210 s rep",
    review: "probably a false 'other arm': its 3D reading stayed 27-37° (resting), the 2D one rose about 12° over its rest; on the list of false isolation misses" },
  "A-C6F01AAD-3-shoulder_flexion_bilateral.json.gz": { repCount: 6, fails: ["failed_hold", "failed_hold", "failed_form", "failed_hold", "failed_hold", "failed_bilateral_participation", "failed_form"],
    why: "v0.164.1: the sideways reading isn't judged overhead; the 34 s rep that live missed for form counts" },
  "A-A80A615E-4-shoulder_flexion_left.json.gz": { repCount: 6, fails: ["failed_height"], why: "v0.132 live: a sideways lift that peaked 2° higher live missed as form, in the replay as height" },
  // v0.125.1 (run A-C6F01AAD: knee holds lowered at 2.7-2.9 s of 3 s, all failed_hold): HOLD_END_GRACE_MS.
  "A-121F5771-2-shoulder_flexion_bilateral.json.gz": { repCount: 6, fails: [], why: "v0.125.1: a hold lowered within 0.5 s of its end counts" },
  "A-C6F01AAD-3-shoulder_flexion_right.json.gz": { repCount: 6, fails: ["failed_height", "failed_isolation"], why: "v0.164.1: the 77 s rep, missed for form at the top (overhead), counts" },
  "A-C6F01AAD-5-shoulder_flexion_bilateral.json.gz": { repCount: 6, fails: ["failed_form", "failed_bilateral_participation", "failed_hold", "failed_form"], why: "v0.125.1: a hold lowered within 0.5 s of its end counts" },
  // v0.123.0 (the owner: "elbow check on"): Arm Out checks the elbow; the 160 s miss (live: the hold) was held with the
  // elbow bent. Still 6 reps.
  "A-66952209-0-shoulder_abduction_left.json.gz": { repCount: 6, fails: ["failed_straight_arm"], why: "Arm Out checks the elbow" },
  // v0.121.0 (run A-22AEC991, the fifth): quick forward raises in Arm Out are judged (three samples through mid-range,
  // then past it), a lift begun on the way down starts a new path, and the way up is followed while the reps wait.
  // Live counted two forward raises (Right Arm Out) and one (Both Arms Out, made before the reps opened); now misses
  // on direction. The direction misses say so (failed_form, not failed_hold).
  "A-22AEC991-4-shoulder_abduction_right.json.gz": { repCount: 6, fails: ["failed_hold", "failed_form", "failed_form", "failed_form", "failed_form", "failed_hold", "failed_height"], why: "v0.125.1: a hold lowered within 0.5 s of its end counts" },
  "A-22AEC991-5-shoulder_abduction_bilateral.json.gz": { repCount: 5, fails: ["failed_form"], why: "a forward raise made before the reps opened" },
  // A diagonal lift (out to the side to 0.82, swung in front to 0.38 at the top) was called "in front" on a path that
  // missed its first two climbing frames; with them it is a side lift, which counts (a diagonal lift is accepted, v0.18.0).
  // The 74.5 s miss was a lift whose path still held the last lift's readings.
  "A-AF4BADA2-1-shoulder_abduction_right.json.gz": { repCount: 6, fails: ["failed_hold", "failed_isolation"], why: "v0.125.1: a hold lowered within 0.5 s of its end counts" },
  // The first lift, its hold paused for the direction and lowered inside the grace: a miss on direction.
  "A-AF4BADA2-2-shoulder_abduction_bilateral.json.gz": { repCount: 6, fails: ["failed_form", "failed_form", "failed_bilateral_participation"], why: "v0.125.1: a hold lowered within 0.5 s of its end counts" },
  // v0.71.0 (run A-8A613FCB): the arm rested at 45-50° between reps, above the 33° finish line taken with it hanging,
  // so the reps never came back to "ready" and the other arm's rest was never learned (three false isolation misses).
  // The resting place now follows the patient (lib/engine/restSettle.ts). With its recorded (side raise) forward
  // reference every lift counts; with that reference refused, as calibration now does, see WITH_REFS.
  "A-8A613FCB-0-shoulder_flexion_right.json.gz": { repCount: 6, fails: [], why: "the resting place follows the patient" },
  // v0.63.1 (run A-C6F01AAD, resumed): the arm length is learned again once placed (it was learned up close during the
  // stand question, at the cap, and kept). Its side lifts no longer read "in front"; the replay keeps the short holds
  // (1.3-2.6 s of 3), because live Leena told her to lower her arm in every one. The 156 s lift went overhead.
  "A-C6F01AAD-0b-shoulder_abduction_left.json.gz": { repCount: 1, fails: ["failed_hold", "failed_form", "failed_hold", "failed_hold"], why: "v0.125.1: a hold lowered within 0.5 s of its end counts" },
  // v0.63.1: the lift about 88 s in (live: the other arm moved) now counts; still 6 reps.
  "A-80B599BE-4-shoulder_flexion_left.json.gz": { repCount: 6, fails: ["failed_height", "failed_isolation", "failed_isolation", "failed_form"], why: "arm length learned again once placed" },
  // v0.53.3 (run A-A07B36C4): the arm length learned while too close is capped, and a resting arm with the hand up by
  // the chest no longer reads as lifted. Its side lifts now read out to the side (were "in front", every one); the
  // replay keeps the short holds, because live Leena kept telling him to lower his arm.
  "A-A07B36C4-0-shoulder_abduction_left.json.gz": { repCount: 1, fails: ["failed_hold", "failed_form", "failed_hold", "failed_hold", "failed_hold", "failed_hold"], why: "arm length capped; hand by the chest is not a lift" },
  // v0.53.3: the "rep" about 120 s in was the hand resting up by the chest, elbow down; it no longer counts.
  "A-27B2B914-0b-shoulder_abduction_left.json.gz": { repCount: 5, fails: ["failed_hold", "failed_isolation", "failed_isolation", "failed_isolation"], why: "hand by the chest is not a lift" },
  // v0.53.3: same 6 reps; a half lift about 82 s in now reads as one arm only.
  "A-27B2B914-2-shoulder_abduction_bilateral.json.gz": { repCount: 6, fails: ["failed_bilateral_participation", "failed_bilateral_participation", "failed_bilateral_participation", "failed_form"], why: "a half lift now reads as one arm only" },
  // v0.53.2: rep 5 (about 39 s in) was done standing, the thigh hanging (lib/interpreter/seatedGuard.ts); it no longer counts.
  // v0.63.3 (run A-C6F01AAD: knee reps counted before the scan was done): two more no longer count, the legs were
  // straightened while the reps were frozen (before the first placement, and while away) and counted as they opened;
  // a knee exercise now starts only from rest (lib/session/scanHold.ts).
  "A-27B2B914-8-knee_extension_bilateral.json.gz": { repCount: 4, fails: [], why: "a standing rep in a seated knee exercise; two legs straightened while frozen" },
  // v0.55.1 (the owner: "accepting the wrong knee"): reps 7 and 8 were held with the left leg down under the chair
  // (its knee put on the hip-ankle line read 140-165°), and rep 2 had it drop half way through the hold
  // (lib/biomechanics/legReach.ts). Those three no longer count.
  // v0.112.0: one attempt fewer is split in two (the hidden leg left out, legReach.ts `hiddenLeg`); still 3.
  "A-80B599BE-10-knee_extension_bilateral.json.gz": { repCount: 3, fails: ["failed_bilateral_participation", "failed_bilateral_participation", "failed_bilateral_participation", "failed_bilateral_participation", "failed_bilateral_participation", "failed_hold", "failed_hold", "failed_bilateral_participation"], why: "one leg down is not both legs straight" },
  // v0.112.0 (the owner: both legs "very hard to detect and count"): from 80 s both legs straightened every time, but
  // the far leg, hidden behind the near one, was guessed (scores 0.3-0.6) bent or unseen, so four holds failed and the
  // set ran to 149 s. Counted from the seen leg, the six attempts from 80 s all count (done at 115 s). The attempts at
  // 34-70 s still fail: the far leg is seen clearly (0.7-0.9) hanging bent under the knee.
  "A-AF4BADA2-11-knee_extension_bilateral.json.gz": { repCount: 6, fails: ["failed_hold", "failed_bilateral_participation", "failed_bilateral_participation", "failed_bilateral_participation", "failed_bilateral_participation", "failed_bilateral_participation", "failed_bilateral_participation", "failed_bilateral_participation", "failed_bilateral_participation", "failed_bilateral_participation", "failed_bilateral_participation", "failed_bilateral_participation"], why: "the hidden far leg left out" },
  // v0.44.2: after rep 1 the arm was still up when tracking lost the elbow for 0.2 s (reading 78° between 130s);
  // that re-armed the counter, a phantom second hold began and "failed" as out to the side. The arm must now
  // stay down REARM_LOW_MS before the next rep can start.
  "A-12D1914B-0-shoulder_flexion_right.json.gz": { repCount: 6, fails: [], why: "a 0.2 s tracking glitch no longer re-arms" },
  // v0.16.2: a hold paused by the arm reading out to the side, then lowered,
  // is a form miss, not a short hold (it used to say "hold the full two seconds").
  "A-19D3F7EA-0-shoulder_flexion_right.json.gz": {
    repCount: 6, fails: ["failed_hold", "failed_hold", "failed_form", "failed_hold", "failed_hold", "failed_hold"],
    why: "the third miss was a hold paused sideways",
  },
  // v0.19.3: seated against a reclined chair back the owner leaned 15-20° at rest; seven leg reps failed
  // "lost balance" on an absolute 20° limit. Leaning is now judged against the lean at rest.
  "A-0FAC12A3-0-knee_extension_right.json.gz": { repCount: 10, fails: ["failed_height"], why: "lean judged against the lean at rest" },
  "A-0FAC12A3-1-knee_extension_left.json.gz": { repCount: 10, fails: [], why: "lean judged against the lean at rest" },
  "A-0FAC12A3-2-knee_extension_bilateral.json.gz": {
    repCount: 10, fails: ["failed_bilateral_participation", "failed_bilateral_participation", "failed_bilateral_participation"],
    why: "lean judged against the lean at rest",
  },
  // v0.19.1: the right arm settled on a higher resting place; the old rest made it look
  // lifted and two left-arm reps failed "keep the other arm still". Now they count.
  "A-121F5771-3-shoulder_abduction_left.json.gz": {
    repCount: 6, fails: ["failed_form", "failed_form", "failed_height", "failed_hold"],
    why: "the other arm's new resting place is learned; abduction watches its abduction angle",
  },
  // v0.18.0: the owner did forward raises in "both arms out" (reps 1-3); they
  // counted. Now a lift that goes up in front fails as form (liftPath.ts).
  "A-556BBB87-5-shoulder_abduction_bilateral.json.gz": {
    repCount: 3, fails: ["failed_form", "failed_form", "failed_form", "failed_form"],
    why: "three forward raises and one lifted in front no longer count as arm-out reps",
  },
};
// v0.18.0: forward-raise recordings replayed as the same side's abduction
// exercise: a forward raise must not count as "arm out". Keyed by the
// forward-raise file; the value is the abduction file whose prescription is used.
const AS_ABDUCTION: Record<string, { from: string; maxReps: number }> = {
  "A-556BBB87-1-shoulder_flexion_right.json.gz": { from: "A-556BBB87-4-shoulder_abduction_right.json.gz", maxReps: 0 },
  "A-556BBB87-2-shoulder_flexion_bilateral.json.gz": { from: "A-556BBB87-5-shoulder_abduction_bilateral.json.gz", maxReps: 1 },
  "A-556BBB87-0-shoulder_flexion_left.json.gz": { from: "A-556BBB87-3-shoulder_abduction_left.json.gz", maxReps: 1 },
};
// The same files replayed with each arm's form references from its range check
// (v0.16.2; recordings from before it have none). Keyed by file name.
const WITH_REFS: Record<string, { forwardRef: Refs; straightRef: Refs; repCount: number; fails: string[]; why: string }> = {
  "A-8A613FCB-0-shoulder_flexion_right.json.gz": {
    forwardRef: { right: null, left: null }, straightRef: { right: 165.4, left: null },
    repCount: 0, fails: ["failed_hold", "failed_isolation", "failed_form"],
    why: "v0.71.0: the calibration took a side lift (3D plane 93°) as 'forward', which widened the sideways limit to 100°; refused now, its lifts don't count",
  },
  "A-30156354-1-shoulder_flexion_left.json.gz": {
    forwardRef: { right: null, left: 65.9 }, straightRef: { right: null, left: 143.6 },
    repCount: 6, fails: ["failed_hold", "failed_hold"],
    why: "this left arm read 133-140° held straight: three 'keep your arm straight' misses and one 'out to the side' were false",
  },
  "A-19D3F7EA-0-shoulder_flexion_right.json.gz": {
    forwardRef: { right: 83.2, left: null }, straightRef: { right: 162.2, left: null },
    repCount: 6, fails: ["failed_hold", "failed_hold", "failed_hold", "failed_hold", "failed_hold"],
    why: "forward read 83° that day; the remaining misses were holds of about 1.5 s",
  },
};

const dir = join(__dirname, "recordings");
const files = readdirSync(dir).filter((f) => f.endsWith(".json") || f.endsWith(".json.gz"));
describe("real recorded sessions", () => {
  it.each(files.length ? files : ["(none yet)"])("%s", (file) => {
    if (file === "(none yet)") return;
    const raw = readFileSync(join(dir, file));
    const rec = JSON.parse((file.endsWith(".gz") ? gunzipSync(raw) : raw).toString("utf8")) as Recording;
    const r = replayRecording(rec);
    const want = EXPECT[file] ?? {
      repCount: rec.live.repCount,
      fails: rec.live.events.filter((e) => e.kind === "fail").map((e) => e.reason ?? "unknown"),
    };
    if ("review" in want && want.review) console.warn(`REVIEW ${file}: ${want.review}`);
    expect(r.repCount).toBe(want.repCount);
    if (want.fails) expect(r.events.filter((e) => e.kind === "fail").map((e) => e.reason ?? "unknown")).toEqual(want.fails);
    const a = AS_ABDUCTION[file];
    if (a && files.includes(a.from)) {
      const ab = JSON.parse(gunzipSync(readFileSync(join(dir, a.from))).toString("utf8")) as Recording;
      expect(replayRecording({ ...rec, prescription: ab.prescription }).repCount).toBeLessThanOrEqual(a.maxReps);
    }
    const w = WITH_REFS[file];
    if (w) {
      const rr = replayRecording(rec, { forwardRef: w.forwardRef, straightRef: w.straightRef });
      expect(rr.repCount).toBe(w.repCount);
      expect(rr.events.filter((e) => e.kind === "fail").map((e) => e.reason ?? "unknown")).toEqual(w.fails);
    }
  });
});

// v0.18.0: after the last rep the exercise ends within a few seconds, even with
// a hand resting on the lap above the "back at rest" line (run A-556BBB87: 15 s).
describe("the last rep ends the exercise", () => {
  const f = "A-556BBB87-0-shoulder_flexion_left.json.gz";
  it.skipIf(!files.includes(f))(f, () => {
    const rec = JSON.parse(gunzipSync(readFileSync(join(dir, f))).toString("utf8")) as Recording;
    const r = replayRecording(rec);
    const last = r.events.filter((e) => e.kind === "rep").pop()!;
    expect(r.completeAt).not.toBeNull();
    expect(r.completeAt! - last.t).toBeLessThan(3500);
  });
});
