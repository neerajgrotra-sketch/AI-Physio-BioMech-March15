# Exercise matrix

Generated from the movement files by `npm run matrix` (lib/exercises/behaviours.ts). Don't edit it by hand: change
the movement's `behaviours`, then run it. behaviours.test.ts fails when this file is out of date, and when a
declaration disagrees with what the code does. Background, and how it was first worked out: docs/EXERCISE_AUDIT.md.

✅ works, seen in the owner's live runs · 🟢 works, proven on recordings or tests only · 🟡 unreliable · ❌ missing · — doesn't apply

Offered: whether the protocol builder offers it (lib/library/notReady.ts: held back by hand, or missing one of the owner's must-haves: Demonstrates, Wrong side caught, Reps graded, Head shake with corrections).

| Exercise | Offered | Demonstrates | Turns to show | Wrong side caught | Both sides together | Head shake with corrections | Resting caught | Reps graded | Camera can see it |
|---|---|---|---|---|---|---|---|---|---|
| Arm Raise, right | yes | ✅ | ✅ | ✅ | — | ✅ | — | ✅ | ✅ |
| Arm Raise, left | yes | ✅ | ✅ | ✅ | — | ✅ | — | ✅ | ✅ |
| Arm Raise, both sides | yes | ✅ | ✅ | — | ✅ | ✅ | — | ✅ | 🟡 |
| Arm Raise Right and Left | yes | ✅ | ✅ | 🟢 | — | ✅ | — | 🟢 | ✅ |
| Arm Out, right | yes | ✅ | ❌ | ✅ | — | ✅ | — | ✅ | ✅ |
| Arm Out, left | yes | ✅ | ❌ | ✅ | — | ✅ | — | ✅ | ✅ |
| Arm Out, both sides | yes | ✅ | ❌ | — | ✅ | ✅ | — | ✅ | ✅ |
| Knee Straightening, right | yes | ✅ | 🟢 | 🟢 | — | 🟢 | ✅ | ✅ | 🟡 |
| Knee Straightening, left | yes | ✅ | 🟢 | 🟢 | — | 🟢 | ✅ | ✅ | 🟡 |
| Knee Straightening, both sides | yes | ✅ | ❌ | — | 🟢 | 🟢 | 🟢 | 🟢 | 🟡 |
| Side Bend, right | yes | ✅ | ❌ | ✅ | — | ✅ | — | 🟢 | ✅ |
| Side Bend, left | yes | ✅ | ❌ | ✅ | — | ✅ | — | 🟢 | ✅ |
| Side Bend, right and left in turn | yes | ✅ | ❌ | ✅ | — | ✅ | — | 🟢 | ✅ |
| Sit to Stand, both sides | yes | ✅ | ❌ | — | ❌ | 🟢 | — | 🟢 | ✅ |
| Right Bicep Curl | yes | ✅ | 🟢 | 🟢 | — | 🟢 | ✅ | ✅ | 🟡 |
| Left Bicep Curl | yes | ✅ | 🟢 | 🟢 | — | 🟢 | ✅ | ✅ | 🟡 |
| Both Arms Bicep Curl | **no** | ✅ | ❌ | — | ❌ | ❌ | 🟢 | 🟢 | 🟡 |
| Right Knee Raise | yes | ✅ | 🟢 | 🟢 | — | 🟢 | — | 🟢 | 🟡 |
| Left Knee Raise | yes | ✅ | 🟢 | 🟢 | — | 🟢 | — | 🟢 | 🟡 |
| Mini Squat | yes | 🟢 | ❌ | — | ❌ | 🟢 | ❌ | 🟢 | 🟡 |
| Right Knee to Elbow | yes | 🟢 | ❌ | 🟢 | — | 🟢 | ❌ | 🟢 | 🟡 |
| Left Knee to Elbow | yes | 🟢 | ❌ | 🟢 | — | 🟢 | ❌ | 🟢 | 🟡 |
| Elbow to Knee Right and Left | yes | 🟢 | ❌ | 🟢 | — | 🟢 | ❌ | 🟢 | 🟡 |

## Why

- **Arm Raise, one side**
  - Turns to show ✅, live: walks round the patient
  - Both sides together —: one side: there's no second side to keep together
  - Resting caught —: it starts from the arm hanging, so nothing starts bent
  - Camera can see it ✅, live: side on
- **Arm Raise, both sides**
  - Turns to show ✅, live: walks round the patient
  - Wrong side caught —: both sides move: there's no wrong side
  - Both sides together ✅, live: one arm only
  - Resting caught —: it starts from the arm hanging, so nothing starts bent
  - Camera can see it 🟡, live: side on, the far arm hides behind the body
- **Arm Raise, alternating**
  - Turns to show ✅, live: walks round the patient
  - Wrong side caught 🟢, tests: the side in turn
  - Both sides together —: one side: there's no second side to keep together
  - Resting caught —: it starts from the arm hanging, so nothing starts bent
  - Reps graded 🟢, recordings: v0.171.0: judged only, the side in turn keeps its own target; Test 004's 90% rep counted partial
  - Camera can see it ✅, live: side on
- **Arm Out, one side**
  - Turns to show ❌: she faces the patient throughout (it reads best from the front) and doesn't walk round
  - Both sides together —: one side: there's no second side to keep together
  - Resting caught —: it starts from the arm hanging, so nothing starts bent
  - Camera can see it ✅, live: from the front
- **Arm Out, both sides**
  - Turns to show ❌: she faces the patient throughout (it reads best from the front) and doesn't walk round
  - Wrong side caught —: both sides move: there's no wrong side
  - Both sides together ✅, live: one arm only
  - Resting caught —: it starts from the arm hanging, so nothing starts bent
  - Camera can see it ✅, live: from the front
- **Knee Straightening, one side**
  - Turns to show 🟢, tests: new in v0.167.3: starts facing, turns side on
  - Wrong side caught 🟢, recordings: v0.168.0: the far leg up while this one is down (FarLegWatch); caught in Test 004 and an earlier run, nothing called in the ten others
  - Both sides together —: one side: there's no second side to keep together
  - Head shake with corrections 🟢, recordings: with the wrong-leg call (v0.168.0)
  - Camera can see it 🟡, live: side on, the far leg is hidden
- **Knee Straightening, both sides**
  - Turns to show ❌: a both-sides exercise: she stays side on
  - Wrong side caught —: both sides move: there's no wrong side
  - Both sides together 🟢, recordings: v0.171.0: one leg well short over a second (OneLegWatch); Test 005's one-leg try named, nothing on a clean run
  - Head shake with corrections 🟢, recordings: with the one-leg call
  - Camera can see it 🟡, live: side on, the far leg is hidden
- **Side Bend, one side**
  - Turns to show ❌: she faces the patient throughout (it reads best from the front) and doesn't walk round
  - Wrong side caught ✅, live: leaning the wrong way
  - Both sides together —: one side: there's no second side to keep together
  - Resting caught —: it starts standing straight
  - Reps graded 🟢, recordings: v0.171.0: judged only, the side bend flow eases the target; Test 005's eased rep graded partial
  - Camera can see it ✅, live: from the front
- **Side Bend, alternating**
  - Turns to show ❌: she faces the patient throughout (it reads best from the front) and doesn't walk round
  - Wrong side caught ✅, live: leaning the wrong way, the side in turn
  - Both sides together —: one side: there's no second side to keep together
  - Resting caught —: it starts standing straight
  - Reps graded 🟢, recordings: v0.171.0: judged only, the side bend flow eases the target; Test 005's eased rep graded partial
  - Camera can see it ✅, live: from the front
- **Sit to Stand, both sides**
  - Turns to show ❌: a both-sides exercise: she stays side on
  - Wrong side caught —: both sides move: there's no wrong side
  - Both sides together ❌: standing up on one leg isn't judged
  - Head shake with corrections 🟢, recordings: v0.168.0: a dip while standing is called out (sit all the way down); other faults are still words only
  - Resting caught —: it starts seated
  - Reps graded 🟢, recordings: v0.171.0: how far up from the seat; a half stand is graded partial, never counted
  - Camera can see it ✅, live: side on
- **Bicep Curl, one side**
  - Turns to show 🟢, tests: new in v0.167.3: starts facing, turns side on
  - Wrong side caught 🟢, recordings: new in v0.167.3: the far hand curled up near the shoulder
  - Both sides together —: one side: there's no second side to keep together
  - Head shake with corrections 🟢, recordings: the wrong arm only; a swinging body is missed after the rep, without a shake
  - Camera can see it 🟡, live: side on, the far arm is hidden while it hangs and flickers while it curls
- **Bicep Curl, both sides**
  - Turns to show ❌: a both-sides exercise: she stays side on
  - Wrong side caught —: both sides move: there's no wrong side
  - Both sides together ❌: side on the far arm is hidden: one arm curling alone isn't caught (Test 002)
  - Head shake with corrections ❌: no shaking correction
  - Camera can see it 🟡, live: side on, the far arm is hidden
- **Knee Raise, one side**
  - Turns to show 🟢, tests: new in v0.167.3: starts facing, turns side on
  - Wrong side caught 🟢, recordings: the other knee, seen when it lifts out from behind (v0.170.0)
  - Both sides together —: one side: there's no second side to keep together
  - Resting caught —: it starts standing, the leg down
  - Reps graded 🟢, tests: run once per side
  - Camera can see it 🟡, live: side on, the far leg is hidden
- **Mini Squat, both sides**
  - Demonstrates 🟢, tests: new in v0.174.0: Leena's figure is the mini-squat move
  - Turns to show ❌: a both-sides exercise: she stays side on
  - Wrong side caught —: both sides move: there's no wrong side
  - Both sides together ❌: side on, the far knee is behind the near one: one knee lagging isn't judged
  - Head shake with corrections 🟢, tests: leaning far forward at the bottom: chest up, with the head shake
  - Resting caught ❌: it starts standing; a patient already bent isn't asked to stand tall first
  - Reps graded 🟢, tests: how far the knees bend, against the target
  - Camera can see it 🟡, tests: side on; not yet seen live
- **Elbow to Knee, one side**
  - Demonstrates 🟢, tests: new in v0.175.0: the elbow-to-knee move
  - Turns to show ❌: she faces the patient throughout (it reads best from the front) and doesn't walk round
  - Wrong side caught 🟢, tests: the other knee coming up to the other elbow
  - Both sides together —: one side: there's no second side to keep together
  - Head shake with corrections 🟢, tests: hands dropped from behind the head
  - Resting caught ❌: it starts standing; not checked before the first rep
  - Reps graded 🟢, tests: how close the knee comes, against the target
  - Camera can see it 🟡, tests: facing; not yet seen live
- **Elbow to Knee, alternating**
  - Demonstrates 🟢, tests: new in v0.175.0: the elbow-to-knee move
  - Turns to show ❌: she faces the patient throughout (it reads best from the front) and doesn't walk round
  - Wrong side caught 🟢, tests: the side in turn
  - Both sides together —: one side: there's no second side to keep together
  - Head shake with corrections 🟢, tests: hands dropped from behind the head
  - Resting caught ❌: it starts standing; not checked before the first rep
  - Reps graded 🟢, tests: judged only, the side in turn keeps its own target
  - Camera can see it 🟡, tests: facing; not yet seen live
