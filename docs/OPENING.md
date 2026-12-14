# The opening and staying calibrated: one owner (2026-12-14)

The owner, after runs A-22AEC991 and A-84145236: "we cannot even execute a simple exercise properly. Why?" … "we need
to move forward from here and actually fix the calibration."

## Why it broke

In the first two minutes of a session, these speak or hold the reps, each on its own:

| Part | Where | Speaks | Holds reps |
|---|---|---|---|
| Set-up goal (finding, fitting) | conductor/goals/setup.ts via useFramingIntelligence | yes | yes |
| FitCoach ("keep going back") | setup/fitCoach.ts inside the set-up goal | yes | no |
| The placement ladder (Playbook `not_placed`, `question`) | SessionRunner, `placementLine` | yes | no |
| Placement confirmed ("Perfect — I can see you clearly") | SessionRunner | yes | no |
| Leena's look (station, stuck, calibration, misses) | SessionRunner `lookFor` | yes, three ways | no |
| The stuck watch | SessionRunner `lookFor` (why "stuck") | yes | no |
| The calibration (ReachCheck via CalibrateGoal) | SessionRunner tick | yes | yes |
| Calibration paused while out of place | SessionRunner `reachAwayRef` | yes | yes |
| The exercise intro (AI), note, plan aim | useCoachingBrain | yes | yes (until said) |
| Staying calibrated (SetupWatch rebase / recheck) | SessionRunner | yes | yes |
| Hands out of the picture | useFramingIntelligence `noteHandsCut` | yes | yes |
| `arm_lost` (v0.104.1) | conductor/placement.ts | via the ladder | yes |
| Placed again (ResumeGate, v0.104.2) | SessionRunner | yes | yes |
| Resumed after a pause (v0.104.3) | SessionRunner | yes | yes |
| People (not just you, chosen) | SessionRunner | yes | yes |

Each was right alone; none knows what the others just said or decided. Every report since v0.96 is two of them
disagreeing: "Perfect, let's begin" cutting "move back"; a chair warning from the calibration picture; reps opening
while she still asked them to move; resume carrying on as if placed; "welcome back" after calibration.

## The design

One goal on the conductor, `OpeningGoal` (lib/conductor/goals/opening.ts), owns the session from the camera starting
until the reps open, and again whenever they must close for the set-up. It is the only thing that speaks in that time,
apart from safety (the fall check, the stop signal), which stay above it.

Steps, in order, each ending before the next begins:

1. **Find**: the camera is on; nobody in view. Silent for `NOBODY_MS`, then "I can't see you yet…".
2. **Place**: someone in view; placement (placeFrame, the tracker, `measurable`) gives ONE instruction at a time, the
   fit coach's progress words, until placed. One confirmation when placed, said only once no instruction is playing.
3. **Talk slot**: anything waiting to be said about the set-up (her look's safety line, a stand remark) is said here,
   once, before the calibration. Nothing about the room is said at any other time in the opening.
4. **Calibrate**: the quick check (ReachCheck, unchanged rules), when the exercise needs one. Its pictures are never said.
5. **Intro**: the exercise intro, the physio's note, today's aim: one line, no greeting.
6. **Reps open**, once the intro has been said.

Re-entry (staying calibrated): while the reps run, one watcher sends the opening back to a step:

| What happened | Back to | Then |
|---|---|---|
| The arm can't be measured (`arm_lost`), hands past the edge | Place | "That's better, carry on" → reps |
| Moved closer / further / turned, still measurable | nothing said | rebase the resting place (silent) |
| Sat down / stood up | Place | recalibrate the resting place, carry on |
| Away and back within 8 s, same body | nothing said | rebase |
| Away longer, or the body changed | Place | the quick check again (brief) |
| Paused (button or window hidden), then resumed | Place | as above; the exercise isn't introduced again |

Rules for every line in the opening:
- One line at a time; the next is chosen after the last has been said (no queue of stale instructions).
- Each line says what it was for (`validWhile`); one that no longer fits is dropped as it would start.
- Reps never open while an opening line is playing.
- No greeting after the greeting; no line from a step that has ended.

Everything else (her look, the stuck watch, people, the Playbook ladder, hands cut, SetupWatch, ResumeGate) becomes an
input to the goal: they report, the goal decides.

## How we know it works: the session check

`lib/testing/sessionCheck.ts` replays a saved recording through the opening goal, the rep machine and the real voice
director (a pretend engine at 15 characters a second) and prints the patient's timeline: every line with its time,
each step, when the reps open and close, and the reps counted. It fails on:
- two lines in a row that disagree (placed after an instruction still asking them to move, and the reverse);
- a rep counted while an opening line plays, or while not placed;
- a greeting or "welcome back" after the greeting;
- a line from a step that has ended (calibration lines after it, look remarks during it);
- placement later than `measurable` allows (the opening scorecard's rule).

Every PR that touches the opening or calibration puts the timeline of A-22AEC991 and A-84145236 in its description.

## Order of work

1. The session check, over today's behaviour (no change players see). It must show the reported faults.
2. `OpeningGoal` built against the check (pure, not wired); the faults gone in the check.
3. SessionRunner wired to it; the old speakers removed from the opening (each becomes an input).
4. The re-entry watcher (the table above), replacing SetupWatch's recheck, ResumeGate, the pause recheck and hands cut.
5. Tried on a preview link before production.

## Step 2, done (2026-12-14): the goal, not yet wired

- `lib/conductor/goals/opening.ts` `OpeningGoal` (priority 72): steps find / place (the set-up goal inside it) ->
  confirm (`PLACED_LINE`, or `RESUME_LINE` on a re-entry; only once the voice is quiet and only while still placed) ->
  talk (`report()`ed remarks, once each; reported from the calibration on, not said) -> calibrate (each `nextCheck` in
  turn through CalibrateGoal; out of place: back to place, then the check carries on with its clocks stopped,
  `ReachCheck.pause`; its closing line is said before moving on) -> intro (once, not on a re-entry; at most
  `INTRO_WAIT_MS` 8 s for the AI's text) -> open (once the voice is quiet). Placement lost (steady `LOST_STEADY_MS`)
  at any step before open: back to place. Every line is valid only in its own step.
- `opening.test.ts`: the rules on the simulator (the voice director on a pretend clock). It found the re-entry line
  dropped by the voice's repeat rule (same key as "Perfect" within 20 s); each now has its own key.
- `lib/testing/openingSession.ts` `replayOpeningSession`: a recording through placement, the goal and its quick check,
  the voice director, then the rep machine held where the goal held it, as a session-check timeline.
  `openingSession.test.ts` requires no fault on every saved recording (`SHOW_TIMELINE=<name>` prints one).
- Limits of the replay: the patient did what they did live, to the old words, so timing is only indicative (many
  lifted during the explanation and are read as "no lift"); every recording gets the full calibration, also later
  exercises that live had already calibrated, so "open" is later than live there.

## Step 3, done (v0.105.0): wired into the session, behind Coach Lab `openingOwner` (default on)

The goal runs in `external` mode: placement (the hook's set-up goal and placement voice), the quick check (ReachCheck)
and the station's scan run as before and report to it (`opening.placed`, `opening.calibrating`); the intro's words are
useCoachingBrain's, asked for with the event `opening_intro`. What changed for the patient:
- "Perfect, I can see you clearly." is the goal's line: said once no instruction is still playing and only while still
  placed (it was said the moment the framing confirmed, over "move back"). A later exercise kept in place hears nothing.
- Her look's remarks during an exercise's start go to the goal (`report`): said before the calibration, never after it
  (they were held and said after the calibration).
- The intro is asked for once the calibration (or scan) has ended and its closing line has been said; the reps open once
  the voice has been quiet `INTRO_SETTLE_MS` (it replaces `afterCalibRef`, `deferredIntroRef` and `heldVisionLineRef`).
- Placement lost before the reps open: back to placing; "That's better. Carry on when you're ready." when placed again
  (ResumeGate stays quiet meanwhile). Back from a pause: a re-entry opening (no intro).
- The start budget's "after calibration" limit opens the reps through `openNow`.
Off (`openingOwner` false): the start as in v0.104.4. Not yet: the re-entry watcher once the reps are open (step 4).

## Step 4, done (v0.107.0): placement lost after the reps opened, one owner (Coach Lab `reentryOwner`, default on)

Run A-84145236 round 5 (the owner: "the conductor is not managing the situation properly; Leena is firing voice which
does not match what the user is doing or needs to do"). The patient stood up mid-lift; for the next minute four parts
spoke on their own: the Playbook's placement ladder (a line for every flicker of the problem: too close, tilt up, hold
still, nobody, every few hundred ms), the hands-cut line, the stand follower ("You're standing now… let me fit the
outline", later "You've sat down… fit the outline" as the patient lifted) and the resume gate. 29 lines were cut or
dropped; the session check (new rules `instructions_collide`, `outline_line_mid_set`) finds 11 faults in that log.

`ReentryGoal` (lib/conductor/goals/reentry.ts, `reentry.test.ts`) owns it from the moment placement is lost until the
reps open again: the reps held; one problem at a time (a new one only once it has lasted `ISSUE_STEADY_MS` 1.2 s;
"hold still" is progress, never said; nobody in view only after `NOBODY_MS` 1.5 s); its line when the voice has been
quiet `QUIET_MS`, never over the last; the same problem's short repeat after `RETRY_MS`; a change of posture said once,
inside the next instruction; placed again: "That's better" once (only if it said something), the reps open once it has
been heard. While it runs, the placement ladder, the hands-cut line, the posture lines and the resume gate are quiet.
SessionRunner steps it each frame (REENTRY log lines); `openingSession.ts` replays re-entries through it: round 5's
recording (A-84145236-0g) re-enters three times with one instruction each, and no recording has a session-check fault.

Also: the fall watch skips frames whose hips are guessed above the shoulders (`hipsGuessedAbove`): in round 5 the model
put the hips off the top of the picture as the patient came close, the head seemed to fall, and she asked "Are you all
right?" (the real-recordings test now passes on that recording).

## Step 5, done (v0.108.0): the set has one voice (Coach Lab `setVoiceOwner`, default on)

Every part that coaches during a set (the rep coach, the hold count, praise and a personal best, the struggle watch,
side bends, the precaution ceiling, "please sit back down", "rest your foot down", the AI's remarks and failed-rep
words, the brain, the guide's narration) now PROPOSES its line (`sayInSet`, lib/voice/setChannel.ts) and the conductor's
set voice (lib/conductor/setVoice.ts, `SetVoice`) says at most one a frame: by rank (correction, hold, praise, wrap-up,
cue, between reps, remark, guide), only in the moments it is for (a cue while lifting, the count while holding, "and
again" and remarks at rest), nothing while the reps are held by something else unless it is about that hold, the
attempt's lines gone once the rep is counted or missed, praise gone once the next lift starts, a remark never within 6 s
of a correction or cue, the guide only when nothing else is waiting. The voice asks it again right before the line
starts (`stillWanted`), so a line chosen for one moment is never heard in another. SET log lines say what was said and
what wasn't, and why.

`voiceOwnership.test.ts` reads the source: no part calls the voice with a set source, every direct call to the voice is
listed with its reason (the greeting, system lines, positioning before the reps, the session's end, carrying out the
goals' moves), and only the voice uses the browser's speech (the unused useVoiceCoaching.ts is gone).

What the saved logs showed: during round 5's set the coaching lines mostly fitted the rep phase; what clashed was the
placement lines (step 4). This step makes the set's voice one owner by construction, so new coaching can't talk over
it. Not yet seen in a live session.

Round 6 (v0.108.0 live): the session check found no faults; SET lines show stale praise, counts and "and down" held
back. Two clashes left, fixed in v0.108.1: a correction about one attempt playing through the next attempt's hold (the
count now stops it), and a form correction said inside a hold that then counted (form calls wait for the hold to pause).

Next: whole-session flow tests (a recording replayed with every part's lines through the conductor).
