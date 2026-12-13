# Leena's intelligence: the Session Brief and the Situation Playbook

2026-12-04. The owner: "when the physio is building the protocol by adding exercises, the majority of what Leena needs
should be there in the exercise templates, the user profile and the protocol set-up … positioning and calibration should
have an admin panel … there should be a library of intelligence use cases (user not in frame, multiple people, user turns
around, position lost …) … first, can she guide the user reliably through the session; second, can she handle the
majority of situations; third, can she truly be intelligent and act like a coach."

This document is the design that answers that request. It has five parts:

- an inventory of what Leena is told today (part 1) and what she handles today (part 3);
- the two pieces to build: the **Session Brief** (part 2) and the **Situation Playbook** (part 4);
- what goes into the admin and what doesn't (part 5);
- the plan (part 6) and how it fits `docs/ARCHITECTURE.md`;
- the rule every part of Leena keeps, "intelligence advises, never blocks", and its plan (part 7, 2026-12-13).

No behaviour changes with this document.

The third level, acting like a coach, continues in `docs/COACH_PLAN.md` (2026-12-12): a coaching spec per exercise,
a plan made before each exercise, a review after it, and a scoreboard.

## The three levels, and how each is measured

| Level | The question | Measured by (per session, from the logs) |
|---|---|---|
| 1. Guide | Can she take the patient through the whole session reliably? | Time to placed (target under 30 s); share of the session placed; sessions finished without a person stepping in; reps paused for framing while the patient was in fact readable |
| 2. Situations | Can she handle what goes wrong? | Each situation: how often it starts, how often it was a false alarm, time to recover, sessions abandoned during it |
| 3. Coach | Does she act like a good physio? | Physio agreement with her decisions (L0's `adaptations`), patient feedback ("felt good / hard"), reps done well over the weeks |

Each level is built on the one below it. Work on level 3 (more brain) is worth little while level 1 still fails in
ordinary rooms. Today's runs show level 1 and level 2 problems (positioning loops, lines colliding, outlines at the
wrong moment), not a shortage of intelligence.

## The challenge, in short

1. **The inputs should define the WHAT and the LIMITS, not the HOW.** What to coach, this patient's range, what is unsafe
   and what the physio cares about are per-session data. How to handle someone walking out of frame is the same for
   every patient: that is Leena's own behaviour, the Playbook. Putting behaviour into inputs means 40 fields per
   exercise; physios won't fill them in, and the empty ones are where Leena looks dumb. So inputs come in layers that
   inherit (built-in, then clinic, then template, then patient, then this exercise in this protocol), and each layer only
   overrides what it needs. Per-patient tolerances (v0.10.0) already work this way; make it the rule.
2. **Physios don't tune engineering thresholds.** The admin gets the clinical choices. Detector thresholds are a
   versioned policy, changed only when replaying real recordings shows a change helps. A slider that no one can test
   produces behaviour no one can reproduce (part 5).
3. **The Playbook is deterministic, not Claude.** It must be instant, reliable, free and testable. Claude stays on top
   for coaching at calm moments (L0 today), reading the Brief, within limits the Brief sets.
4. **The patient needs a way to say "stop".** With no talk-back, a raised hand can't only mean "yes". A reserved stop
   or pause signal is a safety situation from day one (BACKLOG.md: the crossed-arms idea).

---

## Part 1. Inventory: what Leena is told today

Legend:
- ✅ reaches the session and is used
- ⚠️ reaches the session but is ignored
- ❌ stored (the physio may even type it) but never reaches the session
- ➖ not collected at all

### The exercise template (`exercise_templates`)

| Field | State | Notes |
|---|---|---|
| slug, display_name, clinical_name | ✅ | The slug picks the code path in `buildSessionPrescription.ts` (exercises are code, not data: ARCHITECTURE step 2) |
| default_reps, default_hold_ms | ✅ | |
| rom_start / rom_norm / rom_acceptable_min | ✅ | Target and start lines |
| camera_position, patient_position, required_coverage | ✅ | `positionSetupFor` (camera honoured for arm-forward raises only) |
| coaching_strings | ✅ | Intro, hold, corrections, praise |
| default_rest_ms | ❌ | Editable in the template editor; the session ignores it |
| rom_max_degrees | ❌ | The natural candidate for a **ceiling** (never coach past it); unused |
| description, clinical_objective | ❌ | Why the exercise is done: exactly what a coach explains, and what the AI could use |
| coaching_persona, coaching_focus | ❌ | Columns exist, nothing reads them |
| plane_of_motion, laterality | ❌ | Unused (laterality is worked out from the slug) |
| measurement_spec | ❌ | Not read, and wrong for several rows (CLAUDE.md) |
| media_url | ❌ | A demo video could show here; unused |

### The patient (`patients`)

| Field | State | Notes |
|---|---|---|
| full_name, patient_type, condition_notes | ✅ | Name for the greeting; notes to the AI as `clinicalNotes` |
| mobility (sitting, standing, balance, posture, affected side, dominant hand, limits) | ✅ | Posture, the stand invite, safety line, buttons' side; `mobilitySummary` to the AI |
| date_of_birth, mobility.sex | ✅ admin only | Typical ranges for the physio; deliberately kept from the AI |
| history (last 30 results, feedback) | ✅ | Greeting, personal bests, finale |
| **goals** | ❌ | **Typed by the physio on the patient form ("Restore full shoulder range…"), shown in the admin, never given to Leena.** A coach motivates with the goal |
| coaching_preferences | ❌ | Column exists, nothing writes or reads it |
| height_cm, weight_kg | ❌ admin only | |

### The protocol and this assignment (`protocols`, `sessions`, `session_blocks`, `session_block_exercises`)

| Field | State | Notes |
|---|---|---|
| reps / hold overrides, rom_target_degrees, tolerances | ✅ | |
| rest_before_ms (between blocks) | ✅ | |
| **coaching_notes** (per exercise) | ❌ | **The physio types an "Optional note…" per exercise when assigning; saved, never read by the session** |
| **rom_encourage_degrees** (per exercise) | ⚠️ | **The physio sets an "encourage" (stretch) target with a slider; the session carries it as `encourageThreshold` and only writes it to the debug log. No line, guide or AI prompt uses it.** It is ARCHITECTURE B2's "stretch" |
| sessions.objective / protocols.objective | ⚠️ | Selected by the session page, never used |
| protocols.session_coaching_context | ❌ | A whole-session coaching brief, never wired |
| rest_after_ms (per exercise), session_blocks.notes | ❌ | |
| estimated_duration_mins | admin only | Could tell Leena the time budget |

### Unused designs already in the database

`exercise_phases` and `phase_coaching_scripts` (cue type, tone, cooldown, max words, `variant_senior`,
`variant_post_surgery`, `variant_general`, delivery counts and outcome rates) are an earlier design for per-phase,
per-population coaching. No code reads them. Part 2 decides whether to revive them or drop them.

### Clinic settings (Coach Lab, `coach_settings`)

36 settings in 10 groups (guide figure 8, Movement Library 8, other arm 4, voice 3, walking away 3, before the exercise 3,
and others). They are a mix of clinical choices (walk-away timings, voice speed, the brain on or off), presentation (the
guide's look) and a few engineering thresholds (wrong-arm rise). Positioning and calibration have almost none.

### What this tells us

The quickest gains are not new fields. **Five things the physio already enters are dropped on the floor:**

1. the patient's goals;
2. the per-exercise note;
3. the stretch target (carried, but only logged);
4. the protocol objective;
5. the template's clinical objective and description.

A physio who types "keep the elbow soft, she guards the left shoulder" into the note today gets nothing for it. Wiring
these into the Brief is cheap, and visible to physios at once.

---

## Part 2. The Session Brief

### What it is

One typed object, `SessionBrief`, compiled once on the server when the session opens (`app/session/page.tsx`). Every
part of the session reads it: positioning, calibration, the rep engine's limits, the Playbook, the rep coach, the
voice, the AI prompts and the brain's guardrails. Today the same facts are passed around piecemeal:
`patientProfile`, prescriptions, `coachSettings`, tolerances and history arrive by different props and are re-derived
in places.

### The layers

Each value comes from the most specific layer that sets it, and the Brief records which layer that was (for the
preview below, and for the log):

1. built-in default;
2. clinic (Coach Lab);
3. template;
4. patient profile;
5. this exercise in this assignment.

### What it holds

**The patient**
- how to address them: name;
- **communication**: hearing, vision, understanding and language, preferred pace. New: these drive speech rate,
  volume advice, words per line and one instruction at a time. For older users this matters more than any angle threshold;
- mobility and **aids**: walker, chair with arms, caregiver present (new);
- affected side, dominant hand;
- **goal**: wired from `goals`;
- **precautions**: new, structured. A post-op restriction ("no abduction past 90° until 2027-01-15"), pain to stop at,
  dizziness or breathlessness → stop;
- history.

**The session**
- objective (wired), time budget (from `estimated_duration_mins`), the protocol's coaching context (wired);
- the order and rests (wired, including `rest_after_ms`).

**Each exercise**
- **the range**: minimum (counts), target, stretch (wired from `rom_encourage_degrees`), **ceiling** (from
  `rom_max_degrees` and the precautions; never coach past it);
- reps, hold, rest;
- tolerances;
- **what to watch for**: new, a short list from a shared library per movement ("shoulder hiking", "trunk lean", "bent
  elbow"), chosen by the physio;
- **the physio's own cue words**: wired from `coaching_notes`, said as written;
- why the exercise is done (wired from `clinical_objective`);
- camera, posture, coverage.

**Progression (new, later)**
- a rule such as "if every rep is clean two sessions running, raise the target 5°, never past the ceiling". It runs at
  the end of the session and goes to the physio as a suggestion, not a silent change.

### "What Leena knows": the preview at assign time

On Assign Protocol, a panel shows the Brief in plain words, with the gaps flagged and their consequence:

> Leena will greet **Mary** and remind her of her goal (**"lift my granddaughter"**). **6 exercises, about 12 minutes**, seated.
> Right Arm Raise: counts at shoulder height, encourages a little higher, never past head height. Your note will be said: "keep the elbow soft".
> ⚠ **No affected side set:** Leena will treat both arms the same.
> ⚠ **No hearing or vision information:** Leena will use her normal pace.

Each gap is fixed with one click. This turns "is the input complete?" into something the physio sees, instead of
something we discover in a run. It also answers investors' "how does Leena know what to do?" on one screen.

### What not to do

- No free-text box that the AI must interpret for safety. Precautions are structured (movement, limit, until when).
  Free text goes to the AI as colour, never as a limit.
- Don't revive `phase_coaching_scripts` wholesale. Its per-population variants (`variant_senior`) are a good idea, but
  the Brief's communication fields plus Leena's wording rules do this with less authoring. Drop the two tables once the
  Brief is in (a migration, with the owner's go-ahead).

---

## Part 3. Inventory: the situations Leena handles today

Each lives in its own module with its own timers, lines and idea of priority. The voice director (v0.14.0) stops two
lines playing at once, but nothing decides *which situation* is in charge.

| Situation | Where | Detection | Response | Gaps |
|---|---|---|---|---|
| Nobody in view yet | `firstLook.ts` | no person for `NOBODY_MS` 3 s | "I can't see you yet…" every `NAG_MS` 9 s; soft scan on camera | |
| Too close at first look | `firstLook.ts` | nose in the top 16%, or no room for a raised hand, for `CLOSE_MS` 1.5 s | "You're a little close…" | Only at first look |
| Posture to agree (sit / stand) | `standInvite.ts`, `firstLook.ts` | legs (or hips rising) steady 1.5 s | Ask, raise a hand to stay seated, accept seated after 35 / 45 s | |
| Not placed (framing, facing, side, posture) | `positionCoach.ts` + `PositionTracker` | ~30 issue ids (`too_far`, `too_close`, `turn_side`, `wrong_side`, `face_front`, `tilt_up`, `move_left`, `posture_unseen`, …); settle 0.5 s, lock after 1.5 s still, unlock after 3 s | One instruction at a time, repeated every 8 s; reps frozen | Soft issues once placed are patches (`softTop`, …); ARCHITECTURE step 3 replaces them with "readable" |
| Turned around / wrong side mid-exercise | `positionCoach.ts` | `face_front`, `turn_side`, `wrong_side` | Soft once placed with either view (v0.36.2); hard otherwise | Not told apart from tracking flicker |
| Left the frame | `presence.ts`, `awayState` | both shoulders unseen for 1 s (`GONE_AFTER_MS`); back after 1.5 s steady | Reps frozen (rep dropped, not failed); at 10 s coaching paused, at 60 s countdown, at 90 s saved as paused | "I can't see you" at most every 30 s |
| Came back | `presence.ts`, `scanPlan.ts` | seen 1.5 s | "Welcome back"; rescan after `RESCAN_AWAY_MS` 8 s away | |
| Poor tracking or lighting | `scanQuality.ts` | points seen, jitter, brightness / contrast during the scan | Advice ("It's a little dark…"), one rescan | Only during the scan, not later in the session |
| Wrong arm | `repCoach.ts` | other arm 30° over its rest for 0.4 s | Correction, interrupts; backs off 20 s after 3 calls | |
| Wrong movement (forward vs side), bent elbow, one arm in both-arms | `repCoach.ts`, `liftPath.ts` | per-movement form rules | Correction lines; "no, no" gesture | |
| Hesitating, tiring, struggling, recurring fault, doing well | `lib/brain/situations.ts` | L0 rules | Claude decides one move within guardrails | Calm moments only |
| Tab hidden | `SessionRunner` (visibilitychange) | the page hidden | Pause, log saved | |
| AI slow or down | `/api/coach` callers | error or timeout | Fixed fallback lines | |
| Natural voice slow or down | `naturalEngine.ts` | fetch over 7-14 s, or an error | Line skipped, or the browser voice | |
| Question moments (stand, feedback) | `handRaise.ts` | a hand raised 1.5 s; hands down 10 s | Answer recorded | Not available during exercises |

### Not handled at all

- **More than one person.** BlazePose here is single-person (`poses[0]`). With a caregiver or a passer-by in view, the
  tracker can jump to the other person. The reps and the "patient" are then someone else, and nothing says so.
- **A caregiver helping**, which is legitimate (holding a chair, steadying an elbow). The tracker must stay on the
  patient and Leena must not call it a fault.
- **A person who isn't there**: a TV, a poster, a mirror reflection (a mirror gives a second, flipped person).
- **The camera moved or bumped** mid-session (the whole skeleton jumps and stays), or **covered**.
- **The camera lost**: the track ends, or another app takes it. Today the picture just freezes.
- **Lighting change later in the session** (a lamp switched off, the sun on the screen). Only judged during the scan.
- **A sudden drop or fall, lost balance, lying still.** Nothing looks for these.
- **Pain signs**: a lift abandoned half way with the hand going to the shoulder, freezing mid-rep, guarding.
- **Over the ceiling / past a precaution**: impossible today, since there is no ceiling (part 2).
- **The patient wants to stop or pause** without touching the screen (BACKLOG.md: crossed arms).
- **Low tracking confidence during reps**: loose clothing, a blanket over the legs, furniture blocking. Reps simply
  don't count, with no explanation.
- **Hearing**: we can't know if they heard. Today we repeat lines; the Brief's communication fields can pre-empt it.

---

## Part 4. The Situation Playbook

This sharpens ARCHITECTURE section E ("the conductor's objectives, each with a check, a priority and a repair ladder")
into a concrete catalogue.

### A situation entry

```ts
type Situation = {
  id: "left_frame" | "second_person" | "possible_fall" | "stop_signal" | …;
  group: "safety" | "presence" | "people" | "framing" | "body" | "tracking" | "movement" | "system" | "signal";
  priority: number;                 // safety highest; one situation is in charge at a time
  stages: Stage[];                  // where it may start (greeting, positioning, reach, exercise, rest …)
  detect: Detector;                 // from the patient snapshot: signals, thresholds, how long it must last
  holds: { reps: "freeze" | "drop" | "continue"; hold: "pause" | "continue"; brain: boolean };
  ladder: Step[];                   // e.g. [say A] -> 8 s -> [say B, Leena points] -> 30 s -> [pause and save]
  ends: Detector;                   // how it clears (with its own steadiness time)
  onEnd?: Step[];                   // "welcome back", rescan, re-demonstrate …
  log: string;                      // SITUATION start / step / end, with timings
  lines: string[];                  // made ahead, with wording variants
  briefInputs?: (keyof SessionBrief)[]; // e.g. communication pace stretches the ladder's timings
};
```

### The manager

Each frame it:
1. reads the patient snapshot and the Brief;
2. updates every detector;
3. puts the highest-priority active situation in charge;
4. runs its ladder.

Lower ones wait, or are dropped if they ended meanwhile. One situation speaks at a time, and the voice director keeps
its job (one line at a time).

The modules in part 3 become detectors and ladders inside this: `FirstLook`, `PresenceTracker`, `awayState`,
`PositionTracker`, `StandInvite`, the scan advice and the rep coach's wrong-arm call. The brain (L0) is the bottom of the
stack: it may act only when no situation is in charge.

### The catalogue, first version

Priority is top to bottom.

| Group | Situations |
|---|---|
| Safety | stop signal; possible fall (sudden drop of the hips or head, then low and still); lost balance (large sway while standing); lying still; pain signs (abandoned lift with the hand to the shoulder, freezing mid-rep) → always pause first and ask, never diagnose |
| System | camera lost; tab hidden; AI down; voice down |
| People | second person in view; caregiver helping (the patient tracked, no fault called); a person-shaped thing that doesn't move (TV, poster, mirror) |
| Presence | not seen yet; left; away long; back |
| Framing | too close or too far, cut off, camera bumped or tilted, camera covered, too dark or backlit (judged all session, not only at the scan) |
| Body | turned around; wrong side to the camera; standing when they should sit, or the reverse |
| Tracking | low confidence on the joints this exercise needs (with a reason: "I can't see your left knee") |
| Movement | wrong arm or leg; wrong movement; compensating; too fast; partial; past the ceiling or a precaution; no attempt |
| Coaching (brain) | tiring, struggling, recurring fault, doing well, hesitating, back after a break |

### Detectors that need new signals

- **Several people**: the MediaPipe pose landmarker can return several poses (`numPoses`). Switch to it, or run a cheap
  person count alongside. Then follow the patient by identity (place, size, clothing colour sampled at the scan) rather
  than by "first pose".
- **Camera bumped**: every point jumps by the same offset at once, and stays.
- **Fall**: the hips' and head's vertical speed, then low and still.
- **Lighting**: re-sample brightness every few seconds (the scan already has the code).
- **Camera lost**: the `MediaStreamTrack` `ended` and `mute` events.

### Testing the Playbook

- Every situation has clips: real recordings (the Movement Library can capture a "situation script": walk out, cross
  arms, let someone walk past) or a simulated stream.
- Tests assert the transcript: "says X within 2 s", "reps frozen throughout", "never says Y while Z".
- A coverage grid of situations by stage, like the Library's, shows what is proven.
- **Whole-session flow tests** (ARCHITECTURE E) become possible because the Playbook is pure: snapshot in, moves out.

---

## Part 5. The admin: what is tunable, and where

| Kind | Examples | Where | Who changes it |
|---|---|---|---|
| Clinical choices | walk-away timings, how strict framing is (upper body vs whole body, how long to wait before nagging), calibration on or off, rescan after away, the stop signal on or off, voice pace for a patient | Coach Lab (clinic) and the Brief (per patient) | Physio |
| Wording | each situation's lines and variants | Coach Lab: a "Situations" tab listing the catalogue, its lines (hear them in Marin) and its ladder in words | Physio or owner |
| Engineering thresholds | side-on ratio, settle and lock times, fall speed, presence steadiness | A versioned policy file in the code, its version in every log | Changed in a PR, only with a replay of real recordings showing the effect |

The new admin page that matters most is a **Situations dashboard**, not more sliders. It is fed by the SITUATION log
entries, per clinic and per week, and shows for each situation:
- how often it started;
- median time to recover;
- how often a session ended during it;
- a list of runs to open.

That is how Leena's intelligence improves: from evidence about where she gets stuck, not from settings.

Positioning and calibration get their own section in the Coach Lab, holding only the clinical choices above. The
current 36 settings are regrouped by the same three kinds, and engineering ones move out of the panel as their
situations are built.

---

## Part 6. The plan

This reorders ARCHITECTURE.md's steps (the owner's decision to make). The Brief and the Playbook come before more brain
work, because they fix what users meet today and they use recordings we already collect. Measurement accuracy (step 0,
the Library) continues in parallel.

| Step | What | Shows on screen |
|---|---|---|
| S1 | **The Brief, wiring what exists**: goals, per-exercise note, stretch target, objectives, clinical objective, rest_after into one `SessionBrief`; the AI prompts and the brain read it; Leena says the physio's note; "What Leena knows" on Assign Protocol | Yes (physios see their notes used) |
| S2 | **The Brief, new inputs**: communication, aids, precautions with ceiling, what to watch for (shared list), on the patient and assign forms; the rep engine never coaches past the ceiling | Yes |
| S3 | **The Playbook manager** with today's situations moved in, behaviour unchanged (replayed sessions say the same things), SITUATION log entries | No (log only) |
| S4 | **Safety and system situations**: stop signal (after the assessment in BACKLOG.md), camera lost, lighting all session, fall and lying still (pause and ask) | Yes |
| S5 | **People**: several poses, follow the patient, caregiver, TV or mirror | Yes |
| S6 | **Situations dashboard and the Coach Lab regrouped** (clinical / wording; thresholds out) | Yes (admin) |
| S7 | **The brain reads the Brief fully** (goal, precautions, stretch, watch-for, progression suggestion) | Yes |

ARCHITECTURE steps 3-5 (readable, conductor, CoachMove) are what S3-S5 implement; they are renumbered there to point
here.

### The owner's decisions (2026-12-05)

The five questions were answered one at a time in chat.

1. **Order: the conductor first.** The session state and the conductor (S3) come first, and calibration is the first
   goal they run, with the session simulator. Then the Brief (S1, S2). Measurement (the Library) continues alongside.
   The owner's run A-6853436F showed why: the calibration's lines and the patient's actions didn't match, and
   if-then-else handling can't fix that for good.
2. **Precautions and a ceiling: set by the physio, per patient and per exercise** (S2). Past the ceiling, Leena says
   that's high enough. The rep still counts, and the session record flags it for the physio. A precaution limits the
   coaching. It doesn't stop the exercise.
3. **A second person in view: keep following the patient, and pause only when unsure.** The owner: the tracker jumps
   from one person to another today, and that must be prevented.
   - A jump guard comes early, on today's model: a sudden jump in where the shoulders are, or in body size, freezes
     reps until tracking is steady again.
   - In S5: MediaPipe's Pose Landmarker with several poses. The placed patient is locked by place, size and
     proportions. Reps freeze ("I'll wait until it's just you") when the match isn't confident.
4. **A possible fall: pause and ask on screen only** ("Are you all right? Raise a hand if you're okay"). It is logged
   and shown to the physio, and the screen says to call someone or emergency services if help is needed. Notifying the
   physio or an emergency contact is parked in BACKLOG.md. The owner: Rehably doesn't take responsibility for patient
   safety, and it isn't a safety device.
5. **Drop `exercise_phases` and `phase_coaching_scripts` once the Brief is in.** It is a dated migration, applied with
   the owner's go-ahead, after checking that they hold nothing but seed data. Physio-written lines Leena must say word
   for word, if ever wanted, go in the Brief as "say exactly" notes on the exercise.

### The order, as decided

| Order | Step |
|---|---|
| 1 | S3: the session state, the conductor and the simulator; calibration (the quick check and the scans) as its first goal; SITUATION log entries |
| | Progress: PR 1 (v0.45.0) built the conductor, the session state, CoachMove, the simulator and the calibrate goal (the quick check). PR 2 (v0.80.0): the station's spoken body scan as a goal (`goals/scan.ts`: ask, scan once asked, "keep still", a poor scan's advice and one more try, the reps held throughout), with simulator tests. PR 3 (v0.81.0): the set-up as a goal (`goals/setup.ts`: the first look, the stand question with its words and repeats, the first placement), with simulator tests; the placement ladder still says where to move. S3 done |
| 1b | The jump guard (reps freeze on a sudden jump between people), a small PR alongside |
| 2 | S1, then S2: the Brief (S2 brings the ceiling and the precautions, as in decision 2) |
| | Progress: S1 done in v0.47.0 (`lib/brief/brief.ts`: goal, notes said aloud, stretch, objectives, clinical objective, rest after; "What Leena knows" on Assign Protocol). The session flow (v0.46.0) also landed: one picture of the session (`lib/conductor/flow.ts`). Next: S2 |
| | Progress: S2 in v0.48.0: precautions with a ceiling (`lib/brief/precautions.ts`, `patients.precautions`; the target and stretch capped, "that's high enough" past it, the rep counted and flagged for the physio, the brain never encourages near it), communication (`lib/brief/communication.ts` in `patients.coaching_preferences`: voice pace, the AI's wording, a volume tip) and aids (the mobility profile), and what to watch for (`lib/brief/watchFor.ts`: a shared list per movement, up to three per exercise on Assign Protocol, said after the intro, corrected first by the AI, counted on the result where measured). S2 done. Next: S3, the Playbook manager |
| | Progress: S3 step 1 in v0.49.0: the Playbook manager (`lib/playbook/playbook.ts`): today's situations as detectors over one snapshot, priorities, the one in charge, SITUATION log entries and a summary; log only, nothing Leena says changes. Step 2 in v0.50.0: ladders in the manager (steps, an end step); walking away moved in (pause, countdown, save and close, welcome back; same words and timings). Step 3 in v0.51.0: the placement ladder (the gate's voice and the pre-exercise checks' voice became one: the problem's message, the short repeat every 8 s, again when the problem changes; the stand question's ask too). Step 4 in v0.52.0: the brain's coaching moments are the Playbook's bottom rung, and the brain acts only when nothing above them is in charge (`mayCoach`). S3's manager is in place; the first look, the hands-cut line and the stand replies can move in when next touched. Next: the jump guard and S4. |
| 3 | S4: safety and system (fall: pause and ask, as in decision 4) |
| | Progress: step 1 in v0.82.0: a possible fall (`lib/safety/fallWatch.ts`: a fast, continuous drop of the head with the hips in view, then low and still, or out of view at the bottom; never fires on the real recordings) opens the fall check (`goals/fall.ts`, the conductor's highest goal: "Are you all right?", the reps held, a raised hand or I'm okay answers it, asked again every 20 s, never ends the session or calls anyone), logged as the Playbook's `possible_fall` and flagged for the physio. Next: the stop signal (its assessment first), lighting all session. v0.82.1: the stop signal's assessment, step 1 (`lib/safety/stopSignal.ts`, crossed arms at chest height held 1.5 s): it never fires on the 43 real recordings (longest crossed 0.6 s); log-only STOP lines in every session; hits from a capture next (BACKLOG.md). v0.83.0: the pause and confirm (`goals/stop.ts`, StopCheckCard), behind Coach Lab `stopSignalOn`, off by default until the hits are measured. |
| 4 | S5: people (several poses, the patient locked) |
| | Progress: v0.59.0, the person lock, ahead of S4 (the owner's go after the station set-up and Leena's look): the Pose Landmarker with two poses, `lib/people/personLock.ts` (locked by place and size once placed, a slow home; unsure freezes the reps and `not_just_you` says she'll wait), which is also the jump guard (1b) on the single-person fallback. A caregiver helping beside the patient is followed without a word when the two are apart; a TV, poster or mirror person is not yet told apart. |
| 5 | S6, S7 |
| after S1 | The migration dropping the two unused tables (decision 5) |

## Part 7. Intelligence advises, never blocks (2026-12-13)

The owner, after run A-635414C9 (v0.96.0): "we have done so many iterations, trying so desperately hard to figure out
the user position and calibration before the exercises begin … the whole point was to make Leena super intelligent, so
that she understands what the exercises are and what the objective is, acts like a real coach, positions the user
properly, engages with the user." Asked for the plan and the build.

### What went wrong

Every opening since v0.32 grew a step after a bad run: the first look, the stand question, a raised hand to answer
it, the outline to match, the posture decision, the fit coach, the stuck watch, Leena's look at a picture. Each could
hold the start, each had its own timers, and most failures came from these steps meeting each other, not from the pose
model. v0.96.0 put a posture decision in front of placement. With the sun behind the patient it never ended, so she
waited, silent, for 48 s. The opening was judged on one run at a time: there was no number for "how long until the
exercise starts" across the real recordings.

A real physio isn't like that. They glance, see what this exercise needs ("I can see your shoulder and there's room
for the arm"), start, and adjust as the patient moves. Their intelligence shows in asking for nothing else.

### The rule

**Leena's intelligence advises; it never blocks.** Only two things may hold the start of an exercise:

1. **The footing:** the camera can't measure this exercise yet. This means the joints its angle is worked out from
   are not seen, are too small, or there's no room for the movement (`lib/positioning/measurable.ts`). It says what is
   missing, and it ends the moment that is fixed.
2. **Safety:** a possible fall, or the stop signal. The patient answers; Leena never decides for them.

Everything else is advice. That covers the profile, the stand offer, the room and the light, her look at a picture,
the coaching spec and plan, and better framing ("a little further back"). Advice shapes what she says. It never
holds the reps, and any step that still has to wait (the calibration, the intro) has a time limit and carries on
when it runs out.

### The layers

| Layer | What | May hold the start? |
|---|---|---|
| 1. Footing | Can the camera measure this exercise from here (measurable.ts, then the tracker's steady 1.5 s) | Yes, until measurable |
| Safety | Fall check, stop signal | Yes, until answered |
| 2. Understanding | The Brief, the coaching spec and plan, the profile, her look, the stand offer, the light | No: words only |
| 3. Coaching as it goes | Corrections, encouragement, adjustments while the patient moves | No |

### Where the start can still be held today, and for how long

| Hold | Limit |
|---|---|
| Placement (footing) | Until measurable. Framing complaints no longer hold once it is (v0.98.0) |
| The arm calibration | Its own steps' limits, and since v0.99.0 the start budget: 90 s per exercise, then the usual settings |
| The station's spoken scan | Its own limits, and the start budget: 30 s, then it ends with what it has |
| After calibration | Closing line 20 s and the intro 25 s at most, and the start budget: 45 s |
| All of these together | The start budget: 120 s per exercise, counted only while placed and safe (v0.99.0) |
| Someone else in view at placement (person lock) | 20 s, or once they're alone |
| Fall check, stop signal | Until answered (safety) |

### How it is measured

- **Recordings:** `lib/testing/openingScorecard.test.ts` replays every saved recording. For each one it gives when
  the exercise could first be measured, when the opening placed the patient, when the live session did, and the lines
  said before. Placement must follow "measurable" within 4 s, and never come more than 2 s later than the live
  session. Every opening change is run against it before its PR, and the table goes in the PR.
- **Real runs:** each session's log has a START line: camera on to placed, placed to reps open, total.
- **Next (A5):** count the lines that weren't needed and Leena contradicting herself, from real runs' logs.

### The plan

| Step | What | Status |
|---|---|---|
| A1 | The rule written down. The footing check (`measurable.ts`), with framing complaints turned into advice. The first look's "too close" no longer holds a measurable patient. The opening scorecard. The START log line | v0.98.0 |
| A2 | A start budget (`lib/conductor/startBudget.ts`): every hold above reports to one place with its limit, counted only while placed and safe; anything over it is released (the calibration ends with the usual settings, recorded as "time"; the scan ends; the reps open) and logged (START lines, with what held each exercise's start). Still to do: the scorecard past placement, which needs the calibration driven outside SessionRunner so it can be replayed | v0.99.0 |
| A3 | Calibration learned from the first reps instead of a separate check (rest, reach and form references from reps 1-2, with the same guardrails). This changes what the physio sees on the result, so it needs the owner's decision first | Owner's decision |
| A4 | Advice said once, after the start, at a quiet moment, and only when it would make the measuring better ("if you can move back a little, I'll see your raised arm better") | After A2 |
| A5 | Scoring Leena's words on real runs: unneeded lines, contradictions, time to start; shown on the Coaching scoreboard | After A4 |
| P1 | A positioning spec per exercise (`lib/positioning/positioningSpec.ts`, `positioning_specs`): the floor the measurement needs (locked, in code), and what the clinic adds: more points that must be in the picture, the room above the target, the joint score, the edge margin, the arm size, framing as advice or a rule. Defaults are the rules before it (the opening scorecard is unchanged). A station is placed once for the strictest of its exercises (`mergePositioning`). Edited under each exercise's coaching spec | v0.100.0 |
| P2 | Try a spec on the saved recordings before saving it (`lib/positioning/specTrial.ts`, "Try it on the saved recordings" in the positioning panel: up to 30 of the movement's Library recordings replayed in the browser through the real opening, under the saved spec and the edited one; how many place later, never, or earlier) | v0.101.0 |
| P3 | Per-exercise calibration in the spec (run the quick check or not, its rest step) and Leena's placing words from the spec | After P2 |

## Part 8. One set-up, tied together before the camera starts (2026-12-13)

The owner: "I need all the pieces to be tied together … whenever the session starts, we have all the necessary
information for the calibration to happen and user positioning to happen."

What Leena already knows before Begin: each exercise's positioning spec (Part 7 P1), the station plan (which way to
face, seated or standing), the patient's profile (mobility, aids, precautions, communication), the protocol, and her
looks at the room. Three gaps remained:

1. **Nothing is remembered between sessions.** Every session learns the patient's arms, references and set-up from
   scratch, though most patients use the same chair, room and camera each time.
2. **The pieces are not combined into one set-up plan before the camera turns on.** Each part (the stand question,
   placement, the quick check, the look) decides on its own, at its own moment.
3. **Calibration cannot be replayed**, so the opening scorecard can't say whether a change to it helps.

| Step | What | When |
|---|---|---|
| M1 | The set-up memory (`lib/setup/setupMemory.ts`, `session_results.setup_memory`): each run saves each arm's check (outcome, range, rest, the 3D form references), each station's body at rest (size, facing, posture, build) and the room from her look. The next session (within `MEMORY_DAYS` 60) says how they were set up last time with the camera line (advice); the first arm check is the brief one when that arm was learned last time and the body matches; an arm today's check learned no references for takes last session's, only for a matching body. Never skips a check, changes a target or what counts | v0.102.0 |
| M2 | One set-up plan before Begin (`lib/setup/setupPlan.ts`): each position in the order it is done, with its posture (the profile and memory decide "either"; a patient who can't stand sits), how far back (`metresFor`, from what must fit), what must be in the picture (coverage and the spec's points), the seat (profile, then her last look), the room's fixes from her last look, aids and helpers. Shown as the welcome screen's "Before you start" (it was one fixed list for every session), the first position said as the camera comes on, SETUP log lines at Begin. Placement uses the same merged set-up per station (`planSetup`); the plan is advice and holds nothing | v0.103.0 |
| M3 | Calibration replayable (`lib/testing/calibrationReplay.ts`, `calibrationScorecard.test.ts`): the real `ReachCheck` on a recording's frames, through the replay's steps (`replay` `onFrame`) and the same per-frame sample as the session (`lib/session/reachSample.ts`, moved out of SessionRunner), with a pretend voice. Two columns: the rules alone (the brief check, asked at once) and the full talking (explanation and demonstration first); older recordings' patients followed older words, so read the full column for timing only. Over the 35 arm recordings, rules alone: 19 learned, 7 standard, 4 no lift, 5 never started (never placed and calibrated). Not replayed: the rest step retaking the baseline live, Leena's look and stuck moves, the start budget | v0.104.0 |
