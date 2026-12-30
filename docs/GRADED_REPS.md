# Graded reps: meeting each patient where they are

Status: **design, for the owner's approval.** Nothing here is built yet. Steps and PRs are at the end.

Every number and choice below is a **setting** (listed in full under [Settings](#settings)), so the coach's behaviour
can be tried and tuned in the Coach Lab, and previewed on saved recordings, without a code change. The owner, on
30 Dec: "I think these needs to be actual settings that we can play around with in how the coach behaves."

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

| Level | Meaning | Default (setting) |
|---|---|---|
| **Goal** | The full rep: today's prescription | The physio's target |
| **Acceptable** | A partial rep at this level or above is "nearly there" in Leena's words and the physio's review | 80% of the goal (`gradeAcceptablePct`) |
| **Floor** | The least that counts at all | 60% of the goal (`gradeFloorPct`) |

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

- After the first **3 attempts** (`gradeLearnAfter`), Leena has a working level for each amount criterion: the middle
  of the best values of the last 5 attempts (`gradeLearnWindow`).
- She coaches toward **one step above the working level** (10% of the remaining way to the goal, `gradeStepPct`),
  never above the goal and never below the floor. If they reach it, the step moves up; if they don't, she stays and encourages, and doesn't
  keep repeating a correction they can't meet.
- A form criterion the patient keeps meeting only partly (3 in a row, `gradeQuietAfter`) stops being corrected each
  rep. Leena says it once more, kindly, and from then on praises the partial form, mentioning the fuller form now and
  then (at most every 3rd rep, `gradeRemindEvery`).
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
- If the working level falls between sessions by more than 15% (`gradeDropFlagPct`), the physio is flagged (pain, a
  setback).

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

## Settings

Built the way the Coach Lab already works (`lib/coach/coachSettings.ts`): each setting has a default, limits and a help
line; only values that differ from the defaults are saved, so a later change of default still reaches everyone who
didn't change it. Each recording keeps the settings it ran with, so a replay judges a session exactly as it ran.

Three layers, each overriding the one above it:

1. **Clinic-wide**: the Coach Lab, a new group "Meeting the patient where they are".
2. **Per exercise**: the exercise's settings, set by the physio (the form settings carried in the prescription, as the
   side bend's arm line is today).
3. **Per criterion**: where a percentage doesn't fit (for example what counts as a partial arm over the head).

"Preview" says whether the Coach Lab's **Try on recordings** can show the change on saved sessions (it replays them with
the new value and lists what differs). Settings that change only Leena's words, or the next session, show in a live run
and are marked so, as voice-only settings are today.

### Clinic-wide (Coach Lab)

| Setting | What it does | Default | Range | Preview |
|---|---|---|---|---|
| `gradeOn` | Grading on; off is today's pass or fail | On | On / off | Yes |
| `gradeAcceptablePct` | "Nearly there": at or above this share of the goal | 80% | 50-100% | Yes |
| `gradeFloorPct` | The least that counts, as a share of the goal (replaces `easeFloorPct`) | 60% | 30-100% | Yes |
| `gradeHoldFloorPct` | The least of the hold's time that counts | 60% | 30-100% | Yes |
| `gradeCompLoose` | How much looser than the allowance a compensation may be and still be partial | 1.5× | 1-3× | Yes |
| `gradePartialCounts` | A partial rep counts toward the prescribed reps (off: recorded, and an extra rep asked for) | On | On / off | Yes |
| `gradeExtraMax` | With partial reps not counting: the most extra reps asked for | 2 | 0-5 | Yes |
| `gradeLearnAfter` | Attempts before Leena sets a working level | 3 | 1-10 | Yes |
| `gradeLearnWindow` | Recent attempts the working level is taken from | 5 | 3-10 | Yes |
| `gradeStepPct` | The step above the working level Leena coaches toward, as a share of the way left to the goal | 10% | 0-50% | Yes |
| `gradeQuietAfter` | Partial form this many times in a row: stop correcting it every rep | 3 | 1-10 | Live only |
| `gradeRemindEvery` | After that, mention the fuller form at most every this many reps | 3 | 0 (never) - 10 | Live only |
| `gradeNotYetBreather` | "Not yet" this many times in a row: offer a breather | 2 | 1-5 | Yes |
| `gradeTellPartial` | Tell the patient a rep was partial ("That one counts"), or only praise it | Tell | Tell / praise only | Live only |
| `gradeFatigueDropPct` | The working level falling this much late in a set: offer a breather or fewer reps | 15% | 5-50% | Yes |
| `gradeCarryOver` | The next session starts from the last working level (off: from the goal every time) | On | On / off | Live only |
| `gradeDropFlagPct` | A working level this much lower than last session's flags the physio | 15% | 5-50% | Live only |
| `gradeSuggestAfter` | Sessions in a row before the review suggests progressing or lowering a target | 3 | 1-10 | Live only |

The present struggle settings (stall time, the breather's length, fewer reps after, move on after) stay as they are and
become this approach's steps for "not yet". The side bend's arm line and floor (`armOverLine`, `armOverFloor`) become the
side bend arm criterion's full and partial levels.

### Per exercise (the physio)

| Setting | What it does | Default |
|---|---|---|
| Acceptable, floor, hold floor | The clinic-wide values for this exercise only | The clinic's |
| Must criteria | Criteria that are never partial (all or nothing) | Leaning back on the standing knee raise |
| Judge strictly | Today's pass or fail for this exercise | Off |
| Start from last time | Overrides `gradeCarryOver` for this exercise | The clinic's |

### Per criterion (where a percentage doesn't fit)

| Movement | Criterion | Setting | Default |
|---|---|---|---|
| Side Bend | Arm over the head | Full: the hand above the nose by | 0.55 torso lengths (today's `armOverLine`) |
| | | Partial: arched over, the hand above the nose by at least | 0.15 |
| | | … and past it toward the lean by at least | 0.12 |
| | | Partial also: above the shoulder | On |
| Arm Raise / Arm Out | Out to the side / in front | Partial up to this much past the allowance | 15° |
| | Straight elbow | Partial up to this bend | 25° |
| Both-sides exercises | Together | Partial: the other side at least this share of the way | 50% |
| Sit to Stand | Hands pushing | Allowed as partial | On |

## What this replaces

The struggle watch's eases, the side bend's target and arm eases, the fewer-reps and move-on steps all become parts of
this one approach. Their settings carry over: the clinic's `easeFloorPct` becomes the floor. Replays of the saved
recordings will show partial reps where they now show misses, and each change is checked against the recording, and the
video where there is one, before being accepted.

## Steps (one PR each, merged when the owner says)

1. **This design**, approved.
2. **The grading core and its settings** (pure, no screen): criteria from the movement files, grades per rep, the
   working level, and the clinic-wide and per-criterion settings in the Coach Lab with **Try on recordings**, so they can
   be tried from the first working version. Proven on every saved recording. Partial reps count.
3. **Words by grade**: Leena's lines and gestures follow the grades and their settings. No more "no" for a partial rep,
   and no correction for what the patient is already doing.
4. **Carry-over and the physio's assessment**: the migration, the saved levels, the review page's assessment and
   suggestions, and their settings.
5. **The physio's per-exercise settings** in the exercise settings.

## The owner's questions, now settings

The five open questions are settings with proposed defaults, to be tried rather than decided up front:

| Question | Setting | Default |
|---|---|---|
| Are 80% acceptable, 60% floor and a 60% hold right? | `gradeAcceptablePct`, `gradeFloorPct`, `gradeHoldFloorPct` | 80%, 60%, 60% |
| Does a partial rep count toward the reps, or ask for an extra one? | `gradePartialCounts`, `gradeExtraMax` | Counts |
| Which compensations are never partial? | Per exercise: must criteria | Leaning back on the knee raise |
| Start the next session from the last working level, or the goal? | `gradeCarryOver` | Last working level |
| Tell the patient a rep was partial, or only praise? | `gradeTellPartial` | Tell |
