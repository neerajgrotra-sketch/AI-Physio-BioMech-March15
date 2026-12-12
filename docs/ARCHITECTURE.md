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

- **The physio's range per patient and exercise**: a minimum that counts, a target, a stretch, and an optional
  ceiling, instead of one textbook height (today's per-exercise target and the per-patient tolerances become part of
  it). Above the target is never penalised: a patient with more range than average gets the stretch zone (praised,
  logged). The ceiling is for protected ranges (after some surgeries: "not above 90° for six weeks"): above it the coach
  says "that's high enough".
- **Acceptance is mathematics, not recordings**: each check is a number per patient (angle at least the target, the arm
  within so many degrees of side on, the elbow straighter than so much, trunk lean no more than so many degrees beyond how
  they sit). A new patient type is new numbers, set by the physio and adjusted by calibration, never a new recording.
- **Adjusted by** today's calibration (the comfortable range from the quick check), the patient's history (trend over
  sessions) and the session itself (fatigue, pain signals), always within the physio's bounds.
- **Graded reps**: full (to the target), partial (above the minimum), attempted; the physio sees progress ("partial reps
  went from 55° to 70° this week") instead of a row of failures. Compensations (trunk lean, shoulder hitch) are noted per
  rep with their own per-patient tolerance.
- **Validated by physio agreement** (D), not by a fixed idea of a good rep.
- **Set against published norms** (v0.42.0, `lib/clinical/referenceValues.ts`, docs/clinical/reference-values.md): the
  physio sees where a patient's comfortable range sits for their age and sex, approximate until the camera is checked
  against an inclinometer; a first input for choosing targets, never a rule on its own.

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

### D2. The simulator: coverage without recording every patient type

The owner: "we can have so many use cases… it will take a long time to record each one." Two questions are separate:
*given the true movement, should this rep count?* (mathematics, B2) and *does the camera see the true movement?*
(only real people in front of real cameras can say). The simulator covers the first and most of the space; a small set
of real recordings measures the second and keeps the simulator honest.

- **A kinematic body model** (TypeScript, in the repository, so it runs in the test suite with the real engine): a
  skeleton with joint limits; each movement drawn from a **profile**: range (normal abduction about 0-170°, older adult
  about 0-140°, frozen shoulder about 0-80°, hypermobile about 0-185°; from published ranges of motion), speed, tremor,
  hold steadiness, and the compensations (trunk lean, shoulder hitch, bent elbow, lifting in front).
- **Projected to the camera's 17 points** at different camera heights and angles, seated or standing, with points
  dropping out, then fed through the real rep engine. Thousands of reps, each labelled exactly because we made it.
- **The noise comes from real data**: the camera's error (angle bias by view and height, jitter, dropouts) measured on
  real recordings against a reference is put into the simulator, so it fails the way real cameras fail.
- What it answers: does the engine accept every acceptable rep and reject every faulty one, at every target, speed and
  camera angle; a coverage map of where it breaks. What it does not: how BlazePose fails on people unlike anyone measured
  (only more real data says that). Rendering 3D avatars as video was considered and set aside: costly, and synthetic
  people look too clean to replace real recordings. For muscle-level realism later, OpenSim (Stanford's open-source
  musculoskeletal models, with shoulder models) is the reference.

### D3. The data: from session recordings to a dataset we own

Every consented session becomes training data: the coach guides the reps, the session is recorded (body points, no
images), the reps are labelled, and a physio adds their judgement and commentary. Over hundreds of people across
mobility profiles this is a dataset competitors cannot copy. What makes recordings usable, and must be in place from the
start (none of it can be added afterwards):

1. **Consent**: a clear opt-in ("use my movement data, without my identity, to improve the system"), separate from
   consent to be coached, and a matching clause in the clinic agreement; withdrawal takes the data out of the library and future datasets (D4 says what is deleted). The database is in
   Canada: PIPEDA and provincial health privacy law (e.g. Ontario's PHIPA) apply, HIPAA if US clinics join. The wording
   needs review by someone who knows Canadian health privacy law before real patients see it.
2. **Labels**: what was done per rep (reached the patient's target, held, faults) and **the physio's judgement** (count
   it? full / partial / attempted? a comment). The physio's judgement is the gold standard.
3. **A reference angle for a subset**: goniometer or phone inclinometer at the hold; for the accuracy study, OpenCap
   (Stanford, free: biomechanical joint angles from two iPhones) recorded alongside the webcam.
4. **Context, not identity**: age band, condition, mobility profile, affected side, seated or standing, camera set-up,
   device, app and pose-model versions. Without it no one can tell whether a model works for an 80-year-old after a stroke.
5. **Range of people over quantity of sessions** (300 people x 3 sessions beats 30 x 30), and every test split **by
   person**, never by session.

The tech stack, in phases (each only when the one before has paid off):

| Stage | Phase 0: now, inside today's stack | Phase 1: about 50 labelled people | Phase 2: models in the product |
|---|---|---|---|
| Capture | `Recorder` in the browser (exists); add consent flag, context, versions | the same | the same, plus the model's version per session |
| Storage | recordings as files in Supabase Storage, one Postgres row each (consent, context, pseudonymous subject id, kept apart from the patient's identity); Canada region | nightly versioned exports as Parquet with a manifest (dataset versions, by hash) | the same |
| Labelling | in-house "Review reps" tab in the admin (skeleton replay, angle graph, per-rep marks, physio judgement and comment, labeller and time); two labellers on a sample for agreement (Cohen's kappa) | the same; Label Studio (open source) only if the in-house tool falls short | active learning: physios review the reps the model is least sure of |
| Reference | goniometer / inclinometer entry in the labelling tab | an OpenCap accuracy study | periodic re-checks |
| Simulation | TypeScript kinematic model in the test suite (D2) | noise model fitted to real error | OpenSim if needed |
| Analysis and training | not needed yet | Python: Jupyter, pandas, scikit-learn / XGBoost (small data: gradient boosting on features before deep nets); experiment tracking with MLflow | PyTorch sequence models (temporal convolutions / small transformers on keypoint sequences); a rented GPU is enough (keypoint data is tiny) |
| Evaluation | the scoreboard (exists) | the same scoreboard and labels, model vs geometry, per subgroup (age band, condition) | a model ships only if it beats geometry on the scoreboard, in CI |
| Running models | none | none | in the browser: ONNX with onnxruntime-web, or TensorFlow.js (already loaded for BlazePose); slower models (recovery prediction) as a server job |
| Governance | consent records, access only for the clinic's staff and named researchers, deletion on withdrawal | dataset cards (what is in each version, who) | model versions in the audit trail; a predetermined change plan for model updates, as Health Canada and FDA guidance on machine-learning medical software expects |

Models this enables, in rough order of value: camera angle correction (from reference angles), compensation detection
(shrug, trunk lean: hard to write as rules), rep grading that matches the physio's judgement for that kind of patient,
and recovery prediction over weeks ("on track" / "flag for review"). Each replaces a hand-written part only after
beating it on the same scoreboard.

**Reuse before building** (from what was known on 2026-12-02; to be re-surveyed, licences included, before Phase 1):
pose models (BlazePose / MediaPipe today; RTMPose, ViTPose, Sapiens worth comparing, which needs a few consented video
clips, since recordings hold body points only), single-camera 3D body models (MotionBERT, 4DHumans, WHAM, GVHMR: heavy,
mostly server-side, many built on SMPL, whose licence is non-commercial), OpenCap / Pose2Sim / OpenSim as the accuracy
reference, repetition counting research (RepNet, PoseRAC) and rehab datasets (KIMORE, UI-PRMD, Fit3D, Fitness-AQA; small,
mostly lab or Kinect, many academic-only). They are starting points to fine-tune from; the clinical judgement on real
older and rehab patients, relative to each patient's target, is what only Rehably's data can give.

### D4. The Movement Library: how recordings are organised (the design for step 0b)

The owner: "imagine that we have the template and under each template, all the recordings are available… click on
record new, just like assign protocol and run… the recording is then labelled with physio analysis." This is that,
built so it still works with thousands of recordings.

**One recording = one performance of one exercise**, the unit everything hangs on. Each carries:

- the **template and its version** (rules and targets change; a result is only meaningful against the version it ran);
- the **person**, by a pseudonymous subject id (never a name), and their **profile** at the time: age band, sex (optional),
  condition, affected side, mobility profile (from `patients.mobility` for patients);
- the **context**: seated / standing, target and tolerances in force, camera set-up (height, distance, front or side), device,
  app version and commit, pose model and version;
- the **source**: `capture` (a deliberate recording, "Record new") or `therapy` (a consented patient's real session);
- its **stage**: captured -> labelled -> physio-reviewed -> second review (a sample) -> in a dataset;
- the body-point file (today's recording format) in Supabase Storage, and optionally a video clip (below).

The template is the main view, not a folder: each template's page lists its recordings, and the same recordings are seen
by person, condition, source or dataset.

**Two ways in, one library.** *Captures* fill the gaps quickly and arrive labelled; *therapy sessions* from consenting
patients are natural movement, real homes, and recovery over weeks: the long-term value. Both are tagged by source.

**The coverage grid (a capture plan per template).** Rows are what was done (clean reps, each fault, seated / standing),
columns are profiles (normal, older, stiff / low target, hypermobile, and conditions as they come); each cell shows how
many recordings and how many different people, against a goal. It says what to record next, and with the scoreboard
it sets the template's **readiness**: draft -> measured (scoreboard bars met) -> physio-agreed (agreement 9 in 10) ->
ready for patients (3-5 real target users).

**Capture mode ("Record new")**, from the template's page:

1. Choose the person (a patient, or a new volunteer: name kept only in the clinic's records, consent taken there and then).
2. Choose a script (normal, limited, one fault, or free movement), the target, posture and camera set-up.
3. A session is created and run with Leena as usual (a one-exercise protocol in capture mode); the screen also shows the
   script's current step ("Rep 3 of 8: lift it with the elbow bent") and says which rep is next.
4. The script labels each attempt as it happens; the operator taps "didn't go as planned" on a rep that went differently
   (and can say how). Labelling afterwards becomes a check, not a job.

**Labelling and physio review.** A review screen: the skeleton replay (or the video, when there is one) beside the angle
graph, the engine's verdict on each rep, and per rep: reached the patient's target, held, faults, the physio's grade
(full / partial / attempted / would not count) and a comment, plus a comment on the recording. Each label keeps who and
when; a sample gets a second physio, and their agreement (Cohen's kappa) is tracked.

**Video, opt-in, for captures and research participants only**: physios judge far better from video than from a
skeleton, and comparing pose models needs it. Separate, explicit consent; stricter storage and access; never for
therapy sessions by default. Body points stay the default everywhere.

**Datasets.** Frozen, versioned sets (a manifest of recordings and label versions, by hash), split by person, and a
**gold test set** per template that is never used for tuning: what accuracy claims are measured on.

**Consent.** Per person, versioned: coached (needed to use the app), recordings used to improve the system (body points),
video (separate), and withdrawal (removes their recordings from the library and from future dataset versions; the
owner's decision: capture recordings are deleted, therapy recordings stay with the session record unless the person
asks for deletion). Therapy
recordings without the second consent stay in the session record only and never enter the library.

**Admin:** Library -> a template (Overview: spec, readiness, scoreboard, coverage grid; Recordings; Record new; To label;
Datasets) and Library -> People (volunteers and patients with their consent records and profiles).

**Data (sketch; the migration decides the details):** `subjects` (pseudonymous id, kind patient / volunteer, link to
`patients` when a patient, profile), `consents` (subject, kind, version, given / withdrawn at), `session_recordings`
extended (template id and version, subject, source, context, storage path, stage, video path), `recording_labels`
(recording, attempt, observations, physio grade, comment, labeller, version), `capture_plans` (template, grid cells,
goals), `datasets` and `dataset_items`. Everything under row level security for the clinic's staff; nothing personal in
the files.

### E. The coach runtime (the objective-driven design, now consuming B and D)

> **2026-12-04: see `docs/LEENA.md`.** It makes this section concrete. It has an inventory of every input Leena is
> given and every situation she handles today, and it adds two pieces:
> - the **Session Brief**: one compiled set of inputs from template, clinic, patient and assignment, with a "What
>   Leena knows" preview for the physio;
> - the **Situation Playbook**: the conductor's objectives as a catalogue of situations, each with a detector,
>   priority, ladder and end, run by one manager.
>
> Its plan (S1-S7) would implement steps 3-5 below. Whether it goes ahead of steps 1-2 is the owner's decision
> (LEENA.md part 6).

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

### G. Leena, the intelligent coach (the owner's decision, 2026-12-04)

The owner: Rehably is "an AI-driven coach that is intelligent and can act like a real coach and physio", guiding the
patient properly through a whole session and through several exercises. Not a fixed script. E above is the skeleton;
this is the full design, and it is now the first track of work (the steps, "The Leena track").

**No patient talk-back.** The owner's decision: the patient does not speak to Leena (too complex, too many privacy
concerns). Talking happens only with a live physio (BACKLOG.md "Live physio connect"). The patient still answers without
words: a raised hand (`lib/session/handRaise.ts`) or a touch on the screen, at moments Leena asks. So Leena must read
the patient from their movement, as a physio watching through a window would.

How a real coach works: watch, understand, decide, act, with one mind. Leena gets each of those as a layer.

1. **Eyes: situations, not just numbers.** Perception (fast, rule-based, repeatable) already measures angles and counts
   reps. It also reports what is going on, each with a confidence: wrong arm, out to the side, bent elbow, shrugging or
   leaning to cheat; slower reps, falling range over the last reps (tiring); not moving after an instruction (unsure);
   stuck getting placed; a sudden stop, guarding or a much smaller range than earlier (possible discomfort); left the
   picture; a raised hand. Each situation has an id, a start, a confidence and the evidence, and is logged.
2. **Memory: what Leena knows.** One live session state: the physio's plan and limits, the patient's profile and history,
   every rep and exercise so far (`SessionLedger` grows into this), the situations now, what she has said and shown, and
   what she is trying to achieve. The one source of truth: nothing else keeps its own flags.
3. **Reflexes and judgement, kept apart.** Reflexes are instant and on the device: the hold count, "other arm", a rep's
   praise, safety stops. Judgement is Claude's, at decision moments (a situation starts or ends, a rep is judged, an
   exercise or phase ends, a pause), never in the frame loop: "they're tiring, offer a rest", "the side raise keeps
   happening, show it from the side", "range dropped and they stopped short: check in, ease the target, tell the physio".
4. **A brain with tools.** Claude reads the session state and chooses an action: speak (her words), demonstrate (or
   demonstrate another way: side on, slower, one part at a time), rest, adjust the target within the physio's limits,
   ease off (fewer reps, a shorter hold), repeat calibration, ask a yes/no question answered by a raised hand, move on,
   skip an exercise, flag for the physio, or stay quiet. Every decision has a time limit (about 1.5 s); past it, the
   conductor makes the default move. Likely next lines are prepared ahead so the natural voice is ready.
5. **One conductor, one CoachMove.** The conductor owns the session: objectives with priorities (E: safety, visible,
   readable, calibrated, reps done well, engaged, pace), the phase table, turn-taking. Every action becomes one
   CoachMove (her line, her gesture, the panel, the camera overlay, what she is listening for: a raised hand, a posture)
   rendered together by the voice, Leena and the screen. Nothing else speaks or draws.
6. **Guardrails.** The physio sets the limits (minimum, target, ceiling; reps and holds she may ease; exercises she may
   skip; contraindications). The conductor enforces them, not the model: an action outside them is refused and logged.
   Every adaptation goes into the physio's report with its reason.
7. **The session simulator.** Whole sessions replayed without a browser: recorded patients plus scripted behaviours
   (confused, tired, wrong arm, side raise, walks away, stops short and guards, never gets placed, raises a hand). Each
   scenario is graded by rules ("never two lines at once", "no rep paused while readable", "offers a rest within 2 reps
   of a clear fatigue signal", "never above the physio's ceiling"), by Claude as judge for the rest, and by a physio on
   a sample. Every change runs the whole library. This is what stops the regressions of the last twenty releases.

What she sits on: today's measurement. The conductor reads it only through the situations and the session state, so the
movement engine (A) and the exercise specs (B) can replace what is underneath later without touching Leena.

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

**Built on a branch, nothing changes in the live app (about 4-5 PRs):**

1. **[done] Labels and a scoreboard** (`lib/testing/labels.ts`, `labels.test.ts`, `scoreboard.test.ts`; how to label in
   `lib/testing/recordings/README.md`). Labels are observations per attempt (reached the patient's own target? held?
   which faults?); the scoreboard scores any rep engine against them: attempts found, clean attempts failed, flawed
   attempts passed, each fault caught (and named).
2. **The simulator (D2)** for abduction: an arm and trunk model, the profiles (normal, older, stiff, hypermobile),
   the compensations and the camera projection; the current engine scored against thousands of simulated reps, giving
   a coverage map of where it fails. The owner's scripted runs below then measure the camera's real error and set the
   simulator's noise.
3. **A thin slice of the movement engine:** the shoulder abduction angle and "out to the side vs in front", each with a
   confidence; trunk lean and shoulder hitch too.
4. **Abduction as data:** one spec covering the three variants, run by a generic interpreter with no abduction-specific
   code, with the physio's per-patient range (minimum, target, stretch, ceiling) instead of one target.
5. **The report:** today's code vs the new engine on every recording and on the simulated reps, one page.

**Pass criteria for measurement (fixed before the result is known; relative to each patient's own target):**

- attempts found at least 19 in 20;
- fewer than 1 in 20 clean attempts (reached the patient's target, held, no faults) failed, slow and limited ones included;
- "lifted forward instead of out" caught at least 9 times in 10;
- bent elbow, short of the target, the other arm lifting and trunk lean each caught at least 8 times in 10;
- shoulder hitch reported (no bar yet: hard to see from the front);
- on simulated reps across the profiles (normal, older, stiff, hypermobile) and camera set-ups, the same bars;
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

### The Leena track (first, the owner's priority 2026-12-04; design in G)

Each phase ends in something the owner can demo. Feature work stops meanwhile; bug fixes land in the new layers.
Rough times, for focused work.

- [ ] **L0. The weekend brain (the owner: "run through the full stack of exercises intelligently by this weekend",
  2026-12-04).** A first slice of G built on today's code, so the owner can run the whole protocol with Leena deciding,
  before the L1 rebuild. Its pieces (situations, Leena's view, the brain, the actions) are the ones L1 keeps; only the
  wiring into `SessionRunner` is temporary. Reflexes (hold count, wrong arm, rep praise, placement) stay as they are;
  the brain acts only at safe moments (between reps, after an exercise, at rest, in a long pause), never mid-rep, so it
  can't collide with them. One PR, v0.44.0:
  1. **Situations** (`lib/brain/situations.ts`, pure, tested on scripted sessions and the recordings): tiring (peaks
     falling or reps slowing over the last 3), struggling (two misses in a row for the same reason), a fault that keeps
     coming back, stopped short (peak well under this exercise's best and the earlier reps), hesitating (no attempt
     8 s after "your turn"), doing well (every rep well above target), back after being away.
  2. **Leena's view** (`lib/brain/view.ts`, pure): one snapshot for the brain from the session record, the patient's
     history and profile, the situations, the plan (exercise i of n, reps left), what she said recently, and the limits.
  3. **The brain** (`app/api/coach/decide`): Claude with tools, fast model, a 2.5 s limit (past it, the default move),
     checked like /api/tts (a real session id, a rate limit). Tools: `say`, `demonstrate_again` (side on / slower),
     `offer_rest` (10-30 s, a countdown), `ease` (target, reps or hold), `encourage_more` (only back up to the physio's
     target), `move_on`, `flag_for_physio`, `stay_quiet`.
  4. **Guardrails in code** (`lib/brain/guardrails.ts`, pure, tested): never above the physio's target, never below the
     template's acceptable minimum or 80% of the target, at most two reps fewer, a hold never under 1 s, one ease and one
     rest per exercise, at most one spoken decision every 10 s; refused actions are logged.
  5. **The decision gate** in SessionRunner: at each safe moment, when a situation starts, ask the brain and carry out the
     answer through what exists (voice, the guide's demonstration, the rest screen, the rep loop's thresholds). BRAIN
     entries in the debug log (the view sent, the decision, refused actions, time taken).
  6. **The physio's record**: every adaptation and flag saved with the results (`session_results.adaptations`) and shown
     on the admin result ("Right Arm Raise: target eased 100° -> 90° after rep 4, tiring").
  7. **Tests and a scenario run**: the policy on scripted views (tiring -> rest or ease; stopped short -> check in and
     flag; doing well -> praise, no change), the guardrails, and the situations on the owner's recordings.
- **Order decided 2026-12-05 (docs/LEENA.md, "The owner's decisions"):** L1 starts with the session state and the
  conductor, with calibration as the first goal and the simulator (LEENA S3). Then comes the Session Brief (S1, S2),
  and then the Playbook's safety and people situations (S4, S5). A jump guard against the tracker switching people
  lands early.
- [ ] **L1. Foundation (2-3 weeks).** The session state, the situations, the conductor with its objectives and phase
  table, one CoachMove rendered by the voice, Leena and the screen, the reflex layer; today's behaviour moved into it
  with no new features (FirstLook, StandInvite, PositionTracker, ReachCheck, ScanPlan, RepCoach, DemoNarrator, awayState,
  useCoachingBrain become situations, objectives or reflexes); `SessionRunner` shrinks to layout. The session simulator
  and its first scenario library. Demo: the full shoulder protocol with no collisions, and the simulator's report.
  (Takes in steps 4 and 5 below.)
  Progress: v0.45.0 has the conductor (`lib/conductor/`), the first session state, CoachMove, the session simulator,
  and the quick check as the first goal (`goals/calibrate.ts`); v0.80.0 the station's body scan (`goals/scan.ts`); v0.81.0 the set-up: the first look, the stand question and the first placement (`goals/setup.ts`); v0.82.0 the fall check (`goals/fall.ts`, after `lib/safety/fallWatch.ts`).
- [ ] **L2. The brain (about 2 weeks).** Claude chooses actions with tools at decision moments, with the time limit, the
  default moves, prepared lines, the guardrails in the conductor and a decision log. Demo: tiring -> she offers a rest; a
  repeated side raise -> she demonstrates side on; not moving after an instruction -> she explains it another way.
  (Step 6 below.)
- [ ] **L3. Reading the patient without words (about 2 weeks).** The richer situations: hesitation, compensation
  (shrug, trunk lean), quality falling over a set, possible discomfort (sudden stop, guarding, range well under earlier
  reps), each answered with care: a yes/no check-in by raised hand ("If that hurt, raise your hand"), easing within the
  limits, a safety stop, a flag for the physio. Demo: range drops with guarding -> she checks in, eases the target and
  flags it.
- [ ] **L4. Knowing the person (about 2 weeks).** Coaching memory across sessions (what helps them, where they struggled,
  what was eased), the physio's report of every adaptation and its reason, her tone fitted to the person. Demo: "Your
  left side was sore on Tuesday; we'll start a little lower and see how it feels."

### The measurement track (alongside, after L1)

- [ ] **0. The abduction proof (above), then ground truth for all.** After a pass: the "Review reps" tab in the admin
  (a skeleton replay of a recording beside its angle graph, the app's reps marked; agree, mark wrong, change the reason,
  or drag to add a missed rep), labels in a table, and the scoreboard run in the test suite for every labelled exercise.
- [ ] **0b. Data foundations: the Movement Library, first slice (D3, D4).** In order, a PR each:
  1. **[done]** Data: `subjects`, `consents`, `session_recordings` extended (template and version, subject, source, context,
     stage), recordings as files in Supabase Storage; existing recordings kept and linked (migration
     `20261203000000_movement_library.sql`; volunteers' names in `subject_identities`, apart; consent drafts in
     `docs/consent/`, taken on paper first).
  2. **[done]** Admin Library: each template's page lists its recordings (filters, stage), and Library -> People with
     consent (admin tab Movement Library, `components/admin/library/`, rules in `lib/library/library.ts`).
  3. **[done]** Record new: capture mode (choose person and script; a one-exercise session run with Leena; the script on
     screen; attempts labelled by the script, "didn't go as planned" per rep, checked at the end; migration
     `20261204000000_capture_mode.sql`, `recording_labels`); the owner's round 1 runs are recorded through it.
  4. **[done]** The review screen: replay, angle graph, the engine's verdicts, per-rep observations, the physio's grade and comment
     (`components/admin/library/ReviewPage.tsx`, `lib/library/review.ts`, migration `20261205000000_recording_review.sql`).
  5. **[done]** The coverage grid and readiness: a template's Overview (readiness with its evidence, the grid of what was
     done x profiles against a goal of people per cell, what to record next, the scoreboard and physio agreement run in
     the browser; `components/admin/library/TemplateOverview.tsx`, `lib/library/coverage.ts`, `lib/library/scoreboard.ts`,
     migration `20261206000000_capture_plans.sql`).
  Then (later 0b PRs): datasets and the gold test set, second reviews, opt-in video.
  The consent wording is drafted here and reviewed by someone who knows Canadian health privacy law before real patients.
- [ ] **1. Movement engine.** Clinical joint angles with confidence and per-view reliability, from today's features,
  `flexionView` and `world3d`; the scoreboard must not get worse.
- [ ] **2. Exercise specs and the clinical policy (B2).** The spec format, with the physio's per-patient range
  (minimum, target, stretch) and graded reps; the ten current exercises ported; the rep engine becomes a generic
  interpreter of specs; every recording replays exactly as before (or better on the scoreboard, recorded as such).
- [ ] **3. Readable and constraints from the spec.** Once placed, only "readable" stops an exercise (replacing the
  soft-issue patches in `positionCoach.ts`); constraint cues from a shared cue library.
- [ ] **4. (Now part of L1.) Patient snapshot, conductor for setup, whole-session recording and flow tests.** Visible -> agree posture ->
  readable / placed -> calibrated, owning the order now spread over FirstLook, StandInvite, PositionTracker, ReachCheck
  and ScanPlan.
- [ ] **5. (Now part of L1.) CoachMove and expression; exercises into the conductor.** One move drives the panel, the voice and Leena;
  intro, demo, reps, wrap, rest; `SessionRunner` shrinks to layout and the old flags go.
- [ ] **6. (Now L2.) Claude as the tool-using strategist**, with per-patient bounds set in the admin.
- [ ] **7. Physio spec authoring**, with AI drafting and a validation run against the scoreboard.
- [ ] **8. Learned models (D3, phases 1-2)**, once about 50 people per joint are labelled: camera angle correction
  first, each model shipping only when it beats the geometry on the scoreboard.

While this is underway, hold new exercises and new coach features outside the Leena track, so nothing more is built
on the old shape. Bug fixes
from live runs continue, ideally landing in the new layers. Recording files stay out of git (movement data about real
people; the repository is public), and so do any labels that could identify a patient.
