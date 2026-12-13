// Replays a recording's frames through the real opening (placement + SetupGoal), with a pretend voice. Scratch-tested.
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { decodeFrames, type Recording } from "./recording";
import { extractMovementFeatures } from "@/lib/biomechanics/extractMovementFeatures";
import { positionSetupFor, PositionTracker, type PositionSetup } from "@/lib/positioning/positionCoach";
import { placeFrame } from "@/lib/conductor/placement";
import { SessionFlow } from "@/lib/conductor/flow";
import { SetupGoal } from "@/lib/conductor/goals/setup";
import { StandInvite, legsOf } from "@/lib/session/standInvite";
import { tooCloseIn } from "@/lib/session/firstLook";
import { gaugeOf } from "@/lib/setup/fitCoach";

export function loadRecording(path: string): Recording {
  return JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
}

export type OpeningLine = { t: number; text: string };
export function replayOpening(rec: Recording, o: { invite?: "soft" | "firm" | null; cps?: number } = {}) {
  const frames = decodeFrames(rec);
  const p = rec.prescription;
  const own0 = positionSetupFor(p);
  const invite = o.invite === null ? null : new StandInvite(o.invite ?? "soft", null);
  const own: PositionSetup = invite ? { ...own0, posture: "either" } : own0;
  const goal = new SetupGoal(invite);
  const flow = new SessionFlow();
  flow.setPhase?.("placing" as never);
  const tracker = new PositionTracker();
  const lines: OpeningLine[] = [];
  const logs: OpeningLine[] = [];
  const trace: { t: number; stage: string; p: string | null; seen: boolean; close: boolean; legs: string; hip: number | null; torso: number | null; tracked: string; issue: string | null }[] = [];
  let busyUntil = 0;
  const cps = o.cps ?? 15;
  const t0 = frames[0]?.frame.timestamp ?? 0;
  for (const d of frames) {
    const t = d.frame.timestamp - t0;
    const frame = d.frame.personDetected ? d.frame : null;
    const f = extractMovementFeatures(d.frame);
    const view = goal.view;
    const setup = view.choice ?? view.outline;
    const use: PositionSetup = !goal.done()
      ? (!setup ? { ...own, coverage: own.coverage === "full_body" ? "torso_and_hips" : own.coverage } : { ...own, posture: setup, coverage: setup === "standing" ? "full_body" : own.coverage })
      : own;
    const { tracked } = placeFrame(flow, tracker, frame, goal.done() ? use : { ...use, posture: "either" }, p.id, t);
    const seen = !!frame && tracked.issue?.id !== "no_person";
    const legs = legsOf(f.posture, frame as never);
    const posture = { legs, hipY: f.hipCenterY, torso: f.torsoLength };
    const tooClose = seen && tooCloseIn(frame as never);
    if (goal.done()) break;
    const move = goal.step({ t, voice: { busy: t < busyUntil }, arm: { metric: null, sample: { t: 0 } as never }, held: false,
      setup: { frame, seen, tooClose, posture, tracked, want: invite ? "either" : own.posture, gauge: gaugeOf(frame as never) } } as never);
    for (const ev of move.events ?? []) {
      if (ev.kind === "setup_log") logs.push({ t, text: (ev as { text: string }).text });
      else if (ev.kind === "setup_restart") tracker.reset();
    }
    if (move.say && t >= busyUntil - 0) { lines.push({ t, text: move.say.text }); busyUntil = t + 400 + move.say.text.length * 1000 / cps; }
    trace.push({ t, stage: goal.stage, p: goal.posture(), seen, close: tooClose, legs, hip: f.hipCenterY, torso: f.torsoLength, tracked: tracked.state, issue: tracked.issue?.id ?? null });
  }
  return { goal, lines, logs, trace };
}
