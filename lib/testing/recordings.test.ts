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
const EXPECT: Record<string, { repCount: number; fails?: string[] }> = {};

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
    expect(r.repCount).toBe(want.repCount);
    if (want.fails) expect(r.events.filter((e) => e.kind === "fail").map((e) => e.reason ?? "unknown")).toEqual(want.fails);
  });
});
