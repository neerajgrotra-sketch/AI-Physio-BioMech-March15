# Graded reps: meeting each patient where they are

Status: **design, for the owner's approval.** Nothing here is built yet. Steps and PRs are at the end.

## Why

The owner, on 29 Dec 2026, after run A-38ECBED2:

> "We need to be mindful of the patients who may not do a fuller rep that is why coach needs to be smart to be able to
> assess how the patient is doing and encourage and accept to get the best outcome. It cannot be a yes or no and this
> intelligence is missing for all the exercises … have we defined what happens if patient cannot meet the required
> requirements? Why is coach not learning in real time and then modifying as it goes along and then give physio the
> proper update?"

In that run, every side bend "miss" was an honest reach with the arm arched over the head, just not as high as the line.
It was scored the same as doing nothing. Leena kept shaking her head and repeating "reach your arm up and over your
head" while the patient was doing exactly that.

## What exists today, and the gap

Today Leena adapts in pieces:

| What | Where | Limits |
|---|---|---|
| A lift that stalls short: the target is lowered to where they reached, and the rep counts | `lib/coaching/struggle.ts` | Arm raises and knee straightening only; twice an exercise; never under the clinic's floor (75%) |
| Below that floor: a breather, then fewer reps, then moving on | same | — |
| Side bend lean target eased after near misses | `lib/exercises/sideBendFlow.ts` | Side bends only |
| Arm-over-head line eased | same | Once, 0.55 → 0.4, never lower |
| Each adjustment written into the physio's report | `brainRef.adaptations` | A list of events, not an assessment |

The gaps:

1. **Pass or fail.** A rep counts or is "missed". There's no "good effort, partly there".
2. **Only height adapts.** Form rules (arm over the head, both arms together, the hold's length, the body still) never
   do, and today's misses came from them. Curls, knee raises and sit-to-stand don't adapt at all.
3. **It stops adapting too early.** Two eases, then nothing. Leena never settles on "this is where this patient is
   today".
4. **It forgets.** Every session starts from the physio's numbers again.
5. **The physio gets a log, not an assessment.** They need "prescribed X, managed Y, improving, suggest Z".

## Principles

1. **The physio is in charge.** Leena adapts only inside limits the physio set. She never asks for more than the goal
   and never accepts less than the floor.
2. **Safety is never graded.** Pain, the stop signal, a fall risk, someone else in view and a safety precaution keep
   their present rules. Grading is only about how much, and how well.
3. **Every honest attempt is recognised.** A partial rep counts, is recorded as partial, and is encouraged as progress.
4. **Leena coaches from where the patient is**, one step toward the goal, not from the goal down.
5. **One approach for every exercise**, defined in each movement file (`lib/exercises/movements/*.ts`), so a new
   exercise gets it by filling in its criteria. Nothing is hard-coded per exercise in the session screen.
6. **Everything is explainable to the physio**: what was asked, what was done, what Leena changed and why.

## The three levels (set by the physio, per exercise)

| Level | Meaning | Default |
|---|---|---|
| **Goal** | The full rep: today's prescription | The physio's target |
| **Acceptable** | A partial rep that still counts | 80% of the goal |
| **Floor** | The least that counts at all | 60% of the goal |

Percentages are of the way from rest to the goal, the way the struggle watch measures today. For a knee, that's from
bent at 90°; for an arm, from hanging down. A hold's levels are a share of its time. Each criterion below has its own
levels where a percentage doesn't fit.

## Grading a rep

Each attempt is judged on each of its criteria, and each criterion gets one grade:

| Grade | Meaning | Counts? | Leena |
|---|---|---|---|
| **Full** | At or past the goal | Yes | Praise |
| **Partial** | Between floor and goal | Yes, marked partial | Encourages what they did, and one step more: "Good, that's further than last time" |
| **Not yet** | Under the floor | No, but it's not called a failure | Reassures, says what to try, offers a breather |
| **Unsafe** | A safety rule | No | The present safety handling, unchanged |

The rep's grade is its lowest criterion. A rep with full depth and a partial hold is partial.

Criteria are of three kinds:

- **Amount** (depth, height, reach, hold time): graded by the three levels.
- **Form** (arm position, both arms together, the arm out to the side, a bent elbow): graded by description. Full is the
  correct form; partial is a recognisable attempt; not yet is not doing it.
- **Compensation** (leaning, the other arm joining in): partial within a looser allowance, with a cue; past it, not
  yet. A compensation the physio marks as a **must** (for example leaning back on a standing knee raise, a balance
  risk) is never partial.

## The patient's working level, learned as they go

- After the first **3 attempts**, Leena has a working level for each amount criterion: the middle of the best values of
  the last 5 attempts.
- She coaches toward **one step above the working level** (10% of the remaining way to the goal), never above the goal
  and never below the floor. If they reach it, the step moves up; if they don't, she stays and encourages, and doesn't
  keep repeating a correction they can't meet.
- A form criterion the patient keeps meeting only partly (3 in a row) stops being corrected each rep. Leena says it
  once more, kindly, and from then on praises the partial form, mentioning the fuller form now and then (at most every
  3rd rep).
- Fatigue shows as the working level dropping late in a set. Leena then offers a breather or fewer reps (the present
  struggle steps, which this folds in) rather than more corrections.
- None of this changes the physio's prescription. It's Leena's working note for this session, and it's reported.

## What Leena says, by grade

Lines come from each movement's file, as today, grouped by grade:

- **Full:** praise and the count ("Lovely, that's 4").
- **Partial:** the count, what was good, and at most one small step ("That counts. Your reach is getting further.
  If it's comfortable, see if your hand can go a little higher next time").
- **Not yet:** no "no", no head shake. One instruction, then the breather offer after 2 in a row ("That's okay. Let's
  try once more; lean just as far as is comfortable").
- **Never** a line asking for what the patient is already doing. The run's "reach your right arm up and over your head"
  said to an arm already over the head is the example.

## Each movement's criteria (proposed defaults)

| Movement (exercises) | Criterion | Kind | Full | Partial | Not yet |
|---|---|---|---|---|---|
| **Arm Raise** (right, left, both, alternating) | Height | Amount | Goal | 60-100% | < 60% |
| | Hold | Amount | Whole hold | 60-100% of it | < 60% |
| | In front, not out to the side | Form | In front | Up to 15° beyond the allowance | Further |
| | Straight elbow | Form | Straight | Slightly bent | Bent |
| | Other arm still (one arm) | Compensation | Still | Within 1.5× allowance | Past it |
| | Both arms together (both) | Form | Together | Far arm at least half way | One arm |
| | Body upright | Compensation | Upright | Within 1.5× allowance | Past it |
| **Arm Out** (right, left, both) | as Arm Raise, with "out to the side, not in front" | | | | |
| **Knee Straightening** (right, left, both) | Straightness | Amount | Goal | 60-100% | < 60% |
| | Hold | Amount | Whole hold | 60-100% | < 60% |
| | Both legs together (both) | Form | Together | The other at least half way | One leg |
| | Sitting back | Compensation | Upright | Within 1.5× allowance | Past it |
| **Side Bend** (right, left, alternating) | Lean | Amount | Goal | 60-100% | < 60% |
| | Hold | Amount | Whole hold | 60-100% | < 60% |
| | Arm over the head | Form | Over the head (today's line) | Arched over toward the lean, or above the shoulder | Below the shoulder |
| **Sit to Stand** | Standing up | Amount | Full standing | Most of the way | Under the floor |
| | Hold | Amount | Whole hold | 60-100% | < 60% |
| | Both legs | Form | Even | Uneven | — |
| | Hands pushing | Compensation | No hands | Hands, if the physio allows | — (the physio's choice) |
| **Bicep Curl** (right, left, both) | Curl | Amount | Goal | 60-100% | < 60% |
| | Hold | Amount | Whole hold | 60-100% | < 60% |
| | Both arms together (both) | Form | Together | Far arm at least half way | One arm |
| | Body still | Compensation | Still | Within 1.5× allowance | Past it |
| **Knee Raise** (right, left) | Height | Amount | Goal | 60-100% | < 60% |
| | Hold | Amount | Whole hold | 60-100% | < 60% |
| | Leaning back | Compensation, **must** by default | Upright | — | Past the allowance (a balance risk) |

The side bend's arm settles the question from run A-38ECBED2. An arm arched over the head toward the lean (measured in
that run: the hand 0.25-0.38 torso lengths above the nose and 0.20-0.27 past it) is a partial rep. It counts, Leena
encourages a fuller reach, and the physio sees how often it happened.

## Carrying over between sessions

- Each patient's working level per exercise is saved at the end of a session: a new table, `patient_exercise_levels`,
  with patient, exercise, criterion, working level, grades, session and date. It's a dated migration in
  `supabase/migrations/`. It holds only numbers and grades, no video or names.
- The next session starts Leena's coaching from that working level (still inside the physio's floor and goal), so a
  patient who reached 80% last time isn't pushed to 100% from the first rep.
- If the working level falls between sessions by more than 15%, the physio is flagged (pain, a setback).

## What the physio sees

Per exercise, at the top of the session review:

- **Prescribed:** the goal, and the reps.
- **Achieved:** reps full / partial / not yet, and the best and typical values for each amount criterion.
- **Working level** today, and its trend over the last sessions (a small line).
- **What Leena adapted**, in plain words, with the reason.
- **A suggestion**, worded as a suggestion, never applied by itself:
  - "Consistently partial at about 75%: consider an acceptable target of 75%."
  - "Full on every rep for 3 sessions: ready to progress."
  - "Not yet on most reps: review the exercise with the patient."
  - "Working level dropped 20% since last session: check for pain."

## The physio's controls

In each exercise's settings (the Coach Lab groups as today), all optional, with the defaults above:

- Acceptable and floor, as a percentage of the goal (or per criterion).
- Which criteria are **must** (never partial).
- Whether Leena may adapt at all (off: today's pass or fail, for exercises the physio wants judged strictly).
- Whether to start from last session's working level.

## What this replaces

The struggle watch's eases, the side bend's target and arm eases, the fewer-reps and move-on steps all become parts of
this one approach. Their settings carry over: the clinic's `easeFloorPct` becomes the floor. Replays of the saved
recordings will show partial reps where they now show misses, and each change is checked against the recording, and the
video where there is one, before being accepted.

## Steps (one PR each, merged when the owner says)

1. **This design**, approved, with the owner's answers to the questions below.
2. **The grading core** (pure, no screen): criteria from the movement files, grades per rep, the working level. Proven
   on every saved recording. Partial reps count.
3. **Words by grade**: Leena's lines and gestures follow the grades. No more "no" for a partial rep, and no correction
   for what the patient is already doing.
4. **Carry-over and the physio's assessment**: the migration, the saved levels, the review page's assessment and
   suggestions.
5. **The physio's controls** in the exercise settings.

## Questions for the owner

1. Are the default levels right: acceptable 80%, floor 60%, a hold at 60%?
2. Should a partial rep count toward the reps prescribed (as proposed), or only be recorded and an extra rep asked for?
3. Which compensations should be **must** by default? Proposed: leaning back on the standing knee raise only.
4. Should the next session start from the last working level by default, or from the physio's goal every time?
5. Should Leena tell the patient when a rep was partial ("that one counts"), or only praise it?
