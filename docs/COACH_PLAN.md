# Leena as a coach with a plan

2026-12-12. Written after the owner asked: "Is Leena much smarter than before, and can she run a session like a smart
physio? What is missing from true intelligence?" The owner's idea, the start of this plan: give every exercise
template coach objectives, a detailed brief that Claude reads before the exercise loads, so Leena is prepared to
deliver them.

This document is meant to be read by a physio or an investor as well as by whoever builds it. Part 1 is the honest
assessment, Part 2 the idea and its challenges, Part 3 the plan, Part 4 the exercise taxonomy (from the physios'
feedback), Part 5 the build steps (ticked off as they land, like docs/LEENA.md).

## Part 1. Where Leena is today (v0.83.0)

**In one line:** Leena has become much more reliable, but not much more intelligent. She runs a session like a
well-drilled assistant: she follows the steps, reacts well and keeps the patient safe. She does not yet reason like a
physio.

| Layer | What exists | Rating |
|---|---|---|
| Seeing the body | Pose tracking, joint angles, posture, the person lock; replayed against 43 real recordings. Not yet checked against a goniometer at scale. | 7 / 10 |
| Running the session | Stations, set-up, calibration, scans, rests, pause and resume; the conductor owns the set-up, calibration, scans, the fall check and the stop. | 7 / 10 |
| Reflexes | Hold counts, wrong arm or leg, out to the side, bent elbow, rep praise; lines heard on time or not at all. | 7 / 10 |
| Safety | A precaution ceiling, the fall check, the stop signal (off until tested), no pushing past the physio's target. | 5 / 10 |
| What Claude knows | The Session Brief: goals, objectives, the physio's notes, precautions, communication, what to watch for, history. Background text in every prompt. | 5 / 10 |
| Clinical reasoning | Why this patient moves like this, and what to change because of it. | 3 / 10 |
| Dosing and progression | She can ease a target a little within one exercise; she never progresses anyone across sessions. | 2 / 10 |
| Knowing whether her coaching works | Nothing measures it. | 1 / 10 |

The ratings are a judgment, not a measurement.

**How Claude is used.** Claude is asked at these moments: the greeting, each exercise's intro, a calm moment between
reps when a situation starts (the brain: one of seven moves, the fast model, 2.5 s), the finale, the two summaries and
Leena's look at the room. Each call starts fresh. Everything else the patient experiences, which is most of it, is
rules we wrote by hand. Claude never sees a plan for the exercise, never says "here is what we are working on today",
and never checks two reps later whether its tip worked.

**What the database already holds.** Of 13 templates, 4 have a `clinical_objective`, and it is one line ("Improve right
shoulder flexion range of motion and strength."). The tables `exercise_phases` (44 rows) and `phase_coaching_scripts`
(0 rows) were an earlier start on scripted coaching per phase; nothing reads them.

## Part 2. The owner's idea, challenged

The instinct is right: the step from reacting moment to moment to working towards an objective is the step from an
assistant to a coach. Four challenges shape how to build it.

1. **It cannot only be a prompt.** Claude is not in the 30-frames-a-second loop and cannot be (a call takes 1-3 s). If
   the objectives live only in a prompt, nothing that counts reps or speaks corrections follows them. The prompt must
   produce a **structured plan** that the conductor and the reflexes carry out, and that Claude's later decisions are
   checked against. Prompt, then plan, then carried out and checked.
2. **The template is one of three layers.** "Shoulder flexion" means different things two weeks after surgery and for
   chronic stiffness.
   - The **template** (the movement): what good looks like, its phases, the common faults in order of importance with
     a ladder of cues for each, easier and harder versions, when to stop, why it matters.
   - The **assignment** (this patient): what they should get out of it, which faults matter most for them, their
     precautions. Partly exists: the note, what to watch for, the stretch target, the ceiling.
   - The **session** (today): from their history, today's calibration and how they say they feel, today's aim.

   Claude merges the three into today's plan for each exercise.
3. **Physios will not write long prompts for every exercise.** Claude drafts each template's coaching spec from
   clinical knowledge; a physio reviews and approves it, the way "What Leena knows" works today. The unused phase tables
   are either revived properly inside the spec or dropped; we should not keep two half-systems.
4. **The bigger gaps are not the prompt.** A world-class physio does four things Leena structurally cannot yet:
   - **Asks how it feels.** Dosing is set by pain and effort ("0 to 10, how was that?"). With no talking back, Leena
     only has a yes / no from a raised hand. A three-way answer by gesture after each exercise (easy, about right, too
     much) would change dosing.
   - **Sees the compensations that matter.** Shoulder hiking and trunk rotation are the commonest faults in shoulder
     rehab, and neither is measured. A plan that names them cannot be carried out.
   - **Progresses over weeks.** She has the history but no rule like "two sessions clean at the target: suggest raising
     it to the physio".
   - **Knows whether her coaching worked.** Nothing measures whether a cue fixed the fault on the next rep, or what
     works for this patient. Without that nobody, the clinic or an investor, can see her getting better.

## Part 3. The plan

### The coaching spec (per template)

A structured document per template, drafted by Claude, approved by a physio, versioned with the template's rules:

- **Objectives**: what the exercise is for, in clinical words and in the patient's words.
- **What a good rep looks like**: the phases (start, lift, top, hold, lower) and what matters in each, tied to what the
  camera measures.
- **Faults**, most important first: each with how it is detected (a measured failure reason, or "not measured: the AI
  watches in words"), why it matters, and a ladder of cues (first time, second time, a demonstration, then accept and
  flag).
- **Easier and harder versions** (a lower target, a shorter hold, seated instead of standing, fewer reps; a longer hold,
  a higher target up to the physio's stretch).
- **When to stop or ease**: pain words, a fall in quality over three reps, a precaution.
- **Why it matters**, one sentence Leena can say.

Leena never goes beyond what the physio set: the spec can only choose within the assignment's target, stretch,
ceiling and precautions, and every guardrail in lib/brain/guardrails.ts still applies.

### The exercise plan (per session, before Begin)

When the session page loads, one Claude call per exercise (in parallel, before the patient presses Begin, so nothing
waits) reads the spec, the assignment, the patient's Brief and history, and returns a short structured plan:

- today's aim in one sentence (said in the intro);
- the one or two faults to work on first, from the spec and this patient's past misses;
- the cue to start with for each;
- what may be eased and in what order if the patient struggles;
- what success looks like today (for the review).

No answer in time, or an answer that fails the checks: the session runs as today. The plan is logged and saved with
the run.

### Working to the plan (during the exercise)

The brain's calm-moment calls see the plan and what has happened against it ("I cued the elbow two reps ago; the last
two reps were straight"), not only a snapshot. The order of corrections follows the plan's priorities. Reflexes are
unchanged.

### The review (after each exercise)

A short Claude call after each exercise: what it achieved against today's aim, which cue worked (the fault gone on the
next rep or not), notes for the physio and for next time. Saved with the run; read by the next session's plan. This is
Leena's memory of what works for this patient.

### The coaching scoreboard

Per exercise, per clinic, over time: how often a fault is fixed within two reps of a cue, the share of clean reps,
completion, how the patient said it felt, and how often physios agree with her decisions when they review a run. This
is how we show she is getting better, and how we decide whether a change to the spec helped.

## Part 4. The exercise taxonomy (added 2026-12-12, from the physios' feedback)

The physios: once the library grows to hundreds of exercises, it needs a taxonomy that matches how a physio chooses
exercises to build a protocol. Today's 13 templates have the side baked in ("Right Arm Raise", "Left Arm Raise") and are
grouped by what the camera measures (`exercise_type`), not by how a physio thinks. At hundreds of exercises that is a
flat, unsearchable list three times longer than it needs to be.

The taxonomy also decides where the coaching spec (C1) belongs, so it comes first.

### A short hierarchy for what an exercise is

1. **Body region.** Shoulder; elbow, wrist and hand; hip; knee; ankle and foot; spine and trunk; neck; whole body and
   function.
2. **Movement.** The clinical movement: shoulder flexion, shoulder abduction, knee extension, trunk side bend, sit to
   stand. This is the level the camera measures, so every exercise of a movement shares one measurement.
3. **Exercise.** One specific way of doing a movement, the thing a physio picks: for shoulder flexion, an active
   forward raise, an assisted raise with a stick, a wall slide, a raise against a band, table slides. Each exercise has
   its own coaching spec (C1); its faults come from the movement, its cues and versions are its own.
4. **Chosen when assigning, not separate exercises.** The side (right, left, both, alternating), the position where an
   exercise allows more than one, the equipment's strength (a band's colour, a weight), and the dose (reps, hold, sets,
   target, rests).

### Filters for how physios find an exercise

A single tree does not suit everyone (one physio browses by body part, another by goal, another by condition), so the
rest are filters, each a fixed list so they can be counted and searched. **For the physios to review before anything is
built:**

| Filter | Choices |
|---|---|
| Purpose (one or more) | range of motion; stretching; strengthening; stability and motor control; balance; functional (daily tasks); endurance |
| Effort | passive; assisted; active; resisted; isometric (holding still) |
| Position | lying on the back; lying on the front; side lying; on all fours; kneeling; seated; standing |
| Equipment | none; chair; table; wall; stick or cane; band; weights; step; ball; towel |
| Level | 1 (easiest) to 4 |
| Conditions (tags) | frozen shoulder; rotator cuff; shoulder after surgery; neck pain; low back pain; knee osteoarthritis; after a knee replacement; after a hip replacement; ankle sprain; stroke; falls prevention; general fitness for older adults |
| Stage | early and protected; building; strengthening; back to activity |
| Camera | **measured** (Leena counts and corrects); **partly measured** (counts or times, but does not judge all of the form); **coached only** (Leena guides and times; no counting from the camera) |

Search matches the everyday name, the clinical name and synonyms ("arm raise", "shoulder flexion", "forward
elevation"). Questions for the physios: is anything missing or wrongly named in each list; should purpose and condition
allow several choices (proposed: yes); are four levels and four stages the right number.

### Our own column: what the camera can do

Only exercises whose movement we measure can be counted and corrected. The hierarchy keeps growth cheap where it can be:

- a new **exercise** on a movement we already measure (a wall slide is still shoulder flexion) needs a coaching spec
  and its recordings, not new measurement code;
- a new **movement** (shoulder rotation, hip abduction, ankle pumps) is engineering: measurement, a replay test and real
  recordings, as the architecture plan describes;
- **coached-only** exercises let the library grow ahead of measurement without pretending we count them. The physio
  sees which is which when choosing.

### Protocol templates by condition and stage

Physios build protocols from a condition more often than from a library. At scale the quickest way to a protocol is a
starting set: "Frozen shoulder, building stage: these six exercises, these doses", which the physio then edits. The
filters make these possible; they are step T2.

### What happens to today's templates

| Movement | Exercise (proposed name) | Today's templates, now its sides |
|---|---|---|
| Shoulder flexion | Active forward arm raise | Right Arm Raise, Left Arm Raise, Both Arms Raise |
| Shoulder abduction | Active side arm raise | Right Arm Out, Left Arm Out, Both Arms Out |
| Knee extension | Seated knee straightening | Right Leg Straighten, Left Leg Straighten, Both Legs Straight |
| Trunk side bend | Side bend | Side Bend Left, Side Bend Right, Side Bend Left and Right |
| Sit to stand | Sit to stand | Sit to Stand |

Inside the app the old slugs (`shoulder_flexion_right` and so on) stay as the **measurement variants** the session
engine knows: assigning "Active forward arm raise, right side" resolves to `shoulder_flexion_right`. Counting, the
recordings, the replay tests and saved results do not change; sessions already assigned keep working. The physio's
choice of side is a choice on Assign Protocol instead of three entries in the library.

### Where we push back

- Do not load hundreds of exercises yet. Get the structure right with what we have, then add 10-15 coached-only
  exercises to prove the filters, then grow.
- The camera column is the one that matters most to patients: a physio should never assign a coached-only exercise
  thinking Leena will count it.

## Part 5. Build steps

Start with one exercise, the active forward arm raise (today's `shoulder_flexion_*`), and see the scoreboard move on
test runs before rolling it out. One PR per step.

- [ ] **T1. The taxonomy.** Regions, movements and exercises as data (migration); the filter lists; today's templates
  migrated with the side moved to assignment (old slugs kept as measurement variants); the Exercise Library browsed by
  region and filters, with search; Assign Protocol picks the exercise, then the side and position. Only after the
  physios have reviewed the lists in Part 4.
- [x] **C1. The coaching spec.** A spec format (pure, tested), stored per exercise (migration), the active forward arm
  raise's spec drafted by Claude and checked by a physio, shown and editable in the Exercise Library. Built in v0.84.0
  (`coaching_specs`, the Library's Coaching tab, Draft with Claude, approval; approved specs reach every coaching prompt).
  Still to do: a physio checks and approves the forward arm raise's draft. The phase tables are dropped in T1.
  Decide the phase tables' fate here.
- [x] **C2. The exercise plan before Begin.** `/api/coach/plan` (gated like /api/coach), the plan's format and checks
  (pure, tested), made on load, used in the intro and logged (v0.85.0). Still to do: the simulator playing a session
  with and without a plan waits for C3, when the brain acts on it (today the plan changes words only).
- [x] **C3. The brain works to the plan.** The plan and a running account of cues and their effects in `viewText`; the
  order of corrections from the plan (`PlanTracker`, lib/coach/planTrack.ts: faults seen, cued, fixed, eases against the
  plan's order, a verdict on track / working / off track; v0.86.0). Still to do: the simulator playing a session with
  and without a plan.
- [x] **C4. The review after each exercise.** Saved on the run, shown to the physio, read by the next plan (v0.86.0:
  one review after the session ends or stops, covering each exercise, by Claude, else from the numbers;
  `/api/coach/plan/review`, `session_results.plan_cycle`; the admin shows the full cycle: before, during, after).
- [x] **C5. The coaching scoreboard.** Cue-to-fix rate, clean reps, completion, the patient's answer, physio agreement;
  on the admin, per exercise (v0.87.0: Tools -> Coaching scoreboard, with a plan against without, by spec version, per
  fault and by week; the physio's agree / partly / disagree on each exercise of a run's full cycle).
- [ ] **C6. Measurement alongside.** A three-way effort answer by gesture after each exercise; shoulder-hiking
  detection (shoulder rise against the rest); the goniometer checks (v0.76.0's tool) run on the forward arm raise.
- [ ] **T2. Protocol templates by condition and stage.** Starting sets of exercises and doses, edited by the physio
  when assigning. After C1, unless the physios want it sooner.

## What this does not do

- No talking back from the patient (still parked, BACKLOG.md).
- No change to how reps are counted: the plan chooses what to coach, never what counts.
- No new measured exercises until C1-C5 work for the first one; coached-only exercises may be added after T1 to prove
  the filters.
