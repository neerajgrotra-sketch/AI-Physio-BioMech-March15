# Leena as a coach with a plan

2026-12-12. Written after the owner asked: "Is Leena much smarter than before, and can she run a session like a smart
physio? What is missing from true intelligence?" The owner's idea, the start of this plan: give every exercise
template coach objectives, a detailed brief that Claude reads before the exercise loads, so Leena is prepared to
deliver them.

This document is meant to be read by a physio or an investor as well as by whoever builds it. Part 1 is the honest
assessment, Part 2 the idea and its challenges, Part 3 the plan, Part 4 the build steps (ticked off as they land, like
docs/LEENA.md).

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

## Part 4. Build steps

Start with one exercise, the right arm forward raise (`shoulder_flexion_right*`), and see the scoreboard move on test
runs before rolling it out. One PR per step.

- [ ] **C1. The coaching spec.** A spec format (pure, tested), a column for it on `exercise_templates` (migration), the
  right arm forward raise's spec drafted by Claude and checked by a physio, shown and editable in the Exercise Library.
  Decide the phase tables' fate here.
- [ ] **C2. The exercise plan before Begin.** `/api/coach/plan` (gated like /api/coach), the plan's format and checks
  (pure, tested), made on load, used in the intro and logged; the simulator plays a session with and without it.
- [ ] **C3. The brain works to the plan.** The plan and a running account of cues and their effects in `viewText`; the
  order of corrections from the plan.
- [ ] **C4. The review after each exercise.** Saved on the run, shown to the physio, read by the next plan.
- [ ] **C5. The coaching scoreboard.** Cue-to-fix rate, clean reps, completion, the patient's answer, physio agreement;
  on the admin, per exercise.
- [ ] **C6. Measurement alongside.** A three-way effort answer by gesture after each exercise; shoulder-hiking
  detection (shoulder rise against the rest); the goniometer checks (v0.76.0's tool) run on the right arm forward raise.

## What this does not do

- No talking back from the patient (still parked, BACKLOG.md).
- No change to how reps are counted: the plan chooses what to coach, never what counts.
- No new exercises until C1-C5 work for the first one.
