# Adding an exercise: today, and the streamlined process

Written 2026-12-23, after the investors asked for new exercises (boxing with alternating hands to show speed, push-ups
against a wall) and the owner asked to "review the whole exercise creation process and streamline it".

## Today

The app knows five movements: forward arm raise (`shoulder_flexion`), arm out to the side (`shoulder_abduction`), knee
straighten (`knee_extension`), sit to stand, and side bend. Each was added by hand, and each one touches:

- **36 files.** Side bend, the newest, is referenced in 36 source files, from the angle it measures
  (extractMovementFeatures.ts) through counting (movementInterpreter.ts), placement (positionCoach.ts, positioningSpec.ts),
  the set-up check, the coach's words (announce.ts, repCoach.ts, struggle.ts), the guide figure (exampleCard.ts and seven
  branches in SessionRunner.tsx), the review screens (angleSet.ts, clinicalDetail.ts, coachReadout.ts), the brief and
  precautions, goals, mobility, the library, and the admin.
- **112 checks on the exercise's name** (`startsWith("shoulder_abduction")`, `=== "sit_to_stand"`), spread over 26
  files: 12 in sessionLedger.ts, 12 in SessionRunner.tsx, 10 in useInferenceLoop.ts. A new movement that one of them
  misses does the wrong thing silently (the cause of several past bugs: Arm Out counted forward raises until v0.121.0).
- **A hand-written database template** (a migration per exercise: names, reps, hold, thresholds, coaching strings,
  camera position, coverage).
- **A drawn guide figure**: a new branch in exampleCard.ts (644 lines) for how Leena's figure moves, and another in
  SessionRunner for what drives it.
- **Real recordings before it can be tested**: the replay tests run only on recorded sessions, so a new movement has
  no test until someone has done it in front of the camera.

The rulebook (lib/exercises/rulebook.ts, v0.122.0) was the start of a fix: one entry per movement saying how it is
measured, counted and coached. Ten files read it so far; the other checks still work the movement out from its name.

Every movement so far is the same kind: lift, hold, lower, counted. The investors' boxing is a new kind (speed:
punches in a time, alternating hands), and single-leg balance would be another (held for time).

## The streamlined process

**One movement, one file.** `lib/exercises/movements/<name>.ts` holds everything the app needs to know about it:

| Part | What it says |
| --- | --- |
| Names | The patient's name, the clinical name, the slugs for each side |
| Camera | Facing or side on, seated or standing or either, what must be in view (feeds calibration step 1) |
| Measure | A pure function from the body points to the angle (or distance) on each side |
| Kind | `rep` (lift, hold, lower), `speed` (as many as you can in a time, alternating sides), `timed` (hold a position) |
| Thresholds | Start, target and finish lines, hold, reps, rest: the defaults the template is made from |
| Calibration move | What step 2 asks for ("Raise both arms up high…", "Punch forward with each hand…") |
| Faults | How each is detected, whether it stops the rep counting, the words (the physio can edit the words) |
| Guide figure | Leena's figure as key poses over time (rest, top, back), drawn by one shared figure, not a branch per movement |
| Words | The announcement, the cues, the miss lines |
| Review | What the physio's screens show and the normal ranges |

**One registry.** `movementOf(slug)` returns the definition; the 112 name checks ask it instead (`def.camera.view`,
`def.kind === "speed"`). Adding a movement is adding a file and one line to the registry.

**The template from the file.** A script writes the database template (the migration) from the definition, so the
two can't disagree.

**A pretend patient for any movement.** A generator makes a body moving through the definition's key poses (clean,
too low, wrong side, too fast, out of the picture), so every movement is tested by the replay from the day it is
written, before any real recording. Real recordings are then added to the replay as they come.

**One checklist test.** Every movement in the registry must have every part, play through the pretend patient with
the right count, and pass the spec rules (R1-R17).

## The order of work (one PR each)

1. **The movement definition and registry**, with today's five movements moved onto it. The replay must give exactly
   the same reps, misses and lines on all 103 recordings before and after.
2. **The 112 name checks moved onto the registry**, a few files per PR, each with the replay unchanged.
3. **One guide figure driven by key poses**, the five movements' figures redrawn from it and checked side by side.
4. **The pretend patient** and the checklist test.
5. **The template generated from the definition.**
6. **New exercises, each one file plus its template:**
   1. Wall push-up (side on, standing; elbow angle; the investors' request)
   2. Boxing, alternating hands (facing, seated or standing; the `speed` kind: punches in 30 s, speed shown on screen; the
      investors' request)
   3. Mini squat (side on, standing; knee and hip angles, from sit to stand)
   4. Heel raises (standing; ankle height, from calibration's heel lift)
   5. Standing hip abduction, leg out to the side (facing, standing)
   6. Seated marching, knee lifts (facing, seated)
   7. Bicep curl (facing; elbow angle)
   8. Single-leg balance (facing, standing; the `timed` kind)

Each new exercise needs one short real session from the owner (done well, then with the common mistakes) before it is
shown to anyone: the pretend patient proves the rules, a real body proves the tracking.

**Left out for now:** neck turns, trunk rotation and shoulder rotation turn towards or away from the camera, which one
camera measures poorly.

## Shortcut for the investors

If the investors need to see new exercises before steps 1-5 are done, the wall push-up and boxing can be built first
the old way (about 30 files each), and moved onto the registry in step 2. That is faster now and slower overall.

## What the bicep curl pilot found (v0.158.0, 27 Dec)

The first movement added after steps 1-4. Its own file (`elbowFlexion.ts`), the pretend patient's entry and the
template migration were most of the work, and the checklist passed on the first run. Made general on the way, so the
next movement needs nothing in these: the camera set-up falls back to the movement's `camera` (positionCoach
`setupOf`); the rep coach's "a little higher", "lower slowly" and "and down" lines come from the movement's `cues`
(`higher`, `slower`, `down`); one `Figure` type for the guide, the rep coach, the demo narrator and the figure.

Still edited by hand outside the movement file, for step 5 to move into it:
- a new metric: `MetricSource`, `getMetricValue` (movementInterpreter.ts), `featureKeysFor` (calibration.ts);
- `buildSessionPrescription.ts`: the exercise's case (lines, quality limits, framing);
- words keyed by slug: `getExerciseRequirement`/`getPositionRequirement` (SessionRunner), announce.ts `PROPER`,
  `PROPER_SHORT`, `HOW`, demoNarrator `HOW`;
- the review screens' joint for a new angle kind: angleSet.ts `angleRows`, videoOverlay.ts `angleJoints`;
- the figure: a new drawing in exampleCard.ts (a curl arm and its target line);
- the watch list (lib/brief/watchFor.ts `for`);
- unions a new value needs: `Movement`, `Reach`, `review.angles`, `measure.angle`;
- rulebook.test.ts snapshots (the R3 table; R4 compares with checks older than the movement);
- the template's `exercise_type` check constraint (a new type is a constraint change in the migration).

## Step 5 done: how to add a movement now (27 Dec)

Most of what the curl pilot edited by hand is now part of the movement's file: its own angle (`readings`), its
exercise (`prescribe`), its words (`words`: the session panel, the announcement, the demonstration), the watch list
(from its `faults[].watch`) and its templates (`templates`). The general code falls back to these, so it isn't edited.

1. **Write the movement's file** in lib/exercises/movements/ (copy elbowFlexion.ts, the fullest example) and add it to
   `REGISTRY` in index.ts.
2. **If it measures a new angle**, add the metric's name to `MetricSource` (lib/types/exercise.ts): one line. Its
   reading is the file's `readings`.
3. **Give the pretend patient a body** for it: one `PRETEND` entry in lib/testing/pretendPatient.ts (a builder in
   lib/testing/poses.ts if no existing pose fits). The build fails until it has one.
4. **Run the checklist**: `npx vitest run lib/exercises`. It plays good reps, short ones, cut holds and the other limb,
   and checks that each part of the file reaches the app.
4b. **Answer for every coach behaviour** (engine step 1, 31 Dec): the movement's `behaviours`, one set for each kind of
   side it has (one, both, alternating), saying whether it demonstrates, turns, catches the wrong side, checks both
   sides together, shakes her head with corrections, catches resting, grades reps and is seen by the camera, with the
   proof (live, recordings, tests) or the reason it doesn't. lib/exercises/behaviours.test.ts fails until every answer
   is given and agrees with the code. Then `npm run matrix` rewrites docs/EXERCISE_MATRIX.md.
5. **Generate the template**:
   `npx vite-node --config vitest.config.ts scripts/template-sql.ts <movement> "<what and why>" > supabase/migrations/<date>_<name>.sql`.
   Its values are the ones the pretend patient was tested with.
6. **Only if it needs them**: a new figure drawing (lib/pose/exampleCard.ts: Leena's demonstration), a new kind of
   joint on the review screens (`review.angles`), or a new value in a type union (`Movement`, `Reach`). The type
   checker says where.

Then one short real session (done well, then with the common mistakes) before anyone else sees it.

## Next exercises: the owner's order (27 Dec)

Not built yet. Planned in this order, each after the one before has been tested in a real session:

1. **Test what is built**: the Bicep Curl (right and left) and Arm Raise Right and Left, in a real session, done well
   and with the common mistakes (a half curl, lowering early, the wrong arm). Fix what the logs show first.
2. **Knee Raise** (built in v0.162.0, standing, right and left; seated and in turn still to come) (clinical: Hip Flexion, seated or standing): the knee lifted towards the chest, held, lowered; one
   leg, or left and right in turn (the movement's `alternate`). The slow, lift-hold-lower way, like every exercise
   today. It brings the new reading (how high the thigh lifts) and the pretend patient's lifting-knee body that
   marching then reuses.
3. **Marching on the Spot** (clinical: Alternating Standing Hip Flexion): the full-body exercise, to show how the coach
   understands and talks to a patient whose arms, hips and legs are all moving. Its design is below.

### Marching on the Spot: the design

The owner: the coach walks the patient through the marching; it must not interfere on every step or ask them to hold
while it watches. It is about motion control, and a test of whether the coach can observe a fast movement and be very
careful about the feedback it gives.

- **A new kind, `rhythm`** (types.ts `MovementKind`; boxing, step jacks and jumping jacks reuse it later): no holds;
  every knee lift past the target is a step, left or right; a low step doesn't count and is not called a miss. The
  goal is a time (default 45 s) with the steps counted and the pace shown (steps a minute), or a number of steps. The
  screen shows the total and left and right apart. A soft beat sound, on by default, can be turned off.
- **Leena walks them in** (the first 10-15 s): "Lift your right knee… and your left… swing your arms… nice and steady."
  She sets the motion; the count runs quietly from the first step.
- **She watches the whole body, over the last 6-8 steps, never one step**: knee height (each thigh's lift), rhythm (how
  even the time between steps is), left against right (one knee lower or slower), arm swing (opposite arm to leg),
  the trunk upright (leaning back or sideways to lift the knee) and hip control (the hips dipping or swaying).
- **She speaks rarely and carefully**: one cue at a time, only for a pattern over several steps, at least about 8-10 s
  after she last spoke, the most important first (balance and safety: leaning, swaying; then lopsided steps; then
  knee height; then arm swing). She watches whether it got better: praise once if it did ("That's it, much more
  even"), said another way later if not; never nagging, never "hold", never stopping them mid-march.
- **Between cues**: milestones ("Twenty!"), time calls ("Halfway", "Ten seconds left… 3, 2, 1"). Every line made ahead,
  so she answers at once.
- **She eases them out**: "Slow it down… and stop. Lovely marching." Then steps, pace and the one thing to work on.
- **Switched off for this kind**: the per-rep praise, the struggle watch (a 2.5 s stall), the no-count watch and the
  rest-first rule, all tuned for slow reps.
- **For the physio**: each step's readings are logged (knee height, timing, arm swing, trunk, hips), and the review
  shows how the marching changed over the set.
- **Camera**: facing, whole body, standing (a seated version from the same file later). Leena's figure marches, knees
  up, arms swinging.
- **Tested before any real session**: the pretend patient marches evenly, fast and slow, lopsided, leaning back, with
  stiff arms; the tests check the count, the pace, that Leena gives the right cue once and stays quiet otherwise, and
  that she never talks over herself. The owner's real session then tests the tracking at speed.
