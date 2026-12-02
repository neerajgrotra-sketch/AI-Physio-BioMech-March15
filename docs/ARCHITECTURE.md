# The coach's architecture: from patches to objectives

Written 2026-12-02 (after v0.36.2), from the owner's question: "We are just patching the coach and exercise. There is no
intelligence or real-time adaptation, more like old-school if-then programming. We know what the exercise needs, and the
coach's job is to guide like a real physio." This is the agreed plan. Each step below is one or two PRs and stays
shippable. A new session should start with the next unchecked step.

## What is wrong today

- **Perception is fine.** BlazePose -> features -> smoothing -> calibration -> rep state machine
  (`lib/session/useInferenceLoop.ts`, `lib/interpreter/*`) is deterministic, tested and replays real recordings exactly.
  Rep counting should stay rule-based: fast, explainable, repeatable.
- **Nobody owns the session flow.** Greet -> look -> stand/sit -> place -> calibrate -> exercise -> rest -> finale is not
  written anywhere. It emerges from ~15 modules (FirstLook, StandInvite, PositionTracker/positionCoach, ReachCheck,
  ScanPlan, RepCoach, DemoNarrator, awayState, presence, useCoachingBrain, …) tied together by dozens of refs and flags
  in `components/session/SessionRunner.tsx` (~4,000 lines) and `lib/framing/useFramingIntelligence.ts`. Nearly every
  bug the owner found was two modules disagreeing (asked to stand before being seen; outline vs words; a skipped
  calibration blocking the next scan; a placement rule freezing reps after standing up, run A-51BBDC07).
- **Voice, screen and avatar are driven separately.** The voice director (`lib/voice/director.ts`) arbitrates who may
  speak, not what matters most, so Leena's words, gestures, the panel text and the camera overlay drift apart.
- **The AI is a copywriter, not a decision maker.** Claude writes the greeting, intros, between-rep remarks and finale;
  every judgement is a hard-coded threshold, so each new situation needs another rule and another flag.
- **Only reps are tested, not coaching.** Recordings start at each exercise; flow bugs are found only in live runs.
- **Positioning checks generic picture geometry** (room above the head for arms fully overhead) instead of "can I
  measure what this exercise needs". That is why standing up froze a measurable set for a minute.

## The design: an objective-driven coach in four layers

A real physio has two speeds: fast reflexes ("a bit higher", "hold") and slower judgement ("he's tiring, ease off").
A language model takes 1-3 s and can't watch 30 frames a second, so the fast loop stays local and the AI works between
reps and exercises.

### 1. Perception (30 fps, rule-based, as now)

One `PatientSnapshot` per frame, with confidence, plus events. Coaching code never reads raw landmarks again.

- in view (and how surely), distance (too close / far), facing, seated / standing / unknown;
- per joint: seen and its score; each arm's elevation / abduction, each knee's angle, the trunk's lean;
- form readings (plane, elbow bent) with their confidence;
- events: rep counted, rep missed (and why), hold started / ended, stood up, sat down, left / came back, hand raised.

### 2. Conductor: the objectives, and which one drives the coach now

Each objective has a **check** (from the snapshot: met / at risk / failed, with confidence), a **priority**, and a
**repair ladder** (gentle cue -> clear instruction -> Leena demonstrates -> offer help / skip). Each moment only the
highest-priority unmet objective drives what Leena says and shows; lower ones wait; met ones stay silent.

Always on, in priority order:

1. **Safety**: pain or "stop" signalled (raised-hand / screen; the camera can't see pain), a possible fall, a long
   stillness. Repair: stop the exercise, reassure, record for the physio.
2. **Visible**: the patient is in view. Repair: "I can't see you…", then pause, then save-and-close (today's awayState).
3. **Readable**: the camera can measure what THIS exercise needs, declared by the exercise (see below). Repair: one
   targeted instruction ("step back a little so I can see your arm"); counting pauses only while it is failed.
4. **Calibrated**: resting baseline and comfortable range known for this body group (today's ScanPlan + ReachCheck).

During an exercise:

5. **Reps done well**: counted, with form and the full hold. Repair: the rep coach's cues, then a demonstration.
6. **Engaged and encouraged**: praise after good reps, help after misses, a check-in on a pause, never too much talk
   (a words-per-minute ceiling). Repair: encouragement lines; the AI's remarks.
7. **Pace and fatigue**: slowing, repeated misses -> offer a rest or ease off, only within the physio's bounds.

Phases (greet, agree posture, place, calibrate, per exercise: intro, demo, reps, wrap; rest; finale; feedback) become
**which objectives are active and what each phase shows**, in one declarative table. Interruptions (left the view, too
close, stood up, pain) are just higher-priority objectives turning unmet.

**Readable, per exercise** (the exercise template declares it, e.g. in `buildSessionPrescription.ts`):

| Exercise | Readable means |
|---|---|
| Forward arm raise (one arm) | that arm's shoulder, elbow and wrist seen (score >= 0.5) up to the target height; the other shoulder seen |
| Arm out to the side | the same, both shoulders, facing the camera |
| Both arms | both arms as above |
| Knee extension | that side's hip, knee and ankle seen, side on |
| Sit to stand | hips, knees and ankles seen, room above the head to stand |
| Side bend | both shoulders and both hips seen, facing the camera |

Generic framing (centred, room overhead, whole outline) is asked for only while placing; once placed, only
"readable" can stop an exercise.

### 3. Coach policy (two speeds)

- **Fast (every ~0.5 s)**: for the driving objective, choose the next coach move on its repair ladder (cue, correct,
  praise, wait, demonstrate). Scored and rule-based, in one place, not spread across modules.
- **Slow (Claude, between reps and between exercises)**: reads the session record (`SessionLedger`) and history, and
  sets strategy within the physio's bounds: fewer cues and more praise when tiring, offer a rest, accept a lower target
  today for a weaker arm, more reassurance for an anxious patient. It also writes the wording. It never counts reps.

### 4. Expression (one move, rendered everywhere)

A `CoachMove` = { line, Leena's gesture, panel text, camera overlay, what is listened for (a raised hand) }. The panel,
the voice director and Leena all render the same move, so they can't disagree. The voice director becomes part of this.

### Tests

Record whole sessions, setup included (today's recordings start at each exercise). Replay them through layers 1-3
without a browser and assert on the transcript: "never asks to stand before the patient is visible", "reps never
paused while readable", "no encouragement gap over 30 s while exercising", "one question at a time". Every owner run
becomes a permanent test of the coaching, not just the counting. Recording files stay out of git (movement data).

## The steps

Do them in order; each is one or two PRs. The lean path, if time is short, is 2, 3 and 4 first.

- [ ] **1. Patient snapshot + objective spec.** A pure `lib/coach/snapshot.ts` (from the features, frame and rep state:
  the fields above, with confidence), tested. Write each objective's check, priority and repair ladder for the shoulder
  exercises in `docs/OBJECTIVES.md` for the owner to review in plain language.
- [ ] **2. Readable per exercise.** Declare it per exercise; once placed, only "readable" (not generic framing) stops an
  exercise (replaces the soft-issue patches in `positionCoach.ts`, v0.22.1 and v0.36.2). Replay the recordings.
- [ ] **3. Whole-session recording + flow tests.** Record from the camera's start; a headless session replay; the first
  transcript assertions above, from the owner's runs (A-039231F2, A-51BBDC07 and the next ones).
- [ ] **4. Conductor for setup.** Visible -> agree posture -> readable/placed -> calibrated, owning the order now spread
  over FirstLook, StandInvite, PositionTracker, ReachCheck and ScanPlan; `SessionRunner` renders its output.
- [ ] **5. CoachMove + expression.** One move drives the panel, the voice and Leena together.
- [ ] **6. Claude as the between-rep strategist**, with per-patient bounds set in the admin.
- [ ] **7. Exercises into the conductor**: intro, demo, reps, wrap, rest; reps / encouraged / fatigue objectives;
  `SessionRunner` shrinks to layout; the old flags go.

While this is underway, hold new coach features, so nothing more is built on the old flow. Bug fixes from live runs
continue, ideally landing in the new layers.
