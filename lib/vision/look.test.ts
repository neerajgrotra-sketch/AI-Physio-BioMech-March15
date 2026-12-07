import { describe, it, expect } from "vitest";
import { VisionWatch, faceBox, cleanVerdict, sayFor, noteLine, lookText, GAP_MS, STUCK_MS, MAX_LOOKS, ISSUES, type IssueKind } from "./look";
import { LOOK_TOOL, LOOK_SYSTEM } from "./prompt";

describe("VisionWatch: when Leena looks", () => {
  it("looks once when each station is first placed, one at a time, GAP_MS apart", () => {
    const w = new VisionWatch();
    expect(w.placed(0, "front")?.why).toBe("station");
    expect(w.placed(GAP_MS + 1, "side:right")).toBeNull(); // the first is still in flight
    w.done();
    expect(w.placed(5_000, "side:right")).toBeNull();      // too soon
    expect(w.placed(GAP_MS + 1, "side:right")?.key).toBe("side:right");
    w.done();
    expect(w.placed(10 * GAP_MS, "front")).toBeNull();     // already looked at
  });

  it("placing stuck STUCK_MS with the patient in view; not while away or once placed", () => {
    const w = new VisionWatch();
    expect(w.placing(0, "front", true, false, "Move back")).toBeNull();
    expect(w.placing(STUCK_MS - 1, "front", true, false)).toBeNull();
    expect(w.placing(STUCK_MS, "front", true, false, "Move back")).toMatchObject({ why: "cant_place", detail: "Move back" });
    w.done();
    // Away resets the clock.
    const v = new VisionWatch();
    v.placing(0, "front", true, false);
    v.placing(10_000, "front", false, false);
    expect(v.placing(STUCK_MS + 1, "front", true, false)).toBeNull();
  });

  it("MISSES failed reps in a row in one exercise; a counted rep resets the run", () => {
    const w = new VisionWatch();
    expect(w.rep(0, "knee_extension_bilateral", false, ["a"])).toBeNull();
    expect(w.rep(1, "knee_extension_bilateral", true, [])).toBeNull();
    w.rep(2, "knee_extension_bilateral", false, ["a"]);
    w.rep(3, "knee_extension_bilateral", false, ["a", "b"]);
    expect(w.rep(4, "knee_extension_bilateral", false, ["a", "b", "c"])).toMatchObject({ why: "misses", detail: "a, b, c" });
  });

  it("never more than MAX_LOOKS a session", () => {
    const w = new VisionWatch();
    let n = 0;
    for (let i = 0; i < 20; i++) { if (w.placed(i * GAP_MS, `s${i}`)) n++; w.done(); }
    expect(n).toBe(MAX_LOOKS);
  });
});

describe("faceBox: the face to pixelate", () => {
  const P = (x: number, y: number, score = 0.9) => ({ x, y, score });
  it("covers the head round the face points, generously", () => {
    const b = faceBox({ nose: P(0.5, 0.2), left_eye: P(0.52, 0.18), right_eye: P(0.48, 0.18), left_ear: P(0.55, 0.19), right_ear: P(0.45, 0.19),
      left_shoulder: P(0.6, 0.35), right_shoulder: P(0.4, 0.35) }, 16 / 9)!;
    expect(b.x).toBeLessThan(0.45); expect(b.x + b.w).toBeGreaterThan(0.55);
    expect(b.y).toBeLessThan(0.15); expect(b.y + b.h).toBeGreaterThan(0.24);
  });
  it("without face points, the space above the shoulders", () => {
    const b = faceBox({ left_shoulder: P(0.6, 0.5), right_shoulder: P(0.4, 0.5) }, 16 / 9)!;
    expect(b.y + b.h).toBeLessThanOrEqual(0.55);
    expect(b.x).toBeLessThan(0.45);
  });
  it("nothing to find: no box, so no picture is sent", () => {
    expect(faceBox({ left_knee: P(0.5, 0.8) }, 16 / 9)).toBeNull();
    expect(faceBox({ nose: P(0.5, 0.2, 0.1) }, 16 / 9)).toBeNull();
  });
  it("stays inside the picture", () => {
    const b = faceBox({ nose: P(0.02, 0.02) }, 16 / 9)!;
    expect(b.x).toBeGreaterThanOrEqual(0); expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.x + b.w).toBeLessThanOrEqual(1); expect(b.y + b.h).toBeLessThanOrEqual(1);
  });
});

describe("the answer", () => {
  it("keeps known issues only, once each, and drops a line with degrees", () => {
    const v = cleanVerdict({ ok: false, scene: "Office chair on wheels, window behind.", say: "Please lift it 30 degrees.",
      issues: [{ kind: "unsafe_chair", detail: "wheels" }, { kind: "made_up", detail: "x" }, { kind: "unsafe_chair", detail: "again" }] })!;
    expect(v.issues).toEqual([{ kind: "unsafe_chair", detail: "wheels" }]);
    expect(v.say).toBeNull();
    expect(v.ok).toBe(false);
  });
  it("ok with issues is not ok; rubbish is no answer", () => {
    expect(cleanVerdict({ ok: true, issues: [{ kind: "lighting", detail: "dark" }], scene: "", say: "" })!.ok).toBe(false);
    expect(cleanVerdict(null)).toBeNull();
    expect(cleanVerdict("hi")).toBeNull();
  });
  it("says a line only for issues not said before", () => {
    const said = new Set<IssueKind>();
    const v = cleanVerdict({ ok: false, scene: "s", say: "Your chair has wheels. Please use a steady chair.", issues: [{ kind: "unsafe_chair", detail: "wheels" }] })!;
    expect(sayFor(v, said)).toMatch(/steady chair/);
    expect(sayFor(v, said)).toBeNull();
    expect(sayFor(cleanVerdict({ ok: true, issues: [], scene: "fine", say: "" })!, said)).toBeNull();
  });
  it("v0.63.2 (run A-C6F01AAD): a safety issue with no line from Claude is still said, in our words", () => {
    const said = new Set<IssueKind>();
    const v = cleanVerdict({ ok: false, scene: "office chair", say: "", issues: [{ kind: "unsafe_chair", detail: "casters" }] })!;
    expect(sayFor(v, said)).toMatch(/wheels or swivels/);
    // Claude's line about something else: the safety line goes first.
    const w = cleanVerdict({ ok: false, scene: "", say: "Please step back a little.", issues: [{ kind: "camera_angle", detail: "" }, { kind: "trip_hazard", detail: "" }] })!;
    expect(sayFor(w, new Set())).toMatch(/^Please clear anything on the floor.*step back/);
  });
  it("a note for the physio and the text sent with the picture", () => {
    const v = cleanVerdict({ ok: false, scene: "Armchair, dim room", say: "x", issues: [{ kind: "lighting", detail: "dim" }] })!;
    expect(noteLine("station", v)).toBe("Look (set-up at a new position): Armchair, dim room. Issues: dim.");
    const t = lookText({ why: "misses", view: "side", side: "right", posture: "seated", exercises: ["Both Legs Straight"], standing: false, aids: ["walker"], detail: "failed_bilateral_participation x3" });
    expect(t).toMatch(/right side to the camera/);
    expect(t).toMatch(/walker/);
    expect(t).toMatch(/not mirrored/);
    expect(t).toMatch(/pixelated/);
  });
  it("the tool offers exactly the issue kinds the page understands", () => {
    expect(LOOK_TOOL.input_schema.properties.issues.items.properties.kind.enum).toEqual([...ISSUES]);
    expect(LOOK_SYSTEM).toMatch(/report_look/);
    expect(LOOK_SYSTEM).toMatch(/Never comment on the person's appearance/);
  });
});
