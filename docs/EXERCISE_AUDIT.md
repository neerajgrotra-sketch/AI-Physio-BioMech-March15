# Exercise audit: every exercise against every coach behaviour

Written 31 Dec 2026, at v0.167.3. The owner asked for it after Test 003: "we keep fixing things that should have been
done by now as part of the delivery engine".

This is the starting state of the contract described at the end. Each cell comes from the code as it stands:
- the movement files in `lib/exercises/movements`;
- the live checks in `components/session/SessionRunner.tsx` and `lib/coaching/repCoach.ts`;
- the guide in `lib/session/guideFrame.ts`.

The evidence columns come from the owner's own runs: 39 session logs and their recordings. They live on the
developer's machine, never in the repository.

## Key

| Mark | Meaning |
|---|---|
| ✅ | Built, and seen working in the owner's live runs |
| 🟢 | Built, proven only on recordings or tests, not yet seen live |
| 🟡 | Partly there, or unreliable (the note says why) |
| ❌ | Missing |
| — | Doesn't apply to this exercise |

## The matrix

**Live runs** counts the owner's recorded runs of the exercise. **Set-up** is the median time from the exercise starting
to the reps opening, with the longest in brackets.

| Exercise | Live runs | Set-up | Demonstrates | Turns to show | Wrong side caught | Both sides together | Head shake with corrections | Resting caught | Reps graded | Camera can see it |
|---|---|---|---|---|---|---|---|---|---|---|
| Right Arm Raise | 17+ | 7 s (26) | ✅ | ✅ walks round | ✅ | — | ✅ | — | ✅ | ✅ side on |
| Left Arm Raise | 12+ | 9 s (25) | ✅ | ✅ walks round | ✅ | — | ✅ | — | ✅ | ✅ side on |
| Both Arms Raise | 10 | 1 s (24) | ✅ | ✅ walks round | — | ✅ one arm only | ✅ | — | ✅ | 🟡 far arm hidden side on |
| Arm Raise Right and Left | 3+ | 1 s (1) | ✅ | ✅ walks round | 🟢 | — | ✅ | — | ❌ | ✅ |
| Right Arm Out | 10+ | 15 s (21) | ✅ | 🟡 faces you only | ✅ | — | ✅ | — | ✅ | ✅ front |
| Left Arm Out | 11+ | 79 s (79) | ✅ | 🟡 faces you only | ✅ | — | ✅ | — | ✅ | ✅ front |
| Both Arms Out | 10+ | 8 s (18) | ✅ | 🟡 faces you only | — | ✅ one arm only | ✅ | — | ✅ | ✅ front |
| Right Leg Straighten | 8 | **78 s (184)** | ✅ | 🟢 new in v0.167.3 | ❌ can't tell legs apart | — | ❌ nothing to catch | ✅ | ✅ | ❌ far leg hidden |
| Left Leg Straighten | 3 | **92 s (136)** | ✅ | 🟢 new in v0.167.3 | ❌ can't tell legs apart | — | ❌ nothing to catch | 🟢 | ✅ | ❌ far leg hidden |
| Both Legs Straight | 3 | 16 s (27) | ✅ | ❌ fixed view | — | 🟡 one leg only, far knee unreliable | 🟡 | 🟢 | 🟢 | 🟡 far leg hidden |
| Side Bend Right | 7 | 14 s (24) | ✅ | 🟡 faces you only | ✅ wrong way | — | ✅ | — | ❌ | ✅ front |
| Side Bend Left | 4 | 12 s (25) | ✅ | 🟡 faces you only | ✅ wrong way | — | ✅ | — | ❌ | ✅ front |
| Side Bend Left and Right | 4 | 17 s (22) | ✅ | 🟡 faces you only | ✅ wrong way | — | ✅ | — | ❌ | ✅ front |
| Sit to Stand | 3 | 20 s (29) | ✅ | ❌ fixed view | — | — | ❌ no corrections | — | ❌ | ✅ side on |
| Right Bicep Curl | 5 | 14 s (24) | ✅ | 🟢 new in v0.167.3 | 🟢 new in v0.167.3 | — | 🟡 wrong arm only | ✅ | ✅ | 🟡 far arm flickers |
| Left Bicep Curl | 2 | 34 s (52) | ✅ | 🟢 new in v0.167.3 | 🟢 new in v0.167.3 | — | 🟡 wrong arm only | 🟢 | 🟢 | 🟡 far arm flickers |
| Right Knee Raise | 1 | 17 s (17) | ✅ | 🟢 new in v0.167.3 | ❌ no check | — | ❌ no corrections | — | 🟢 | ❌ far leg hidden |
| Left Knee Raise | 1 | 15 s (15) | ✅ | 🟢 new in v0.167.3 | ❌ no check | — | ❌ no corrections | — | 🟢 | ❌ far leg hidden |
| Both Arms Bicep Curl (not offered) | 2 | 6 s (11) | ✅ | ❌ fixed view | — | ❌ far arm hidden | ❌ | 🟢 | 🟢 | ❌ far arm hidden |

### What some cells mean
- **Demonstrates:** every exercise has a guide figure, and since v0.167.2 every exercise is shown first, every
  session.
- **Turns to show:**
  - The raises walk round the patient. The one-side side-on exercises (leg straighten, curl, knee raise) start
    each showing facing the patient and turn side on (v0.167.3).
  - The front-view exercises (arm out, side bends) face the patient throughout. That's where they read best, but it
    isn't the walk-round the owner asked for.
  - Sit to Stand, Both Legs Straight and Both Arms Bicep Curl count as both-sides exercises, so they stay side on
    and never turn.
- **Wrong side caught:**
  - The arm raises judge the other arm's height.
  - Side bends judge leaning the wrong way.
  - The curl judges the far hand coming up near the shoulder (v0.167.3).
  - Leg straighten has a check, but side on the tracker reads both knees straight whenever one lifts (Test 003:
    right/left 146.6°/141.7°), so it has nothing reliable to catch.
  - The knee raise has no check at all.
- **Head shake with corrections:** she shakes her head only for these: wrong arm or leg, wrong way, out to the side or
  in front, elbow bent, leaning, both up, one arm only, and a wrong movement held. Other cues ("straighten a little
  more", "lower slowly") are words only. The curl's body swing and the knee raise get no shaking correction.
- **Resting caught:** whether the coach waits to see the limb at rest before counting, so a limb already bent at the
  start (an arm resting on the lap) isn't counted. It's built for leg straighten and the curl (v0.167.1). It isn't
  needed for the arm exercises, which start from hanging, or for the standing knee raise, which starts with the leg down.
- **Reps graded** (full, partial, not yet, with the target following the patient): not built for side bends, sit to stand
  or the alternating exercises (graded reps step 5, still to do).

## What the audit shows, worst first

1. **Telling one leg from the other side on** affects Leg Straighten (right and left) and the Knee Raise (right and
   left): 4 of the 18 offered exercises. No code fix can work from that angle, because the far leg is hidden.
   - Options: an angled view, which Test 004 records first; or filming one-leg exercises from the front, measuring
     the knee by how far the foot comes towards the camera.
   - Until one is proven, these exercises can count reps but can't stop the wrong leg.
2. **Leg Straighten's set-up is slow:** a median of 78–92 s, up to 3 minutes, against 1–20 s for most others. The logs
   show standing-to-sitting requests, turning side on, and the leg movement check timing out.
3. **The Knee Raise has been run once per side.** It has no wrong-leg check and no corrections that shake her head. It's offered in the builder but is the least proven exercise in the library.
4. **Sit to Stand gives no corrections at all,** and a half stand is neither counted nor missed (the checklist's
   `KNOWN_GAPS`). It doesn't turn, and it isn't graded.
5. **Grading is missing for side bends, sit to stand and the alternating exercises.**
6. **The front-view exercises never walk round.** If the owner wants every demonstration to turn, these need a turn
   that comes back to facing for the reps.
7. **Left Arm Out took 79 s to set up** in its one logged opening, against 8–15 s for the other arm-out exercises. That's
   one case; it should be checked in Test 004.

## How this becomes the delivery engine

1. **The contract.** These columns become a required list, set in the movement files' types, that every exercise must
   declare: demonstrates, turns, catches the wrong side, checks both sides together, corrects with a gesture, catches
   resting, grades reps, the camera views it needs, and a set-up time budget. An exercise that can't do one names why
   (for example "far leg hidden side on"). A new exercise without its answers doesn't build.
2. **The matrix is generated, not written.** A test builds this table from the code, then fails when a cell changes
   without the table being updated. A silent regression like v0.145's demonstrations can't pass unnoticed again.
3. **Proof per cell.** Each built cell is backed by an automated check: the pretend patient for counting, and
   recordings of deliberate mistakes for the rest. The owner records each mistake once per exercise (wrong arm, wrong
   leg, resting on the lap, half stand, one arm only, wrong way). Each recording becomes a permanent test, so a ✅ can't
   quietly fall back to ❌.
4. **The builder offers only what passes.** An exercise missing a must-have goes into `NOT_READY` with its reason, as
   Both Arms Bicep Curl already does. The must-haves are the owner's call.
5. **Each test protocol is planned from this table,** so the owner knows beforehand what should work and what's a known
   gap.
