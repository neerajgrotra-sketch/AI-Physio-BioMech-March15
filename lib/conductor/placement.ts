// ============================================================
// lib/conductor/placement.ts
// ============================================================
// One camera frame of placement, shared by the session (useFramingIntelligence.evaluateFraming) and the flow tests
// (flow.test.ts), so the tests play the real rules: assess the frame for this exercise's set-up (room for the raised
// arms once the hands have left the picture), let the session flow check the set-up the first time it sees this
// exercise (and start the tracker over when the placement no longer holds), then steady it with the tracker and tell
// the flow. (The first look and the stand question can still hold the session's prerequisite back; that is the
// caller's, not a fact about where the patient is.)
// ============================================================

import type { PoseFrame } from "@/lib/types/pose";
import {
  assessPosition, FACING_ISSUES, setupFamily, type PositionAssessment, type PositionSetup, type PositionTracker,
  type TrackedPosition,
} from "@/lib/positioning/positionCoach";
import type { SessionFlow } from "./flow";
import { ADVISORY, measurable } from "@/lib/positioning/measurable";
import { missingPoints, needLine } from "@/lib/positioning/positioningSpec";

export function placeFrame(flow: SessionFlow, tracker: PositionTracker, frame: PoseFrame | null, setup: PositionSetup,
  exerciseId: string, nowMs: number): { assessment: PositionAssessment; tracked: TrackedPosition } {
  let assessment = assessPosition(frame, setup, { mirrored: true, handsCut: flow.placement.handsCut });
  // v0.98.0 (docs/LEENA.md Part 7): a framing complaint (too close, the head or hips out of the picture, off to one
  // side) never holds a session the camera can measure: the joints the exercise reads, and room for its movement, are
  // in view. The complaint is kept as advice. Not after the hands left the picture (that room is then required).
  // v0.100.0: unless the clinic's positioning spec says framing must be right too.
  if (!assessment.ok && assessment.issue && ADVISORY.has(assessment.issue.id) && !flow.placement.handsCut &&
      (setup.spec?.framingAdvice ?? true)) {
    const m = measurable(frame, setup);
    if (m?.ok) assessment = { ok: true, issue: null, body: m.body, advice: assessment.issue };
  }
  // v0.100.0: the points the clinic's positioning spec asks for beyond the floor (the head, the feet…) must be in view.
  if (assessment.ok) {
    const miss = missingPoints(frame, setup.spec, setup.side);
    if (miss.length) {
      const { say, retry } = needLine(miss);
      assessment = { ok: false, body: assessment.body, advice: assessment.advice,
        issue: { id: "need_point", say, retry, arrow: null, detail: `positioning spec: ${miss.join(", ")}` } };
    }
  }
  const facingWrong = !!assessment.issue && FACING_ISSUES.has(assessment.issue.id);
  if (flow.checkSetup(exerciseId, setupFamily(setup), facingWrong)) tracker.reset();
  // The hands left the picture (or anything else dropped the placement): the tracker starts over too.
  if (!flow.placement.locked && tracker.isLocked()) tracker.reset();
  const tracked = tracker.update(assessment, nowMs);
  flow.placed(tracked.state === "locked");
  return { assessment, tracked };
}
