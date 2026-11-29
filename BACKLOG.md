# Architecture rebuild (agreed with the owner, 2026-11-28)

The owner: "it feels like if-then-else, not AI; something is off." Agreed diagnosis:
- The AI coach never ran (retired model, every call 404): all speech was fallback lines. Fixed in v0.13.0.
- Seven parts speak on their own timers (greeting, positioning, coaching brain, rep coach, guide narration, range check,
  away messages); each test found a new collision and each patch moved the problem.
- Facing the camera is the hardest geometry for a forward raise (the arm moves toward the lens); side on is easy.
- No replay of real sessions, so every change is first tested by the owner.

The plan, in order:
1. AI coach working (v0.13.0): current model, official SDK, both request shapes, latency in the log.
2. One session director: an explicit state machine (setup -> range check -> demo -> reps -> rest -> paused -> done) that
   alone decides what is said and when (priorities, pacing, one message at a time). The other parts report events to it
   and stop speaking themselves. Done in v0.14.0 for speech (`lib/voice`): one voice, stages, priorities, expiry,
   repeats, every line logged. The rest of the session's logic is still spread across SessionRunner.
3. The AI coach under the director: every few seconds and at key moments it gets a compact summary (rep n of m, where reps
   stall, drift, pace, what was last said) and writes the line; the director decides when it is spoken. Later: listen to
   the patient (pain -> stop, "say that again"), spot fatigue and suggest target changes to the physio, session summaries.
   Done in v0.15.0 for the live record (`SessionLedger`), plain failure reasons, AI remarks between reps when the record
   shows a reason, the AI check-in after a pause, and the AI finale. Still to do: listening to the patient, target
   suggestions for the physio.
4. Record and replay: save the pose stream of test runs and replay them as tests. Done in v0.16.0 (`session_recordings`, `lib/testing/recordings.test.ts`); the folder fills as runs are pulled in.
5. Recommend side on for forward raises; facing the camera stays as a fallback.

# Backlog

Parked ideas and decisions waiting on something. Newest first.

## Live instructor-led sessions (physio's feedback, 2026-11-29)

- Besides the AI coach, an instructor (the physio) runs the session live: they sign in, start a protocol for a patient
  (or a group), and lead it by video call; the patient's camera analyses each exercise and logs reps, holds, range and
  form exactly as now, and the instructor sees it live on their side.
- The instructor's screen: the patient's video, live counts and angles per exercise, the protocol's next step, buttons
  to move on, repeat or skip, and notes; the AI coach stays quiet (or whispers only to the instructor).
- Live classes later: an instructor leading yoga or exercise for many people at once, each person's camera monitored
  and their session logged; the instructor sees a grid with who is keeping up.
- Needs: video calling (a WebRTC service such as LiveKit, Daily or Twilio), a shared session state between the two
  sides (Supabase Realtime), the instructor's role and screen, and results saved for real patients.

## Patient mobility profile (physio's recommendation, 2026-11-29)

- On patient registration and edit, a Mobility section (stored on `patients`, e.g. a `mobility` jsonb, one migration):
  sitting (unsupported / needs back support / wheelchair user), standing (without help / holding support: chair, frame,
  cane / can't stand), balance (good / needs something to hold / fall risk), the physio's choice for exercises (seated
  only / standing when able / standing), affected side and limits (e.g. "left shoulder", "no overhead"), a note.
- Exercises adapt:
  - Assigning a protocol: standing exercises (sit to stand, single-leg stance, step-ups, calf raises) hidden for "can't
    stand"; a warning the physio can override for "with support" or "fall risk".
  - The session: arm exercises seated or standing from the profile (the positioning coach asks for it, the guide sits
    or stands from the start); "standing when able" invites standing but accepts seated.
  - Safety: "with support" adds "Hold the back of a sturdy chair with your free hand."; "fall risk" keeps standing
    exercises off unless the physio turns them on.
  - The AI coach is told the profile (never pushes a seated-only patient to stand).
- About 2-3 days with tests. Planned right after the natural voice at the session start.

## Baseline assessment: the first session measures everything (owner's request, 2026-11-29)

- Replaces "Baseline assessment mode" under Other open items.
- The first session (or any the physio marks as an assessment) is a guided tour of the patient's whole range, chosen
  from their mobility profile: each arm forward, out to the side and overhead; each knee straightened; sit to stand if
  they can stand; single-leg stance on each side if balance allows (timed, holding support if needed); later the neck
  turn and tilt and hand open/close. One comfortable, held movement each (like today's range check), not reps:
  "As high as is comfortable", never pushed.
- It records a baseline per movement: comfortable range (degrees, kept for the physio), hold or balance time, symmetry
  (left vs right), form notes (out to the side, bent elbow, leaning). Saved per patient with the date, and the
  measurement method (camera view, seated or standing) so later ones compare like with like.
- A **mobility score** from it (0-100, per region and overall, each movement against age-typical normal ranges), agreed
  with the physio. Repeated at intervals (e.g. every 2-4 weeks, or when the physio asks) to show change over time: a
  chart for the physio and a simple "you've improved" view for the patient; the evidence investors and clinics want
  (ties in with the validation study and the goniometer comparison).
- It feeds the rest: the targets the physio sets, the calibration of later sessions (learning across sessions), and the
  suggestions to raise targets.
- Needs first: results saved for real patients; the mobility profile; for the neck and hands, those exercises built.

## The physio investors' three priorities (owner's note 2026-11-29)

1. **A real-looking coach, not a stick figure.** See "A realistic guide figure" below. New since: the owner's reference
   is the yoga demo's picture of a real person in the target pose. Best of both: a short clip or photo of a real person
   (the physio, from the reference recording session below) demonstrating each exercise, plus the 3D mannequin for live
   mirroring of the patient (a filmed person can't mirror, change height or arm). Start with a preview for approval.
2. **A natural voice, above all when the session starts.** See "A natural voice" below; still not done. Since then the
   one speech queue exists (`lib/voice`, v0.14.0), and its `VoiceEngine` can play audio clips instead of the browser
   voice, so a neural voice slots in without touching the rest. Start with the start of the session: the greeting,
   positioning lines and exercise intros as clips generated once with a neural voice; then the AI's live lines through
   a real, protected `/api/tts` (today a copy of `/api/coach`); browser voice only as the fallback.
3. **Learning from the patient's past sessions.** New section below: "Learning across sessions".

## Learning across sessions (physio investors, 2026-11-29)

- Today each session starts from nothing: the greeting gets the last session's title and mobility score (`previousSession`
  in `app/session/page.tsx`), and the range check, references, arm length and resting places are relearned every time.
- Wanted, per patient and exercise, from `exercise_results` (and `session_recordings` for detail): last and best peak,
  comfortable range (`comfortable_range_deg`), holds made, misses by reason, pace, trend over the last few sessions.
- Uses:
  - **Encouragement from their own history**: the session record (`SessionLedger`) gets a "last time" block, so the AI
    says "Last time you reached head height; let's match that", and celebrates a new best. Within the physio's limits:
    encourage up to their `rom_encourage_degrees`, never past it, never push through pain.
  - **Better calibration from the start**: start the arm length, form references and resting places from last time
    (refreshed by today's range check), so the first reps are judged as well as the last.
  - **Progress suggestions for the physio**, not automatic changes: "Right arm forward: comfortable range up from 118° to
    132° over 4 sessions; consider raising the target to 120°", accepted in the admin with one click.
  - **The physio's view**: a chart per exercise over time (range, reps made, misses by reason).
- Needs first: results saved for real patients (Known gaps: they only save when a physio is signed in) and a stable way
  to match exercises across protocols (template slug + side).

## Hold-a-pose matching (from the yoga demo the owner shared, 2026-11-29)

- Compare all the relevant joint angles with a reference pose (each with a tolerance) and run a timer while they match;
  a tick when the hold is done. For the physio's single-leg stance, balance and stretch holds, simple yoga-style poses.
- The reference: the physio's own pose from a reference recording (see below), or angles typed in the admin. Feedback
  names the joint furthest off ("lift your knee a little higher").

## Joint angles on screen for physios (from the yoga demo, 2026-11-29)

- A "physio view" switch (Coach Lab or a key on the session screen) that writes each joint's angle beside it on the
  camera, for in-clinic sessions and demos. Patients keep plain words ("to shoulder height"); degrees for the physio only.

## Posture check (from the "AR tape" video the owner shared, 2026-11-29)

- A still assessment, front then side: shoulder tilt, head forward of the shoulders, pelvic tilt, knees inward, trunk lean,
  as angles and simple ratios, with a picture and a short report for the physio. Reliable with our 17 points.
- Centimetres need a scale: the patient's height typed in (then within a few cm), or a known object; a depth sensor
  otherwise. The video itself is AI-generated, not a working app.

## Safety checks and a record of the session (the physio's question, 2026-11-29)

- The physio asked how smart the camera can be about the surroundings, lighting and safety, whether that is too much
  liability, and whether to keep a snapshot or recording in case something happens.
- The liability is in the promise: never say the space is "safe"; suggestions only ("your chair may have wheels; a fixed
  chair is safer"), and the physio stays responsible. Have the clinic's lawyer or insurer approve the wording and consent.
- **First, a prerequisite:** results and logs (`session_results`, `exercise_results`, `session_debug_logs`) save only when
  a physio is signed in on the same browser (Known gaps in CLAUDE.md): for a real patient nothing is kept. Move them
  behind a server route like `api/session/progress`, and protect `/api/coach` and `/api/tts`, before relying on any record.
- Then, safest first:
  1. A safety checklist the patient confirms before Begin (steady chair without wheels, clear space, shoes or bare feet,
     someone nearby if the physio asks), saved with a timestamp; the physio can choose the items per patient.
  2. Lighting and camera checks without AI: frame brightness, a bright window behind, flicker, landmark confidence;
     plain advice ("turn on a light", "move so the window isn't behind you"). Framing is already the positioning coach.
  3. Fall and sudden-drop detection: body points dropping fast or the patient on the floor stops the session, asks "Are
     you OK?", logs it and alerts the physio.
  4. An AI look at the room (one snapshot when placed, described by Claude), as suggestions only, with the patient's
     consent since an image of their home goes to the AI.
- Records: what is kept already (body points per frame, every line said, reps, misses, pauses, walk-aways, with times)
  is a good factual record. A setup snapshot (one photo when placed) with consent, a stated purpose and retention,
  stored in Canada, readable by the clinic's physios only (PIPEDA and provincial health privacy). No full video by
  default (the home and other people in it, breach risk, must be produced on request); opt-in with short retention if
  wanted.

## The physio as reference model: scripted recordings, then machine learning (the physio's offer, 2026-11-29)

- The physio offered to be the test model for every exercise. Recording them gives three things at once: the correct
  pattern for each exercise (to score a patient's rep against: path, speed, smoothness, hold), labelled faults (each
  rep tagged by what was asked) as replay tests the form checks must catch or pass, and, with a goniometer on a few reps,
  how far our angles are off facing the camera and side on.
- To build: a Reference recording session in the admin. Pick exercises; the screen and voice script each block ("Right
  arm raise, facing the camera: 5 good reps", "now 3 with the elbow bent", "now 3 out to the side"; also shrug, trunk
  lean, too fast, wrong arm); every rep gets its block's label. Each exercise facing the camera and side on, seated and
  standing, both arms. Keep all 33 BlazePose points for these (patients' recordings keep 17), so hands and feet are there.
  Optional, with consent: a short private video per block, for review.
- Recording and storage: Rehably itself in the browser (laptop webcam; a phone on a tripod for side on; 2-3 m of room),
  the existing recorder, upload route and `session_recordings`. No special software.
- Analysis: `scripts/pull-recordings.mjs`, then replay through the real rep and form code as tests; analysis scripts
  (TypeScript, or Python with numpy and pandas) for each rep's angle curve, the thresholds that separate good from
  faulty, and the goniometer comparison; a report page with charts for the physio to check.
- Machine learning comes later, once there are recordings from more people (one body only teaches that body): learned
  checks for compensations and rep quality beside the rules, which stay; scikit-learn or PyTorch, or TensorFlow.js in the
  browser. The pose model itself is not trained.
- Before recording: the physio's written consent that their movement data is used to build and test Rehably (the same
  for any patient whose recordings are kept for training). Recordings stay out of the public repository.
- About a week for the scripted session and labels.

## A realistic guide figure (the physio's feedback, 2026-11-29)

- The physio: the guide (the stick figure in `lib/pose/exampleCard.ts`) is fine for a proof of concept but looks childish;
  they want a real human form.
- It must keep doing what it does now: mirror the patient's arm during a rep, demonstrate to this patient's target,
  seated or standing, either arm, the slow walk round (`orbitYaw`). So a filmed physio is out (no mirroring, a clip for
  every height, arm and posture).
- Options: (A) a better-drawn, shaded figure on the same canvas (days); (B, recommended) a neutral 3D mannequin, a rigged
  human model (freely licensed) in a 3D library, posed from the same angles (1-2 weeks; check it runs beside BlazePose on
  a modest laptop, keep the current figure as the fallback); (C) a lifelike human with face and clothes (heavier, and
  faces that move slightly wrong look unsettling).
- First step when picked up: a side-by-side preview page (current figure vs mannequin, a forward raise and a raise out to
  the side) for the owner and the physio to approve the look.

## The physio's review of the exercise set (2026-11-29)

- Their advice for a one-camera engine: big joint-angle changes in one plane, little self-occlusion; enforce the camera
  view; angles from limb vectors; smooth the keypoints. All already true here (`positionCoach`, `toBodySpace`, the
  5-frame average and spike filter). Avoid rotator cuff rotations, side-lying clamshells / open books, ankle circles and
  scapular squeezes (none here).
- Their list says shoulder flexion works "front or side"; our recordings say facing the camera is the weak case (depth),
  which is the rebuild's step 5 (recommend side on).
- Worth trying: a One-Euro filter instead of the 5-frame average (less lag on fast moves; replay the recordings first).
- Candidates to add, in order: straight leg raise (side on; needs lying-down posture and a low camera), wall push-ups,
  step-ups (front or 45°, knee valgus), single-leg stance (front, pelvic drop and sway), calf raises (needs BlazePose's
  heel and toe points: we keep 17 landmarks), glute bridges, heel slides, bird dogs (floor).

## Delete a pending assignment (owner's request 2026-11-29)

- Once a protocol is assigned to a patient and still pending (not started), the admin has no way to remove it.
- Wanted: a Delete (or Cancel) on the assignment card while it is `pending`, with a confirm step. Decide whether
  started ones (`in_progress`, `paused`) can be cancelled too; completed ones keep their results.
- Check what hangs off a `sessions` row before deleting (session blocks and exercises, results, debug logs,
  recordings: `session_recordings` cascades); RLS already lets the clinic's staff manage their sessions
  (`physio_manage_sessions`). A soft cancel (a `cancelled` status) may be safer than a hard delete.

## A natural voice (owner's request 2026-11-26)

The voice sounds mechanical: everything is spoken by the browser's built-in voice (`speechSynthesis`, about 20 places
across `SessionRunner`, `useCoachingBrain` and `useFramingIntelligence`), so it sounds different on every computer.

- Found while looking: `app/api/tts/route.ts` is a copy of `/api/coach` (it calls Claude, not a speech service), and
  `lib/coaching/useRealVoiceCoaching.ts` (an OpenAI voice, "marin") is not used anywhere. So no real TTS is wired up.
- Plan (a hybrid, so instructions stay instant):
  1. **Fixed lines as recorded clips.** Positioning instructions, "Perfect, I can see you", each exercise's intro,
     hold, lower, rep counts, well done. Generate them once with a neural voice (OpenAI TTS, ElevenLabs or Azure
     Neural), keep them in Supabase Storage, play them at once. No delay, no cost per session.
  2. **AI coaching lines spoken live** through a real `/api/tts` (stream the audio, about half a second's delay).
  3. **Browser voice as the fallback**, picking the best voice the device has (Edge's "Natural" voices, Google's).
  4. **One speech queue** for all of it, so lines don't cut each other off (today each place cancels the others).
- The words matter as much as the voice: warmer, shorter lines, a few variants of each, the patient's first name.
- Decide with the owner: which voice (try 3-4 samples), and the cost of live TTS per session. Protect `/api/tts`
  first (it is open to anyone; see Known gaps in CLAUDE.md).
- Quick win to try first: pick the device's best voice (Edge "Natural" / Google) everywhere, in one helper.

## Test runs logged to Supabase (owner's idea 2026-11-25)

Agile testing: the owner makes a numbered test protocol (a test case), runs it, and every run's whole interaction is
saved against that test case, with the owner's feedback and screenshots, so Claude can analyse it from Supabase.

- Already there: `SessionRunner.flushDebugLogToSupabase` writes the debug log to `session_debug_logs` at session end,
  pause or error (7 rows, the last in April 2026). Only at the end, so a closed tab loses it, and it is mostly text.
- Plan: (1) a test case number on protocols and a run record per session (app version / commit, browser, camera size,
  frame rate); (2) structured events instead of text: position instructions and lock, calibration result, each rep
  (peak, hold, pass or fail and why, view, thresholds), every spoken line; (3) a 10-15 Hz trace of the landmarks
  (no video) and the metric, uploaded every ~10 s; (4) a feedback box at the end (notes, screenshots to Storage).
- The big win: recorded landmarks can be replayed through `lib/testing/replay.ts`, so a real run becomes a
  regression test and tuning can be checked against real movement, not only synthetic poses.
- Size: about 1-2 MB per 5-minute run with landmarks. Only body points, no images; use test patients.

## Session screen layout (owner's note 2026-11-25)

The current session screen (`SessionRunner`: header with Begin Session, camera panel, Live Coaching, Camera Sees,
Session Details table, and the developer logs underneath: Ghost Intelligence, Rep Cycle Log, Debug Log, Movement
Timeline) is not very functional for patients. Fine for the proof-of-concept stage. Replace it with the portrait
patient screen from the mockups, and move the developer logs behind a hidden debug switch (keep them: they are how
we diagnose real-camera tests).

**Decided 2026-11-26 (mockup: https://claude.ai/artifact/CeS5aALXZDMZBp2EjDNeiS).** Users at home said that once
they sit far enough back to be measured, they are too far from the monitor to see the small camera view. The new
layout is built to be read from 2-3 m:
- The guide gets a tall panel on the left (about 40%) and the camera a large panel on the right (about 60%).
  The guide figure moves out of the camera view into its own panel, with a caption that changes with each phase and
  a tag such as "Moving with you" or "Holding with you".
- One instruction at a time: the line the voice says is shown in a big band along the bottom of the camera, coloured
  by state (amber keep going, green good or hold, white lower). The rep count is large, top right; the hold
  countdown is a big ring.
- Screens: getting in place (a checklist on the left, an outline and an arrow on the camera), lifting, holding, and
  rep counted. On a portrait tablet or phone the guide stacks above the camera.
- For now (owner, 2026-11-26) Live Coaching, Camera Sees, Session details and Performance stay as panels below the
  full-size exercise screen, with the logs under them (scroll down to see them). Hiding them is decided later.
- Build it as a new layout component when `SessionRunner` is split.

## Expected ROM and Encourage-to ROM (problem area, owner's note 2026-11-25)

Set per exercise when a protocol is assigned to a patient (admin, Patients → Assign Protocol; saved as
`session_block_exercises.rom_target_degrees` and `rom_encourage_degrees`).

- **Expected ROM ("hold fires here")** becomes the rep's pass mark (`romTargetDegrees` → `targetThreshold`). The
  slider defaults to the template's minimum (110° for arm-forward right) and runs from 0° to the norm (160°).
- **Encourage-to ROM** is meant to be the "push a bit further" goal for the coaching (`encourageThreshold`, read in
  `SessionRunner`). When "Not set", its slider thumb still sits part-way along the track, which looks like a value.
- Seen on the assign screen: a horizontal scrollbar under the exercise card (the row is wider than the panel).
- To work through with the owner: what each number should mean clinically, sensible defaults and limits (encourage
  above expected; expected not below what the camera can tell apart), how they show on the patient's screen, and
  how the front-view measurement's accuracy near overhead (±6-10°) affects targets above about 150°.

## Gamification: pop the balloon (owner's idea 2026-11-26)

Raise the arm to pop a balloon instead of reaching a line. Goal: motivation and adherence (home exercise is boring).

- **Rule:** the game is a skin over the rep logic, never a replacement. The balloon pops when the rep COUNTS, not
  when a hand touches it; otherwise patients lean, shrug, bend the elbow, use the wrong arm or reach to win.
- **Mapping:** correct lift to the target -> balloon inflates; held -> keeps inflating with the countdown, pops at the
  end of the hold (= rep counted); dropped early -> deflates, with the coach's reason; bent elbow / out to the side /
  wrong arm -> no reaction (or a wobble) plus the usual cue; slow controlled lowering -> bonus. Reward control, never
  speed. The balloon sits where the hand is with a STRAIGHT arm at the target.
- **Clinical fit:** a golden bonus balloon at the physio's Encourage-to ROM (gives that setting a purpose; see the ROM
  entry); never above what the physio set; on/off per patient (some adults find games patronising); a session summary
  ("6 balloons, 2 golden, best hold 3.2 s") next to the unchanged clinical numbers.
- **Later themes on the same mechanics:** paint a rainbow arc (ROM), catch stars (reps), a plant that grows over the
  week (adherence).
- **Effort / timing:** a layer over existing events (target reached, hold countdown, rep counted / failed); about a
  week for a polished balloon version with tests that it can't be won with bad form. Build with the portrait patient
  screen, after the measurement and validation work.

## Multi-camera 3D (kiosk and validation rig) (owner's question 2026-11-26)

Two or three ordinary cameras can give true 3D by triangulation (each sees a joint from a different angle), with fewer
blind spots than a single depth camera.

- **What it takes:** cameras fixed in place, calibrated once (e.g. a checkerboard), time-synchronised; pose detection
  per camera (2-3x the work per frame). Two webcams can run in one browser tab, so a test rig needs no native app.
- **Layout:** two cameras about 45° either side of the front see both arms and legs better than front + side; a
  third mainly helps with occlusion.
- **Evidence:** research systems (e.g. Stanford's OpenCap, two phones) report joint angles within a few degrees of lab
  marker capture: the accuracy range the clinician's 95% bar needs.
- **Where it fits:** not the home product (patients won't calibrate cameras); a clinic kiosk with two pre-calibrated
  cameras (possible premium tier; likely better than a depth camera: cheaper, sees around the body, works in the
  browser); and, soonest, the **reference measurement for the validation study**: record each rep from two angles
  while the single-webcam app runs, giving a true 3D angle per rep (more objective than a goniometer, which varies
  5-10° between physios).
- **Order:** finish the single-webcam 3D check (90° / 180° holds) first; then trial a two-camera rig as the validation
  reference; decide kiosk hardware (two cameras vs depth camera) from what validation shows.

## 3D depth camera for front-facing measurement

- **Why:** the product mockups have the patient facing the screen (kiosk, desk monitor). A forward arm raise and a
  seated knee extension move toward a front camera, which a plain 2D webcam cannot measure through mid-range, so today
  the positioning coach asks patients to turn side-on for those exercises.
- **Options:** (1) BlazePose's own 3D estimate (`keypoints3D`) with an ordinary webcam: try first, compare front-view
  readings against side-view ones; (2) a depth camera (Orbbec Femto Bolt, Intel RealSense D455 class), which measures
  depth properly but needs a native app, not the browser; (3) iPad Pro LiDAR with Apple's 3D body tracking (native).
- **Status:** the owner is looking into buying a depth camera (2026-11-25). Decide after the keypoints3D experiment.
- **keypoints3D experiment started (v0.4.0, 2026-11-26):** `lib/biomechanics/world3d.ts` computes the arm's elevation
  and plane from BlazePose's 3D output; each TRACE line logs it (`3d: elev plane`) next to the 2D estimate
  (`metric`, `plane2d`). Compare over a few real runs; if 3D agrees and is steadier, score with it.
- **First run (2026-11-26, v0.4.0):** the 3D plane separated forward raises (30-38°) from sideways ones (80-90°)
  cleanly, where the 2D estimate wrongly failed two forward reps; v0.4.1 uses 3D for the form checks. Elevation: 3D
  read 5-25° higher than 2D near the top (2D 110° vs 3D 117-135°). Next: a check run with known angles (arm level
  forward = 90°, straight up = 180°, held 3 s each, side photo for reference) to decide which elevation to score with.
  Webcam 3D may make the depth camera unnecessary for these exercises.
- **Affects:** `positionSetupFor` (camera side per exercise), the measurement metrics, and whether a native app is
  needed.

## Other open items

- Apply `supabase/migrations/20261125000100_security_hardening.sql` (needs the owner's go-ahead; see CLAUDE.md).
- Protect `/api/coach` and `/api/tts` (open to anyone; OpenAI cost).
- Portrait session screen to match the mockups (instruction card, ROM dial with target, reps ring, symmetry, timer).
- Baseline assessment mode: now its own section above ("Baseline assessment").
- Tablet / kiosk packaging (installable full-screen web app first).
- Landing page claims ("94% session completion", "3x more data", "PIPEDA compliant") need backing data or softer
  wording before a public launch.
- The patient session screen (`SessionRunner`) is still dark; restyle it with the portrait redesign.

## Resume, end early and walking away (owner's note 2026-11-27; BUILT in v0.8.0, see CLAUDE.md "Pausing and resuming")

Today a session is all or nothing: ending early writes results with "PARTIAL" and tries to set the status to
`partially_completed`, which the database rejects (`sessions_status_check` allows pending, in_progress, completed,
missed, cancelled), so the session stays `pending` by accident (run A-1A1194D5: right arm done, left not started).
Nobody watches for the patient walking away.

Proposed behaviour:
- **Statuses:** pending -> in_progress (on Begin) -> completed, or `paused` (ended or timed out with exercises
  left; resumable). A migration adds `paused` to the check. `missed` stays for sessions never started by their date.
- **Progress saved as it happens:** after each exercise (and each rep), so a closed tab or a crash loses at most one
  rep. Kept per assignment: which exercises are done, reps done in the current one.
- **Resume:** opening a link with saved progress shows "Welcome back, you finished 1 of 2 exercises" with
  **Continue** (at the next unfinished exercise; reps already done in it count) and **Start over**. Positioning
  runs again first (the room may have changed).
- **End session mid-way:** asks "Save and finish later" (status paused) or "Finish now" (completed, with the
  missing reps recorded as not done).
- **Walking away:** nobody seen for 10 s -> the session pauses itself ("I can't see you. Your session is paused.",
  timer stopped, coaching quiet). After 60 s in all, a countdown card in the coach panel: "Ending in 30… Step back
  in front of the camera to carry on", with a big **I'm back** button; seeing the patient again resumes at once.
  At 0: progress saved, status paused, camera off, "Saved. Open your link again to carry on." Also pause when the
  tab is hidden.
- **Physio view:** the assignment card shows "Paused: 1 of 2 exercises, 27 Nov 2:05 p.m." and the reason (ended,
  walked away, tab closed).

Decided: resumable the same day only; an exercise cut off part way starts again; finished ones stay done.
