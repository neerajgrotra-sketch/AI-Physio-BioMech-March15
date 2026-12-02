# Rehably's architecture: from patches to a system that scales

Written 2026-12-02 (after v0.36.2), revised the same day after the owner asked for a real challenge: "if you truly put
on the hat of a world-class solution architect, designing for hundreds of exercises with proper patient interaction,
are we on the right track?" This is the agreed plan. Each step is one or two PRs and stays shippable. A new session
starts with the next unchecked step.

## The honest diagnosis

Two problems, and the second one is bigger.

1. **The coach's behaviour has no owner.** The session flow (greet -> look -> stand/sit -> place -> calibrate ->
   exercise -> rest -> finale) emerges from ~15 modules (FirstLook, StandInvite, PositionTracker / positionCoach,
   ReachCheck, ScanPlan, RepCoach, DemoNarrator, awayState, presence, useCoachingBrain, …) tied together by dozens of refs
   and flags in `components/session/SessionRunner.tsx` (~4,000 lines) and `lib/framing/useFramingIntelligence.ts`.
   Voice, screen and avatar are driven separately; the voice director (`lib/voice/director.ts`) only decides who may
   speak. Almost every bug the owner found was two modules disagreeing.
2. **Measurement doesn't scale, and nothing tells us how accurate it is.** Every exercise is hand-written code with its
   own thresholds and heuristics: forward raises (`flexionView`, 3D plane, per-arm references), abduction (`armOutShare`,
   `liftPath`), knees, sit to stand, side bends, each with weeks of patches tuned on one tester's runs. There is no
   ground truth: the only feedback is the owner testing and reporting, so every threshold is a guess and every fix can
   break something else. A single webcam's limits (depth: the same forward raise read 28°-83° "out to the side" on two
   days) are not treated as a design input, and cues and form checks are written per exercise instead of once.

The first plan (an objective-driven coach) fixes problem 1. It does not fix problem 2, and a well-organised coach on
fragile, unmeasured signals is still guessing. Hundreds of exercises at today's cost (weeks of patches each) is
impossible.

## The target design

### A. One movement engine for the whole body

Turns 3D pose into the standard clinical joint angles in anatomical planes, **with a confidence for each**: shoulder
flexion / abduction / rotation, elbow, wrist (where seen), hip, knee, ankle, trunk lean and side bend, neck. Written and
validated once (against the scoreboard, D). No exercise computes its own angles again. The existing pieces
(`extractMovementFeatures`, `flexionView`, `world3d`) are folded into it. Each angle also says from which camera views it
is reliable, so "can this exercise be done facing the camera?" is answered by data.

### B. Exercises as data, not code

An exercise is a declarative spec a physio could read (and, later, author):

- **signals**: what is measured, from the movement engine (e.g. right shoulder flexion; both knees' extension);
- **phases and targets**: rest, rise, hold, lower; start / target / finish (the physio's numbers, the patient's
  calibration); hold time; reps;
- **constraints**: each a signal and a limit, with a severity and a cue id from the shared cue library (trunk lean under
  15°, elbow straight, other arm still, arm in front of the body, both sides together);
- **camera**: the views allowed, and what *readable* means (which joints, how surely, up to which height);
- **demonstration**: the poses Leena animates, and the narration's beats.

One generic interpreter runs every spec (today's `repStateMachine` / `movementInterpreter` generalised). A new exercise is
a spec plus a validation run, not code. The ten current exercises become the first ten specs; their replays must count
exactly as today.

### B2. The clinical policy: what counts, for this patient

Measuring a movement is objective (an arm at 70° is at 70° whatever the patient's age); whether that rep *counts* is
clinical judgement. A frail patient two weeks after surgery reaching 70° and holding it may be doing excellent work; a
fit patient near the end of rehab reaching 70° is short. So between measurement and the coach sits a policy layer:

- **The physio's range per patient and exercise**: a minimum that counts, a target, and a stretch, instead of one
  textbook height (today's per-exercise target and the per-patient tolerances become part of it).
- **Adjusted by** today's calibration (the comfortable range from the quick check), the patient's history (trend over
  sessions) and the session itself (fatigue, pain signals), always within the physio's bounds.
- **Graded reps**: full (to the target), partial (above the minimum), attempted; the physio sees progress ("partial reps
  went from 55° to 70° this week") instead of a row of failures. Compensations (trunk lean, shoulder hitch) are noted per
  rep with their own per-patient tolerance.
- **Validated by physio agreement** (D), not by a fixed idea of a good rep.

The coach (E) responds to the policy's verdicts: praise for a partial rep that is improving, an offered rest when a
patient tires, gentle encouragement for an attempt.

### C. Rep detection that generalises

Reps segmented from the primary signal's shape (phases from the spec, matched against a reference demonstration), not
per-exercise thresholds alone. Later, once labelled data exists (D), a learned, exercise-agnostic repetition counter
checked against the same labels.

### D. Ground truth: the loop that replaces anecdote (the most important missing piece)

- The session recordings already captured (`session_recordings`) get **labelled** in a small review tool (the owner
  first, then a physio): each attempt's start and end and **what was done**: whether it reached the patient's own target,
  whether it was held, and which faults were present. Labels record observations, not verdicts: whether a rep should
  count follows from them for that patient (the owner: "we are dealing with patients, old people, rehabs, non fit
  people… ROM will be different").
- A one-off **accuracy study** against a goniometer for the main angles.
- A **scoreboard per exercise**, run on every change (like the recordings test today, but measured against labels):
  attempts found, clean attempts failed, flawed attempts passed, each fault caught, angle error. It says which exercises
  are ready for patients and catches any change that makes one worse before it ships.
- **Physio agreement**, separately: a physio sees each measured rep with the patient's context and says whether they
  would count it; the share of agreement with the app (aimed at 9 in 10) is the test of the clinical layer (B2).
- **Real target users early**: 3-5 older or rehab patients (with consent, a physio present) before any exercise is called
  ready. Data from one fit person tunes the system to that person.

### E. The coach runtime (the objective-driven design, now consuming B and D)

- A **patient snapshot** each frame (from A, with confidence) plus events (rep counted / missed and why, hold, stood up,
  left, hand raised).
- A **conductor** holding the coach's objectives, each with a check, a priority and a repair ladder (gentle cue -> clear
  instruction -> Leena demonstrates -> offer help / skip). Only the highest-priority unmet objective drives the coach:
  1. Safety (pain / stop signalled by a raised hand or the screen; a possible fall; long stillness).
  2. Visible.
  3. Readable: from the spec (once placed, only this can stop an exercise; generic framing is asked only while placing).
  4. Calibrated.
  5. Reps done well (constraints from the spec, cues from the shared library).
  6. Engaged and encouraged (praise, help after misses, check-ins, a ceiling on talk).
  7. Pace and fatigue (rest or ease off, within the physio's bounds).
  Phases (greet, agree posture, place, calibrate, per exercise intro / demo / reps / wrap, rest, finale, feedback) are a
  declarative table of which objectives are active and what each shows.
- **One CoachMove** (line, Leena's gesture, panel text, camera overlay, what is listened for) rendered together by the
  voice, Leena and the screen.
- **Claude as a tool-using strategist** at about 1-2 decisions a second: it reads the structured events and the session
  record (`SessionLedger`, history) and can pause, offer a rest, repeat the demonstration, adjust a target within the
  physio's bounds, and hold the conversation. It never counts reps.
- **Whole-session flow tests**: record from the camera's start and replay through the runtime without a browser,
  asserting on the transcript ("never asks to stand before the patient is visible", "reps never paused while readable",
  "no encouragement gap over 30 s while exercising").

### F. Foundations a clinical product needs anyway

- **Regulation**: software that measures patients and guides them clinically is likely regulated medical-device software
  in Canada, the US and the EU. That needs validation evidence (D), an audit trail, and versioned exercise specs (B).
- A physio-facing **authoring tool** for specs and demonstrations (AI can draft a spec from a description; a validation
  run decides).
- Performance on low-end devices; graceful degradation when an angle's confidence is low.

### What stays

Rule-based real-time perception (it must be fast, explainable, repeatable), the debug log, recordings as tests, the
voice director (inside the expression layer), Leena, the session record and patient history.

### A caution on scale

Don't build for hundreds now. Prove 15-20 exercises measured accurately on ordinary home webcams. This architecture is
what makes each exercise after that cost hours of authoring and validation instead of weeks of patches.

## Proof first: shoulder abduction (the go / no-go before committing)

The owner asked for proof that this works before rebuilding, and then pointed out the flaw in judging it against perfect
reps: patients are older, in rehab, not fit, and their range differs. So the proof checks **measurement against what
was actually done, relative to each patient's own target**, including limited, slow, compensating movement; whether a
physio would count the reps is checked separately with real patients.

Shoulder abduction (Right / Left / Both Arms Out) is the test: one of the hardest exercises, six real recordings already
(A-121F5771 x3, A-556BBB87 x2, A-51BBDC07 x1), and a subtle fault (lifting forward instead of out to the side).

**Built on a branch, nothing changes in the live app (about 3-4 PRs):**

1. **[done] Labels and a scoreboard** (`lib/testing/labels.ts`, `labels.test.ts`, `scoreboard.test.ts`; how to label in
   `lib/testing/recordings/README.md`). Labels are observations per attempt (reached the patient's own target? held?
   which faults?); the scoreboard scores any rep engine against them: attempts found, clean attempts failed, flawed
   attempts passed, each fault caught (and named).
2. **A thin slice of the movement engine:** the shoulder abduction angle and "out to the side vs in front", each with a
   confidence; trunk lean and shoulder hitch too.
3. **Abduction as data:** one spec covering the three variants, run by a generic interpreter with no abduction-specific
   code, with the physio's per-patient range (minimum, target, stretch) instead of one target.
4. **The report:** today's code vs the new engine on every recording, one page.

**Pass criteria for measurement (fixed before the result is known; relative to each patient's own target):**

- attempts found at least 19 in 20;
- fewer than 1 in 20 clean attempts (reached the patient's target, held, no faults) failed, slow and limited ones included;
- "lifted forward instead of out" caught at least 9 times in 10;
- bent elbow, short of the target, the other arm lifting and trunk lean each caught at least 8 times in 10;
- shoulder hitch reported (no bar yet: hard to see from the front);
- at least as good as today's code on every recording;
- a new variant (e.g. standing, a different target) added by editing the spec only, in under an hour, no code.

Before an exercise is called ready for patients (after the proof): 3-5 real older or rehab users, and physio agreement
with the app's count / don't-count decisions at least 9 in 10.

Pass: commit to the plan below. Fail: we learned cheaply, before rebuilding anything.

**The owner's part: scripted runs, so every attempt is known in advance (~45 min), plus a quick review of the six
existing recordings (~20 min).** Say each rep's number aloud. For each session note its assignment id (A-…) and which
script it followed.

*Normal movement* (`"script": "abduction"`): two sessions each of Left, Right and Both Arms Out, the usual target.

| Rep | What to do | What it is |
|---|---|---|
| 1 | Out to the side, to the target, hold, down | clean: counts |
| 2 | Lift forward instead of out to the side | in front |
| 3 | Clean rep | clean: counts |
| 4 | Lift with the elbow bent | bent elbow |
| 5 | Lift only half way | short of the target |
| 6 | Reach the target, drop it straight away | not held |
| 7 | Clean rep while lifting the other arm too (skip on Both Arms Out) | other arm |
| 8 | Clean rep | clean: counts |

*Limited mobility* (`"script": "abduction_limited"`): first assign Left Arm Out (and later Right) with a lower target,
about 65° (the protocol's target field), then move like a stiff, weak shoulder: slowly, a little shaky. Two sessions.

| Rep | What to do | What it is |
|---|---|---|
| 1 | Slowly to your (lower) target, hold, down | clean: counts |
| 2 | Lean your body away to get the arm higher | trunk lean |
| 3 | To the target, a little shaky, hold | clean: counts |
| 4 | Only about 40°, well short | short of the target |
| 5 | Reach the target but can't hold it | not held |
| 6 | Slowly to the target, hold | clean: counts |
| 7 | Shrug the shoulder up to get the arm higher | shoulder hitch |
| 8 | Clean rep | clean: counts |

Vary the sessions: seated and standing, and one a little further from the camera.

## The steps

Do them in order; each is one or two PRs. Steps 0-2 are the foundations and show little on screen; they come first if
the goal is the product. If the goal is a short-term demo of a few exercises, steps 4-5 can be pulled forward, knowing
they then sit on today's measurement.

- [ ] **0. The abduction proof (above), then ground truth for all.** After a pass: the "Review reps" tab in the admin
  (a skeleton replay of a recording beside its angle graph, the app's reps marked; agree, mark wrong, change the reason,
  or drag to add a missed rep), labels in a table, and the scoreboard run in the test suite for every labelled exercise.
- [ ] **1. Movement engine.** Clinical joint angles with confidence and per-view reliability, from today's features,
  `flexionView` and `world3d`; the scoreboard must not get worse.
- [ ] **2. Exercise specs and the clinical policy (B2).** The spec format, with the physio's per-patient range
  (minimum, target, stretch) and graded reps; the ten current exercises ported; the rep engine becomes a generic
  interpreter of specs; every recording replays exactly as before (or better on the scoreboard, recorded as such).
- [ ] **3. Readable and constraints from the spec.** Once placed, only "readable" stops an exercise (replacing the
  soft-issue patches in `positionCoach.ts`); constraint cues from a shared cue library.
- [ ] **4. Patient snapshot, conductor for setup, whole-session recording and flow tests.** Visible -> agree posture ->
  readable / placed -> calibrated, owning the order now spread over FirstLook, StandInvite, PositionTracker, ReachCheck
  and ScanPlan.
- [ ] **5. CoachMove and expression; exercises into the conductor.** One move drives the panel, the voice and Leena;
  intro, demo, reps, wrap, rest; `SessionRunner` shrinks to layout and the old flags go.
- [ ] **6. Claude as the tool-using strategist**, with per-patient bounds set in the admin.
- [ ] **7. Physio spec authoring**, with AI drafting and a validation run against the scoreboard.

While this is underway, hold new exercises and new coach features, so nothing more is built on the old shape. Bug fixes
from live runs continue, ideally landing in the new layers. Recording files stay out of git (movement data about real
people; the repository is public), and so do any labels that could identify a patient.
