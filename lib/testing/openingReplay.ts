// Replays a recording's frames through the real opening (placement + SetupGoal), with a pretend voice. No Node imports:
// the admin's positioning trial runs it in the browser (v0.101.0); loadRecording (Node) is in loadRecording.ts.
import { decodeFrames, type Recording } from "./recording";
import { extractMovementFeatures } from "@/lib/biomechanics/extractMovementFeatures";
import { positionSetupFor, PositionTracker, type PositionSetup } from "@/lib/positioning/positionCoach";
import { placeFrame } from "@/lib/conductor/placement";
import { SessionFlow } from "@/lib/conductor/flow";
import { SetupGoal } from "@/lib/conductor/goals/setup";
import { StandInvite, legsOf } from "@/lib/session/standInvite";
import { tooCloseIn } from "@/lib/session/firstLook";
import { gaugeOf } from "@/lib/setup/fitCoach";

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
    const { tracked } = placeFrame(flow, tracker, frame, own, p.id, t);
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

/** v0.104.1: placement over a whole recording (not stopping once placed): each change of the tracker's state or
 *  instruction, with the time (ms from the first frame). `placed`: start as already placed (a recording that begins
 *  after placement, such as the part after a pause). */
export function placementTimeline(rec: Recording, o: { placed?: boolean; either?: boolean } = {}) {
  const frames = decodeFrames(rec);
  const p = rec.prescription;
  const own0 = positionSetupFor(p);
  const own: PositionSetup = o.either === false ? own0 : { ...own0, posture: "either" };
  const flow = new SessionFlow();
  flow.setPhase?.("placing" as never);
  const tracker = new PositionTracker();
  const out: { t: number; state: string; issue: string | null }[] = [];
  const t0 = frames[0]?.frame.timestamp ?? 0;
  let last = "";
  for (const d of frames) {
    const t = d.frame.timestamp - t0;
    const frame = d.frame.personDetected ? d.frame : null;
    if (o.placed && !out.length) {
      // Lock it on the first frame, as the live session was.
      placeFrame(flow, tracker, frame, own, p.id, t);
      (tracker as unknown as { locked: boolean }).locked = true;
      flow.placed(true);
    }
    const { tracked } = placeFrame(flow, tracker, frame, own, p.id, t);
    const key = `${tracked.state}|${tracked.issue?.id ?? ""}`;
    if (key !== last) { out.push({ t, state: tracked.state, issue: tracked.issue?.id ?? null }); last = key; }
  }
  return out;
}
