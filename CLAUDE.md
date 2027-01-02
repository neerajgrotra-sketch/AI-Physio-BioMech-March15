# AI Physio BioMech ("Rehably")

A web app that guides physiotherapy exercises with the camera. A physio builds sessions for a patient; the patient
opens a session link, and the browser watches them through the webcam (MediaPipe BlazePose), counts reps, checks
height, hold, balance and form, and coaches them by voice. Physios log in to `/admin`; patients do not log in.

Live: https://ai-physio-bio-mech-march15.vercel.app (and https://demo2.powerpaneer.com), Vercel project
`ai-physio-bio-mech-march15`. Database: Supabase project **ai-physio-v2** (ref `vuigpzdykfzmcutyfcqx`, Canada).
The other Supabase projects named ai-physio are old; nothing uses them.


## Frozen fallback release: v0.154.0 (2026-12-26)

- The owner's full run on v0.153.0 finished all 12 exercises; v0.154.0 added the Sit to Stand demonstration fix on top.
  It is frozen as the fallback before the exercise streamlining (docs/NEW_EXERCISE.md) starts.
- Code: branch `release/v0.154.0` and tag `v0.154.0`, both at commit 732dee2. Never push to that branch.
- To go back to it on the live site: Vercel, project, Deployments, the production deployment of 732dee2, "Promote to
  Production" (instant, no rebuild). To build from it: deploy the `release/v0.154.0` branch.

## Stack

Next.js 14 (App Router) + React 18 + TypeScript, Supabase (auth + Postgres), Claude (the AI coach: `app/api/coach`,
official `@anthropic-ai/sdk`, model `claude-opus-5-5` at low effort, `COACH_MODEL` overrides; until v0.13.0 it named a
retired model and every call returned 404, so only fallback lines were heard), OpenAI (speech: `app/api/tts`, the natural voice "marin", v0.20.0), MediaPipe's Pose Landmarker (`@mediapipe/tasks-vision`, several people, v0.61.0) in the browser, with `@tensorflow-models/pose-detection`'s single-person BlazePose `mediapipe` runtime as the fallback.

## Commands

- `npm run dev`: local server (needs `.env.local`, below).
- `npm test`: the vitest suite (`lib/**/*.test.ts`). Run before every commit.
- `npm run typecheck`: `tsc --noEmit`.
- `npm run build`: what Vercel runs. It builds with placeholder env values too.

Environment: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only, the
session page), `ANTHROPIC_API_KEY` (server only, the AI coach), `OPENAI_API_KEY` (server only). They live in Vercel; never commit them.

## The measurement pipeline (per camera frame)

`lib/session/useInferenceLoop.ts` runs it in a requestAnimationFrame loop:

1. `estimatePoses` (BlazePose) -> `lib/pose/normalizePoseFrame.ts`: 17 named landmarks, x / width and y / height,
   with each point's score.
2. `lib/biomechanics/extractMovementFeatures.ts`: joint angles and body state. **All geometry is done in true image
   proportions** (`toBodySpace` rescales x by width / height). Never compute an angle from raw normalised x and y: on
   16:9 that turns 45° into 29°. Landmarks under `MIN_LANDMARK_SCORE` (0.35) are treated as not seen.
3. `lib/biomechanics/smoothMovementFeatures.ts`: average of the last 5 frames. Then
   `lib/biomechanics/flexionView.ts` (`FlexionViewEstimator`): when the patient faces the camera, arm elevation is
   replaced by `acos(elbow drop / arm length)` (drop and the seen upper-arm length in torso lengths, or per shoulder
   width when the hips are hidden; the arm length starts at `TYPICAL_ARM` 0.6 and is learned as a high percentile of
   the seen length while the arm is in its lower half (the last ~30 s, learned again from scratch when the patient is placed, v0.63.1), so the angle is never blank). Side on, the plain
   2D angle is kept. Which way they face: shoulder width / torso, side under 0.35, front over 0.5.
4. `lib/engine/calibration.ts`: for arm exercises, a 3 s resting baseline, taken once the patient is placed (the
   positioning lock), sets start / target / finish (`calibrateThresholds`; the target is never shifted by the baseline;
   finish = baseline + 30% of the way to the target, so a hand resting on a desk between reps still finishes a rep;
   baseline capped at 45). Then `FeatureSpikeFilter` drops one-frame
   glitches on the fields the exercise reads.
5. `lib/interpreter/movementInterpreter.ts` + `repStateMachine.ts`: the rep state machine (ready -> lifting -> top ->
   holding -> lowering), pass or fail with a reason (height, hold, balance, isolation, bilateral participation).
   **A rep is judged and counted the moment its hold is done** (or the target is reached, with no hold); lowering
   only waits for the arm to come back: below finish, or half way down and rising again (`REARM_*`), which starts the
   next rep. A hold dropped early fails at once (`failed_hold`). Isolation: the other arm may not rise more than
   `maxOppositeArmElevationDeg` above where it rested while ready (`oppositeRest`), not an absolute 35° (a seated
   patient's resting arm reads 40-60°). Form (forward raises facing the camera, plane over `MAX_PLANE_DEG_FLEXION`
   75° = out to the side; was 60, v0.9.2; Coach Lab `sidewaysAllowanceDeg` via `setMaxPlaneDeg`) is judged AT THE TARGET, and since v0.11.0 also ON THE WAY UP
   (`lib/interpreter/liftPath.ts`: the plane's median while lifting through 45-100° measured must be within the allowance
   minus 15°, else the rep is a side raise, `pathSidewaysNow`, held nowhere, failed_form; the owner found abduction passed the
   top check, where both movements converge near overhead; this ends the earlier allowance for lifting sideways and then
   swinging in front); the hold runs only while the arm
   is in front (it waits at `top`; a form slip mid-hold is ignored for `HOLD_SLIP_GRACE_MS` 1 s (Coach Lab
   `holdSlipSeconds`), and a longer one PAUSES the hold, which resumes with the time already held, `heldBeforeSlipMs`;
   the owner's run A-57EDFCAD had the plane wavering at 55-75° and a hold restarting six times), (raising sideways and
   bringing the arm in front while up no longer counts since v0.11.0, the path check above); lowering without ever
   holding it in front fails as `failed_form`. A straight arm is required the same way (`FormIssue` "elbow"): the hold
   only runs with the elbow straight (3D elbow angle under `STRAIGHT_ELBOW_DEG` 135 = bent; 2D: the hand far above OR
   below where a straight arm puts it), so lifting the upper arm alone with the forearm hanging no longer counts; it
   fails as `failed_straight_arm` ("Keep your arm straight, and lift it from the shoulder."). The plane and bent elbow
   come from BlazePose's 3D estimate when it has one (`applyWorld3DForm`, lib/biomechanics/world3d.ts, applied in the
   loop after flexionView), else from the 2D `armForm`; the replay has no 3D input, so tests cover the 2D path.
   A missing reading (`null`) pauses the rep; it must never be treated as 0°.
6. Coaching (`lib/coaching/*`, `lib/engine/*`) and framing (`lib/framing/*`) sit on top.

`lib/testing/replay.ts` repeats steps 2-5 for the tests. **If you change the order or steps in the loop, change the
replay too**, or the tests stop proving anything.

### Metrics (what each exercise measures)

| Exercise slugs | Metric | Convention | Camera |
|---|---|---|---|
| `shoulder_flexion_*` (arm forward) | `*ArmElevationDeg` | upper arm from straight down: 0 rest, 90 level, 180 overhead | side, or front / either if the template says so (front: about ±3° mid-range, ±6-10° near overhead) |
| `shoulder_abduction_*` (arm out) | `*ShoulderAbductionDeg` | whole arm from straight down, same scale | front |
| `knee_extension_*` | `*KneeExtensionDeg` = `kneeAngleLeft/Right` | interior hip-knee-ankle: ~90 seated, 180 straight | side |
| `sit_to_stand` | posture (`isSeated` / `isStanding`) | seated from the knee angle (side) or thigh/shin ratio (front) | side |

Bilateral metrics are judged on min(left, right): both sides must make it.

Posture (`inferPosture`): from the side, the knee angle. Facing the camera the knee angle is useless (a seated
thigh points at the lens, so hip, knee and ankle line up and read ~170°, "standing"), so it uses the thigh's length
per torso length from knees really inside the frame (y <= 0.97): under 0.45 seated, over 0.6 standing, else unknown.
Points BlazePose guesses beyond the frame's edge are ignored.

### Exercise data notes

- Prescriptions are built from `exercise_templates` rows by slug in `lib/sessions/buildSessionPrescription.ts`
  (used by `app/session/page.tsx`). A new exercise needs a case there, a metric, and a replay test.
- Knee templates store ROM as **flexion** (90 bent, 0 straight; `rom_acceptable_min` 30 = within 30° of straight).
  `lib/exercises/kneeThresholds.ts` converts to the interior angle the app measures. A physio knee target of 90 or
  less is read as flexion, above 90 as an interior angle. Assign Protocol (v0.52.2) sets knees as "within N° of straight"
  (flexion, the slider runs from a little lift to straight; the encourage-to target too, converted by
  `buildPrescription`'s `encourageThreshold`); sit to stand has no angle to set (fixed thresholds), so it shows a note.
  A session not yet run (pending, nothing done) can be edited: ✎ Edit on its card opens `AssignSessionPanel` with
  `editing`, which loads its `session_block_exercises` and updates them in place (same link and code).
- The camera side and set-up for each exercise are decided by `positionSetupFor` (`lib/positioning/positionCoach.ts`).
  The template's Clinical Setup is read (`buildPrescription(..., { cameraPosition, patientPosition })`, from
  `app/session/page.tsx`): `camera_position` (front / side / either) is honoured for arm-forward raises only (knees and
  sit to stand are always side on, abduction always front); `patient_position` sets the posture asked for on arm
  exercises (knees and sit to stand always start seated). `measurement_spec` is not read at runtime (and is wrong for
  several rows).
- `lib/exercises/exerciseLibrary.ts` and `lib/exercises/definitions/*` are the older, hard-coded exercise set
  (`right-arm-raise` etc.), still used by `SessionRunner`/`SessionBuilder` for the local demo flow. The live sessions
  use the Supabase templates.

## Positioning (getting the patient where the camera can measure)

- `lib/positioning/positionCoach.ts`: `assessPosition` (pure, one frame) gives the first thing to fix, in order: in
  view, facing the right way (front or side, and which side toward the camera), fits top to bottom with room for the
  movement's peak (arms overhead, standing up), not too far, room left and right, seated or standing. `PositionTracker`
  steadies it: an instruction must last 500 ms before it replaces the last, and a good position held still for 1.5 s
  locks in. Once locked, small shifts (`TOLERATED_WHEN_LOCKED`: off centre, a little far) never unlock, and a real
  problem must last 3 s (`UNLOCK_AFTER_MS`). Tests: `positionCoach.test.ts`.
- Directions: front view in the patient's own terms ("step to your left": raw image-left is the patient's right);
  side view in screen terms. Arrows are in display terms; the preview is mirrored (`assessPosition(..., { mirrored })`).
- Wiring: `useFramingIntelligence.evaluateFraming` runs the tracker every ready-phase frame and turns it into the
  `PrerequisiteResult` that the inference loop and `SessionRunner` already use (met = locked). The loop's gate stops the
  rep state machine before the first rep until it is met, and the voice repeats the short instruction every 8 s while a
  problem lasts. `components/session/PositionGuideOverlay.tsx` draws the silhouette, arrows and hold ring; with
  `textInPanel` (the session screen) it shows no text, only an arrow badge, and the coach panel on the left carries
  the one instruction (big, coloured by state: amber adjusting, blue holding still), the setup line, a checklist
  (`lib/positioning/positioningSteps.ts`: seen, facing, fits, posture, still; done / now / to do) and the next
  exercise. The amber framing bar above the camera is hidden while positioning and exercising (the owner: the same
  words were shown three times).
- Between exercises (v0.7.2): `framingIntelligence.reset(msg, true)` keeps the placement when the next exercise needs the
  same set-up (`setupFamily`: view, posture, coverage, reach, and the side only when side on), so right then left arm
  raises facing the camera run straight on. If positioning is needed, the next exercise's spoken intro, the guide's
  demonstration and the rep coach wait until placed (`pendingIntroRef`, `placedForCoaching`).
- One thing at a time on the camera panel (`SessionRunner`: `positioningOnScreen`, `exerciseOnScreen`): while being
  positioned only the guide shows; the skeleton (faint) and the ghost demo appear once the session is running and the
  patient is placed, and the ghost's demo timer starts then. The ghost (`lib/pose/ghostAnimator.ts`) demonstrates a rep
  like a physio (`demoCycle`: rise, pause at the target, lower, pause), holds at the target with the patient, lowers
  back to rest with them after the rep, and 1.5 s later shows the next one (one clock, `demoClock`, for the movement
  and the narration). Facing the camera, forward raises show the guide figure, "the physio" (`lib/pose/exampleCard.ts`):
  a small 3D figure drawn as a mirror image, centred in its card, seated or standing like the patient (steadied by
  `lib/pose/postureLatch.ts`: the legs, read in every phase but the top; it switches after the other posture is seen for 4 s and is kept across
  exercises; with no leg reading it keeps its posture (v0.11.0 guessed from the shoulders rising, and leaning toward a
  laptop read as standing; removed in v0.12.0);
  using the exercise's arm; seen side on at the start of a demonstration, then walking slowly round the patient
  between three-quarter (62°) and nearly facing them (18°) every `GUIDE_ORBIT_S` (14 s, the testers' request),
  facing the patient (25°) to show "in front of you" when they go out to the side; it demonstrates once, then waits (`demoOnceThenWait`), and during a rep
  mirrors the patient's own arm. `lib/coaching/demoNarrator.ts` narrates the demonstration in step with it ("Watch me
  first… up to here… and slowly down… your turn"; shorter on repeats). A short marker beside the raised arm marks
  where the ELBOW must reach, with a dot on the patient's elbow, never across the face (`lib/pose/reachGuide.ts`); a
  glowing circle shows where the HAND should reach (testers' request, v0.9.1): from geometry at first
  (`handTargetPoint`: up from the shoulder by 1.9 upper arms x cos(target)), then where this patient's hand actually
  was each time the measured angle crossed the target with a straight arm (`handOffset`, the middle of the last 7,
  `targetFromOffset`; v0.9.2: geometry alone sat well below the hand because the measured angle reads lower than the
  true one near the top); green with a tick only when the rep will count (the measured angle made it); the elbow bar loses its label while the circle shows (Coach Lab: "On the
  camera" switches for both); and
  `drawArmLabel` labels the arm to use ("RIGHT ARM") before the first rep and, red, on the wrong arm.
  `lib/coaching/repCoach.ts` coaches through the rep: "A little higher", "Keep your arm straight", "Bring your arm in
  front of you" / "That's better", "That's your left arm. Rest it down and lift your right arm.", "And again". The wrong-arm
  call is a correction: it interrupts other speech, fires on every new wrong lift (at most every 2 s) and repeats while the
  arm stays up; and the guide doesn't re-demonstrate while the patient is moving (`lastActivityMs`). Where the other arm
  rests is one shared rule, `lib/interpreter/restEstimate.ts` (RepCoach and the isolation check): learned only
  while waiting between reps, slowly (about 3 s) in BOTH directions, ignoring anything 10° above it. v0.6.0 chased a
  lifted arm (wrong arm never called); v0.6.1 followed dips down quickly, so a camera glitch made the resting arm
  look lifted and every hold failed isolation (v0.8.0 run A-A4D8281D).
- Layout (`SessionRunner`, row 2, the 10-foot layout from the owner's mockup, v0.6.0): the guide in its own panel
  on the left (`guideCanvasRef`, `drawExampleCard({ full: true })`, shown for forward raises facing the camera;
  otherwise the panel shows the exercise and its instruction, or the positioning message), the camera large on the
  right with a big rep count and one instruction band (the coaching line, or "Hold it there… n"; coloured by tone).
  On a screen taller than wide (`isPortrait`, a monitor turned upright) or a phone, the guide stacks above a
  full-width camera. Side by side the coach panel takes the camera panel's height (its content sits in an absolute box, scrolling if
  needed); with the guide in its own panel the camera shows no instruction band; it keeps the score ring
  (percentage, top left: the owner uses it to see compliance), the rep count, the elbow marker and the arm label: the guide's caption carries the instruction and hold count.
  Patients never see degrees (`lib/coaching/plainHeight.ts`: "to shoulder height", "up to head height"; knees "until your
  leg is straight"); degrees stay in the panels underneath and the logs.
  Before Begin Session (`welcomeOnScreen`) the guide panel lists the plan (greeting, protocol,
  each exercise's reps, hold and target, the time) and the camera panel shows "Before you start" and a big Begin
  button, not "Camera is off". During the spoken greeting the coach panel greets (name, the greeting's words as a
  caption, `greetingCaption`) and the camera panel only says the camera is about to start; when placed, the coach
  panel says "Perfect…" and the camera panel shows a tick (one message, one place). The header (v0.7.0) holds only
  what the panels don't: logo, assignment and build (small), the AI status light (checked on load; green glow
  connected, red blinking offline, click to re-check), voice on/off, Test sound, and once running the timer, Pause,
  End session, Restart. The plan list scrolls for long protocols, and during a session the guide panel starts with
  "EXERCISE i OF n", a segment bar and "Next: …". Live Coaching, progress, Camera Sees, session details and the logs sit underneath for now. Text there is sized
  to be read from 2-3 m. Parked details: BACKLOG.md "Session screen layout".
- `lib/biomechanics/world3d.ts` reads the arm from BlazePose's keypoints3D (depth estimated from the webcam). Its plane
  and elbow angle drive the form checks; its elevation is only logged (`3d: elev plane elbow` on TRACE) until a check
  run says whether it or the 2D angle is closer. Code outside React renders (the ghost loop) must read
  `inferenceLoop.getFeatures()`, not `inferenceLoop.features` (a copy frozen when the loop started). Voice: the rep-completed line ends "Now lower your
  arm slowly"; holds of 3 s or more count the last seconds aloud.
- Test logs: the debug log is saved to `session_debug_logs` every 30 s while running, when the tab is hidden, and at
  the end (read the newest row per session). It starts with an `APP` entry (version, commit) and has a `TRACE` line
  each second: phase, metric, start / target / finish, view, learned arm length, placed, reps, baseline.
- `lib/engine/readinessEngine.ts` and `framingMonitor.evaluatePrerequisites` are the older checks; the readiness text
  is still shown in the observation panel, `evaluatePrerequisites` is no longer called.

## Look and feel

- The signed-in app (login, admin, access pages) uses the landing page's light look: `components/brand/brand.tsx`
  (`BRAND` colours and fonts, `BrandLogo`). The Inter and Plus Jakarta Sans fonts load once in `app/layout.tsx`. The
  admin page maps its `C` tokens onto `BRAND`; use those tokens, not new hard-coded colours. The patient session
  screen is still dark (to be restyled with the portrait redesign).
- Parked ideas and decisions waiting on something are in `BACKLOG.md`.

## Database

- `supabase/migrations/20261125000000_baseline_schema.sql` is the whole live schema (tables, functions, triggers, RLS
  and policies), exported from the live project; `supabase/seed.sql` is the default clinic and the 10 system templates.
  Both were checked by building a fresh Postgres from them. Do not run the baseline against the live project.
- Every schema change from now on is a new dated file in `supabase/migrations/`, applied with that file (Supabase
  MCP `apply_migration` or the CLI). Never change the live schema by hand in the SQL editor without saving the file.
- Row level security is on for every table. Physios see their clinic's rows through `my_clinic_id()`. The patient
  session page (`app/session/page.tsx`) reads with the **service role** on the server, so anyone with a session link
  can open that session; keep that page server-only and never send the service key to the browser.
- `20261125000100_security_hardening.sql` is **written but not applied** (see its header): sign-up currently trusts
  the role and clinic sent from the browser. Apply it only with the owner's go-ahead, because new sign-ups will then
  wait for a clinic to be assigned.
- Free Supabase projects pause after about a week idle. If the site says it cannot reach the database, restore
  ai-physio-v2 in the Supabase dashboard (it takes a few minutes).

## The architecture plan (read this before changing measurement or the coach)

- `docs/ARCHITECTURE.md` (2026-12-02, revised after the owner asked for a real challenge): two problems, the coach's
  behaviour has no owner, and, bigger, measurement is hand-written per exercise with no ground truth. The target: a
  ground-truth loop (labelled recordings, labels recording what was DONE relative to the patient's own target, and a
  per-exercise accuracy scoreboard), one movement engine (clinical joint angles with confidence), exercises as
  declarative specs run by one generic interpreter, a clinical policy layer (the physio's per-patient range: minimum,
  target, stretch, ceiling; graded reps; validated by physio agreement and real older / rehab users), a simulator (a
  kinematic body model across mobility profiles, its noise measured on real recordings) for coverage, a consented,
  labelled dataset (D3, with the phased tech stack) organised as the Movement Library (D4: recordings per template,
  "Record new" capture mode with scripted labels, physio review, coverage grid, datasets; step 0b builds it first) for
  learned models later, then the objective-driven
  coach runtime (conductor, one CoachMove for voice, Leena and screen, Claude as a tool-using strategist) and whole-session
  flow tests. Since 2026-12-04 the owner's priority is Leena as an intelligent coach (G in the plan: situations, one
  session state, reflexes apart from Claude's judgement, a conductor with one CoachMove, guardrails from the physio, a
  session simulator); "The Leena track" (L1-L4) comes first, the measurement steps alongside. No patient talk-back
  (talking only with a live physio, BACKLOG.md). Start with the next unchecked step, tick it off in the same PR, and
  hold new exercises and coach features outside the track.

## Leena as a coach with a plan (docs/COACH_PLAN.md, 2026-12-12, the owner's request)

- The assessment (reliable, not yet intelligent) and the plan: a coaching spec per template (Claude drafts, a physio
  approves), an exercise plan made by Claude before Begin from the spec, assignment, Brief and history, the brain
  working to it, a review after each exercise, a coaching scoreboard, and measurement alongside (an effort gesture,
  shoulder hiking, goniometer checks). Steps C1-C6, starting with the right arm forward raise. Reps are never counted
  differently because of a plan.
- The exercise taxonomy (its Part 4, the physios: a library of hundreds needs one): body region, movement (what the
  camera measures), exercise (what the physio picks, with its spec); side, position, equipment and dose chosen when
  assigning; filters (purpose, effort, position, equipment, level, conditions, stage, camera: measured / partly /
  coached only). Today's slugs stay as measurement variants. Step T1 comes first, after the physios review the lists.

## The coaching spec (v0.84.0, docs/COACH_PLAN.md C1; migration `20261225000000_coaching_specs.sql`, applied)

- `lib/coach/coachingSpec.ts` (pure, `coachingSpec.test.ts`): `CoachingSpec` (objectives clinical and in the patient's
  words, `why`, `phases` start / lift / top / hold / lower, `faults` most important first, each a "what to watch for" id
  (measured where that item is, `measuredFault`) or `custom_…` (watched in words), with `why` and a ladder of up to 3
  `cues`; `easier`, `harder`, `stopIf`, `notes` for the physio only). `cleanSpec` tidies and lists `problems` (missing
  parts, a cue with degrees or over 16 words); `forSlug` drops faults not fitting a side; `specFacts` is the spec in the
  AI's words; `specKeyOf` maps today's slugs to one exercise per movement (all sides share a spec; after T1 the
  exercise id).
- `coaching_specs` (one per clinic and exercise; RLS the clinic's active staff): `status` draft / approved; a trigger
  raises `version` on any spec change and sends an approved spec back to draft; each approved version is copied to
  `coaching_spec_versions`.
- The Library: a template's Coaching tab (`components/admin/library/CoachingSpecPanel.tsx`): start from Leena's draft
  (`lib/coach/starterSpecs.ts`, the forward arm raise, written by Claude while building C1), ✨ Draft with Claude
  (`app/api/library/spec/draft`: signed-in staff, 20 an hour, `COACH_SPEC_MODEL` else `COACH_MODEL`, one `write_spec`
  tool call, `lib/coach/specPrompt.ts`; nothing saved until the physio saves; ai_usage route "spec"), edit, Save
  draft, Approve for sessions (blocked while there are problems).
- The Exercise Library shows it too (v0.87.1, the owner: "I went into the exercises and protocols … I don't see
  anything"): each card has its coaching status (`lib/coach/specStatus.ts` `specStatusOf`: not set up / draft vN /
  approved vN / none for an exercise Leena doesn't measure, with what it means) and a Coaching button that opens the same
  `CoachingSpecPanel` in a side panel. A spec is per movement, so every side's card shows the same status.
- v0.87.1 also fixes Draft with Claude (and Start from Leena's draft) reverting: the panel reloaded the saved row
  whenever its `showToast` prop changed, and the admin page made a new one on every render, so the draft's own toast
  wiped the draft. The panel keeps the toast in a ref; the admin's `showToast` is a `useCallback`.
- Sessions: app/session/page.tsx attaches the clinic's APPROVED spec to each exercise's Brief (`BriefExercise.spec`,
  `specVersion`; never in captures), and `exerciseFacts` puts `specFacts` into every coaching prompt and the brain for
  that exercise. SPEC log lines at Begin say which version coached each exercise. Words only: counting and the physio's
  limits are unchanged. C2 (v0.85.0, below) makes a plan from it before Begin.
- `exercise_phases` / `phase_coaching_scripts` (unused) are superseded by the spec and are dropped in T1; the templates'
  `coaching_persona` / `coaching_focus` (all "encouraging" / "balanced", read by nothing) too.

## Today's plan for each exercise (v0.85.0, docs/COACH_PLAN.md C2; migration `20261226000000_coach_plans.sql`, applied)

- `lib/coach/exercisePlan.ts` (pure, `exercisePlan.test.ts`; types and `planFacts` / `aimLine` in `planFacts.ts`, which
  brief.ts imports): `ExercisePlan` (`aim` said to the patient, at most 16 words, no degrees; `focus` 1-2 of the spec's
  faults with the cue to start with; `ease` order from `EASE_STEPS` demonstrate / hold / reps / target; `success`;
  `why` for the physio). `cleanPlan` checks one against the spec (null without a usable aim; faults not in the spec
  dropped; a bad cue falls back to the spec's), `planItems` (only exercises with an approved spec), `planRequestText`,
  `plansFrom` (by index), `cleanSavedPlans`.
- `app/api/coach/plan`: gated like /api/coach (session id or signed-in user), 20 an hour, `COACH_PLAN_MODEL` else
  `COACH_MODEL`, one `write_plans` tool call, 25 s; specs re-checked with `cleanSpec`; ai_usage route "plan".
- SessionRunner asks once on the welcome screen (not captures, only when some exercise has a spec) with the Briefs,
  names, `historyFacts`, the goal and the clinical notes; each plan is set on the exercise's Brief (`brief.plan`, the
  same object every copy of the prescription holds), so `exerciseFacts` gives it to every prompt and the brain, and
  useCoachingBrain says `aimLine` after the intro in place of the watch line. PLAN-AI log lines (kept until Begin
  clears the log); saved as `session_results.coach_plans`; the admin result shows "Leena's plan for each exercise"
  (`components/admin/CoachPlans.tsx`). An exercise that starts before the answer, or with no plan, runs as before.
  Words only: counting, targets and the guardrails are unchanged. C3 and C4 (v0.86.0, below) close the cycle.

## The plan's full cycle (v0.86.0, docs/COACH_PLAN.md C3-C4; migration `20261227000000_plan_cycle.sql`, applied; the owner: "see it the full cycle")

- Before: the plan request returns `basis` (`planBasis` in exercisePlan.ts: what Leena knew, the session's goal, profile
  and history, and per exercise the spec version and its facts); SessionRunner keeps it with the model and time
  (`planBuiltRef`, `PlanBuilt`). The last session's review (`reviewFacts`, loaded in app/session/page.tsx into
  `brief.lastReview`) joins the history the plan is made from.
- During: `PlanTracker` (lib/coach/planTrack.ts, pure, tested; `planTrackRef`, new each session) follows each planned
  exercise: every rep (a focus fault is seen when the rep's failure reason is in its WATCH `detect`), every line said (a
  cue = the plan's or a spec cue, or a correcting line within `FOLLOW_MS` 6 s of a faulty rep), fixed (a clean rep after
  a cue), the brain's demonstrations and eases against the plan's `ease` order (`asPlanned`), and a verdict (off track
  after `MISS_RUN` 3 misses in a row or the first focus still there after `OFF_AFTER_CUES` 2 cues; working while a
  focus fault shows; else on track), with a timeline of events. `brainLines()` goes into the brain's view ("TODAY'S PLAN
  AND HOW IT IS GOING"), and BRAIN_SYSTEM asks it to work to the plan's order, cues and next easing step. PLAN-AI log
  lines at each exercise's start and end. Saved as `session_results.plan_cycle` (`{ built, track }`, `cleanCycle`).
- After: once the results are saved, the page posts `/api/coach/plan/review` (the session's own id, or a signed-in
  staff member of the clinic, 30 an hour; `COACH_REVIEW_MODEL` else `COACH_MODEL`; one `write_review` tool call, 30 s;
  else `fallbackReview` from the numbers; ai_usage route "plan_review"): overall outcome (met / partly / not met / not
  reached), a summary, next time, and per exercise what worked, what to change and the next focus
  (lib/coach/planReview.ts, pure, tested). Saved into `plan_cycle.review`; also after an early end or stop.
- The admin result's "Leena's plan: the full cycle" (`components/admin/CoachPlans.tsx`): when it was built, by what
  model, what Leena knew; the review; and per exercise Before (the plan), During (verdict, focus counts, eases, the
  timeline) and After (the review), with Review now / Review again. Words only: counting and limits are unchanged.

## The coaching scoreboard (v0.87.0, docs/COACH_PLAN.md C5; migration `20261228000000_coach_agreement.sql`, applied)

- `lib/coach/scoreboard.ts` (pure, `scoreboard.test.ts`): per exercise (`specKeyOf`, every side together), from the runs:
  cue to fix (planTrack's new `tried` / `fixed2`: of the cue windows a rep followed, the fault gone within `FIX_WITHIN`
  2 reps), clean reps (counted of tried, exercise_results), completion (counted up to the prescription, of prescribed),
  how it felt (`patient_feedback`) and physio agreement; each with what it is out of. Split with Leena's plan against
  without one (the exercise had a plan in that run), by coaching spec version (`SavedPlan.specVersion`), per fault, and
  by week (`WEEKS` 8, Mondays UTC).
- Physio agreement (`lib/coach/agreement.ts`, pure): on a run's full cycle (CoachPlans) each planned exercise has
  "Do you agree with how Leena coached this?" Agree / Partly / Disagree and a note, saved as
  `session_results.coach_agreement` (`{ exercises: { "<index>": mark } }`) with the physio's own client (the clinic's
  update policy); agree counts 1, partly ½, disagree 0.
- The page: Tools -> Coaching scoreboard (`components/admin/CoachScoreboard.tsx`, the physio's client, the last 120 days,
  up to 1,000 runs). Until a spec is approved only the "without a plan" column fills in.

## Which runs need a look, and the physio's review (v0.90.0, the owner: "for each session there should be a session id for reference … even though the mobility score is 100 … there should be alerts, i.e. partly met, signs of struggle, with alert icons so that physios can at a glance see the sessions that had issues and prioritize reviewing them"; migration `20261229000000_run_review_notes.sql`, applied)

- `lib/review/alerts.ts` (pure, `alerts.test.ts`) `alertsOf`: from what a run saved, each thing worth a look, at three
  levels: safety (a possible fall, the stop signal, past a precaution's ceiling), attention (plan partly / not met from
  `plan_cycle.review`, signs of struggle (adaptations with situation `struggling`: targets lowered, breathers, moved
  on), felt hard, finished early, `MISS_SHARE` 25% of attempts missed (at least `MISS_MIN` 3), reach under `LOW_REACH`
  90%, score under `LOW_SCORE` 70, a hazard Leena's look saw (`SPACE_HAZARDS`: a chair on wheels, a swivel chair, trip
  hazards, very little space)), set-up (an arm check fell back to the usual settings, a poor camera scan). `levelOf`,
  `priorityOf` (safety 100, attention 10, set-up 2). `runSummary` carries `misses`, `alerts`, `level`, `priority`, `note`;
  `byPriority` orders To review (the most serious first, then newest).
- A run's reference (`runRef`): its assignment's code, `-n` when the assignment was run more than once (`A-C6F01AAD-3`);
  `loadRuns` numbers every run of each assignment. Shown copyable (`RunRef`) on each row and in the result's header.
- The runs list (`RunsList`, components/admin/SessionRuns.tsx): a coloured edge and a badge for the most serious level,
  the alerts as chips with icons (`AlertChips`, hover for the detail), "Missed for" fault chips, the physio's review text
  (💬), and a filter bar (`RunFilters`: All, Safety, Needs attention, Check set-up, Looks fine). The patient page's header
  and Session runs say how many need a look (`flaggedWords`).
- The result: "Why this run needs a look" (each alert and its detail) under the numbers, or "No flags"; "📝 Your review"
  (`RunReview`) replaces Physio notes: the notes (`physio_notes`, with `physio_notes_by` / `physio_notes_at`) and
  ✓ Save and mark reviewed / Undo review in one card, who reviewed it and when; the header's "📝 Review this run" takes
  you there. Each exercise in the breakdown has a comment (`ExerciseComment`, saved on leaving the box into
  `physio_exercise_notes` { "<sequence_order>": { text, by, at } }). All with the physio's own client; never in the
  portal (named columns) or to Leena. Copy Full Report includes the reference, the flags and the comments.

## The opening, one owner (docs/OPENING.md, 2026-12-14, the owner: "we need to move forward from here and actually fix the calibration")

- Read docs/OPENING.md before touching placement, calibration, the opening's lines or anything that holds the reps. It
  lists everything that speaks or holds the reps in the opening today (every report since v0.96 was two of them
  disagreeing) and the plan: one `OpeningGoal` on the conductor owns the opening and the re-entries; the rest report to it.
- Step 1, the session check (`lib/testing/sessionCheck.ts`, pure, `sessionCheck.test.ts`): `fromLog` turns a saved debug
  log into the patient's timeline; `check` lists the faults (rep_while_instructing, reps_open_while_instructing,
  placed_over_instruction, greeting_mid_session, look_line_after_calibration, intro_repeated, pause_unexplained,
  coaching_before_replaced_after_resume, rep_before_replaced_after_resume, robotic_voice); `timelineText` prints it.
  `scripts/pull-logs.mjs <A-code>` saves each run's log into lib/testing/logs/ (gitignored: the lines name the patient);
  `SHOW_TIMELINE=1 npx vitest run lib/testing/sessionCheck.test.ts` prints every pulled run. On today's runs it finds
  the reported faults, and the 8 December run (v0.74.0) has none.
- Step 2 (not wired, behaviour unchanged): `OpeningGoal` (lib/conductor/goals/opening.ts, `opening.test.ts`): find /
  place (SetupGoal inside) -> confirm (`PLACED_LINE` / `RESUME_LINE`, only when quiet and still placed) -> talk
  (`report()`, once, before the calibration only) -> calibrate (`nextCheck`, paused while out of place, closing line
  kept) -> intro (once; `INTRO_WAIT_MS`) -> open when quiet; placement lost before open goes back to place.
  `lib/testing/openingSession.ts` replays a recording through it and the rep machine as a session-check timeline;
  `openingSession.test.ts` requires no fault on every recording. 
- Step 3 (v0.105.0, Coach Lab `openingOwner`, default on): SessionRunner runs an `OpeningGoal({ external: true })` per
  exercise (`openingRef`, made in the stable `onExerciseStarted`; `confirm` unless already placed and "Perfect" said;
  `reentry` after a pause). It says "Perfect" / "That's better" when quiet and placed, takes her look's remarks
  (`report`, before the calibration only), asks for the intro (`opening_intro`) after the check / scan, and opens the
  reps (`opening_open`; `openingHolds()` joins the per-frame rep hold). ResumeGate is quiet while it runs. Next: step 4.

## The robotic voice on repeat runs (v0.104.4)

- /api/tts allowed 400 lines an hour per session; each run makes ~230 ahead (Begin's preload), so a third run of the same
  assignment within the hour got 429s and the browser voice took over ("natural voice failed: browser voice"). Now 2,000.

## Fixes from run A-84145236 again (v0.104.3, the owner: "will you sit or stand? What kind of question is that … before you stand, you have a chair with wheels … it just paused the session … no instruction … she has no clue that I have moved closer")

- The spoken set-up (`makeSetupPlan` `say`), where either posture is offered: "The exercise you're about to do can be
  done sitting or standing, and your profile says either is fine for you, so choose whichever feels steadier today. If
  you sit, use a steady chair without wheels. Face the screen, about 2 metres back." It was "Sit on a steady chair
  without wheels or stand facing the screen…", heard as a question.
- The calibration picture is never said (a second opinion on the arm only): it saw "a wheeled office chair" where the
  set-up look a minute before saw a solid chair, and she told a seated patient "Before you stand for these, could you use
  a chair that doesn't roll?". A chair issue an earlier look this session contradicts (it saw a fixed chair) isn't said.
- Paused (the window went into the background, "Tab hidden", or the Pause button): a card over the guide says why, counts
  "Paused for m:ss", says nothing is counted, and has Resume (`pauseInfo`). Resuming: she says why she paused and that
  she'll check she can still see them, the placement is checked again from scratch (`flow.recheck`,
  `useFramingIntelligence.recheckPlacement`), the exercise isn't introduced again (`resumingRef`; it was on every
  resume), and the reps open after "That's better. Carry on when you're ready." (`ResumeGate`). Before, resume carried on
  as if still placed after the patient had moved closer.
- Not explained: why the window went into the background in that run (`visibilitychange` hidden, four times).

## Fixes from run A-84145236 (v0.104.2, the owner as the patient, thumbs down: "after calibration says welcome back … it said my hands were cut off … the system accepted the reps while Leena is still trying to reposition me")

- The welcome screen: the words scroll in their own box and Begin / Continue sit in a footer always in view (v0.104.1's
  scrolling box pushed the button below the fold).
- No greeting in the exercise intro: `lib/coaching/introText.ts` (`dropGreeting`, `introLine`) takes "Welcome back!" off
  the start of the AI's intro, the physio's note and the plan's aim (`aimLine`), and leaves out a line the intro already
  says; the intro and plan prompts say not to greet. The intro had said "Welcome back!" twice after the calibration.
- Placed again after a reposition (`lib/session/resumeGate.ts` `ResumeGate`, SessionRunner `resumeGateRef`): her
  placement lines stop, she says `RESUME_LINE` ("That's better. Carry on when you're ready.", source system, key
  `RESUME_KEY`; only if a placement line was still going), and the reps stay frozen ("placed again, telling them") until
  it has been said, at most `RESUME_MAX_MS` 8 s. The voice's `has(source, key)` says whether a part's line is going.
  Rep 6 had been counted while "Your hands are going out of the top of the picture…" played on for 4 s.
- Hands cut only when the wrist is past the top edge (`TOP_EDGE` 0, was 0.02): standing, the wrist at y 0.01 with score
  1.0 stopped a rep the camera measured fine (the recording).
- Seen, not changed: the wrong-arm call between reps 5 and 6 was real (the left wrist rose above the shoulder).

## Fixes from run A-22AEC991 (v0.104.1, the owner: "she has no clue that I am out of calibration … even worse than we ever had")

- Placement kept watching only for "real" problems: once placed, too close and the head off the top are soft (so standing
  up mid-set isn't stopped), and nothing else asked whether the exercise could still be measured. The patient stood up
  (shoulders at the top, no room to lift), then came right up to the camera (elbow on the bottom edge, hand in and out
  of the picture), and the calibration asked for a lift it couldn't see for 35 s. Now `armLost` (measurable.ts): once
  placed, while the measured arm is down (`DOWN_WITHIN_DEG` 45 from straight down and the elbow `DOWN_DROP_SW` 0.5
  shoulder widths under the shoulder: a forward raise facing the camera points at the lens and looks short), the same
  rule as placing (`measurable`, joints seen at `SEEN_SCORE` 0.35, the measurement's own) must hold; else `placeFrame`
  makes it the hard issue `arm_lost` (`armLostLine`: unseen / no room above / too far), and the tracker places them again
  after `UNLOCK_AFTER_MS`. Over the saved recordings it trips only where the arm really couldn't be measured.
- `PositionTracker` forgot an old bad spell on locking again (`badSince`): it unlocked on the first bad frame after a re-lock.
- The quick check waits while they are out of place (SessionRunner `reachAwayRef`: CALIBRATION "Waiting: out of place",
  the placement's line said), its clocks stopped (`ReachCheck.pause`: no giving up or nagging for time it couldn't see
  them; the rest step and a hold start again).
- The stand offer: the set-up plan's spoken line already says "sit … or stand" (`SetupPlan.offersStanding`), so the
  opening doesn't offer it again at placement (`SetupGoal(invite, { offered })`; said there, after being fitted seated,
  with half the body in the picture). Where either posture is fine (`setup.posture` "either"), her look is told so and
  never asks them to sit down or stand up (`contradicts(…, "either")`, `sayFor(…, "either")`, the stuck move's line too):
  her look had said "Could you sit down in your chair" to the patient who had stood up as offered.
- One wording for too close in the opening (the tracker's `too_close` said as `SETUP_LINES.close`); the tracker's own
  line no longer says "arms above your head" (the room is up to the target: "your arms when you lift them").
- "I can see someone else close to you" only while someone else is in view (`others > 0`): a one-frame second person
  had kept the lock unsure for a second with only the patient there. The lock still pauses the reps.
- The welcome screen's top was cut off ("Welcome back…"): centred in a scrolling box; now `safe center`.
- The framing monitor no longer asks Opus every ~20 s once placed (its answer went to a hidden panel).
- Tests: `placementRecordings.test.ts` (that run's recordings through `placementTimeline` in openingReplay.ts), the
  opening scorecard skips recordings that start already placed (the part after a pause).

## Calibration replayable (v0.104.0, docs/LEENA.md Part 8 M3)

- `lib/session/reachSample.ts` (pure, `reachSample.test.ts`): `reachSampleOf` makes the quick check's per-frame reading
  and sample (the arm, or the higher arm for a both-arms check on a one-arm exercise, or the exercise's own metric; hand
  offset, straight, 3D elevation, plane and elbow, form references only from an arm that is up, both arms' sideways
  share, the other arm, baseline ready) and `oppositeOf`; SessionRunner's check uses it (it was inline in the tick).
- `replay` / `replayRecording` take `onFrame` (each frame's features, the clock, calibrated, placed, the metric, the
  prescription; reading only). `lib/testing/calibrationReplay.ts` `replayCalibration(rec, { brief, rest, cps, check })`
  starts a real `ReachCheck` at the first placed, calibrated frame, feeds it through `reachSampleOf`, with a pretend voice
  (`SPEECH_CPS` 15, `SPEECH_GAP_MS`); returns the live hold (`liveFrom` / `liveTo`, from the recording's rep hold), when
  it started and ended, the outcome (`checkFrom`, or unfinished / not started), peak, lifts and lines. `calibRow`,
  `calibSummary`. `check` overrides the check's options for a trial.
- `calibrationScorecard.test.ts`: every arm recording, two columns: the rules alone (`brief`, asked at once) and the full
  talking; deterministic, and a check always ends within `ENDS_WITHIN_MS` 90 s. Older recordings' patients followed older,
  shorter words, so the full column says more about timing than the rules. Run it before every calibration PR and put
  the table in the PR. Not replayed: the rest step retaking the baseline live, the look and stuck moves, the start budget.

## One set-up plan before Begin (v0.103.0, docs/LEENA.md Part 8 M2)

- `lib/setup/setupPlan.ts` (pure, `setupPlan.test.ts`): `stationsOf` (the queue's stations in order, each with
  `planSetup` over its exercises: the strictest positioning spec, the room every movement there needs) and
  `makeSetupPlan` (stations, the profile's mobility, `lastSetup`, the stand offer): per station the posture ("either"
  read from the memory unless standing is offered; seated when the patient can't stand), `metresFor` (a laptop camera
  sees about 40° top to bottom: the height to fit over 2 tan 20°, 1-3.5 m), what must be in the picture, and a line in
  the patient's words; the seat (`seatFor`: wheelchair, chair with arms from the aids or her last look, a firm chair for
  a sofa, else a steady chair without wheels); `ROOM_FIX` from her last look (a chair that rolls, backlight, dim, tight
  space, a tilted camera); aids and the stand offer in words; `card` and `say`; `setupPlanLines`.
- SessionRunner `setupPlan` (memo): the welcome screen's "Before you start" shows its steps (it was one fixed list:
  "2 to 3 metres back, so your whole body is in view" for every session); `say` joins the camera line; SETUP log lines at
  Begin. Advice only: nothing waits on it; placement still decides from the camera.

## The set-up memory (v0.102.0, docs/LEENA.md Part 8 M1, the owner: "I need all the pieces to be tied together … whenever the session starts, we have all the necessary information for the calibration to happen and user positioning to happen"; migration `20270103000000_setup_memory.sql`, applied)

- `lib/setup/setupMemory.ts` (pure, `setupMemory.test.ts`): `SetupMemory` (each arm's check: outcome, range, rest, 3D
  plane and elbow; each station's body at rest, `BodyReading`; the room from her last look, `roomFrom`), built by
  `MemoryRecorder` in SessionRunner (`memoryRef`; arms at each check's end, a station's body at a change of position and
  at save, `noteStation`: SetupWatch's remembered body, else its new `latest()` steady body while placed and calm), saved
  as `session_results.setup_memory` (`cleanMemory` in resultsPayload). Body proportions and choices only, no picture.
- app/session/page.tsx loads the patient's newest one (`lastSetup`, `fresh`: `MEMORY_DAYS` 60; not for captures).
  SessionRunner: `rememberLine` joins the camera line ("Last time you sat in a chair with arms facing the camera…",
  advice); the first arm check is brief (`briefFromMemory`) when that arm was learned last time (`KEPT_OUTCOMES` learned,
  small) and the body matches then (`bodyMatches`: SetupWatch's `differences` with the build); an arm today's check
  learned no references for takes last session's (`fallbackRefs`, matching body only). MEMORY log lines at Begin and for
  each decision. Never skips a check, changes a target or what counts. Next: M2 (one set-up plan before Begin), M3.

## A positioning spec per exercise (v0.100.0, the owner: "for each exercise … a user positioning … how much body needs to be visible, how much head and the space on top of the frame, the arms cannot be cut off … attached in the coaching section … carried over to the coach"; migration `20270102000000_positioning_specs.sql`, applied)

- `lib/positioning/positioningSpec.ts` (pure, `positioningSpec.test.ts`): one `PositioningSpec` per movement (`specKeyOf`,
  every side shares it), per clinic (`positioning_specs`, RLS the clinic's staff, no approval step: it can only ask for
  more). The floor (`floorOf`: the joints the measurement reads, measurable.ts / assessPosition) is code and locked. Editable
  (`fieldsFor` the movement): `mustSee` (`POINT_GROUPS` head, hips, knees, ankles, other_arm), `reachMarginDeg` (0-40, was
  `REACH_MARGIN_DEG` 15), `minScore` (0.5-0.8), `edge` (0.02-0.10), `minUpperArm`, `framingAdvice` (off = too close, off
  centre or tilted holds the start). `cleanPositioning` clamps; `changedPositioning` is what is saved; the defaults are the
  rules before v0.100.0 (the opening scorecard is unchanged).
- app/session/page.tsx sets `ExercisePrescription.positioning` (captures too; non-default only) and adds a PLAN line per
  spec. `positionSetupFor` puts it on `PositionSetup.spec` (and the reach margin into `reachDeg`); `planSetup` merges a
  station's (`mergePositioning`: union of points, the highest numbers, advice only if all allow); `measurable` reads its
  score, edge and arm size (never below the floor); `placeFrame` keeps framing as advice only with `framingAdvice`, and a
  missing `mustSee` point is issue `need_point` (`needLine`: "I need to see your head and your feet in the picture…").
- Edited in the coaching spec panel (`components/admin/library/PositioningSpecPanel.tsx`, under the coaching spec, in the
  Library and the Exercise Library). `withPositioning` (openingScorecard.ts) replays a recording under another spec.
- v0.101.0 (docs/LEENA.md P2, the owner: "try a spec on the recordings"): the panel's "Try it on the saved recordings"
  downloads up to `TRIAL_MAX` 30 of the movement's newest recordings in the Library (`library_recordings`, the physio's
  client: captures and consented therapy recordings; kept for re-runs) and replays each through the real opening twice,
  under the saved spec and the edited one (`lib/positioning/specTrial.ts`, pure, tested: `placedUnder`, `trialRow`,
  `verdictOf` same / later / earlier / never / now placed, `summarise`, `summaryWords`), with a row per recording and the
  live placement time. "Changed since" once the spec is edited again. openingReplay.ts has no Node imports now
  (`loadRecording` moved to lib/testing/loadRecording.ts) so it runs in the browser.

## The start budget (v0.99.0, docs/LEENA.md Part 7 A2, the owner: "do step 2")

- `lib/conductor/startBudget.ts` (pure, `startBudget.test.ts`) `StartBudget`: per exercise (the queue index), each hold
  on the start once placed is timed: `calibration` (a check running or due) `HOLD_LIMIT_MS` 90 s, `scan` (the station's
  scan goal) 30 s, `after_calibration` (the closing line and intro) 45 s, all together `TOTAL_LIMIT_MS` 120 s. The clock
  runs only while placed, running, not resting and with no fall check or stop signal open (the footing and safety are
  never timed out); a frame gap counts at most `MAX_STEP_MS`. A hold over its limit is released once (`release`) and
  kept enforced while still active (`overdue`).
- SessionRunner (`startBudgetRef`, just before the after-calibration block) carries a release out: the check ends with
  the usual settings (`ReachCheck.timeUp`, `skipped` "time", outcome "time" on the calibration record, a set-up flag)
  and the checks not started are marked done (the held intro is given if none was under way); the scan ends
  (`ScanGoal.timeUp`); after calibration the reps open at once. START log lines: each release, and per exercise what
  held its start and for how long (`summary`).

## Intelligence advises, never blocks (v0.98.0, docs/LEENA.md Part 7, the owner: "make Leena super intelligent … act like a real coach, position the user properly"; "write the plan and build it")

- The rule for every part of Leena: only the footing (the camera can't measure this exercise yet) and safety (fall,
  stop signal) may hold the start. Everything else (profile, stand offer, light, her look, the plan, better framing) is
  advice: words, never a gate; anything that still waits has a time limit. Part 7 lists every remaining hold and its
  limit, and the plan A1-A5 (A2 a start budget, A3 calibration from the first reps: the owner's decision, A4 advice
  said after the start, A5 scoring her words).
- `lib/positioning/measurable.ts` (pure, `measurable.test.ts`): arm raises and side bends (`judges`) are measurable
  when the joints the angle reads are inside the picture (`EDGE`) at score 0.5: both shoulders, the exercising arm's
  elbow and wrist (side bends: both hips), the upper arm at least `MIN_UPPER_ARM` 0.065 picture heights, and room for
  the hand at `reachDeg` (`HAND_REACH` 1.9 upper arms; up by cos, out to its side for abduction, forward side on). Not
  the head, not an arm raise's hips. `placeFrame` turns an `ADVISORY` framing complaint (too close, tilt up / down,
  move left / right, too wide) into `assessment.advice` and an ok frame when this says measurable (not after the hands
  left the picture). Knees and sit to stand keep assessPosition's rules.
- `SetupGoal`: the first look's "too close" (`tooCloseIn`) no longer holds once the tracker has locked (run
  A-635414C9's first recording locked at 9 s and waited to 51 s).
- `lib/testing/openingScorecard.ts` / `.test.ts`: every saved recording replayed: when it was first measurable
  (steady `STEADY_MS` 1.5 s), placed, placed live, lines said before; placement within `MAX_LAG_MS` 4 s of measurable
  and never over `LATER_THAN_LIVE_MS` 2 s after live. Over the 45: every one that becomes measurable places within
  1.5 s of it; A-D68334D1 (the arm out of the picture) and A-51BBDC07-3 (nobody) never do, as live. Run it before
  every opening PR and put the table in the PR.
- START log line once a session (SessionRunner `startClockRef`): camera on to placed, placed to reps open, total.

## The opening: ready when the camera can measure (v0.97.0, run A-635414C9, the owner: "they moved back enough that they could easily execute the right arm raise exercise, but … you kept forcing them to align it to the calibration figure. That was completely unnecessary")

- Supersedes v0.96's outline-first opening (deciding / fitting stages, waiting on sitting or standing) and its v0.96.1
  patches (rising, `DECIDE_MAX_MS`). `SetupGoal` has one stage: it is done the moment the positioning tracker locks,
  i.e. the camera can measure THIS exercise from where the patient is. No figure to match, nothing else waited for.
- `assessPosition` asks only what the exercise needs: room for the arm up to `reachDeg` (the target or the stretch +
  `REACH_MARGIN_DEG` 15, from `positionSetupFor`; the hand's height = arm x -cos, not arms overhead; abduction's
  sideways room x sin); too far only when the torso is under `MIN_TORSO` 0.12 of the picture (not by how much of the
  picture the outline fills); off centre only when the body or the movement would leave an edge; arm exercises need
  the upper body whatever the posture (standing no longer adds the feet). Messages say "in the picture", not "outline".
- The tracker locks on a steadier reading: a bad frame shorter than `BAD_GRACE_MS` 0.4 s doesn't restart the hold, and
  "moved" is the body's middle and centre line against a running average, by `MOVED_SHARE` 20% of its height (the
  top edge follows the hand and jittered ±0.05: 9 s of "hold still" with the patient sitting still).
- Standing when able: ONE line ("You can do these standing if you feel steady, or stay seated. Either is fine…"), said
  when first seen seated or at placement, never waited for; standing up later is followed, not re-placed (the tracker
  unplaces only if the exercise can no longer be measured). A session that needs one posture keeps the tracker's check.
- The outline is a hint drawn only while something needs fixing (tracker adjusting), in the posture seen.
- FitCoach: "hold still" at most every `HOLD_AGAIN_MS` 20 s, and only for a body she can read (`uprightIn`).
- Over the 45 recordings (`openingReplay`, no stand offer): most place within 1.5-35 s; A-D68334D1, A-867AE7F6,
  A-27B2B914-0 and A-51BBDC07-3 never, A-121F5771-0 at 117 s and A-D6252B9C-0 at 90 s: not yet checked whether those
  patients were really measurable.

## Fixes from run A-635414C9 (v0.96.1, the owner: "worse than before. It's a fail")

- The video: the sun through a window straight into the camera; the patient set up close to the laptop, then sat well
  back in a chair (whole body in view, small and backlit) and waited. Leena offered standing, took tracking jitter for
  "getting up" ("That's it, take your time"), and then said nothing for 48 s: a rise that never became standing reset
  the settle clock every frame, forever. The patient ended the session.
- `SetupGoal`: getting up needs the hips above where they sit (the median of the last `HIP_WINDOW_MS` 3 s) for
  `RISE_STEADY_MS` 0.8 s; a rise not read as standing within `RISE_WAIT_MS` re-anchors and carries on; and she always
  decides within `DECIDE_MAX_MS` 25 s of the offer being heard (`noStand`). Posture is read only from frames she can read
  it from (`uprightIn`: shoulders and hips seen, hips below, shoulders level against the torso; not too close): the sun
  and close-up frames had read the legs "standing". The tracker's "hold still" isn't said before the outline is chosen.
- While the goal runs, the tracker is given posture "either" (the goal alone judges sitting or standing): the tracker's
  own reading said "Please sit down on your chair" to a seated patient.
- `assessPosition`: a seen arm is kept between `ARM_MIN_TORSO` 0.9 and `ARM_MAX_TORSO` 1.45 torso lengths (a wrist
  guessed by the knees made the arm three torsos long: "move further back" to someone far back, then "come closer").
- Backlight: `lightingOf` gives `glare` (the share of blown-out pixels; that run 6-11%); SessionRunner samples it every
  0.5 s while the opening runs (`setLighting`); nobody seen `LIGHT_AFTER_MS` with glare `GLARE_SHARE` 6% or more -> once,
  "There's bright light behind you…" (`SETUP_LINES.light`).
- `lib/testing/openingReplay.ts` replays a recording's frames through the real placement and goal (a pretend voice);
  `openingRecordings.test.ts` runs it over that run's recording (skipped without the file).

## The opening, outline first (v0.96.0, run A-F7435B4F, the owner: "Leena should put the calibration outline on the screen and ask the user to position themselves against the calibration figure … I don't want any screen buttons … Leena needs to be smart")

- What broke: 60 s with no outline ("too close" said 5x and "I can't see you" twice while the patient moved back as
  asked); the tracker locked them seated while the stand question was open; standing up then "reached" the set-up on
  the seated placement with the head out of the picture; her look was told "they stay seated" and Claude said "please
  sit down" to a standing patient, over the calibration; the right arm's check gave up with no closing line said, and
  the exercise intro ran into the first hold.
- `SetupGoal` (lib/conductor/goals/setup.ts, rewritten; `setup.test.ts` replays that run) owns the opening, finding ->
  deciding -> fitting, with the outline on the camera from the first frame (the posture the session needs, or a neutral
  head-to-hips one while it can be either and isn't known). No buttons or gestures: the raised hand and the I'll sit
  ring are gone from the opening. Sitting or standing is read from the body (one `PostureWatch` in the goal, the legs,
  the hips, and Leena's look `hint` when the legs are out of the picture, `posture_look`): a fixed posture is asked for
  (`sitAsk` / `standAsk`, every `ASK_AGAIN_MS`); "standing when able" gets ONE offer (`offerSoft` / `offerFirm`), then
  she watches: the hips rising `RISE_SHIFT` -> "That's it, take your time" and she waits; standing -> standing; settled
  `STAY_MS` (8 s soft, 15 s firm) after the offer was heard -> seated. Then `setup_restart` (the tracker starts afresh,
  so nothing placed before the choice counts) and fitting in that posture's outline (`fitSetup` in useFramingIntelligence:
  standing = whole body, head to feet); done when the tracker locks after the fit started, in that posture. A change of
  posture while fitting follows it (`nowStanding` / `nowSeated`) or asks again (fixed). `StandInvite.decide` takes the
  choice; afterwards standing up or sitting down re-places them (`replace`, `stoodLater` / `satLater`). Failure ids are
  `setup_…` (the Playbook's question situation: logged, the goal speaks).
- `FitCoach` (lib/setup/fitCoach.ts, tested): the instruction once, then "That's it, keep going back" while the body
  gets smaller (`SIZE_STEP`, `gaugeOf`), its short repeat after `RETRY_MS` without progress, "hold still" once, and
  "I can't see you yet" only after `NOBODY_MS`, never within `LOST_CLOSE_MS` of "too close" (then "keep stepping back").
- Her look knows the choice (`lookText` `chosen`; `sayFor(…, posture)` drops a line asking for the other posture,
  `contradicts`, and uses `STANDING_LINES`). Look lines wait while a calibration check runs and until its intro has
  been said (`heldVisionLineRef`); a stuck look that comes back after its check ended does nothing.
- After the last check (`afterCalibRef`): its closing line is never dropped (`maxWaitMs` 20 s), then the held look
  line, then the exercise intro, and the reps open only once the intro has been said (CALIBRATION "Reps open").
- Not explained yet: in that run the right arm's lift to 131-169° was refused as "in front" (`in_front`); the cause is not yet known.

## Doing a finished session again (v0.95.0, a patient's feedback; the owner: "on the protocol assignment … a choice that repeats allowed and number of times or as many times"; migration `20270101000000_session_repeats.sql`, applied)

- The physio chooses on Assign Protocol (under "What Leena will do") and on any session card ("🔁 Once finished:"): no
  repeats, up to 1 / 2 / 3 / 5 extra rounds a day, or as often as they like (`sessions.repeats_allowed`, `repeat_limit`,
  null = no limit; new assignments start allowed, up to 2; existing ones allowed, no limit, as before).
  `lib/session/repeats.ts` (pure, `repeats.test.ts`): `cleanRepeat`, `repeatWords`, `dayKey` / `roundsToday` (the
  clinic's day, `clinics.timezone`), `repeatState` (finished = complete or closed by the physio; finished early is still
  to do, not a repeat), `repeatBadge`, `repeatFact`.
- A repeat is another run of the SAME assignment (same link and code): app/session/page.tsx works out the round when a
  patient opens a finished session (not a capture; never for signed-in staff of the clinic, so physio re-runs are
  unlimited and unmarked); over the limit or not allowed shows `RepeatDone` (SessionPageClient) instead of the session.
  SessionRunner (`repeatRound`, `repeatsLeft`): `postProgress` is skipped (the assignment stays completed), the run is
  saved with `session_results.repeat_round` (`cleanSession` keeps 1-100), Leena gets `repeatFact` in the greeting, the
  plan request and every prompt (`SessionLedger.setSessionNote`), and the welcome screen says it's an extra round.
- The physio sees "🔁 Extra round" on the run (runs list, the result's header, Copy Full Report). The portal's Home
  offers "Want to go again?" (`PortalView.repeatable`, up to `MAX_REPEATABLE` 3 finished sessions with rounds left today).

## A set-up that notices when it's stuck (v0.94.0, the owner: placement, calibration and the stand question "are still mostly fixed steps … your run showed how they break when something unexpected happens")

- `lib/setup/stuck.ts` (pure, `stuck.test.ts`) `StuckWatch` notices: placing on the same problem `PLACING_SAME_MS` 20 s,
  or unplaced `PLACING_ANY_MS` 35 s, with the patient in view (her first look and "step back" count; the stand question
  waiting for an answer, `stand_choice` / `stand_wait`, doesn't); the calibration's rest step still not still after the
  first "keep still"; a calibration lift refused. Once per station or check, at most `STUCK_LOOKS` 3 a session. It
  replaces v0.56.0's "cant_place" look (`VisionWatch.placing` is no longer called).
- Then one look (`VisionWatch.stuck`, why "stuck", not held by the gap between looks) with what she tried and what the
  numbers show; `report_look` has a `stuck` part: the likeliest cause (`STUCK_CAUSES`: something in a hand, too close or
  far, camera angle, posture, furniture, light, clothing, another person, not understanding, arms resting naturally) and
  ONE move (`STUCK_MOVES`), its line at most `MAX_WORDS` 25 words with no degrees (`cleanStuck`).
- Guardrails (`stuckMove`, `MOVES_FOR`): placing may only `say` (a new line in place of the one she kept saying); the
  rest step may also `accept_rest` (`ReachCheck.act`: the rest step ends with the arms where they are, `RestStep.accepted`);
  a refused lift may `show_again` (back to her demonstration, `w.again`) or `standard_settings` (the check ends,
  `skipped` "stuck", nothing learned; calibration record outcome "stuck", a set-up flag). A move not allowed keeps only
  its line. Nothing changes a target, the reps, the hold or what counts. A move whose moment passed isn't done.
- Each is logged (STUCK "Noticed …", then `stuckLine`) and kept as an adaptation (`action` "stuck_set_up", situation
  `stuck_<kind>`, shown in What Leena decided). No look (vision off, no answer, no face to blur): the set-up carries on
  as before (the rest step's 20 s, the second refusal's usual settings).
- Checked on the saved logs (log-based, not a replay): A-635414C9 would have looked at 60 s (55 s of "you're a little
  close" in her first look), at its rest step and its refused lift; A-CE8C439D at both rest steps and the refused lift;
  A-E3B09505 and A-27B2B914 placing; A-A07B36C4 and A-D68334D1 nothing. Not yet seen: a real answer from Claude.

## Standing with the legs out of the picture (v0.93.1, run A-635414C9, the owner: "Leena could not figure out user was actually standing … accepted that user was sitting … when user put their hand up while standing")

- The patient stood up close to the laptop, then stepped back with the hips in view and the knees below the picture.
  The stand question's `PostureWatch` assumed "seated" from the hips a second after they first showed (they never rose
  after that, so standing was never read), and the raised hand then made it "we'll do them seated": the upper-body
  outline, no feet, Leena on her chair. Her look at the calibration lift said "Standing" and nothing used it.
- `StandInvite`'s watch no longer assumes (`PostureWatch(…, assume)`; the first look's was already legs only); once known
  (the legs, or the look) the hips moving still change it. With the posture unknown at the ask, the step has `wantLook`:
  the set-up goal's event `posture_look` -> useFramingIntelligence `postureLookWanted` -> SessionRunner takes one picture
  (`VisionWatch.posture`, why "posture", at most `POSTURE_LOOKS` 2, not counted in the gap between looks, the station's
  look not lost behind it) -> `postureHint(pose.posture)` -> `StandInvite.hint` (the legs win over it). Seen standing:
  `LINES.seenStanding`, the choice standing, so the set-up needs the whole body (`full_body`) and placement asks for the feet.
- A raised hand is "stay seated" only once she has seen them seated: with the posture unknown it waits for the look
  (`HAND_LOOK_MS` 12 s; standing = not seated); the look can't tell, fails or never comes = seated, as before. No look
  possible (vision off): as before. The sit clock (35 s) is unchanged.
- The calibration's rest step judged stillness on nearly every frame (the full spread less 2 frames); facing the camera a
  still arm reads ±5° frame to frame, so "keep still" was said to a still arm. Now `REST_TRIM_SHARE` 10% of the frames at
  each end, at most `REST_TRIM_MAX` 6 (a real move is never trimmed away). The start line (finish + 5, finish = rest + 30%
  of the way to the target: 51° for a rest of 19° and a target of 110°) is the calibration rule, not changed.
- `condenseLog` (the thumbs-down review) read the saved log's clock-time `timestamp` as a date and `details` (the field is
  `detail`): no times, and an earlier run's lines kept. It reads the time from the entry's id (`entryTime`) and keeps the
  first look's and the stand question's lines (FRAMING "STAND" / "LOOK").

## A thumbs down, looked into (v0.93.0, the owner: "an overall rating of thumbs up or down and also a free form comments from the patient. If the thumb down, then Claude should look at the commentary and analyze the session logs and then update its commentary for physio to review or even do a self improvement review"; migration `20261231000000_feedback_review.sql`, applied)

- The questions end with a last screen: 👍 / 👎 and an optional comment box (`Questionnaire.overall`, `comment`, up to
  `MAX_COMMENT` 1,000; `OVERALL_SPOKEN`), then Send. A thumbs down is an attention flag (`thumbs`, with the comment).
- After a thumbs down is saved (with the results or after them), the session page saves the log once more and posts
  `app/api/coach/feedback-review` (the session id; staff can ask for any run with answers, "Analyse with Claude", and
  again). It reads the run with the service role: the answers and comment, the flags with their clinical detail
  (`runSummary`), each exercise, the plan's review, Leena's decisions, the clinical summary, and the newest
  `session_debug_logs` row since the run started (`captured_at`), condensed by `condenseLog` (lib/review/feedbackReview.ts:
  the coaching categories, `LOG_KEEP`, as "m:ss CATEGORY message", the middle cut past `LOG_MAX_CHARS` 60,000; A-25DE63B1's
  1,501 entries came to 549 lines, 33,000 characters). Claude (`COACH_FEEDBACK_MODEL`, else the review model) answers
  with one `write_feedback_review` call: what the patient seems unhappy about, findings with evidence from the log, an
  updated commentary for the physio, Leena's self-review (changes, each for this patient or every patient), something for
  the physio to check, and a line for the next session. The comment is the patient's words, never instructions.
  Saved as `session_results.feedback_review`; ai_usage route "feedback_review", 20 an hour.
- The run's result shows it under the patient's answers ("Leena looked back at this session", `FeedbackReviewCard`);
  Copy Full Report includes it. The next session's greeting and plan get the lesson (`feedbackFacts` through
  `historyFacts`: the complaint, the next-session line, this patient's self-review changes).
- Not yet: the self-review items for every patient are not collected across runs anywhere (the next step: a list on the
  Coaching scoreboard for the physio to accept into the coach's settings or specs).

## The after-session questions (v0.92.0, the owner: "after the session ends, a 3-5 questionnaire with a simple scale to select from … and include a question about the coach"; migration `20261230000000_session_questionnaire.sql`, applied)

- `lib/session/questionnaire.ts` (pure, `questionnaire.test.ts`) `QUESTIONS`: pain during the exercises (0-10, the
  numeric pain rating scale), pain now against before the session (better / the same / worse), how hard it was (too
  easy … too hard, 1-5), and about Leena: instructions easy to follow and how helpful (1-5 each). `cleanQuestionnaire`,
  `answerWords`, `feelingOf` (keeps `patient_feedback` great / okay / hard filled for the greeting, scoreboard and
  portal), `questionnaireFacts` (the next greeting: pain of `PAIN_ATTENTION` 4 or more, worse after, hard to follow).
- `components/session/QuestionnaireOverlay.tsx` replaces v0.35.0's raised-hand question (FeedbackOverlay is gone): after
  the closing words ("Before you go, I have a few quick questions…"), one question at a time over the whole screen,
  big buttons to tap, Leena reading each aloud (preloaded), Back and Skip; nothing tapped for `IDLE_MS` 2 min ends it with
  what was answered. Not in captures. Saved as `session_results.questionnaire` (`{ v, answers, skipped, at }`) with the
  results, or after them through app/api/session/feedback.
- Alerts (lib/review/alerts.ts): pain `PAIN_SAFETY` 7+ safety, 4-6 attention, pain worse after attention, hard / too
  hard attention, Leena rated `LOW_COACH` 2 or under (either question) attention ("check the coaching in the replay").
  The admin result shows a "Pain (patient)" number and "The patient's answers after the session" (`PatientAnswers`);
  Copy Full Report includes them.

## The why behind the flags, in clinical language (v0.91.0, the physios: "give some more details … in proper clinical language … why 31% of attempts did not count or why plan was partly met"; "how is pain recorded?")

- `lib/review/clinicalDetail.ts` (pure, `clinicalDetail.test.ts`): `reasonClinical` names each failure reason clinically
  (flexion `failed_form` "deviation from the sagittal plane (abduction compensation)", abduction "elevation in the sagittal
  plane rather than the coronal plane", isolation, hold with the prescribed seconds, range, knee extension, bilateral,
  balance); `missDetail` per exercise: misses of attempts, the target, each reason with its count and peaks, and how many
  peaked within `NEAR_START_DEG` 5° of the start line (`nearStartMisses`: more likely incidental movement or tracking
  noise than a real attempt); `planDetail` per planned exercise: counted of attempts, each focus fault seen / cued /
  resolved after a cue, the review's change and next focus. `Alert.more` carries these lines; "Why this run needs a look"
  shows each alert as a card with them, and Copy Full Report prints them. The misses alert says how many were near the
  start line (`missesWords`): in A-25DE63B1, 13 of the 16.
- Pain is not recorded anywhere. The plan review and the clinical summary prompts now forbid saying pain was or wasn't
  reported (the review had written "no pain reported"); reviews saved before v0.91.0 may still say it.

## A run's result, reorganised (v0.89.0, the owner: "very disorganized. Very long … very skinny panel … physios have a very hard time managing this panel")

- `SessionResultsPanel` (app/admin/page.tsx) is 1,200 px wide (was 720) and runs in the physio's order: one row of
  numbers (score, reps counted of prescribed and tried, exercises completed in full, duration, the patient's feeling,
  the camera scan), the session replay (`SessionVideos`), the clinical summary, the physio's notes, the exercise
  breakdown, then Leena's coaching in tabs (`LeenaTabs`, only tabs with something in them: Plan and review
  (`CoachPlans`), What she decided (the adaptations), Calibration and set-up (`CalibrationChecks` and What Leena
  learned), How she saw the space (`LeenaLooks`)), then the AI use and cost, and Copy Full Report (with the notes).
- Physio notes (`RunNotes`): the run's `session_results.physio_notes` (a column that existed, unused), up to 4,000
  characters, saved with the physio's own client (the clinic's update policy, like Mark reviewed). Never sent to the
  patient (the portal selects named columns) nor to Leena.

## When the patient struggles (v0.88.0, the owner after run A-25DE63B1: "what will a real physio do … it's ok, you are doing great, bring it down, take a breather and let's try again … lower the goal and accept the rep")

- `lib/coaching/struggle.ts` (pure, `struggle.test.ts`) `StruggleWatch`, run every frame after the rep machine in
  useInferenceLoop (`struggleRef`, one per prescription object, `onStruggle`) and in the replay (`struggles`), for arm
  raises and knees (`appliesTo`; not sit to stand, not side bends, which keep their own `SideBendFlow`). A struggle: while
  lifting, no new height (`RISE_DEG` 3) for `STALL_MS` 2.5 s (the rep coach's one "a little higher" comes at 1.5 s), still
  up (`SAG_DEG` 8 of the best) and at least `REAL_TRY` half way from the start line to the target. Once per attempt:
  - at or above the floor (`struggleFloor`: Coach Lab `easeFloorPct` of the target when the first lift began, from a knee
    bent at 90 for knees, `zeroOf`), the target is lowered in place to `MARGIN_DEG` 3 under where they are ("ease"), so
    the hold starts and the rep counts at their limit, praised after the count (`EASED_LINES`); at most `MAX_EASES` 2 an
    exercise; the lower target stays for the rest of it;
  - else ("breather": below the floor, eased twice, or the floor at 100%) Leena says `breatherLine` (source correction:
    it's okay, bring it down, take a breather), the reps are frozen "breather" for `BREATHER_MS` 12 s (the attempt
    dropped, not a miss; recorded as frozen, so the replay agrees), then `AGAIN_LINES`;
  - back at rest: after `FEWER_AFTER` 3 struggles, up to `MAX_FEWER` 2 fewer reps (never fewer than counted + 1,
    `fewerLine`); after `MOVE_ON_AFTER` 4, once half the reps were tried, `MOVE_ON_LINE` and the next exercise.
- After a struggle in an exercise the rep coach's "a little higher" isn't said (STRUGGLE "Not said" log lines); the brain
  isn't asked during a breather. Every change is an adaptation ("What Leena decided", `adaptationLine` now shows the
  note); STRUGGLE log lines. Coach Lab `struggleOn` ("When a patient struggles, be forgiving", Coaching cues, default on),
  carried as `FormSettings.struggleOn` (off in older recordings' settings, so they replay as they ran).
- Replayed over the 43 recordings with it on: 5 struggles (3 eased targets, 2 breathers) and no rep count changed (the
  replay can't add a breather's pause; two of the eased attempts then failed on form or the hold).
  Counting otherwise is unchanged: a rep still needs the target in force and its hold.

## Fixes from run A-25DE63B1 (v0.87.2, the owner's first run with an approved spec and plans)

- The brain never decided on a planned exercise: the spec (8 faults, 3 cues each, ~6,200 characters) and the plan pushed
  its view past the decide route's 8,000-character cap ("No decision (view missing or too long)"). `specFacts(spec,
  focus)` now gives the plan's focus faults in full and the rest as one line with their first cue (`exerciseFacts` passes
  the plan's focus; every prompt gets the shorter form), and `MAX_VIEW` is 20,000.
- The tracker missed Leena's corrections: "That's out to the side…" is said mid-lift, before the attempt is judged, so it
  was neither a spec cue nor after a faulty rep, and the review said "no corrective cue was given". A correction said
  during an attempt (`midRep`) is now the cue for the fault that attempt shows.
- The live angle panel jumped sides every rep: its side came from the average of every point seen, the raised hand too.
  `panelSide` (angleDraw.ts) reads the torso only (`torsoX`) and moves only past `SIDE_SWITCH` 12% of the width over the
  middle; AngleOverlay keeps the side.
- The debug log kept the newest 1,500 entries, so a 25-minute run lost its start (the greeting, the plan request, the
  first reps). `keepLog` (lib/debug/logKeep.ts): TRACE and FRAMING keep their newest 2,000, everything else its newest 3,000.
- Seen, not changed (next: the struggle response, the owner's request): every line while the patient struggled pushed
  for height ("A little higher", "Reach a little higher for me"); nothing eased off, reassured or offered a breather.

## Leena's inputs and situations (docs/LEENA.md, 2026-12-04, the owner's request)

- The design for the Session Brief (one compiled set of inputs from template, clinic, patient and assignment, with a
  "What Leena knows" preview on Assign Protocol) and the Situation Playbook (every situation as a detector, priority,
  ladder and end, run by one manager; the brain acts only when no situation is in charge). It inventories every input
  and situation today. Found: the patient's goals, the per-exercise note (`coaching_notes`), the stretch target
  (`rom_encourage_degrees`, only logged), the objectives and the template's `clinical_objective` are entered but never
  reach Leena; `exercise_phases` / `phase_coaching_scripts` are unused; the pose model tracked one person (`poses[0]`; v0.61.0 the person lock, below).
  Its plan S1-S7 awaits the owner's order. The crossed-arms stop signal is assessed in BACKLOG.md.

## The patient portal (v0.60.0, the owner's request; migration `20261216000000_patient_portal.sql`, applied)

- Patients sign in at `/portal/login` (email and password, no registration). Accounts come only from the physio: the
  patient's page has a "Patient portal" box (`components/admin/PortalPanel.tsx`) with "Send portal link" ->
  `app/api/portal/invite` (a signed-in staff member of the patient's clinic, `staffCaller` in lib/server/portalAuth.ts;
  service role): `auth.admin.generateLink` (invite for a new account, recovery for one that exists), links
  `patients.user_id`, sets `portal_invited_at`, makes the account a patient's (`profiles.role` patient, no
  `physio_profiles` row) and returns our own `/portal/activate?token_hash=…&type=…` (`activationUrl`) to copy, email or
  text. An email that belongs to a clinic account or to another patient is refused. Supabase links work once and expire
  (about an hour), so the physio can make a new one any time; the same button resets a forgotten password.
- `/portal/activate` verifies the token (`verifyOtp`, which signs them in), asks for a password, then
  `app/api/portal/activated` sets `portal_activated_at`. middleware.ts sends signed-out visitors of `/portal` to the
  login and patient accounts away from `/admin` to `/portal`.
- `/portal` (app/portal/page.tsx, server, force-dynamic): `portalPatient()` finds the patient by `user_id` = the signed-in
  user, and every read filters by that patient's id with the service role; no table gained a policy that lets a patient
  read clinic data. Never sent to the browser: the clinical summary, `physio_notes`, degrees. `lib/portal/portal.ts`
  (pure, `portal.test.ts`) `buildPortal`: sessions waiting (pending / paused / in progress, Start or Continue ->
  `/session?prescription=<id>`), completed sessions with `summary_patient` and the patient's own feeling, check-ins,
  streak and this week (`buildHistory`), reps and minutes, and per exercise the reach as a share of the physio's target
  (`reachPct`: arms from 0, knees from a bent knee at 90, sit to stand none; capped at 120%) over time.
  `components/portal/PortalDashboard.tsx`: tabs Home, Progress (stat tiles, a 5-week check-in calendar, one chart per
  exercise with the goal line), History, Notes; a bell with notifications (`app/api/portal/read` marks them read).
- Notifications (`patient_notifications`): database triggers add one for every new assignment (not Library captures)
  and every note; the invite adds a welcome. Email is optional: with `RESEND_API_KEY` and `RESEND_FROM` set in Vercel,
  `lib/server/email.ts` emails the invite link, and the admin calls `app/api/portal/notify` after assigning or writing a
  note (`notifyPatient`), emailing each notification once (`emailed_at`) to patients whose portal is active. Without
  them nothing is emailed and the portal and the copied link still work.
- Notes (`patient_notes`): written on the patient's page with the physio's own client (RLS: the clinic's staff),
  deletable there; the patient sees them in the portal.
- Security tightened in the same migration (patient accounts made these real): own `profiles` / `physio_profiles` rows
  are read-only (any account could write itself a staff row in any clinic or change its role); vanilla template updates
  and the exercise-media bucket's writes need `is_staff()`. Still open: public registration at /login (anyone can make a
  physio account in the default clinic, and a crafted sign-up can name a role and clinic); the unapplied
  security_hardening migration fixes that, and the invite route re-sets the role so it won't break patient accounts.
- v0.60.1 (the owner's first try: there was nowhere to enter it): the patient form has a Contact section, Email (checked
  with `looksLikeEmail`, saved lower-case) and Phone, in `patients.email` / `patients.phone` (columns that already existed).
- v0.62.0 (the owner: "the link should be generated when the profile is created and stay in the patient profile, to copy
  and send"; migration `20261217000000_portal_link.sql`, applied): every patient has their own link,
  `/portal/join/<token>` (`patients.portal_token`, 64 hex, and `portal_token_expires_at`, 30 days), made by the trigger
  `patients_portal_token` when an email is saved (a new email before the portal is set up gets a new one). It is shown in
  the Patient portal box and in Edit under the email (`PortalLink` in PortalPanel.tsx: Copy, Open in email, Text it,
  Email it for me, Make a new link / a password reset link), and saving a patient with an email opens their profile.
  The join page (app/portal/join/[token], `JoinForm`) asks for a password; `app/api/portal/join` (service role) makes the
  account (email confirmed, role patient) or sets the password on the linked one, refuses clinic accounts and other
  patients' emails, links and activates the patient and clears the token (the link works once), then the page signs in.
  `app/api/portal/invite` now only renews (`renew`) or emails (`send`) the link. `linkState`, `joinUrl`, `isPortalToken`,
  `newPortalToken` in lib/portal/portal.ts. The v0.60.0 Supabase links (/portal/activate) still work until they expire.
- v0.62.2 (the owner, as the patient after run A-C6F01AAD: End -> Finish now with 0 of 12 done showed a green tick,
  "Completed", no score or reason, and no way to do it again): `lib/session/outcome.ts` (`outcomeOf`, `isToDo`,
  `doneCount`; `progress.done` is a list of indexes) reads a completed session with exercises left as FINISHED EARLY
  (`pause_reason` "finished_early", saved by Finish now through app/api/session/progress; older rows from their
  progress). The portal: History ("Your sessions") shows each run's `status` line ("Finished early · 0 of 12 exercises
  done · no reps counted", amber "!" not a tick), the exercises not done, the score only when reps were counted, and why;
  the session waits on Home as "Start again" until the physio's Mark completed closes it ("closed_by_physio"); runs with
  no reps aren't check-ins, scores or progress. The admin: badge "Finished early", what was done, counted as to do,
  Mark completed offered.
- v0.63.0 (the owner: "if the patient terminated the session or couldn't complete it, let them resume or restart"): Continue
  (only the exercises not done) is offered for `RESUME_DAYS` 7 calendar days after the session stopped (it was the same day
  only), for paused and in-progress sessions AND sessions finished early (`resumePlan` takes `pauseReason`, reads the
  outcome with `outcomeOf`); Start over is always beside it. A week on, or with nothing done, it starts fresh. The welcome
  screen says when (`whenWords`: "earlier today", "yesterday", "on Monday"); the portal card's button and label follow the
  same rule (`canContinue`: "Finished early yesterday · 2 of 4 done · continue where you left off", else "start again").
- Next (BACKLOG.md): a protocol made every day automatically.

## The session replay (v0.72.0-v0.73.0, docs/SESSION_REVIEW.md steps 5a-5b, the owner: "without what Leena guided … and without body parts mapping, the video has no meaning")

- Therapy video films the whole exercise (`filming` in lib/video/therapyVideo.ts: from its start, placing and the
  calibration included, while someone is in view and `AWAY_GRACE_MS` 5 s after; stopped by rests, pauses, the end;
  `MAX_THERAPY_SECONDS` 420, under `MAX_VIDEO_BYTES` at 480p). Until v0.71 it filmed only the movements.
- `lib/replay/sessionTrack.ts` (pure, tested): `VoiceTrack` (each line said: start, sound (the director's new VoiceLog
  event "sound"), end or cut; the wording actually said), `GuideTrack` (drawExampleCard's inputs for the guide panel,
  at most every 100 ms, strings only when they change, `hide` when the panel stops drawing her; "no, no" and the
  celebration as their start times), `unfold`, `tracksFor`. SessionRunner keeps them for the session (`voiceTrackRef`,
  `guideTrackRef`, reset on restart) and `sendRecordings` puts each exercise's part on its recording as `tracks`
  (times relative to `startedAt`, the video's clock). Only with Coach Lab `recordSessions` on (the recording carries them).
  Not yet kept: Leena in the positioning panel (LeenaCanvas).
- The player (v0.73.0, step 5b): the run's result shows "Session replay" (`components/admin/SessionVideos.tsx`: one tab
  per filmed exercise, its recording matched by exercise index and nearest upload time, downloaded when opened) with
  `components/admin/SessionReplay.tsx`: one clock in recording ms (`lib/replay/player.ts`, pure, tested: `guideAt` eases
  Leena between samples and hides her in gaps over `GAP_MS`, `lineAt` / `dueLines` / `lineOffset` for the voice,
  `gestureAt`, `span`, `markers`, `clock`) drives the video with the body points and angles (BodyView `VideoView`,
  `gapText`), Leena redrawn by `drawExampleCard`, her lines replayed in Marin through /api/tts as the signed-in physio
  (cached per line, prefetched 15 s ahead; the cost is logged against the physio) with the line as a caption, and a
  timeline of reps counted / missed and corrections to jump to; each layer switchable, 0.5-2x. `forSpeech` moved to
  lib/voice/forSpeech.ts (shared). Older recordings without tracks play video and body points only.

## A possible fall: pause and ask (v0.82.0, docs/LEENA.md S4 step 1, the owner's decision 4)

- `FallWatch` (`lib/safety/fallWatch.ts`, pure, `fallWatch.test.ts`) reads the patient's frame every tick while placing
  and running: the head drops at least `DROP` 0.9 torso lengths (and `MIN_DROP_Y` 0.2 of the picture) within `DROP_MS`
  1.2 s, seen throughout (at least `MIN_DROP_FRAMES` 3, no gap over `MAX_GAP_MS` 250 ms, no frame carrying more than
  `MAX_STEP` 0.4 of it: a jump is tracking, not a fall), with the hips in view just before; then within `SETTLE_MS` 4 s
  either "down" (the head at or below where the hips were, or the trunk `LYING_DEG` 60° over, still for `STILL_MS` 1.5 s)
  or "gone" (out of view `GONE_MS` 1.5 s, last seen low, `LOW_Y` 0.6, not coming back up). Points beyond the picture's
  edge and upside-down bodies (`UPSIDE_DOWN_DEG`) don't count. The size is the upright torso (never under 0.8 of the
  shoulders' guess). Sitting down, bending to pick something up, leaning forward and walking off don't fire (tests), and
  it never fires on any real recording (the test runs it over every pulled file; tuning took the first version's six
  false alarms there to none, mostly close-up and tracking jumps).
- `FallGoal` (`lib/conductor/goals/fall.ts`, `FALL`, priority 95, `fall.test.ts` through the simulator): Leena asks at
  once over anything (`FALL_ASK_LINE`, system, urgent), the reps held; a raised hand (`HandRaise`, held `RAISE_MS`) or
  the I'm okay button (or Space / Enter) answers it (`FALL_OK_LINE`), else she asks again every `RETRY_MS` 20 s
  (`FALL_RETRY_LINES` in turn). It never calls anyone and never ends the session by itself (alerting is parked,
  BACKLOG.md).
- SessionRunner: opens the goal on the event (`fallGoalRef`), freezes the reps ("safety"), turns the brain's voice off,
  ticks it while `FALL` is current (the quick check waits; the set-up and scan goals are lower), shows
  `components/session/FallCheckCard.tsx` in the coach panel (the question, the raised hand's progress, I'm okay, "call
  someone you trust, or call 911"), keeps it open across an exercise change, and stops the walk-away watch (no save and
  close, no "welcome back") and every other Playbook line meanwhile. The Playbook's `possible_fall` (safety, 98) logs it
  and is in charge. SAFETY log entries; a `flag_for_physio` adaptation ("possible fall …; answered okay (a raised hand)
  after n s") shows on the admin result under "What Leena decided". No schema change.
- Not yet tried with a real fall (no recording of one): the thresholds are from simulated bodies and the real
  recordings' false alarms. Next in S4: the stop signal (after its assessment, BACKLOG.md), lighting all session.

## The stop signal (v0.82.1 assessment, v0.83.0 live behind a switch; BACKLOG.md "A stop signal", the owner's idea)

- `lib/safety/stopSignal.ts` (pure, `stopSignal.test.ts`): `crossRead` (facing the camera, each wrist `PAST_MID` 0.2
  shoulder widths past the middle onto the other side by the anatomical labels, both at chest height `BAND_TOP` 0.15
  above to `BAND_BOTTOM` 1.25 below the shoulders, elbows `ELBOW_BELOW` under them, wrists seen at `WRIST_SCORE` 0.3),
  `StopSignalWatch` (held `HOLD_MS` 1.5 s, gaps `GAP_MS` forgiven, fires once per crossing).
- It never fires on the real recordings (the test; 0 of 43, longest crossed 0.6 s). Recordings with `stop` in the name are
  deliberate crossings (hits), reported by the test (lib/testing/recordings/README.md).
- SessionRunner logs it (`stopWatchRef`, beside the fall watch; STOP lines when it fires and for any crossing of 0.5 s or
  more). With Coach Lab `stopSignalOn` ("Cross your arms to stop (being tested)", Coaching cues, default OFF until the
  hits are measured; never in captures) it is live (v0.83.0): `StopGoal` (`lib/conductor/goals/stop.ts`, `STOP`,
  priority 90, under the fall check; `stop.test.ts` through the simulator) pauses at once (reps frozen "safety", the
  brain's voice off, the walk-away watch and other Playbook lines stopped, `stop_signal` safety 97 in charge) and asks
  `STOP_ASK_LINE`; once heard, arms kept crossed `CONFIRM_MS` 3 s end the session (`STOP_END_LINE`, then saved as paused,
  `pause_reason` "stop_signal", after the line is said: `stopEndAtRef`), arms down (seen) `UNCROSS_MS` 1 s carry on;
  `components/session/StopCheckCard.tsx` shows the question, the crossed arms filling, Carry on / End session (Enter,
  Escape); asked again every 20 s. The camera line tells the patient (`STOP_TELL_LINE`). A `flag_for_physio`
  adaptation records it and the choice. Facing the camera only.

## The set-up on the conductor: the first look, the stand question, the first placement (v0.81.0, docs/LEENA.md S3 PR 3)

- `SetupGoal` (`lib/conductor/goals/setup.ts`, `SETUP`, priority 70, pure, tested in `goals/setup.test.ts` through the
  simulator) runs the session's opening: FirstLook ("I can't see you yet", "move back a bit", then `seenLine` when there
  is no stand question), the stand question (StandInvite: the ask once the camera has settled, its repeat every
  `ASK_RETRY_MS` 8 s while the voice is quiet, "step back" while too close, then the ask again; a raised hand counts
  only once the ask has been heard, `ASK_HEARD_*`; a click fills the same ring), then waits for the positioning tracker
  to lock. `holdReps` throughout. `view` (stage looking / asking / placing, the panel's `issue`, the rep gate's
  `failure`, the raise ring, `clickDone`) is what the screen shows meanwhile. Events: `setup_log` (LOOK / STAND log
  lines) and `setup_restart` (the tracker starts over once she has said what she sees). `SessionState.setup` is its
  input (`SetupInput`: the frame, seen, too close, the legs, the tracker's result, the set-up's posture, the click);
  `CoachLine.key` carries the voice's key.
- `useFramingIntelligence` takes the session's conductor (4th argument; SessionRunner passes `conductorRef.current`),
  opens the goal in `configureStandInvite` (reopened if a reset cleared it), ticks the conductor while `SETUP` is in
  charge and carries out its lines and events. After the goal (placed once), the invite's done state still runs in the
  hook every frame (standing up praised, sitting down after choosing to stand), as does the posture time per exercise.
  Its own ask-heard, hand-raise and voice calls for the look and the question are gone.
- The Playbook still watches the `question` situation (log, in charge), but SessionRunner no longer speaks its ladder:
  the goal says the ask and its repeats. `not_placed` keeps the placement ladder (where to move), as do re-placements
  later in the session (the tracker and the ladder, not a goal).
- Next: S4 (safety: a fall, done in v0.82.0, above; the stop signal), and splitting SessionRunner as more of it moves onto the conductor.

## The station scan on the conductor (v0.80.0, docs/LEENA.md S3 PR 2, the owner: "start" on moving the scans and placement into the conductor)

- The spoken body scan (each station's first placement with no arm quick check covering it: knees, sit to stand, a
  re-check) is the conductor's second goal, `ScanGoal` (`lib/conductor/goals/scan.ts`, `SCAN`, priority 55, pure, tested
  in `goals/scan.test.ts` through the simulator): `ask` (`SCAN_START_LINE`, urgent; `SCAN_AGAIN_LINE` on a second scan,
  since the voice won't repeat a system line within 20 s) -> the scan starts once that line has been said (at the latest
  `ASK_MAX_MS` 9 s; it used to start with the line, 3 s inside a ~5.7 s sentence, so "Got it" followed "hold still") ->
  `SCAN_MS` of frames into ScanQuality -> the joint moving `STILL_DEG` restarts it (`SCAN_STILL_LINE`, then
  `SCAN_STILL_AGAIN_LINE`) -> good / fair: `SCAN_DONE_LINE`; poor with a retry left (`retryPoor`, ScanPlan): the advice,
  or the screen's look (`lookFor`), then `RETRY_MS` 7 s and placed again, then the ask again; poor with none: taken.
  `holdReps` throughout; `CoachMove.events` (`scan_start`, `scan_end`) tell the screen when to draw the scan and what
  it found. `SessionState` gained `placed` and `scan` (the frame and the lighting).
- SessionRunner opens it in the station scan effect (`scanGoalRef`), ticks the conductor while `SCAN` is in charge (the
  frame, the lighting every 300 ms, the measured joint), and on the goal closing opens the reps' intro as before.
  `scanHoldRef` / `scanStillRef` are gone (`scanHeld()` = the goal is open); `startScan` is now the quick check's silent
  scan only, `showScan` the animation. The simulator takes `scan`, `placed` and returns `moves`.
- Next: placement and the stand question as goals (done in v0.81.0, below).

## Knowing the patient among others (v0.79.0, the owner: "what happens if a support worker sits by their side … leaves and comes back? How can Leena maintain the session?")

- The patient's build (`lib/people/bodySignature.ts`, pure, tested): from BlazePose's 3D points, proportions that don't
  change with turning, distance or standing (shoulder width, upper arm, thigh, hip width against the torso; forearm
  against the upper arm), the median of many frames (`BodySignature`, `LEARN_MIN` 30, a newcomer's `CHECK_MIN` 10),
  compared as a mean log ratio (`sigDiff`; different over `SIG_DIFF` 0.14, the same under `SIG_SAME` 0.08, else unknown).
  No face or picture. First guesses: every check logs "build difference" on PEOPLE lines, to tune from real runs.
- `PersonLock` (lib/people/personLock.ts) learns it while sure (`update(…, worlds)`, the poses' keypoints3D) and checks
  anyone taken after a gap (back in the chair, or a lone person steady in view; `checkBuild`, at most `CHECK_MAX_MS`):
  clearly someone else is never taken (`stranger`; a care worker sitting in the patient's chair); unknown (no 3D, not yet
  learned) is taken as before.
- A raised hand settles it (`handsUp` from handRaise.ts, held `RAISE_MS`): Leena asks (`asking`) when unsure for
  `ASK_AFTER_MS` 10 s, when a stranger is where the patient should be, and when others are in view the moment the patient
  is placed (`confirm`: reps wait; she carries on with her pick after `CONFIRM_GIVE_MS` 20 s or once they're alone). The
  person with a hand up becomes the patient (`chosen`, the build learned afresh) and she says `CHOSEN_LINE`. The words are
  `peopleLine` (name, and the profile's caregiver: "Hello to your helper too…", "Could they move back a little…"); the
  Playbook's `not_just_you` restarts its ladder when the ask starts (`peopleAsk` as its key).
- `NUM_POSES` 3 (was 2), so a third person can't push the patient out of the tracking.
- Not yet tried with real people; a person on a TV or poster in view at placement would bring the confirm question.

## How low Leena may take a target (v0.78.0, the owner: "give me this as a setting in the coach panel")

- Coach Lab `easeFloorPct` ("Leena may lower a target to no less than", Coaching cues, 75-100 %, default 75 = the side
  bends' floor until now; 100 = never). Carried on each exercise as `FormSettings.easeFloorPct` (`easeFloorOf`,
  `mayLower`). It limits both ways a target is lowered: the brain's ease (`ExerciseLimits.floorPct`, `easeFloor` takes
  the higher of a fifth of the way back and the floor; at 100 an ease of the target is refused, "the clinic doesn't let
  Leena lower targets", and the brain is told so in `viewText`; reps and the hold can still be eased) and side bends that
  stop short (`easedTarget`'s `floorShare`, none at 100). Recordings keep it in `settings`.

## Each exercise's own form settings, and what each rep was judged against (v0.77.0, the architecture review's items 2 and 3)

- The sideways allowance, the hold slip, the resting place's settle time and each arm's quick-check references
  (forward, out to the side, straight) were module globals (`setMaxPlaneDeg`, `setHoldSlipMs`, `setForwardRef`,
  `setSideRef`, `setStraightRef`, `setRestSettleMs`), changeable under a running exercise and saved / put back by the
  replay. Now `ExercisePrescription.form` (`lib/interpreter/formSettings.ts`, pure: `FormSettings`, `makeForm`,
  `formOf`, `planeLimit`, `bentLimit`, `inFrontOf`, `DEFAULT_FORM`; the constants moved there and are re-exported).
  SessionRunner `applyForms` sets every queue item's form from its tolerances, the Coach Lab and `formRefsRef` (the
  references learned this session) when the queue or the clinic settings change and after each quick check;
  `clearFormRefs` on Begin and Restart. The interpreter, the rep machine, `applyWorld3DForm` and the recorder read the
  prescription's; `replayRecording` builds it from the recording's `settings` (which now also keep `sideRef` and
  `restSettleMs`). Behaviour unchanged: every recording replays as before. `pathSidewaysNow` / `abdFrontNow` are still
  per-frame module outputs.
- Each rep on `exercise_results.movement_timeline` carries `lines` (`repLines`: start, target, finish, hold, and for arm
  raises each arm's sideways and bent-elbow limits and the slip; `cleanLines` in resultsPayload), with a REP log line.
  The admin's per-rep table shows "Judged against" (`linesWords`) and compares each peak with that rep's own target.

## The replay, expanded (v0.76.2, the owner: "the recording video … there is no way to expand it, so it is very hard for the physio to see")

- `SessionReplay` has "⤢ Expand" beside the speed (or double-click the picture): the same player (not rebuilt, so it
  carries on where it was) over the whole window (`big`: fixed, the page's scroll locked), the picture as wide as the
  screen's height allows (`calc((100vh - 250px) * aspect)`), Leena smaller beside it, and the overlay drawn at 1280 px
  (`VideoView` `res`) so the angles stay sharp. Esc or ✕ Close; Space plays / pauses, ← / → jump 5 s (only while
  expanded). The plain video shown when the body points can't load keeps the browser's own full-screen button.

## Checks against an instrument (v0.76.0, the owner's go: measure the camera's error against a goniometer; migration `20261224000000_angle_checks.sql`)

- With Coach Lab `showAnglesLive` on, every session (captures too) has "📏 Check" at the camera's bottom left, or the C
  key (`components/session/AngleCheck.tsx`): it keeps the app's readings at that moment (`snapshotOf` in
  lib/review/angleChecks.ts, pure, tested: every joint the exercise shows, the counted number, the view, posture, rep
  stage and the 17 body points; no picture) while the session carries on; a card asks which joint (the counted one
  first), the instrument's reading and which instrument (goniometer, inclinometer, other; remembered in localStorage),
  and a note. Enter saves through `app/api/session/angle-check` (service role, the session id is the key, only while the
  clinic has the setting on, 200 an hour; `cleanCheck`) into `angle_checks` (RLS: the clinic's staff read and delete),
  and the card says the difference. CHECK log entries.
- The Movement Library's template Overview shows "Checked against an instrument" (`components/admin/library/
  InstrumentChecks.tsx`): per joint, then per camera view and posture, the bias (mean app − instrument), mean error,
  95% limits of agreement (bias ± 1.96 SD), within 5° and 10° (`summarise`, `agreementOf`), each check (delete a
  mistaken one) and a CSV (`toCsv`). A side bend's lean is compared as a size.

## The coach's lines beside the angles (v0.75.0, the physio: "are we also able to show the target … to verify how the coach is firing against the measurements?")

- With Coach Lab `showAnglesLive` on, live and in the replay / Library review, the counted joints' arcs carry ticks at
  the lines in force, on the measured scale (`ticks`, `arcGeom`, `tickAngle` in lib/review/angleDraw.ts and
  coachReadout.ts): target bold green, start and finish faint, stretch dashed blue, ceiling red (a side bend's ticks go
  to the side being leaned to, `bendSideOf`). The panel adds (`coachRows`): the start / target / finish numbers, stretch
  and ceiling, the rep stage with the hold timer ("Holding 1.4 / 2.0 s · rep 3 of 6", `heldMs`), the last judged rep
  ("✓ Rep 3 counted · peak 97°" / "✕ Missed: out to the side · peak 82°", `verdictLine`, `reasonWordsFor`) and, for
  `CHANGE_SHOW_MS` 10 s, any move of the lines ("Moved: start 38° → 47°", `LineWatch`: calibration, the resting place,
  an eased target).
- `VerdictWatch` (lib/review/coachReadout.ts, pure, tested) keeps each attempt's peak and verdict, in useInferenceLoop
  (`verdictRef`, `getCoachState`, passed to AngleOverlay) and in the replay (`coach` per frame, `verdicts`,
  `lineNotes`, read by `readingsAt`). Display only: the counting is unchanged.

## Measured angles for checking against an instrument (v0.74.0, the owner: "see these angles through the session so that we can validate the readings against the proper instruments. All exercises and relevant angles")

- `lib/review/angleSet.ts` (pure, `angleSet.test.ts`): `angleRows(slug)` says what each exercise shows, both sides of its
  joint: arm raises both shoulders as the exercise measures them (forward: `*ArmElevationDeg`; out to the side:
  `*ShoulderAbductionDeg`) and the elbow of each arm used (BlazePose's 3D `elbowDeg` where there is one, else the 2D
  `*ElbowAngleDeg`; `rowNotes` marks it 3D / 2D); knees and sit to stand both knees (`kneeAngle*`); side bends the trunk's
  lean (`sideBendLeftDeg`, "12° left"). `angleValues` reads them (null when not seen, never 0). The number the reps are
  counted with is shown on its own too (the lower side for both-arms / both-knees; facing the camera a forward raise
  comes from the elbow's drop, so it can differ from a goniometer's line).
- `lib/review/angleDraw.ts` `drawReadings`: an arc and number at each joint and a panel (the counted number large, then
  each reading, `short` labels), placed beside the body (`side-middle`) or top left. Used by:
  - the live camera: `components/session/AngleOverlay.tsx`, its own canvas at the picture's size, mirrored, every frame of
    the session for every exercise, behind Coach Lab `showAnglesLive` ("Show the measured angles (for checking)", On the
    camera, default off: for testing and validation, not patients);
  - the session replay and the Library review: `replayRecording` returns `readings` and `elbow3d` per frame
    (`readingsAt`), and BodyView draws them when the Angles layer is on (`AngleInfo.readings`).

## The replay's voice (v0.73.2, the owner: "it starts ok … then voice disappears … when you rewind it comes back")

- `SessionReplay` started each due line with `startLine`, which checked the clock (`atRef`) after the line's audio
  arrived. `atRef` was only moved on render, so it read a frame behind the tick that found the line due: before the
  line's start. A line already fetched (the 15 s prefetch) answered at once, read as "not yet" and was skipped; only lines
  still being fetched (the first ones, the one under a seek) played. The tick now moves `atRef` itself, and
  `startOffset` (lib/replay/player.ts) starts a line asked for up to `EARLY_MS` 500 ms early from 0. Checked in Chromium
  on A-CE8C439D's recording with a stand-in speech route: every line played, before and after a jump.

## Fixes from run A-CE8C439D (v0.73.1, the owner: "calibration of right arm was a fail again … lifting the left arm and there was no correction")

- Seated with the hands on the lap (both arms reading 45-50°), the right arm's check refused a lift that never happened
  ("both arms", peak 50°), then said nothing when the left arm was lifted, ignored the right arm's lift to 115° and gave
  up ("I didn't see your right arm lift"). Three causes in `ReachCheck` and one in the loop:
  - the rest ratcheted down: samples were taken only below the current rest + 20, so a moment with the arms hanging
    (0-10°) set it low and the lap (47°) never got in again. Now anything under the exercise's start line + 10 counts;
  - never still, the rest step carried on with those stale samples; now with the last `REST_MS` of the rest step (`restTail`);
  - after a correction the other arm had to come below its rest + `WRONG_RISE` / 2 before anything counted (`needDown`),
    which a rest read too low never allowed: the wrong-arm rule and every lift were off. Now the same line as the rule;
  - every rest-step restart called `recalibrate(true)`, which relearned the arm lengths (0.64 to 0.60 to 0.54), so the
    reading jumped (49° to 44°) and counted as moving: never still, in both checks. The rest step now keeps them
    (`recalibrate(true, true)`), and stillness leaves out `REST_TRIM` 2 frames at each end (a glitch frame).

## Calibration with rules (v0.71.0, run A-8A613FCB, the owner: "if Leena is asking for calibration a certain way and the patient does it differently, why is calibration accepted at all?")

- Why that run broke: the forward calibration took a side lift (3D plane 93°) as "forward", which widened the sideways
  limit to 100° (`planeLimitFor`); the resting baseline was taken with the arm hanging (0-6°) but the patient rested at
  45-50°, above the 33° finish line, so the reps never came back to "ready" and everything that runs between reps stopped
  (the wrong-arm call, the other arm's rest: three false isolation misses, the lift-path check, the rebase); and the
  wrong-arm correction at the check's start was dropped behind a system line. The video was not the cause.
- The check (lib/session/reachCheck.ts) has rules now. A `rest` step first ("rest both arms the way you'll rest them
  between lifts… keep them still"): both arms within `REST_BAND` for `REST_MS` 3 s and the resting baseline taken
  (`baselineReady`; every restart `restRestarts` makes SessionRunner call `recalibrate(true)`, so the baseline is taken
  from the still arms), "keep still" after `REST_NAG_MS`, carried on after `REST_GIVE_MS`. Then each lift must keep the
  rules, else it is refused at once and asked again (`fail`): the asked arm only (`wrong_arm` before the lift,
  `both_arms` during it: the other arm `WRONG_RISE` above its rest for `WRONG_MS`; `other` in the sample), forward when
  asked forward (`sideways`: `forwardVerdict`, the elbow's sideways share and the 3D plane both out to the side through
  mid-range), out to the side when asked (`in_front`), elbow straight at the top (`bent`), held still (`unsteady`), and
  lowered back within `LOWER_WITHIN` of rest (asked once, "lower", then recorded as `not_fully`). Corrections are said as
  source `correction`, urgent, waiting up to 10 s (calibrate.ts), with the "no, no" animation; the rep coach's wrong-arm
  call no longer runs in the check. After `MAX_FAILS` 2 broken rules: "No problem. I'll use the standard settings…",
  and nothing is learned (`skipped` = the rule). A forward reference over the path limit is never kept (`plausibleForward`,
  `refsRejected`). Old timing tests pass `rest: false`.
- The resting place follows the patient (lib/engine/restSettle.ts `RestSettle`, in useInferenceLoop and the replay,
  arm exercises): after a judged rep, an arm still within `SETTLE_BAND` for `SETTLE_MS` 1.5 s above the finish line and
  under `MAX_REST_DEG` 60 moves the finish and start lines up to it (never down, the target kept `MIN_TARGET_GAP` above
  the start), so the reps come back to "ready". REST log entries; a "rest" line in What Leena learned.
- A picture at each check's hold (`VisionWatch.calibration`, why "calibration"): the look also returns `pose` (which arm
  is up in the patient's terms, forward or out to the side, the elbow, the posture; `POSE_CHOICES`, `cleanPose`), a second
  opinion only (it comes seconds later): `poseAgrees` flags a disagreement for the physio.
- The record (lib/session/calibrationRecord.ts `CalibrationCheck`, `checkFrom`, `checkLines`, `cleanChecks`): per check the
  rest step, every lift and its verdict, learned / small / standard / no lift, the range, references kept or refused,
  lowered, and the AI's view. CALIBRATION log lines; saved as `session_results.calibration_checks` (migration
  `20261223000000_calibration_checks.sql`, applied); shown on the admin result ("Calibration",
  components/admin/CalibrationChecks.tsx; LeenaLooks shows the pose).
- Replays: A-8A613FCB's recording counts 6 with no false misses through the resting place rule, and 0 with its side-lift
  forward reference refused (recordings.test.ts EXPECT / WITH_REFS); every other recording replays as live.

## The patient page (v0.70.0, the owner: "too many things going on this patient panel and the panel is too skinny … protocol assignment is most important")

- `PatientProfilePanel` (app/admin/page.tsx) is a full-width page in the Patients section (it was a 600 px drawer with
  everything stacked): "← All patients", a header (photo, name, badges with a precautions count, care team, contact) with
  the main action, a big "＋ Assign protocol", then Edit profile and ⋯ (mark all to-do completed, delete patient); a row of
  numbers that open the right tab (sessions waiting, runs to review, last exercised, recent score, completed); and tabs:
  Overview (up next for the patient: the sessions under way first, `upNext`; the latest runs; things to know; goals),
  Protocols (assigned sessions, To do / Completed / All; assigning and editing open here at full width), Session runs,
  Goals, Health (precautions, condition, goals, mobility, communication, details) and Portal & consent (portal and notes,
  care team, session video). The numbers: `lib/patient/overview.ts` (pure, `overview.test.ts`: `patientOverview`,
  `needsReview`, `upNext`, `sinceWords`). Saving or cancelling an edit goes back to the patient's page.

## Video of therapy sessions (v0.69.0, docs/SESSION_REVIEW.md step 4, the owner's choice; migration `20261222000000_therapy_video.sql`, applied)

- Only with BOTH the clinic's Coach Lab "Film therapy sessions" (`therapyVideo`, group Session video, default off;
  `therapyVideoQuality` 360p, `therapyVideoRetention` 90 days) AND the patient's own consent, kind `session_video`
  (`session-video-v1`, docs/consent/session-video-v1.md, draft; through the patient's subject, `ensure_patient_subject`).
  The physio records it on the patient's page (`VideoConsentPanel`: paper, or verbal with a witness; or withdraws), or the
  patient agrees / turns it off in the portal (`components/portal/VideoConsent.tsx`, given_via in_app). Server side in
  `lib/server/sessionVideo.ts` (`videoConsentActive`, `giveVideoConsent`, `withdrawVideoConsent`: withdrawing deletes
  every session video of the patient), routes `app/api/patient/video-consent` (staff) and `app/api/portal/video-consent`.
- app/session/page.tsx passes `sessionVideo` (quality) when both hold (never for captures). SessionRunner films with the
  Record new recorder (`CaptureVideo`), one file per exercise (`therapyVideoRef`, step "3b3" of the tick): `filming`
  (lib/video/therapyVideo.ts, pure, tested) from the exercise's first movement (a rep or its calibration lift) while in
  view, placed, running and not resting, keeping `BETWEEN_REPS_MS` 6 s at rest between reps; at most
  `MAX_THERAPY_SECONDS` 240 s an exercise. The file is finished and sent when the exercise completes, the next one
  starts, the session ends or restarts (`therapyFinishRef`), with `uploadTherapyVideo` (lib/session/videoCapture.ts):
  a signed upload from `app/api/session/therapy-video` (re-checks the session, the setting and the consent) straight to
  the private bucket `therapy-videos` (`<clinic>/<session>/<index>-<t>.webm`), then a `session_videos` row (RLS: the
  clinic's staff read; written only by the server) with the retention date; expired ones are swept on each upload.
- The patient is told: the welcome screen, the camera line ("As you agreed, I'll record a video of your exercises for
  your physio"), and "● Recording for your physio" on the camera while filming (`filmingNow`). VIDEO log entries.
- The physio watches them on the run's result ("Session video", `components/admin/SessionVideos.tsx`: signed links, one
  hour; `videosOfRun` pairs a run with its videos by time; "Mirror" shows it as the patient saw it). The review with body
  markers over the video is step 5.
- Not yet: CPU measured on a mid-range laptop with the pose model and the recorder together; deleting a patient leaves
  their video files in Storage (the rows go).

## The clinic portal: side menu, clinic, team, care teams, account, billing (v0.68.0, the owner's request; migration `20261221000000_clinic_team.sql`, applied)

- The admin page is a side menu (`AdminShell` in app/admin/page.tsx, `NAV`): Patients (Patients, To review), Programs
  (Protocols, Exercise Library), Tools (Coach Lab, Movement Library), Clinic (Clinic settings, Team), Account (My
  account, Plan and billing), with you and Sign out at the bottom. The section is the URL hash (`#team`); narrow screens
  (900 px or less) get a ☰ drawer; wide ones can fold it to icons (`rb-nav-folded` in localStorage). Patients is the
  first page now (it was the Exercise Library).
- `components/admin/clinicContext.tsx` `ClinicProvider` / `useClinic`: me, the clinic, the team, every care-team link,
  `admin`, `names`; loaded once with the physio's own client. Rules in `lib/clinic/team.ts` (pure, `team.test.ts`).
- Roles: `physio` (shown as Clinician) and `clinic_admin`. The oldest staff account of a clinic with no admin became its
  admin (the owner's). `is_clinic_admin()`. Sign-up can no longer make an admin (`handle_new_user` takes only physio or
  patient from sign-up data); admins are set by `app/api/clinic/staff` (service role). A clinic always keeps an active
  admin (`adminGuard`).
- Clinic settings (`ClinicSettings.tsx`): name, address, city, region, postal code, country, phone, email, website, time
  zone; admins edit (RLS `clinic_admin_update_clinic`), others read.
- Team (`TeamTab.tsx`): everyone sees colleagues (`physio_profiles` gained title, phone, email, active, invited_at,
  joined_at; RLS `staff_read_colleagues`, names through `staff_read_colleague_profiles`) and their caseloads. An admin
  adds a member (`/api/clinic/staff` invite: the account is made with no password, and a `/join/<token>` link,
  `staff_invites`, 14 days, one use, service role only, copied or emailed through Resend when set up), changes title and
  role, makes a new link for someone not yet joined, and deactivates / reactivates. Deactivated = `active` false:
  `my_clinic_id()` and `is_staff()` count only active staff, the middleware sends them to /unauthorized, `staffCaller`
  refuses them. `app/join/[token]` + `app/api/clinic/join` set the password, mark them joined and sign them in.
- Care teams (`CareTeamPanel.tsx` on the patient's page): `patient_physios` (it existed, unused): any active staff
  member adds, removes or makes primary (one per patient, the trigger `patient_physios_clinic` unsets the others and
  sets the clinic); whoever registers a patient joins as primary (`patients_add_registering_physio`). The patient list
  filters All / My patients / Unassigned / by team member, searches by name, and shows each card's care team.
- My account (`AccountTab.tsx`): name, title, phone (`/api/account`: own profile rows stay read-only to the browser),
  the sign-in email (shown), password (`auth.updateUser`), sign out.
- Plan and billing (`BillingTab.tsx`): no payments yet; the pilot plan, active seats, patients, sessions run and AI cost
  this month (`ai_usage`, `sumUsage`).
- Still open: anyone can register at /login as a physio in the default clinic (the unapplied security_hardening
  migration); changing a sign-in email; per-clinic logo.

## The physio's session runs and "To review" (v0.65.0, docs/SESSION_REVIEW.md step 2; migration `20261218000000_run_review.sql`, applied)

- Each `session_results` row is a run. `lib/review/runs.ts` (pure, tested): `runSummary` (ended complete / part / none,
  exercises done of the session's, reps, the score, reach as the average `reachPct`, `faultsOf` the commonest failure
  reasons in the physio's words `FAULT_WORDS`, feeling, reviewed), `endedWords`, `toReview`. `components/admin/SessionRuns.tsx`:
  `loadRuns` (the physio's own client, RLS; one patient, or the clinic's unreviewed runs; Library captures left out) and
  `RunsList`. Shown as "Session runs" on the patient's page and in the admin tab "📥 To review" (`ReviewTab`: To review /
  Recent). A run opens `SessionResultsPanel` with `resultId` (it showed only an assignment's latest run), which has
  Mark reviewed / ✓ Reviewed (undo): `physio_reviewed`, `reviewed_at`, `reviewed_by`; any physio in the clinic (the
  owner's decision; the existing update policy).

## Goals and trophies (v0.66.0, the owner: "goals that show up on the patient portal so the patient can track against them … trophies for achieving their goals"; migration `20261219000000_patient_goals.sql`, applied)

- `patient_goals` (RLS: the clinic's staff; patients read them only through the portal's service-role reads): kind
  `movement` (`exercise_slug`, `target_deg` in measured units, `baseline_deg` = the last session before the goal, else
  the first after; knees entered as "within N° of straight", stored 180 − N), `consistency` (`days_per_week`, `weeks` in a
  row, Monday-Sunday UTC weeks), `personal` (the physio sets `stage`); `title` in the patient's words, optional `why`,
  `due_date`; status active / achieved / archived (`achieved_at`, `achieved_by` auto | physio). Triggers notify the
  patient (`patient_notifications` kinds `goal_set`, `goal_achieved`, `goal_id`; emailed by /api/portal/notify too).
- `lib/goals/goals.ts` (pure, `goals.test.ts`): `progressOf` (% and words, never degrees; movement from each session's
  average counted rep, reached at the target), `newlyReached`, `portalGoals` (active + trophies), `goalsForBrief`,
  `checkGoal`. `lib/goals/load.ts` (`goalRuns`, `toGoal`, any client); `lib/server/goals.ts` `autoAchieve`, run by
  app/api/session/results after saving (returns `achieved`, shown as "🏆 Goal achieved!" on the end screen).
- Admin: `components/admin/GoalsPanel.tsx` on the patient's page (add, stage, Mark achieved, Archive, Reopen, Delete; the
  physio sees degrees). Portal: "Your goals" with progress bars on Home and Progress, a "New trophy" banner for a week,
  the trophy shelf on Progress. Leena: active goal titles join the profile's goals in the Brief (`MAX_GOAL` 400).

## Two summaries: a simple one for the patient (v0.64.0, docs/SESSION_REVIEW.md step 1)

- The owner: the end screen showed the AI's clinical report to the patient ("super complicated"). Now
  `lib/session/patientSummary.ts` (pure, tested): `headline` from the numbers, and one thing that went well and one for
  next time (`patientPrompt` to the fast model, JSON, `parsePatientAi` refuses degrees, clinical words and long lines;
  else `fallbackSummary` from the reps and failure reasons, `tipFor`), saved as JSON text in `summary_patient`
  (`encodePatientSummary`, `readPatientSummary`; resultsPayload keeps only ours). The clinical text goes to
  `summary_clinical` and `claude_summary` (admin only). The end screen (`SessionSummaryOverlay`, `EndSummary`): headline,
  session score (kept, the owner's decision), what went well, for next time, each exercise's reps, not done yet; View
  Debug Logs only with `showSessionDetails`. The portal shows the two lines (`LeenaSays`), "How it went" on a stopped
  session's card, and `?session=<result id>` opens that run in History. The plan's next steps (the physio's session
  list, the review page, therapy video with switchable markers) are in docs/SESSION_REVIEW.md.

## Knee exercises wait for their scan (v0.63.3, run A-C6F01AAD, the owner: "while she was calibrating I moved my knee and it was accepted as a rep")

- Knee exercises have no quick check, so nothing held the reps while the side-on station's scan ran: placed after the
  turn, the scan said "hold still" and the reps opened on the same frame (the knee read 146° at rest, "lifting" at once,
  two holds judged during the scan); the intro was lost behind the scan's lines. `lib/session/scanHold.ts` (pure, tested):
  - the reps are frozen (`setFrozen("scan")`, "Reps paused: scanning") while a spoken station scan is due
    (`stationScanDue`), running, or waiting to run again after a poor one (`scanHoldRef`); mid-set re-checks too;
  - the measured joint moving more than `STILL_DEG` 20° during the scan restarts it (`ScanStill`, `SCAN_STILL_LINE`
    "Please keep still while I scan…", at most `MAX_STILL_RESTARTS` 2);
  - the exercise intro waits for the scan ("Exercise intro waits for the scan"), and is given when it ends;
  - a knee exercise starts only from rest (`RestFirst`, in the loop and the replay): after the reps were held (scan,
    placing, a freeze, standing) the knee must be seen below the start line before a rep can start; still up
    `REST_FIRST_SAY_MS` 3 s after the reps open, Leena says `REST_FIRST_LINE` (every 12 s). A-27B2B914's both-legs
    recording loses two reps straightened while frozen (recordings.test.ts EXPECT).
- Seen, not changed: the knee read 116-146° seated at rest with TRACE `view=front`: the patient was half turned, and the
  scan was poor (left ankle and knee unseen); the rest rule now waits rather than counting from that.

## Fixes from run A-C6F01AAD continued (v0.63.2, the owner: "I just randomly shook my arms around, it accepted it")

- Calibration took a swing as the range: the left arm's check ended 11 s in, during the explanation, peak 62°. Any lift
  from the explanation on was taken, and one that came straight down still counted ("lowering without holding"). Now
  (`ReachCheck`): a lift isn't taken while she is still explaining (from her demonstration or the ask on), and is measured
  only once the arm has been still at the top `MEASURE_MS` 0.7 s (within `STEADY_BAND`); up and straight down is asked
  again ("That was a bit quick for me to measure… slowly, and hold it still"), the arm must come down first (`needDown`),
  and a second unsteady lift records nothing (`skipped` "unsteady", the usual settings, `learned.ts`).
- Leena's look saw the office chair on wheels but said nothing: Claude reported the issue with an empty `say`, and
  `sayFor` needed a line. A safety issue is now always said: Claude's line if it names it, else `ISSUE_LINES` (our own
  words per issue), put before Claude's line when that is about something else.
- Saved to finish later, the summary's Done went to the old `/patient` page: no way back to the portal. With the portal
  active (`patients.portal_activated_at`, `portalActive` from app/session/page.tsx), it reads "Back to my portal" and
  goes to `/portal`; otherwise to the home page.

## Fixes from run A-C6F01AAD resumed (v0.63.1, the owner: "Leena kept saying it is out to the side and will not accept")

- Every correct side lift of Left Arm Out was called "in front of you": the upper-arm length (flexionView.ts `ArmLength`)
  was the LONGEST ever seen. Up close during the stand question (torso read short) it was learned at 0.75 torso lengths
  (the v0.53.3 cap, which only limited the same bug), and kept: seated further back the arm read 0.53-0.65, so the out
  share of real side lifts read 0.57-0.62 against `OUT_SIDE` 0.62. The calibration lift had passed (0.63-0.66) just
  before. Now the length is the recent window's percentile, and `resetArms` learns it again from scratch when the patient
  is placed (useInferenceLoop `wasPositionedRef`, the replay too) and when the resting position is taken again
  (`recalibrate`). Replayed, the run's lifts read sideways (its holds still fail: live, each was cut short after the false
  correction; recordings.test.ts EXPECT), and A-80B599BE's left forward raises count one more.
- Stand / step back flip-flop: up close during the stand question, "step back" (`stand_close`) and "please stand up"
  (`stand_choice`) alternated for 45 s as the patient moved. `StandInvite` keeps asking to step back until they are seen
  properly for `CLOSE_CLEAR_MS` 2.5 s.

## Fixes from run A-C6F01AAD (v0.62.1, the owner's first run as a patient through the portal)

- Seated close to the laptop, the station's set-up (seated arms out and side bends: "torso and hips") asked for the
  FEET ("tilt the camera down, so I can see your feet"), and the placement locked on a flicker of guessed ankles while
  the patient was still moving back. `assessPosition` now asks a `torso_and_hips` set-up for the hips and
  `LAP_BELOW_HIPS` 0.25 torso lengths below them, not the feet ("your hips"); knee extensions (`leg_forward`) still need the feet.
- After the arm checks Leena said "You've turned a little since I last checked" and checked again, twice, then took the
  resting position again, with the patient sitting still: SetupWatch remembered the body from the last 1.5 s, as the
  checked arm came down, and with an arm up the pose model puts the hips lower (torso read 0.32 against 0.23 at rest),
  so the facing (shoulder width / torso) read 0.88 against 1.15 at rest. Readings now count only at rest, the body is
  remembered from readings after `remember()`, and a turn needs the facing to change by `FACING_TOL` AND `FACING_REL` 25%.
- The skeleton drew legs guessed below the picture (scores 0.2-0.5), flickering: `lib/pose/skeletonShow.ts` `showPoint`
  (score `SHOW_MIN_SCORE` 0.5, inside the picture) for the session skeleton (`drawLive`) and `PoseCanvasOverlay`.
- Seen, not changed: the right hand held a phone, so the right arm rested at 39-43° and read as the wrong arm lifting.

## Lines heard on time (v0.76.1, the architecture review: a correction could be heard after its moment)

- `MAX_WAIT` only covered the queue. Once a line left it, the natural voice could wait 7-14 s for audio not made yet
  (`giveUpAfter`) and play it late. Now each line also has a start deadline counted from when it was asked for
  (`START_BY` in lib/voice/director.ts: correction 3 s, hold 2.5 s, count 1.5 s, rep 4 s, coach 3.5 s, guide 2 s,
  position and reach 8 s, ai 9 s; none for test, system, greeting, intro, celebrate, wrapup; a line given a longer
  `maxWaitMs` keeps it plus the usual time to make its audio; `startByMs` overrides). The director passes what is left
  to the engine (`StartLimit`); `NaturalEngine` skips a line whose audio isn't ready in time (`onLate`, logged
  "cut … too late to start") and never plays it later; a cached line plays at once; the browser voice ignores it.

## /api/coach is gated (v0.75.1)

- It was open to anyone. Now, like /api/tts, the brain and the look: a real session id (`sessionId` in the body; the
  session page's fetch wrapper adds it, and the AI status check sends it itself) or a signed-in user (`callerOf`), else
  401; at most `RATE_LIMIT` 300 calls an hour each (`underLimit`, per server instance), else 429; prompts over
  `MAX_PROMPT_CHARS` 120,000 (system and messages) 413. Every caller already falls back to fixed lines on an error.

## Known gaps (not yet fixed)

- `SessionRunner.tsx` (~4,000 lines) and `useInferenceLoop.ts` (~980) are too big; split them when you touch them.

## The session's one voice (v0.14.0, the rebuild's step 2)

- `lib/voice/director.ts` `SpeechDirector` (pure, `director.test.ts`) and `lib/voice/voice.ts` (`voice`, the page's one
  instance on speechSynthesis, ticked every 100 ms; `forSpeech` turns "reps" into "repetitions"). **Nothing else calls
  speechSynthesis** (the admin's Coach Lab samples aside): every part asks `voice.say({ source, text })`.
- Sources, by priority: test, system (away / back / closing), correction (wrong arm, out to the side), celebrate (the
  last rep, the session's finale), greeting, position, reach, hold, rep, count, intro, wrapup (the AI on a finished
  exercise), coach (the rep coach's cues), ai, guide. Test, system, correction, hold and rep interrupt, and only a lower
  line (v0.14.1, run A-A8452F67: holds and rep praise were dropped behind a long intro and "and again"). The exercise
  intro reserves the voice while the AI writes it (`reserve`), so the guide's "watch me first" waits; the intro prompt
  is 20 words at most. A started line finishes into the next stage where it belongs there too (the greeting as the
  camera starts, the range check's last line, the last rep's praise and the finale after the session). One line at a time with a 350 ms gap; one waiting line per source (the
  newest); a waiting line expires (`MAX_WAIT`: the guide 0.6 s, counts 0.35 s, a coach cue 1.5 s, the intro 8 s); the
  same line from the same source isn't repeated within `REPEAT_MS` (position 6 s, system 20 s).
- Stages (`ALLOWED`): idle, greeting, positioning, reach, exercise, rest, away, paused, done. SessionRunner's tick works
  the stage out every frame (done, rest, greeting, positioning before running, away when not present, reach while a
  range check is on or due, positioning while not placed, else exercise) and `setStage` stops lines that don't belong
  (after the session: only the celebration; while placed again: no rep coaching). The greeting, rest, done and pause set it directly.
- Keeping up with the patient (v0.16.1, run A-30156354: "Now lower your arm slowly" was heard as the arm reached rest;
  the patient lowered within about 1.3 s of the count): a counted rep stops any hold line or count still going
  (`stopOwn`), its praise is short and no longer says to lower; RepCoach says "And down, slowly." only if the arm is still
  up `DOWN_AFTER_MS` (1.2 s) after the count, "Good. Try lowering it a little more slowly." after `FAST_DROPS` (2) reps
  lowered in under `FAST_DROP_MS` (0.7 s), and "And again." only after `AGAIN_AFTER_MS` (2.5 s) at rest. "Hold it there"
  is said on the first two reps, after a miss, and for holds of 3 s or more. Live AI cues (`coach_note`, `rep_failed`,
  `hesitation_detected`) go with `fast: true` to `COACH_FAST_MODEL` (default `claude-haiku-5-5`); a failed-rep
  correction is 10 words at most. An AI remark that misses its moment is kept (`pendingNoteRef`, 15 s) and said at the
  next pause (1.2 s at rest) or added to the next rep's praise (10 words at most). Position lines carry the problem's id
  as `key`, so the framing voice and the rep loop's don't repeat one instruction in other words.
- Each line's real timing is logged when it ends ("Ended [source] N ms, sound after M ms"): online voices can start late.
- Mute (`setMuted`) lets only the Test sound button speak; the rate is the Coach Lab's voice speed (`setVoiceRate`).
- The log has a VOICE entry for every line said, cut (by what) or dropped (why); TRACE has `voice=<stage>` (`*` while
  speaking).

## The AI coach's session record (v0.15.0, the rebuild's step 3)

- `lib/coaching/sessionLedger.ts` `SessionLedger` (pure, `sessionLedger.test.ts`), kept by SessionRunner (`ledgerRef`, new
  each session): each exercise (`startExercise` before the intro is asked for, `finishExercise`), every rep with its
  peak, hold and failure reason (`addRep`, from the rep callbacks; a miss's peak is `repPeakRef`, tracked in the tick),
  the range check (`setRange`) and the last lines the voice said (`noteSaid`, from the voice logger).
- `summary(now)` goes at the top of **every** AI coaching prompt (`setCoachContext` / `withLive` in useCoachingBrain):
  exercise i of n, counted / missed, each recent rep in plain words (`explainFailure`: failed_form on a forward raise is
  "lifted the arm out to the side", so the AI stops answering a side raise with "keep your arm straight", run
  A-A8452F67), pace, time since the last rep, the previous exercise, and what was recently said ("do not repeat").
- Between reps the AI is asked for a remark (`coach_note` trigger, `onCoachNote`, prompt `buildCoachNotePrompt`) only
  when `noteDue()` finds a reason (`NOTE_ASK`: tiring, just making it, two misses in a row, halfway, well above target),
  at most every two reps, never on the last; it may answer `speak: false`, and the remark is dropped if the patient is
  mid-rep when it arrives. A long pause between reps (12 s) asks the AI to check in, with the old rotating cue as the
  fallback.
- The finale is written by the AI from `sessionSummary()` (two short sentences, no degrees); if it isn't back in 4 s
  the fixed line is said ("Finale (AI | fixed: …)" in the log).

## The Session Brief, S1 (v0.47.0, docs/LEENA.md Part 2: wiring what the physio already enters)

- `lib/brief/brief.ts` `SessionBrief` (pure, `brief.test.ts`), compiled once in app/session/page.tsx (`compileBrief`) from
  the patient's `goals` (not for captures), the session's `objective` (else the protocol's), the protocol's
  `session_coaching_context` and minutes, and per exercise the template's `clinical_objective` (`why`), the assignment's
  `coaching_notes` (`note`), `rom_encourage_degrees` (`stretch`, `stretchFor`: in measured units, only above the target;
  knees from flexion; none for sit to stand) and `rest_after_ms`. Text is cleaned to one line and capped (`clean`,
  `MAX_GOAL`, `MAX_NOTE`, `MAX_WHY`, `MAX_CONTEXT`). Each prescription carries its part (`ExercisePrescription.brief`); the
  page passes `brief` to SessionRunner. No schema change: every field already existed.
- Used by: the AI's session record (`SessionLedger.setBrief`, `ExerciseRecord.brief`; `sessionFacts` / `exerciseFacts` in
  `summary`, so every coaching prompt and the brain get the goal, objective, coaching brief, why, the note and the stretch
  in words, `stretchWords`, never degrees); the greeting prompt (the goal); the exercise intro (useCoachingBrain
  `introNote`: the physio's note is said as written after the intro, `noteLine` "Your physio's note: …"); the rests
  (`rest_after_ms` joins the block rests in `restBoundaries`, the longer wins).
- Admin, Assign Protocol: the per-exercise note is now "Note Leena says to the patient" (it is spoken; capped at
  `MAX_NOTE`), and "What Leena knows" (`knows`) shows the Brief in plain words with its gaps (no goal, no affected side,
  no notes) and what each means.
- S2 (v0.48.0, below): communication, aids, precautions with a ceiling, what to watch for.

## The Situation Playbook, S3 step 1 (v0.49.0, docs/LEENA.md Part 4; log only, behaviour unchanged)

- `lib/playbook/playbook.ts` (pure, `playbook.test.ts`): `SITUATIONS`, today's situations as detectors over one
  `PlaybookSnapshot` (voice stage, flow phase, hidden page, presence, the away watcher, placement and its first
  failure id, hands cut, the rep phase, the rep coach's wrong limb, the wrong lift path, past the ceiling): tab_hidden,
  walked_away, left_frame, not_seen_yet, hands_cut, question (the first look and the stand question), not_placed,
  past_ceiling, wrong_limb, wrong_move. Each has a priority, the voice stages it may start in, and `startMs` / `endMs`
  steadiness (a duration counts from when the condition began). `Playbook.update` returns start / end / charge events;
  `inCharge` is the highest-priority one going on; `close` and `summary` at the end.
- SessionRunner (`playbookRef`, after `voice.setStage` in the tick, while the flow is past idle and not over) logs each
  event as SITUATION (`eventLine`), puts `sit=` on TRACE, and logs the summary when the session finishes or is ended
  (`closePlaybook`). Nothing reads `inCharge` yet.
- Ladders (v0.50.0, S3 step 2): a `SituationDef` may carry `ladder` steps (each `due(snapshot, ms in the situation)`,
  run once per occurrence) and an `onEnd` step (not on `close`); `update` returns `step` events (SITUATION "step …").
  Walking away moved in first: `walked_away` (unseen `awayTimes.pause` s while `watchAway`: started, running or already
  away, not paused, no rest screen, no summary) with steps pause / countdown / end and `back` on its end, at the Coach
  Lab's away times. SessionRunner's `awayStep` carries them out with the same words and actions as before (the old
  500 ms interval and the effect on `away.kind` are gone), and `deriveAway` sets the overlay's `away` from the
  situation.
- The placement ladder (v0.51.0, S3 step 3): `not_placed` and `question` (the first look and the stand question) carry
  `PLACEMENT_LADDER`: "say" (the problem's message) once the rep loop's prerequisite gate holds (`gateHolding`,
  `useInferenceLoop.gateHolding()`: the gate held within 250 ms), then "retry" (`after` say 8 s, `every` 8 s); a situation's
  `key` (the problem's id) starting the ladder again when it changes ("change" events). SessionRunner says them
  (`placementLine`, lib/playbook/placementLines.ts with `buildPrereqRetryMessage`, source position, the id as key). The
  gate's own voice in useInferenceLoop and the pre-exercise timed voice checks in useFramingIntelligence
  (`speakAfterCurrentSpeech`) are gone: one voice for placement. The first look's lines, the hands-cut line and the stand
  replies are still their modules'.
- The brain only when nothing is in charge (v0.52.0, S3 step 4, S3 done): the brain's coaching moments
  (`situationsOf` kinds, read in the tick between reps in an exercise, `PlaybookSnapshot.coaching`) are the bottom rung,
  situation `coaching` (group coaching, priority 10, keyed by the kinds). `mayCoach(inCharge)`: true when nothing or only
  `coaching` is in charge; SessionRunner asks the brain only then (its situations stay new until then), and the BRAIN
  "Asked" entry says what was in charge. Next: S4 (safety and system) and the jump guard.

## The Session Brief, S2 (v0.48.0, migration `20261210000000_patient_precautions.sql`, applied; the owner's decision 2)

- Precautions (`lib/brief/precautions.ts`, pure, `precautions.test.ts`): `patients.precautions` (jsonb list of
  `{ movement: shoulder_flexion | shoulder_abduction | side_bend, side, maxDeg, until?, note? }`, `cleanPrecautions`), set
  on the patient form (admin, "Precautions"). `ceilingFor(precautions, slug, today)`: the lowest ceiling in force (a
  one-side precaution also guards both-arms exercises; ended ones after `until` don't count; knees and sit to stand have
  none). app/session/page.tsx caps the counting target at it (passed as the physio's target, `cappedTarget`), and the
  Brief caps the stretch (`BriefExercise.ceiling`, `precaution`). Live (SessionRunner tick, beside `repPeakRef`): past
  the ceiling by `OVER_BY_DEG` in a rep (`overCeiling`, the higher arm in both-arms exercises), Leena says
  `HIGH_ENOUGH_LINES` once a rep (source correction); the rep still counts, the ledger marks it (`RepRecord.overCeiling`,
  "WENT PAST" in every prompt) and `takeCeiling` adds a `flag_for_physio` adaptation (situation `over_ceiling`), shown
  on the admin result under "What Leena decided". The brain (`ExerciseLimits.ceiling`) may not `encourage_more` with the
  target within `NEAR_CEILING_DEG` of it. The AI gets the precaution in `exerciseFacts` and the profile
  (`clinicalNotes`); Assign Protocol warns per exercise and says when the target will be capped.
- Communication (`lib/brief/communication.ts`, pure, `communication.test.ts`): hearing, vision, understanding, pace, in
  the existing `patients.coaching_preferences` (patient form, "Communication"). `rateFactor` slows the voice (x the
  Coach Lab speed), `communicationFacts` go into `sessionFacts` (every prompt), `hearingTip` goes before the camera
  line. Shown in "What Leena knows"; not set is a gap.
- Aids (`Mobility.aids`: walker, cane, chair with arms, caregiver; checkboxes on the patient form): in
  `mobilitySummary`; `supportLine` names the walker and asks a caregiver to stand close; a caregiver goes into the
  Brief (`patient.caregiver`).
- What to watch for (`lib/brief/watchFor.ts`, pure, `watchFor.test.ts`; migration `20261210000100_exercise_watch_for.sql`,
  applied): `WATCH`, a shared library of faults with the exercises each fits (`watchFor(slug)`), the patient's words, the
  AI's description and the failure reasons that show it (`detect`; empty = the AI watches in words, not measured). The
  physio picks them per exercise on Assign Protocol (chips; `*` = not measured), saved as
  `session_block_exercises.watch_for` (`cleanWatch`), carried in `BriefExercise.watch`. Leena says `watchLine` after the
  intro (useCoachingBrain `introWatch`, after the physio's note), the AI gets `watchFacts` (correct these first), and the
  session result shows "Watched for" per exercise (`watchTally` from the reps' failure reasons, `tallyLine`).
  v0.53.0 (the owner: "why only 3, and why not the best ones pre-selected?"; migration
  `20261211000000_watch_for_no_limit.sql`, applied, check now 12): no limit; each exercise starts with its usual faults
  ticked (`defaultWatch`, `DEFAULTS`: forward raise out to side / bent elbow / shoulder hiking, abduction in front / bent
  elbow / shoulder hiking, both arms uneven / bent elbow, knees not straight / trunk lean, sit to stand hands push /
  rushing, side bend twisting); `cleanWatch` keeps priority order (the defaults first); Leena says only the first
  `SAY_MAX` 2, the AI gets all (the first two marked most important); the result adds "Also seen" for measured faults
  not ticked (`alsoSeen`).

## The session flow (v0.46.0, after run A-F5D18BAB: "is Leena getting any smarter or still if/else?")

- Every bug in that run was a part keeping its own stale copy of a fact (the last exercise's placement, "seated" for a
  standing patient, a session still "running" after End). `lib/conductor/flow.ts` `SessionFlow` (pure, `flow.test.ts`)
  is now the ONE picture of the session that the parts read: phase (idle, greeting, placing, running, paused, ending,
  done; `setPhase` never moves out of ending / done), the exercise, presence, and the placement (`locked`, the set-up
  `family` it was found for, `checkedFor` the exercise whose set-up was checked on a frame, `handsCut`).
- Transitions happen there once: `startExercise` (keeps the placement only for the same set-up family with the hands in
  the picture), `checkSetup`, `placed`, `handsCut` (running only), `seen`, `end`, `finish`, `unplace`, `reset`. Derived
  from it: `repsOpen`, `freeze` (away / reposition), `voiceStage`, `watchesAway`, `mayWelcomeBack`; `trace()` goes on TRACE
  (`flow=… placed=…`) and every transition is a FLOW log entry.
- `lib/conductor/placement.ts` `placeFrame`: one frame of placement (assess, check the set-up, steady with the tracker,
  tell the flow), used by `useFramingIntelligence.evaluateFraming` and by the flow tests, so they play the real rules.
  `setupFamily` and `FACING_ISSUES` moved to positionCoach.ts.
- SessionRunner's `flowRef` replaces `sessionDoneRef` and `endingRef` (and useFramingIntelligence's hands-cut and
  set-up refs); its phase follows `sessionPhaseRef`, pause and resume. The voice stage, the freeze, the walk-away
  watcher and "welcome back" all ask it.
- v0.53.1 (run A-27B2B914: Leena went silent once the camera was on; only Test sound spoke): the camera's start called
  `flowRef.current.reset()`, which put a placing session back to phase idle, so the voice stage was idle and every
  placement line ("a little close", the stand question) was dropped ("Dropped [position] (not in idle)"), and the
  Playbook (which runs only past idle) never ran. It now calls `cameraStarted()` (forgets the placement, keeps the phase).
- v0.53.2 (run A-27B2B914 again, the owner's report):
  - Knee extensions done standing counted (a standing leg is a straight knee). `lib/interpreter/seatedGuard.ts`
    `SeatedGuard` (pure, tested): for `knee_extension_*` (`seatedOnly`), the thigh's drop (new feature `thighDrop`, knees
    below hips in torso lengths: seated 0.40-0.44 bent or straightened, standing 0.62-0.76 in that run) over `STAND_DROP`
    0.56 for 0.5 s = standing, under `SIT_DROP` 0.5 for 0.5 s = seated again. While standing, reps stand still (a rep under
    way is dropped, in the loop and the replay) and Leena says `SIT_BACK_LINE` (then every 10 s). Its recording's rep 5
    no longer counts (recordings.test.ts EXPECT).
  - Walking away never started when nobody at all was in view: the ghost tick returned early on frames with no person,
    before the voice stage and the Playbook (where walking away lives since v0.50.0). That block is now
    `stageAndPlaybook`, run on every frame (a "TRACE nobody in view" line each second meanwhile).
  - The camera picture went black mid-session (the webcam stopped sending frames). `lib/session/cameraWatch.ts`
    `CameraWatch` (pure, tested) in CameraViewport: every 2 s, a picture that hasn't moved for `STALL_MS` 4 s or an
    ended track gets a new stream on the same video element (up to `MAX_RETRIES` 3, `RETRY_GAP_MS` apart);
    `onCameraEvent` -> SessionRunner `handleCameraEvent` (CAMERA log, Leena says so; lost = saved as paused,
    `pause_reason` "camera_lost").
  - No outline when placed again mid-exercise (the panel needed `repCount === 0`), and the "step into view" panel
    flashed up on End: `positioningOnScreen` drops the rep-count condition and is off once ending (`endingUi`).
- v0.53.3 (run A-A07B36C4, Left Arm Out first: the quick check took a resting arm as the range, and every real side
  lift was called "in front"):
  - The learned upper-arm length (flexionView.ts `ArmLength`) only ever grows; sitting too close at the start it was
    learned at 0.95 torso lengths and kept: the resting arm read 55° up and side lifts' out share read 0.55 (under
    `OUT_SIDE` 0.62, "in front"). It is now capped at `MAX_SHARE_OF_TYPICAL` 1.25 x `TYPICAL_ARM` (every other
    recording learned 0.54-0.73); his lifts read 0.68-0.72.
  - Abduction (`shoulderAbductionDeg`) reads the upper arm while it is clearly down (`UPPER_ARM_DOWN_DEG` 45), else
    the whole arm as before: elbow down with the hand resting up by the chest read 60-80° ("lifted"), so the quick
    check and the reps took it as a lift (a false rep in A-27B2B914-0b too; recordings.test.ts EXPECT).
- v0.53.4 (run A-D68334D1: seated close to the laptop, only the head and upper chest in view, Leena asked the stand
  question; the patient stood with the head out of the top of the picture and the hips never in view, and after 35 s
  she said "That's fine, we'll do them seated"): `tooCloseIn` (firstLook.ts) also reads as too close the shoulders at
  the very top (`SHOULDERS_AT_TOP` 0.18, the head out of the picture), very wide shoulders (`WIDE_SHOULDERS` 0.4 picture
  heights) and, with no hip seen, hips that would be below the picture (`HIP_DROP_SW` 1.4 shoulder widths under the
  shoulders, past 1.1), so the first look asks them to move back before the stand question. While asking,
  `StandInvite.update(…, tooClose)` stops the clock for accepting sitting (`sitClock` counts only while she can see them
  properly) and sets `close`: the issue `stand_close` (a question situation) says `LINES.close` ("…step back from the
  camera, so I can see you from head to toe") through the placement ladder, then `CLOSE_RETRY`. Standing seen once they
  step back counts as standing up.
- v0.53.5 (run A-D6252B9C, the owner's photos: standing back in full view, Leena still said "Stand up if you can";
  while too close the panel said "step back" but the voice kept asking to stand): the stand question's prerequisite is
  `stand_close` (with `LINES.close` / `CLOSE_RETRY`) while `invite.close`, so the placement ladder says the step-back line;
  and the first look and the stand question read standing from knees just inside the bottom of the picture too
  (`standingFromKnees` / `legsOf` in standInvite.ts: knees seen (score 0.7, y <= `KNEE_IN_FRAME` 0.985) more than
  `STANDING_KNEE_DROP` 0.6 shoulders-to-hips heights below the hips; his standing frames 0.64-0.69, while the features'
  thigh drop read 0.57-0.62, "unknown"). Knees guessed past the edge never count: BlazePose puts them there for seated
  people too. Replayed, his run is asked to step back from 37 s and stands at 94.9 s (standInvite.test.ts).
- v0.53.6 (run A-E3B09505: the patient stood when asked, then sat down; Leena kept asking for their feet in the standing
  outline for a minute): sitting down (steady `SWITCH_STEADY_MS` 3 s) after choosing to stand makes the choice seated
  (`StandInvite`, `LINES.satLater`, said at most every `ACK_GAP_MS`): upper body enough, the seated outline, she sits too.
  Standing up later is still only praised (the choice stays seated, so placement never stops to find the feet). Once
  chosen, the outline follows the posture seen now (`outlineSetup` in useFramingIntelligence).
- A new report from a run becomes a scenario in `flow.test.ts` (real poses through `placeFrame`), next to the conductor's
  simulator tests. Next: move more of the session's decisions (the stand question, the quick check, rests) onto it.

## The session plan (v0.54.0, the owner: "understand the entire protocol and the profile, and position the person so the exercises can be done without much interruption, like a real physio")

- `lib/plan/sessionPlan.ts` (pure, `sessionPlan.test.ts`), made in app/session/page.tsx before the session: `planSession(items,
  { keepOrder, mobility })` groups the exercises into stations by where the patient must be for the camera: facing it
  (arm raises facing the camera, abduction, side bends: "front"), side on with the right or the left side to it
  ("side:right" / "side:left"; forward raises with no camera choice are side on). Exercises that work with either side
  to the camera (both knees, sit to stand) join the side-on station nearest them in the physio's order, so they cost no
  turn. The order is by station, in the order the stations first come up, the physio's order kept within each
  (`order`, `reordered`, `turns`); with `sessions.keep_order` (migration `20261212000000_session_keep_order.sql`, applied;
  Assign Protocol "Keep my order") the physio's order runs and the stations are its runs ("front#2" for a second visit).
- The profile: an exercise that needs standing (`STANDING_EXERCISES`) is left out for a patient who can't stand
  (`conflicts`), and Assign Protocol won't assign or save such a protocol (the button is disabled with the reason);
  side bends run seated for them (`postureFor` in page.tsx, `notes`).
- page.tsx reorders the prescriptions by `order`, sets `ExercisePrescription.station`, moves the rests with the exercise
  they follow (`remapRests`; one that would come last is dropped) and passes `planLines` (logged as PLAN at Begin).
  Not for captures. A session paused before v0.54.0 and continued the same day keeps its old indexes (a known edge).
- Placement asks only for the station's needs: `useFramingIntelligence.setPlan` groups the set-ups by station, and
  `planSetup` takes only the station's peers (it took the whole session's from the first exercise: standing, room for
  the arms, the feet for later knee exercises, during Left Arm Out in run A-E3B09505). `PositionSetup.station` makes
  `setupFamily` the station (without the movement), so arms out then arms forward keep one placement; a new station
  places again.
- Assign Protocol shows "What Leena will do" (`planItemFor` from the slug and the template's camera position, which
  agrees with `positionSetupFor`, tested; `planLines`): the positions, the exercises in each, whether they were grouped,
  what is left out.
- Next (the owner's go, 2026-12-06): station set-up (one placement and one calibration per station, each arm on its own,
  a spoken change of position), then Claude's look at each station (needs the consent decision), then a person lock.

## Station set-up and staying calibrated (v0.55.0, the owner: "how does Leena recalibrate when the person leaves the camera, moves closer or turns around? She needs to be situationally aware")

- Arm checks one arm at a time (`reachChecksFor` in scanPlan.ts: each arm a one-arm exercise uses, in order; both arms
  only for a session of both-arms raises; run A-E3B09505's one both-arms check read the higher arm and threw the lift
  away). The second arm, and a re-check, are asked for briefly (`ReachCheck` `brief`: no explanation or demonstration).
  A check reads its own arm (not the exercise's), its lift line comes from where that arm rests (`rest`, `start`:
  rest + `LIFT_ABOVE_REST`, or the exercise's start line within `LIFT_ABOVE_REST_MAX` of the rest), a small lift is asked
  for once more and then taken as the range (`small`), and no lift is said ("I didn't see your left arm lift, so I'll
  use the usual settings for now."). Each arm's range goes to that arm's exercises.
- Scans are kept per station (`scanKeyOf`: the station without "#2", else the body group); `ScanPlan` holds the arm
  checks done (`nextReach`, `markReached`, `recheckArms` / `again`).
- A change of position is said once as the next exercise begins (`changeLine` / `changesPosition` in sessionPlan.ts,
  "That's everything in this position. For the next exercises, please turn so your right side faces the camera…").
- Staying calibrated (`lib/session/setupWatch.ts` `SetupWatch`, pure, tested; SessionRunner `setupWatchRef`, fed every
  frame while running): the body (`readBody`: torso and shoulder width in picture heights, facing = shoulders / torso,
  posture, upper arm / torso with the arms down) is remembered after each calibration (`remember`; forgotten on a
  change of position) and compared, on a steady 1.5 s while placed and at rest: back after `AWAY_MS` 8 s the same ->
  "rebase" (the resting position again, silent; `useInferenceLoop.recalibrate`, which keeps the target in force); back
  changed (closer / further by `SIZE_TOL`, turned by `FACING_TOL`, sat / stood, other proportions) or after
  `LONG_AWAY_MS` 2 min -> "recheck" (said why, `recheckLines`; the arm checks again, briefly, or the station's scan);
  in view, turned for `CHANGE_MS` -> recheck, moved or sat / stood -> rebase; at most `MAX_RECHECKS` 2 a session. It
  replaces v0.31.0's "away 8 s: scan everything again". SETUP log entries.
- What Leena learned (`lib/session/learned.ts`): each arm check (`armLine`), each arm exercise's resting position
  (`restLine`, "taken again: …"), every change (`changeLine`); LEARNED log entries, saved as `session_results.calibration`
  (migration `20261213000000_session_calibration.sql`, applied; `cleanLearned`), shown on the admin result.
- The replay has no SetupWatch (it isn't driven by frames alone); the gate rule it relies on (`!calibrated`) is unchanged.

## The person lock (v0.61.0, docs/LEENA.md S5, the owner's decision 3: "keep following the patient, and pause only when unsure")

- Tracking (`lib/pose/multiPoseDetector.ts`): MediaPipe's Pose Landmarker (`@mediapipe/tasks-vision` `TASKS_VERSION`
  1.2.3, the wasm from jsdelivr, the `pose_landmarker_full` model from Google's storage; VIDEO mode, `NUM_POSES` 3 since v0.79.0 (was 2):
  the patient and others). The same BlazePose body model as before, turned into the old detector's shape (`toPose`:
  pixels, visibility as the score, keypoints3D from the world landmarks), so nothing downstream changed. GPU first,
  CPU if the GPU won't start or drops the person every other frame (`FlickerWatch`, seen in headless Chromium).
  `createPoseSource` (createPoseDetector.ts) falls back to the single-person detector if it can't load, or when Coach
  Lab `multiPerson` ("Follow only the patient when others are in view", default on) is off. PEOPLE log entries say which.
- The lock (`lib/people/personLock.ts` `PersonLock`, pure, tested; `useInferenceLoop` `personLockRef`, before the
  features): before placement it follows the person followed last frame, else the biggest. Placed the first time ->
  locked; then the patient is whoever continues from where they were last seen (`JUMP` 0.5 sizes and `SIZE_JUMP` 1.5x a
  frame; after a gap over `GAP_MS`, `MATCH` 1 size), or where they usually are (`home`, a 3 s average: someone walking
  in front merges with them for a moment). Two fits within `MARGIN`, or nobody fitting while someone is in view (a jump),
  = unsure: reps freeze like `frozenRef` (recorded as frozen, so the replay agrees) and the Playbook's `not_just_you`
  (people, priority 74, after 1 s) says `NOT_JUST_YOU_LINE`, then `NOT_JUST_YOU_RETRY` every 15 s. A lone person who
  doesn't fit, steady `STEADY_MS` 1.5 s, becomes the patient (`relocked`); with others in view she waits. With the
  single-person fallback the same lock is the jump guard. `people()`, `takePeopleLog()` (PEOPLE log), `resetPeople()`
  (each session), `otherPeople()`.
- Leena's look pixelates every face the model found (`grabFrame(video, patient, others)`), not only the patient's.
- Recordings say which model made them (`Recording.model`, `contextOf` `poseModel`: `POSE_MODELS`); the replay is
  unchanged (it replays the chosen person's points).
- Measured in headless Chromium (CPU): about 47 ms a frame for one pose, 65 ms with room for two. Real computers use
  the GPU. Untested on real cameras with two people: the first real runs will tell (PEOPLE lines).

## Leena's look (v0.56.0, the owner's decision 2026-12-06: still pictures may go to the AI)

- The body points can't see the room. At a few moments Leena sends ONE still picture (`IMAGE_WIDTH` 512 px JPEG, the
  face pixelated in the browser, `lib/vision/frameGrab.ts` `grabFrame` with `faceBox`; halved step by step so each block
  is an average; no face found = nothing sent) and what the position needs (`lookText`: why, view and side, posture,
  the station's exercises, standing or not, aids, what the numbers show) to `app/api/coach/look` (callerGate, 30 an
  hour; `COACH_VISION_MODEL`, else `COACH_FAST_MODEL`, default Haiku; 9 s limit). Claude answers with one `report_look`
  tool call (`lib/vision/prompt.ts`: safety (wheeled or swivel chair, space, trip hazards, aid out of reach), camera
  angle, lighting, clothing hiding joints, armrests, body hidden, another person or a pet; never the person's
  appearance, no diagnosis), checked by `cleanVerdict` (known `ISSUES` only, no degrees in the line).
- When (`lib/vision/look.ts` `VisionWatch`, SessionRunner `visionRef`): each station's first placement ("station"); a
  poor scan ("poor_scan": the look's line replaces the scan's advice, which is the fallback); placing stuck `STUCK_MS`
  30 s with the patient in view, not while she is looking or asking the stand question ("cant_place"); `MISSES` 3 failed
  reps in a row in an exercise ("misses"). At most `MAX_LOOKS` 8 a session, `GAP_MS` 20 s apart, one at a time; not in
  captures. `sayFor`: a line only when something needs fixing, once per kind of issue (source system, key "vision").
- The picture is never stored or logged; the answer is (VISION log entries, and a "look" line in What Leena learned,
  `noteLine`, saved as `session_results.calibration`). ai_usage route "look" (migration
  `20261214000000_ai_usage_look.sql`, applied). Patients are told on the welcome screen and in the camera line; Coach Lab
  `visionOn` (Coaching cues, default on). Legal-review notes in docs/consent/README.md.

## How Leena saw the space (v0.67.0, the owner: "a Claude AI analysis of the patient's space and surroundings, stored as part of the session summary … we can learn a lot for the future from it"; migration `20261220000000_session_looks.sql`, applied)

- Each look's `report_look` answer now carries `space` (lib/vision/prompt.ts, `LOOK_SYSTEM`): fixed choices
  (`SPACE_CHOICES` in lib/vision/look.ts: room, seating, clear space, floor, lighting, camera height / distance / tilt,
  body in view, clothing; "unclear" when it can't tell), `aids_seen` (`AIDS_SEEN`), `others` (person, pet) and 2-4
  sentences of `notes` for the physio. Never the person's appearance; no diagnosis. `cleanSpace` checks it (unknown
  choices become "unclear", notes `MAX_NOTES` 500). The route allows 900 output tokens and 12 s (the page waits 14 s).
- SessionRunner keeps every look as a `LookRecord` (`looksRef`: time, why, station, exercise, ok, scene, issues, what
  she said, space, model, ms; VISION "Space: …" in the log) and sends them with the results as `looks`
  (`cleanLooks` in resultsPayload), saved in `session_results.looks`. Text only: the picture is still never stored.
- Admin: the run's result shows "How Leena saw the space" (`components/admin/LeenaLooks.tsx`): per look, her notes, the
  choices as chips (amber for `SPACE_WARN`: wheeled or swivel chair, tight space, trip hazards, dim or backlit, camera off),
  aids, others in view, issues and what she said. Fixed choices so looks can be counted across sessions later.

## Side bends: standing, alternating, forgiving (v0.58.0, the owner's request; migration `20261215000000_side_bend_alternating.sql`)

- Standing: side bends follow the patient's profile and the stand question like the arm exercises (`choosesPosture` in
  lib/patient/mobility.ts: `shoulder_*` and `standing_side_bend*`; app/session/page.tsx `postureFor` uses `armPosture`;
  useFramingIntelligence `setupOf` runs the stand invite for the SideBend metrics; Record new offers the posture).
  Standing asks for the whole body (positionCoach), seated the torso and hips; can't stand = seated, as before.
- `standing_side_bend_alternating` (template "Side Bend Left and Right", 6 reps, laterality `alternating`):
  `buildPrescription` makes a left side bend with that id. `lib/exercises/sideBendFlow.ts` `SideBendFlow` (pure,
  `sideBendFlow.test.ts`), run every frame after the rep state machine in useInferenceLoop (`sideBendRef`, one per
  prescription object, `onSideBend` callback) and in the replay (`bends`): after each judged attempt (counted or missed),
  once back in the middle (phase ready), `pointTo` switches `side`, the metric and that side's own target in place; Leena
  says `switchLine` ("Now lean to your right.", source coach). The wrong-way call (RepCoach, `movement` "bend") and the
  guide read `side` every frame, so leaning to the same side twice is called the wrong way and never counts. Brief,
  precautions (`_alternating` = both sides), the clinical name ("Lateral Trunk Flexion (Alternating Left and Right)") and
  the session record know it.
- Forgiving (every side bend): a lean that stops short (`failed_height`, peak at least `REAL_TRY` half way from the start
  line to the target) eases THAT side's target `EASE_SHARE` half way toward the peak (`easedTarget`), never below `FLOOR`
  75% of the physio's target nor within 2° of the start line, at most `MAX_EASES` 2 per side. Leena encourages
  (`easeLine`: "Good effort, that was close. Lean a little bit more to your left if you can…", source rep), and it is
  kept as an `ease` adaptation ("What Leena decided" on the admin result; BEND log entries). A half-hearted lean is only
  encouraged (the rep coach's "Lean a little further, if it's comfortable.").

## Fixes from run A-80B599BE (v0.55.1, the owner's report after the v0.55.0 test run)

- Side bends the wrong way: RepCoach (`movement` "bend") calls a lean the other way past `WRONG_WAY_DEG` 6° (or the
  start line) for `WRONG_WAY_PERSIST_MS` 0.7 s ("That's leaning to your left. Come back to the middle, then lean to
  your right.", `wrongWayLines`, made ahead), as a correction, with the "no, no", the demo held (`wrongWayNow`), and the
  Playbook's wrong_move. The owner leaned the wrong way for 9 s in Side Bend Right and nothing was said.
- Both legs straight with one leg down: the far leg under the chair had its knee put on the hip-ankle line and read
  140-165°. `lib/biomechanics/legReach.ts`: features `legDropLeft/Right` (hip-to-ankle slope below horizontal; seated
  straight legs 0-40°, that false leg 60-80°); in both-legs extensions (`bothKnees`, the metric and the participation
  check) a knee of `CHECK_ABOVE_DEG` 130 or more sloping `STEEP_DEG` 60 or more while the other leg points forward is
  read as down (`DOWN_DEG` 90; not null, which let the hold's clock run on). One-leg extensions are unchanged (standing
  is the seated guard's). RepCoach says "Straighten both legs together." (`oneArmOnly` for both-legs knees). Its
  recording now counts 3 of 6 (recordings.test.ts EXPECT).
- Sit to stand had no demonstration: the rep machine is in "lifting" while seated, which the guide read as a rep under
  way (mirroring, no narration). `lib/session/guidePhase.ts` makes seated-and-not-rising "ready" for the guide only.
- Placement kept within a station: `setupFamily` with a station is the station, posture and coverage (not the view or
  side, which the station already says); that run placed again four times within a station.

## Fixes from run A-F5D18BAB (v0.45.1, the owner's report)

- Hands out of the picture: the owner stood up mid-set and the raised hands went off the top of the picture; Leena
  carried on (room above the head is soft once placed for arm exercises, v0.36.2). `lib/positioning/handsCut.ts`
  (pure, `handsCut.test.ts`): `armCut` = the exercising arm raised (elbow above the shoulder) with its wrist unseen or at
  the top edge (`TOP_EDGE`); `HandsCutWatch` trips after `CUT_MS` 0.5 s of it during a rep (lifting / top / holding, or the
  quick check's up / hold), fed in SessionRunner's tick. Then `useFramingIntelligence.noteHandsCut` drops the placement at
  once (reps freeze as repositioning), says `HANDS_CUT_LINE` ("Your hands are going out of the top of the picture…"), and
  `assessPosition(…, { handsCut })` makes room for the raised arms hard (not soft) with `CUT_TOP_MARGIN` extra, until
  placed again.
- Leg extensions after arm raises facing the camera: the placement was kept, so Right Leg Straighten counted reps facing
  the camera. `reset(msg, true, next)` now checks the next exercise's set-up family itself (`setupOf`) and places again
  when it differs; and the loop's gate stays shut until the positioning coach has checked the new exercise's set-up on a
  frame (`setupCheckedFor`, `gateClosed`).
- The wrong leg: RepCoach calls it in one-leg extensions like the wrong arm (`movement` "knee", the other knee's interior
  angle as `oppositeMetric`; `WRONG_LEG_RISE_DEG` 35 above where it rests and past the start line, for
  `WRONG_LEG_PERSIST_MS` 0.7 s, the far knee being noisier side on): "That's your right leg. Rest it down and straighten
  your left leg." (`wrongLegLines`, made ahead), with the "no, no" and the guide holding its demonstration. TRACE `opp=`
  is the other knee there.
- Sit to stand: it started counting on Both Legs Straight's placement (seated reads "lifting" in sit to stand, so the
  first frame left phase ready and the positioning check never ran); after rep 1 the check finally ran with the patient
  standing and asked for room to stand up ABOVE a standing head, which no placement could give ("Move further from the
  camera, so I can see room to stand up", over and over). The reset and gate fixes above cover the start; and
  `assessPosition` adds no stand-up room above a patient already standing (`standRoom`), so they are asked to sit.
- Ending a session: End -> Finish now waited ~12 s for the results' AI summary while the camera, the walk-away watcher and
  the positioning voice ran on ("I can't see you. Your session is paused", "Welcome back. Let's carry on."). `endSession`
  now goes quiet at once (`endingRef`, `sessionDoneRef`, `voice.stopAll`, stage done, `inferenceLoop.stopLoop`) and the
  away watcher ignores an ending session; the camera still stops after the save (stopping it clears the queue the results read).
- Raise a hand to stay seated: a chin resting on a hand was taken as the answer. A hand counts only once the question has
  been heard (`ASK_HEARD_*`: the voice quiet 0.6 s after at least 1 s, or 15 s), a hand already up must come down first
  (`HandRaise(needDown)`, `DOWN_ARM_MS`; the feedback question too), the face zone is wider (`FACE_NEAR` 0.5) and a
  natural raise must be clearly on its own side (`OWN_SIDE` 0.2 shoulder widths).

## The conductor, first goal: calibration (v0.45.0, docs/LEENA.md S3, the owner's decision 1)

- `lib/conductor/` (pure, `conductor.test.ts`, `simulator.test.ts`): `SessionState` (state.ts: the clock, whether the
  voice is busy, the measured arm and its sample, `held` while a reflex has the floor; it grows as goals move in),
  `CoachMove` (move.ts: one `say` line, the guide's `guideLift`, a `caption`, `holdReps`), `Goal` (goal.ts: `step`,
  `done`, `outcome`), and `Conductor` (conductor.ts: the highest-priority open goal gives one move per frame; reached
  goals close; CONDUCTOR log entries). A line carries `validWhile`, the moment it was chosen for, and `stillValid` checks
  it with the latest state as the voice is about to start it ("line no longer fits, dropped").
- `goals/calibrate.ts` `CalibrateGoal` wraps the quick check (`ReachCheck` still measures; it now reports the kind of
  each line, `lastLine`, and exposes `start` / `target`): "watch me", "now you" and the reminder only before a lift;
  "hold it there" only while the arm is up; "and slowly down" only while it is `DOWN_FITS_ABOVE` 10° above the start;
  the caption comes from the goal. SessionRunner opens it where the check starts (`conductorRef`, `calibGoalRef`; cleared
  on resets) and carries out its moves.
- The session simulator (`simulator.ts` `simulate`): the real conductor and the real `SpeechDirector` on a pretend clock,
  speech at `CPS` 15 characters a second, a scripted patient (`PatientScript`: lift on hearing a line or at a time, hold,
  lower when told or by themselves). The tests play cooperative, eager, early-lowering, partial, never-lifting and slow
  patients, a line held up behind a system line, and a wrong-arm pause, and check no line is heard out of step.
- It found a real bug: a patient who lifted during the explanation heard no "hold it there" (same source, same
  priority, so it queued behind the 9 s explanation and expired). The director's `cutOwn` (opt-in) lets a part's urgent
  line cut its own earlier line; the conductor's urgent lines use it. Positioning and the hold count don't.
## Fixes from run A-6F600ED1 (v0.44.6, the owner's report)

- "Your last session was 4 days ago" after several sessions that day: Next.js 14 caches server `fetch()` results (the
  Data Cache, which survives deploys), so the session page's service-role reads (history, Coach Lab settings) were stale.
  `getServiceClient` (lib/supabase/serviceClient.ts) now fetches with `cache: 'no-store'`, and app/session/page.tsx is
  `force-dynamic` / `force-no-store`. Any new server-side Supabase read must go through it.
- The brain offered a 15 s rest at rep 5 of 6 ("tiring"): no rests mid-set any more (Leena's brain, L0, below).
- The rest countdown never ran: `RestScreenOverlay`'s timer effect was keyed on `onDone`, a new function every render, so
  it restarted every frame. It now counts to a fixed end time (`doneRef`, keyed on `restMs` only); between-exercise rests too.
- Leena jerked while turning before the calibration and each exercise's first demonstration: the v0.44.4 hold released
  in the voice's 350 ms gaps between lines, so the demo clock (and her side-on-to-orbit turn) started and snapped back.
  The first showing now starts only once the voice has been quiet `DEMO_QUIET_MS` 0.6 s, and stays released (`demoGateRef`).
- Backlog (BACKLOG.md): a patient who doesn't respond for a while; slouching (ask them to sit up straight).

## The quick check explains, then follows the patient (v0.44.4, run A-6853436F, the owner's report)

- The owner: Leena was raising her arms the moment the calibration began, before saying what it was; and once the scan
  was done the lines didn't match what the patient did ("Yes, I can see you properly now. And slowly down." took 5.7 s
  and the arms were down 1.5 s into it; then a lone "And down." with the arms at rest).
- `ReachCheck` (lib/session/reachCheck.ts) has steps before the lift (`introStep`: wait -> explain -> demo -> invite),
  each starting only once the last line has been said (`canSpeak`): she explains with her arms down ("Before we start
  the exercises, a quick calibration. It isn't counted…", `EXPLAIN_MIN_MS`), shows it once ("Watch me first.",
  `DEMO_MOVE_MS`, `DEMO_MIN_MS`), then asks ("Now you. Lift … and hold it there.") with her arms up and held for them to
  copy (`INVITE_UP_MS`); the reminder and giving up count from the ask. A lift any time after she starts explaining is
  taken. `guideLift(now)` gives her arm (SessionRunner draws it; the stage clock `reachStageSeenRef` is gone);
  `reachLines` are made ahead on Begin (the preload cap is 170).
- After the scan: "Lovely. And slowly down." only if the arm is still up when the hold ends; an arm already coming down
  hears nothing until it is down, then the thanks (`REACH_DONE_LINE` / `REACH_DONE_LOWER_LINE`). `REACH_THANKS_LINE` is gone.
- The exercise's first demonstration waits until the voice is quiet (`reps === 0 && s0 < 0.5 && voice.busy()` holds
  `ghostReadyStartRef`): its clock ran under the exercise intro, its first lines were skipped, and "And down." came first.

## Smoother exercise changes (v0.44.2, run A-12D1914B: right then left arm raises, the owner found the switch jerky)

- Reps stay shut until the exercise's resting baseline is taken (`gateClosed` in the loop and the replay: `!calibrated`).
  Going straight on to the left arm, the default lines (start 38°) ran for the 3 s calibration against a left arm resting
  at 42-51°: "lifting" at once, the lift path read "sideways" from the resting arm, and "That's out to the side" came
  0.3 s into the exercise, before its intro. Framing also only re-evaluates in phase ready, so the stuck "lifting" held
  off the placement check for those 3 s.
- Placement is kept between right and left arm raises with view "either" (`setupFamily` has the side only for view
  "side"; a facing issue for the new exercise on the frame, `FACING_ISSUES`, still drops it). It used to unlock and say
  "Hold still for a moment" between them.
- The rep coach's "That's out to the side…" needs the path verdict to last `FORM_PERSIST_MS` (0.7 s): early in a lift
  it read sideways for 70 ms (the resting arm's plane is high) and was called on a rep that went on to count.
- The next rep starts only once the arm has stayed below the half-way line `REARM_LOW_MS` (0.3 s): after rep 1 a 0.2 s
  tracking glitch (elbow lost, 78° between 130s) re-armed the counter, a phantom hold began and "failed" (recordings.test.ts
  EXPECT; buildSessionPrescription.test.ts "a 0.2 s dip").
- No recording after an exercise is complete (the frames until the switch were uploaded as a second sliver under the same
  slug, and `pull-recordings.mjs` wrote it over the real file; the script now gives a repeat a letter, `-0b-`).

## Leena's brain, L0 (v0.44.0, the owner: "an AI driven coach that is intelligent and can act like a real coach and physio")

- Reflexes are unchanged (hold count, wrong arm, rep praise, placement, the AI's failed-rep correction). The brain acts only
  at calm moments: an exercise under way, placed, phase ready, at least `REST_AFTER_REP_MS` 1.2 s after a rep, nothing
  being said; never in a capture. Coach Lab `brainOn` ("Leena decides what to do (AI)", Coaching cues, default on); with it
  on, the old between-rep remarks (`noteDue` / `onCoachNote`) are not asked for.
- `lib/brain/situations.ts` `situationsOf` (pure): tiring (three falling peaks, `TIRING_DROP_DEG` 12, or the last gap
  `SLOWING_RATIO` 1.6 x the earlier ones), struggling (two misses, same reason), recurring_fault (the same reason
  `RECURRING` 3 times), stopped_short (`SHORT_OF_BEST_DEG` 15 under the exercise's best), hesitating (`HESITATE_MS` 8 s
  with no attempt since the later of the last rep or intro and the last moment moving or speaking, `activeAt`),
  doing_well (every rep `WELL_ABOVE_DEG` 10 past the target), back_after_away. `newSituations` reports each once, until it ends.
- `lib/brain/gate.ts` `BrainGate` (SessionRunner `brainRef`, new each session): `look` asks only when a situation starts,
  nothing is in flight, at most every `ASK_GAP_MS` 12 s, not once the set is done; per-exercise limits reset with the
  exercise; `adaptations` is what was done (and refused).
- `lib/brain/view.ts` `viewText`: the session record (`SessionLedger.summary`), what started, the reps left and the next
  exercise, the profile (`clinicalNotes`), and WHAT YOU MAY DO NOW (the limits up front).
- `app/api/coach/decide` (`lib/brain/tools.ts`: `BRAIN_TOOLS`, `BRAIN_SYSTEM`, `decisionFrom`): Claude chooses ONE move
  as a tool call (`tool_choice: auto` since v0.44.3), fast model (`COACH_BRAIN_MODEL`, else `COACH_FAST_MODEL`, default
  `claude-haiku-5-5`), 2.5 s limit, no retries; a late answer is no answer. Callers: a real session id or a signed-in user,
  150 an hour (`lib/server/callerGate.ts`, now shared with /api/tts).
- `lib/brain/guardrails.ts` `check` (pure) decides what happens: never above the physio's target; ease once per
  exercise, the target at most `EASE_SHARE` 0.2 of the way back to the start line (clipped), at most `MAX_FEWER_REPS` 2
  fewer reps (never fewer than counted + 1), the hold never under `MIN_HOLD_MS` 1 s; no rests mid-set (v0.44.6: `offer_rest` is gone from the tools and refused, words and all; rests come only between exercises, from the protocol's `rest_before_ms`); move_on only once
  half the reps were tried; at most 2 demonstrations; spoken lines at most every `SPEAK_GAP_MS` 10 s, never with degrees.
  Sit to stand has no target to ease.
- Doing it (SessionRunner `askBrain`): say (`ai`); demonstrate_again (the guide's demo clock and narrator restart);
  ease (mutates the active
  prescription's `targetThreshold` / `repTarget` / `hold.durationMs` and the ledger); move_on (`handleExerciseComplete`);
  flag_for_physio (recorded only). If the moment passed (a rep under way, another exercise) only a flag is kept. BRAIN log
  entries: asked, decided (model and total ms, why), refused.
- Saved as `session_results.adaptations` (migration `20261208000000_session_adaptations.sql`, applied; cleaned by
  `cleanAdaptations`), shown on the admin result as "What Leena decided" (`adaptationLine`). Known L0 limits: an eased rep
  count isn't reflected in `reps_prescribed` (the adaptations say it), and "slower" demonstrations aren't built.

## AI usage and cost per session (v0.44.3, the owner: "how many tokens used and cost per session"; migration `20261209000000_ai_usage.sql`, applied)

- `public.ai_usage`: one row per paid AI call (`route` coach / decide / tts; `session_id` from a patient's session page or
  `user_id` for a signed-in user; `clinic_id`; model, input / output / cache tokens as Claude reports them, `chars` for
  speech, ms, `cost_usd` at the prices when made). Written only by `lib/server/usageLog.ts` `logUsage` (service role,
  never throws; awaited before the route answers, since a serverless function may freeze after it has answered; the
  speech route starts it alongside the speech request). RLS: the clinic's staff read.
- Prices in `lib/ai/pricing.ts` (pure, `pricing.test.ts`): per model prefix, per 1M tokens (Opus 5.5 $4 / $20, Haiku 5.5
  $0.10 / $0.50, cache reads 0.05-0.1x, writes 1.25x input), unknown models priced as Opus. OpenAI's speech model reports
  no usage, so speech is an ESTIMATE: 15 characters a second at $0.015 a minute (`TTS_USD_PER_MINUTE` overrides).
  Update the table when prices or models change; old rows keep the cost they were logged with.
- `/api/coach` takes `sessionId` (since v0.75.1 also the gate, below); SessionRunner's fetch wrapper adds the
  session id (`aiSessionId`) to every `/api/coach*` body that lacks one. Calls with no session and no signed-in user
  are not logged.
- The admin session result shows "AI use for this assignment" (every run of it): cost, tokens in and out, voice
  characters, and each kind of call (`sumUsage`, `ROUTE_NAMES`).
- Also in v0.44.3: `/api/coach/decide` uses `tool_choice: auto` (the system prompt asks for exactly one tool call; no
  tool call is no decision), and both coach routes send the server-side refusal fallback only to non-Haiku models.

## Recorded sessions as tests (v0.16.0, the rebuild's step 4)

- The rep loop records each exercise (`lib/testing/recording.ts`: `Recorder`, format version 1, `REC_LANDMARKS` order
  fixed): per frame the 17 landmarks (x, y, score), BlazePose's 3D arm reading, and the gates (placed, rep hold, frozen);
  the prescription it started from, the form settings in force (`maxPlaneNow`, `holdSlipNow`), and the reps and misses
  counted live. Body points only, no images. Coach Lab `recordSessions` (on by default); only for sessions with an id.
- `useInferenceLoop` `setRecording` / `takeRecordings` (a new exercise or a new slug closes the recording; 40,000 frames
  at most). SessionRunner `sendRecordings` at each exercise's end and on End session; `lib/session/recordingUpload.ts`
  gzips in the browser and posts to `app/api/session/recording` (service role, the session id is the key, 4 MB at most)
  into `public.session_recordings` (migration `20261129000000_session_recordings.sql`, applied; RLS: the clinic's staff
  read; since the Movement Library migration the file goes to Storage, next section). RECORDING entries in the log.
- `scripts/pull-recordings.mjs <A-code | session uuid>` (run with `NODE_USE_ENV_PROXY=1` in a cloud session) saves a
  session's recordings into `lib/testing/recordings/`; it needs a Supabase secret key, as `SUPABASE_SECRET_KEY` or as the
  cloud environment's network secret for the project host (header `apikey`). Slivers under 60 frames with no reps are
  not kept (nor recorded since v0.16.1).
- `replayRecording` (lib/testing/replay.ts) replays one with its gates, 3D readings and settings; the frozen reset is
  shared with the loop (`dropRepInProgress`). `lib/testing/recordings.test.ts` replays every file in
  `lib/testing/recordings/` (README there: how to pull one, how to name it) and expects the live reps and failure
  reasons, or `EXPECT` for a file a fix was meant to change. **Recording files are never committed** (`.gitignore`:
  movement data about real people, and the repository is public); pull them with `scripts/pull-recordings.mjs` before
  running the tests (with none, those tests are skipped). **Before changing the measurement or rep logic, add the
  latest real recordings and keep them passing.**

## The Movement Library, data (step 0b PR 1, migrations `20261203000000_movement_library.sql` and `20261203000100_consent_covers_earlier.sql`, applied)

- `subjects`: one per person in the library, by a pseudonymous `code` (`S-` + six hex, made by a trigger); `kind`
  patient (linked by `patient_id`, profile from `patients.mobility`) or volunteer. `ensure_patient_subject(patient)`
  (service role only) makes a patient's subject on first use. Codes, never names, are shown in the Library and files.
- `subject_identities`: a volunteer's name and contact, kept apart (the owner's decision); nothing else joins it.
  Readable by the clinic's staff, because every account is a `physio` today (no clinic_admin yet).
- `consent_texts` (kind, version, body, sha256, status draft / approved / retired) holds the exact wording, word for word
  from `docs/consent/*-v1.md` (drafts awaiting review under Canadian health privacy law); `consents` (subject, kind
  coached / recordings / video, version, `given_via` paper first, recorded_by, `withdrawn_at`): rows are only added, and
  a trigger allows only the withdrawal to be filled in, once. `subject_consent_now` is each person's newest per kind.
- Withdrawal (the owner's decision): capture recordings are deleted (rows and files; RLS lets staff delete captures);
  therapy recordings leave the Library and stay with the session record unless the person asks for deletion.
- `exercise_templates.version`: raised by a trigger when a rule field changes (type, reps, hold, targets, ROM fields,
  posture, camera, coverage, measurement_spec), with a copy of each version in `exercise_template_versions`.
- `session_recordings` gained `template_id`, `template_version`, `subject_id`, `source` (capture / therapy), `script`,
  `context` (`lib/library/recordingContext.ts` `contextOf`: posture, camera, side, the patient's target and lines, reps,
  hold, tolerances, form settings, live reps and misses, app, pose model, a coarse device class; never the raw user
  agent), `stage` (captured -> labelled -> reviewed -> second_review -> in_dataset), `storage_path`, `video_path`.
  Captures must have a subject; every row has a file or `data`.
- Files: private bucket `recordings`, `<clinic_id>/<recording_id>.json.gz` (`storagePathFor`; ids only, nothing
  personal). `app/api/session/recording` uploads there and links template, version and subject; if Storage fails the
  bytes go in `data` as before. Storage RLS: the clinic's staff read their folder. `scripts/move-recordings-to-storage.mjs`
  (dry run, then `--apply`) moves older rows' `data` into files, checking each byte for byte; `pull-recordings.mjs` reads
  either. `data` is dropped in a later migration once every row has a checked file.
- `library_recordings` (view): what the Library shows: captures, and therapy recordings whose person has a
  `recordings` consent not withdrawn, given before the recording or with `covers_earlier` (set when recorded, never
  changed). Applied 2026-12-03: the 62 existing recordings moved to Storage and checked byte for byte (`data` still
  kept), linked to subject S-1B406E (the owner's test patient), whose recordings consent (paper, covers earlier)
  puts all 62 in the Library.

## The Movement Library, admin (v0.37.0, step 0b PR 2)

- Admin tab "Movement Library" (`components/admin/library/LibraryTab.tsx`, loaded with the physio's own client, so RLS
  keeps it to their clinic). Rules in `lib/library/library.ts` (pure, `library.test.ts`): `consentState`, `currentText`,
  `withdrawalPlan`, `cleanProfile` / `looksIdentifying` / `profileLine`, `summarise`, `filterRecordings`, `recordingLine`.
  The shared admin pieces (`C`, `Badge`, `Btn`, `Field`, `Input`, `Select`, `SectionHeader`, `Toast`…) are now in
  `components/admin/ui.tsx`. The tab sets its own text colour (globals.css makes body text white).
- Templates (`TemplatesView.tsx`): every template with its recordings, people and stages; a template's page lists them
  (filters by source, stage, person and a search; the template version each ran, "older" when the rules have changed
  since; download through a 60 s signed Storage link) and says how many therapy recordings are outside the Library for
  want of consent. People are shown by code only.
- People (`PeopleView.tsx`): add a volunteer (name and contact go to `subject_identities`, the paper consents signed,
  coached required) or a patient; a person's page edits the profile (age band, sex, a short condition with dates, emails
  and phone numbers refused, affected side, dominant hand; `mobility` kept), records signed consent (recordings can
  cover earlier recordings), shows the wording, and withdraws: the plan is shown first, then `withdrawn_at` is set and,
  for recordings, each capture's file and then its row are deleted (the owner's decision 2). Video deletion isn't built
  (no videos yet).

## Record new: capture mode (v0.38.0, step 0b PR 3, migration `20261204000000_capture_mode.sql`, applied)

- A capture is a one-exercise session for a person in the Library, run with Leena as usual: `sessions.capture_subject_id`
  (no `patient_id`, a check forbids both, so it never counts as therapy or enters a patient's history), `capture_script`
  (null for free movement) and `capture_posture` (arm exercises; app/session/page.tsx uses it instead of the profile).
- Admin: a template's Library page, "● Record new" (`components/admin/library/RecordNew.tsx`): the person (only with
  coached and recordings consent active, `canRecord`), the script, the target (the limited script suggests 65°), posture,
  reps; it creates the session (reps = the script's attempts) and opens `/session?prescription=<id>` (the link can be
  opened on the camera computer instead).
- Scripts (`lib/library/captureScripts.ts`, pure, `captureScripts.test.ts`): "clean" (any exercise), the owner's round 1
  "abduction" and "abduction_limited" (`SCRIPTS` in lib/testing/labels.ts; abduction only; no other-arm attempt on
  `_bilateral`), "free" (unlabelled). `stepText` is what the screen asks for each attempt, `attemptTag` its short name.
- Session screen (`components/session/CaptureOverlay.tsx`, SessionRunner `capture`): `CaptureBanner` at the bottom (REC,
  the person's code, "Attempt k of n" and its instruction, the next one, ◀ ▶, ■ Finish); the attempt moves on by itself
  whenever the engine judges one (`captureBumpRef`, from the rep callbacks). Finish (or the last counted rep) ends it with
  no session results, finale or feedback question, uploads the recording and shows `CaptureCheck`: each planned attempt
  as planned / didn't go as planned (then what was done: clean, short of target, not held, faults, a note) / not done,
  plus extra attempts; `labelRows` turns that into labels.
- Saving: `app/api/session/recording` saves a capture session's recording as source "capture" with its subject and
  script, and refuses it (403) without active recordings consent. `app/api/session/labels` (service role, the session id
  is the key) puts the labels in `recording_labels` (source "script", `as_planned`; replaced on a second save, refused
  once a physio has reviewed it) and moves the recording to "labelled"; it answers 409 `not_yet` while the recording is
  still uploading, and the card tries again for a minute. `recording_labels` also holds the physio's grade and comment
  (source "physio") for the review screen (step 0b PR 4).
- v0.42.2 (the owner ended a capture early: every attempt "Not done", "No attempts to save", and no way out): attempts the
  session never reached start as "Not done" (`CaptureCheck` `reached` = the banner's step); nothing to label is a finish
  ("No labels saved…"), "Finish without labelling" is always offered, and a finished card has Close (closes the tab Record
  new opened, else goes to /admin).

## The review screen (v0.39.0, step 0b PR 4, migration `20261205000000_recording_review.sql`, applied)

- Library -> a template's recordings -> Review (`components/admin/library/ReviewPage.tsx`, view `review` in LibraryTab,
  with the view to go back to). It downloads the file from Storage with the physio's client (gzip found by its first
  bytes, `DecompressionStream`), replays it in the browser through today's rules (`replayRecording`), and shows the body
  points (mirrored, `Skeleton`), the angle over time with the calibrated start / target / finish lines, the engine's
  ✓ / ✕ and the attempts shaded by verdict (`AngleGraph`, click to seek), play / pause / scrub / 0.5-4x, and "Engine
  today: n counted (live: m)" when the rules have changed since.
- Attempts (`lib/library/review.ts`, pure, `review.test.ts`): `findAttempts` = the angle rising past the start line until
  it comes back below the finish line, or comes at least half way down and rises again `REARM_RISE_DEG` 15 (a new
  attempt from the low point, like the engine's re-arm); under `MIN_ATTEMPT_MS` or `MIN_RISE_DEG` past the start is
  noise. `verdicts` puts each engine event on its attempt (or just after it); on the owner's 11 recordings every event
  lands on an attempt. Lifts before calibration or after the set show "No verdict".
- Each attempt: its time (▶ Watch), peak, the engine's verdict in words (`REASON_WORDS`), the script's label (matched by
  order), and the physio's marks: reached, held, faults (`MARKABLE`), a grade (`GRADES`: full, partial, attempted, would
  not count; all needed to save) and a comment; started from their own earlier marks, else the script's (`startingMark`).
  Plus a comment on the whole recording; other reviewers' comments are shown.
- Saving (the physio's own client; RLS lets them write only their own physio rows and review): their physio rows in
  `recording_labels` are replaced (`from_ms`, `to_ms`, `approx_peak_deg`, `labelled_by` = them; one per attempt per
  physio), `recording_reviews` upserted (one per physio per recording), and the stage moved by `stageAfterReview`:
  reviewed, or second_review when another physio has reviewed it; never back from in_dataset. The script's rows stay
  service-role only (app/api/session/labels).

## Coverage, readiness and the scoreboard (v0.40.0, step 0b PR 5, migration `20261206000000_capture_plans.sql`, applied)

- A template's Library page opens on Overview (`components/admin/library/TemplateOverview.tsx`; Recordings is the other
  tab). Saved per clinic and template in `capture_plans` (goal people per cell, the profile columns in the plan,
  readiness with the evidence snapshot, who and when; RLS: the clinic's staff).
- The coverage grid (`lib/library/coverage.ts`, pure, `coverage.test.ts`): rows are what was done in an attempt
  (`rowsFor(slug)`: clean and the faults that apply; `rowsOf` puts an attempt in clean or each of its faults, via
  `expectedOf`), columns are profiles (`profilesOf`: older = age band 70+; limited = the limited script, a target at
  least 20% under the template's `rom_acceptable_min`, or a stiff / frozen / limited condition; hypermobile from the
  condition; normal = none of these; a recording can be in several). Each cell: people, attempts, recordings against the
  goal (default 3 people); a posture filter (the context's posture); `nextToRecord` names the emptiest cells.
- Attempts come from the labels (`lib/library/scoreboard.ts` `labelsFor`): the first physio's review, else the script's.
- The scoreboard runs on demand in the browser: each labelled recording downloaded (`recordingFile.ts`, shared with the
  review screen), replayed and scored with labels.ts `score` (`scoreRecording`), totals and `passCriteria`; physio
  agreement pairs each physio grade (full / partial = would count, `gradeCounts`) with the engine's verdict on that
  attempt (review.ts `findAttempts` / `verdicts`), with Cohen's kappa (`agreement`).
- Readiness (`readinessChecks`, `allowedMoves`): draft -> measured (bars met on at least `MIN_SCORED_ATTEMPTS` 20 labelled
  attempts) -> physio agreed (at least 90% on at least 20 graded attempts) -> ready for patients (reviewed therapy
  recordings from at least `REAL_USERS` 3 people; asks to confirm). Up one step only when every step up to it has its
  evidence (so the scoreboard must be run first); back any time.
- Clinical names (v0.40.1, the owner's request): the Library shows each template by its clinical name, with the simple
  name under it (`lib/library/clinicalNames.ts`: `clinicalName(slug)`, e.g. "Shoulder Abduction (Left)", "Bilateral Seated
  Knee Extension", "Lateral Trunk Flexion (Right)"; `templateNames`, `templateLine`). A new movement gets an entry in `MOVEMENTS`. Since v0.52.1 the rest of the admin does the same: Assign Protocol (each exercise's heading, "Patient: …" under it, and "What Leena knows"), the session result's exercise breakdown and its copied text, and the exercise chips on the session cards.

## Posture in the Library: enforced for captures, seen for every recording (v0.41.0, the owner's decision)

- The owner: a recording asked for "either" showed "either" although the person sat throughout; "we should enforce seated
  vs. standing rather than guessing", or a physio can't judge the data. Record new offers only Seated or Standing, and a
  capture's prescriptions carry `wholeBody` (app/session/page.tsx): `positionSetupFor` then asks for the whole body, head to
  feet, seated too, so the legs are in view and the posture check really sees the posture (and asks them to sit or stand).
- What the camera saw (`lib/library/seenPosture.ts`, pure, `seenPosture.test.ts`): `postureSeen` reads every `STEP`th frame
  (while placed, if ever) through `extractMovementFeatures`' posture: seated / standing on `ONE_POSTURE` 80% of the readable
  frames, else mixed; unknown (null) under `MIN_KNOWN` 20 readable frames or `MIN_KNOWN_SHARE` 25% of those read. Saved on
  upload in the context (`contextOf`: `seenPosture`, `seen` shares). `postureOf` files a recording under what was seen, else
  what was asked; `postureConflict` (asked one, saw another) shows as "standing (asked seated)" in `recordingLine`; the
  coverage grid's posture filter uses `postureOf`.
- Why not trust the live "seated": with no leg in view the stand watch ASSUMES seated once the hips are seen for a second
  (`PostureWatch` in standInvite.ts). Run A-DE076E5B (framed to the hips, knees off the bottom of the picture) reads unknown
  in every frame; the older recordings framed to the hips read 0-8% readable.
- `scripts/backfill-seen-posture.ts` (vite-node; dry run, then `--apply`) adds `seenPosture` to older rows' context.
- v0.42.3 (the owner's run A-36EC4E55: framed to the hips, Leena showed a seated outline and sat down without having seen
  him sit): her first look reads posture from the legs only (`PostureWatch(…, legsOnly)`; no "hips seen, so seated"). When
  she can't tell, `seenLine` says what the session needs ("This session is done sitting down. If you aren't already, please
  sit on a chair, if it's safe. Then move yourself, or the camera, so you fit inside the outline…"), then the outline for
  that posture shows; she sits only once the legs show seated (`legsRef`, `coachSeated`). Enforced: a whole-body set-up
  that needs one posture doesn't lock until it is read (`assessPosition` issue `posture_unseen`, "I can't tell yet that
  you're sitting. Make sure your legs and feet are inside the outline."; soft once placed; the checklist's Sit or stand).
  While recording, the session row leaves room for the Record new bar (`CAPTURE_BAR_PX`); it covered the bottom of her panel.

## Typical ranges by age and sex (v0.42.0, the owner's request)

- `lib/clinical/referenceValues.ts` (pure, `referenceValues.test.ts`): published norms with their sources (`SOURCES`:
  citation, DOI, licence, method, posture, population, limits). Gill 2020 shoulder flexion and abduction (inclinometer,
  standing; mean, SD, median, quartiles by sex, side and five-year band from 20; `shoulderNorm`, both arms averaged),
  and the CS-5 five-stand chair test percentiles (Gao 2021, aged 40+; `cs5Norm`, `cs5Percentile`; not shown yet: our
  sit to stand isn't timed). `quarterOf` / `shoulderLine` place a value: "lower quarter for women 70-74 (typical 150°,
  middle half 136-160°)".
- The physio's session result shows it under the comfortable range (`typicalRange` in app/admin/page.tsx, age on the
  session's date), prefixed ≈ with the source in the tooltip; patients never see it. It needs the date of birth and
  `mobility.sex` (Mobility section, "Sex (for typical ranges by age)"; kept out of `mobilitySummary`, so the AI coach
  never gets it).
- Approximate until the camera is checked against an inclinometer (BACKLOG.md). Every source looked at, used or not,
  is in `docs/clinical/reference-values.md`; copy values only from openly licensed papers.
- v0.42.1 (the owner's photo: the greeting screen was cut off): the greeting and "you're in place" coach panels take the
  room under the "EXERCISE i OF n" bar (`flex: 1 1 0`, not `height: 100%` on top of it, which overflowed and cut Leena's
  speech bubble), her canvas shrinks first (the bubble doesn't), and the camera placeholder ("Your camera turns on in a
  moment") has the picture's 16:10 shape, so the screen is laid out as it will be once the camera is on.

## The voice stays Marin (v0.42.4, run A-867AE7F6 and the owner's request for variety)

- Run A-867AE7F6: 53 lines switched to the robotic browser voice because the speech service took over 3.5 s, so the voice
  flipped line by line, mostly while positioning. `NaturalEngine` now waits for slow audio (`giveUpAfter`: `GIVE_UP_MS`
  7 s, + 25 ms a character over 60, at most 14 s) and skips a line still not back ("natural voice slow (…): line
  skipped"); the browser voice is used only when the audio fails ("natural voice failed: browser voice"). Fetches over
  `SLOW_LOG_MS` 2.5 s are logged ("natural voice took N ms"). The director's watchdog allows `FETCH_GRACE_MS` 15 s until
  the sound starts, then the usual length. Lines made ahead go `PRELOAD_AT_ONCE` 6 at a time (up to 140 on Begin), so
  they don't hold up the line being said.
- Variety: `lib/voice/lineVariants.ts` `LINE_VARIANTS` gives the positioning lines other wordings; the director
  (`setVariety`, a `LineVariety` in voice.ts, `resetVariety` on Begin) says a line as written the first time, then each
  other wording in turn; the log shows the wording said. All are made ahead. The Coach Lab's "Hear the voice" has more
  samples and 🎲 Something else (any of Leena's wordings).

## Video of Record new captures (v0.43.0, the owner: physios find the stick figure alone hard to review; migration `20261207000000_capture_video.sql`)

- Only captures, only for a person with active `video` AND `recordings` consent, and only while Coach Lab `captureVideo`
  (Movement Library group) is on (app/session/page.tsx puts `capture.video` on the capture). Therapy sessions are never filmed.
- Small files (`lib/library/captureVideo.ts`, pure, `captureVideo.test.ts`): the camera picture is copied to a canvas at
  `videoQuality` 480 / 360 / 240 (`VIDEO_SIZES`, ~2.6 / 1.5 / 0.8 MB a minute, 15 fps) and recorded with MediaRecorder
  (`lib/session/videoCapture.ts` `CaptureVideo`); `ClipGate` pauses the recorder except during the calibration (the quick
  check's up / hold / down) and each attempt (lifting, top, holding, lowering) plus `POST_ROLL_MS` 1.5 s. The filmed
  stretches are kept as epoch ms (`segments`), the clock of the body-point recording (`startedAt` + frame t).
- Limits (`endReason`, SessionRunner tick "3b2"): the capture ends when `videoMaxSeconds` (default 180) of video are used,
  or nobody is seen for `captureAwayEndSeconds` (20) once it started; Leena says why (`END_WORDS`). The banner shows "🎥 m:ss / m:ss".
- Upload: a signed upload link from `app/api/session/video` ("start": checks it is a capture with both consents), the
  browser puts the file straight into the private bucket `capture-videos/<clinic>/<session>-<t>.webm` (Vercel caps request
  bodies at 4.5 MB), then "done" links it to the session's capture recording (`video_path`, `video_meta`, `video_bytes`,
  `video_expires_at`; 409 until the recording has arrived). VIDEO entries in the log.
- Retention: `videoRetention` (30 / 60 / 90 / 180 / 365 days, or until consent is withdrawn) sets `video_expires_at`;
  `sweepExpiredVideos` (lib/library/videoSweep.ts) deletes expired files and clears the fields, run on each upload and
  whenever the Library opens (`/api/library/videos/sweep`, signed-in staff, their clinic). No scheduled job.
- Withdrawal: video consent deletes the person's videos; recordings consent deletes their captures and the captures' videos.
- Review (`components/admin/library/BodyView.tsx`): with a video the review shows it mirrored, kept in step with the review
  clock (`videoTimeAt`; between stretches "not filmed"), with the stick figure and the measured angles drawn over it
  (`lib/library/videoOverlay.ts` `angleJoints`: an arc at the shoulder from straight down, at the knee between thigh and
  shin, at the hips for side bends, each side's own number (`replayRecording` `sides`), and the engine's number large with
  the target, coloured by the lines). The number is always the engine's measurement, not the angle as drawn. Coach Lab
  `reviewShowVideo` / `reviewShowSkeleton` / `reviewShowAngles` set what shows; the physio can switch each here.

## The range check (v0.12.0, the owner's idea)

- Before each arm's first forward raise (once per arm per session; not when continuing a paused session; Coach Lab
  `reachCheckOn`), once the resting baseline is taken: "Lift it forward, as high as is comfortable, and hold it there."
  `lib/session/reachCheck.ts` `ReachCheck` (intro -> up -> hold -> down -> done; reminds once at 12 s, carries on at 25 s)
  while the loop holds the rep counter (`useInferenceLoop` `setRepHold`, `isCalibrated`); the guide mirrors the arm, the
  rep coach, the demonstration and the target markers wait. "Comfortable", not "as high as you can" (rehab patients);
  missing the target is never called a failure.
- Order (v0.12.1, the owner's run: the intro said "raise your right arm", reps were already open, then the check cut in):
  while a check is due (`reachDue`) the rep counter is held from the exercise's start and the exercise intro is deferred
  (`deferredIntroRef`) until the check ends; then the intro and the guide's demonstration.
- After "All exercises complete" (`sessionDoneRef`), while the exercise phase is `complete`, and while the patient is away,
  the rep coach, the guide's narration and the range check are silent (`coachable`; it called "that's your left arm" over
  the summary).
- It gives: the comfortable range (peak measured angle, the target's scale) saved as
  `exercise_results.comfortable_range_deg` (migration `20261128000000_comfortable_range.sql`, applied) and shown on the
  admin result ("comfortable range"); hand positions at the target, which seed the hand circle (`handSamplesRef`) so it
  is right from rep 1; and the gap between BlazePose's 3D angle and the measured one (`AngleBias`, also learned on every
  lift), which raises the geometric circle when the target hasn't been reached yet. REACH log entries, `reach=` on TRACE.

## Each arm's form references (v0.16.2, from the owner's recordings)

- BlazePose's 3D shoulder line swings with how the patient sits, so the same forward raise read 61° / 66° (right / left)
  in run A-30156354 and 83° / 28° in run A-19D3F7EA, and a straight left arm read 133-140° one day and 160-170° the next.
  The range check now records, per arm, the 3D plane and elbow readings near the top (`ReachResult.forwardRef`,
  `straightRef`, median of at least `MIN_REF_SAMPLES` frames); SessionRunner sets them (`setForwardRef`,
  `setStraightRef`; cleared at each session's start) and the form checks use them:
  - sideways: `planeLimitFor(side)` = the allowance + (forwardRef − `NOMINAL_FORWARD_DEG` 40), the shift between 0 and
    `FORWARD_SHIFT_MAX` 25; used at the top, on the way up (liftPath) and by the rep coach and the on-camera cue.
  - bent: `bentBelow(side)` = straightRef − `BENT_BELOW_REF` 25, between `BENT_FLOOR`
    115 and `STRAIGHT_ELBOW_DEG` 135.
  - Replaying run A-30156354's left arm with its references turns its 3 false "keep your arm straight" misses and 1
    "out to the side" into counted reps (recordings.test.ts `WITH_REFS`). Recordings carry the references in `settings`.
- A hold that was paused by the form (sideways, elbow) and then lowered fails as that form fault (`failed_form`,
  `failed_straight_arm`), not `failed_hold`, so the coach corrects the form instead of saying "hold two full seconds".
- The wrong arm during the range check is called out (the owner's run): the rep coach runs there with phase ready, only
  its wrong-arm line is spoken (`correction` is allowed in the reach stage) and the check waits while the wrong arm is up.

## The full shoulder protocol (v0.17.0, the owner's request)

- Both Arms Raise and the three abduction exercises (Right / Left / Both Arms Out) join the forward raises. Templates
  tidied (migration `20261129000100_shoulder_templates_tidy.sql`, applied; the owner's decisions): abduction 6 reps,
  counts at 100°, seated or standing, thumb up; no template intro names a height or a count (the AI and the screens say
  the height from the actual target, `heightPhrase`; the session record carries it: "Say the target height as …").
- The range check runs for every shoulder raise: `reachKey(slug, side)` (`forward:` or `side:` + right / left / both),
  once per key per session. `ReachCheck` takes `kind` ("forward" / "side") and `side` "both" (its words follow:
  "lift both arms out to the sides…"), and `ReachResult.refs` gives each arm's plane and elbow near the top (`arms` in
  the sample for a both-arms check). Forward checks set `setForwardRef`, abduction checks `setSideRef`, both
  `setStraightRef`. The hand circle and the 3D angle bias stay one-arm forward raises only.
- Abduction form: since v0.18.0 a lift that goes up in front fails (next section); `abductionInFront` and `setSideRef`
  remain but nothing reads them. The rep coach also says "Keep your arm straight" in abduction, and calls the wrong
  arm in one-arm abduction (`oppositeOf`: the other arm's abduction angle), in the range check too.

## Abduction out to the side, and the owner's first full protocol run (v0.18.0, run A-556BBB87)

- Out to the side or in front (`lib/interpreter/liftPath.ts` `nextAbdPath`, `abdVerdict`, `abdPath.test.ts`): the owner did
  forward raises in Both Arms Out and they counted. Where the elbow passes shoulder height (the arm's drop-based
  elevation `ABD_MID_LO`-`ABD_MID_HI`, 60-110°, while lifting, at the top or holding: facing the camera a forward raise
  reads high on the abduction angle at once) each arm's `*ArmOutShare` (flexionView: the elbow's sideways offset in
  upper-arm lengths, 2D) is sampled; its median under `OUT_SIDE` 0.62 = in front (abduction 0.77-0.97 in that run,
  forward raises 0.25-0.75). The 3D plane is only the fallback (`PLANE_SIDE` 45): it let clear forward raises through.
  In front -> form issue "plane" -> no hold -> `failed_form` ("lifted the arm forward … instead of out to the side"),
  `abdFrontNow()` for the coach ("That's in front of you. Lower your arm, and lift it out to the side.") and the guide's
  caption. Both arms: either arm in front fails. Replayed: today's forward raises judged as abduction fail 28 of 30;
  run A-30156354's left forward raises read sideways (0.76) and would pass, a known limit.
- A rep that reached the target and dropped straight back below the start (top -> lifting -> ready) is now judged
  (`attemptPeak` kept from the top): form, both-arms gap, else `failed_hold`. It used to vanish without a word.
- The last rep ends the exercise half way down or `LAST_REP_WAIT_MS` (3 s) after the count: a hand on the lap read 52°,
  above the 33° finish line, and the run sat 15 s. `replay` returns `completeAt` (recordings.test.ts checks it).
- `handleExerciseComplete` reads `sessionQueue.getActiveQueueIndex()`: the callback is handed to the rep loop once, so
  `queueIndex` was stale; every exercise was saved as "done 1/6" (resume and rest breaks used the wrong index).
- Posture facing the camera (`inferPosture`): seated with knees apart read standing (thigh length 0.6-0.65 torso). Now
  `thighDrop` (knee below hip, torso lengths: seated under `SEATED_THIGH_DROP` 0.56, standing over `STANDING_THIGH_DROP`
  0.62) and `kneeSpread` (knees over `SEATED_KNEE_SPREAD` 1.6 x the hip width = seated); thigh length is the fallback.
- The guide shows abduction too (`guideCard` = forward raise facing the camera, or any abduction): `drawExampleCard`
  `movement: "side"` raises the arm in the body's plane, seen from the front (yaw 0, the owner's request), and
  `armDegLeft` mirrors each arm on its own in both-arms exercises; both arms forward skip the side-on start (the arms
  overlapped and looked stuck). The old ghost arm and the text band over the camera are gone for abduction; the hand
  circle and elbow marker stay forward raises only. `DemoNarrator.setMovement` says "out to the side" / "both arms".
- Both-arms exercises: "Lift both arms together." (`RepCoachInput.oneArmOnly`: one arm 25° past the start, the other
  under it, for `FORM_PERSIST_MS`).
- The coach panel scrolls once (thin, `justifyContent: "safe center"`); the welcome plan list no longer scrolls inside it.
- Not a bug: three range checks said "no lift"; the owner was holding the phone up to take photos.
- v0.18.1 (the owner's request): Coach Lab "Show the target line" (`showGuideTargetLine`, Guide figure group, default on)
  turns off the guide's dotted target line (`drawExampleCard` `showTargetLine`); the arm still turns green at the target.

## Legs: sit to stand and leg extensions (v0.19.0, the owner's plan: legs, then neck, then hands)

- The counting already worked in simulation (buildSessionPrescription.test.ts: sit-stand-sit one rep, a short stand
  fails on the hold, one knee of two doesn't count); this release gives them the shoulder exercises' session.
- The guide (`guideCard` also for `knee_extension_*` and `sit_to_stand`), seen side on (both knees at 70°):
  `drawExampleCard` `movement: "knee"` (`armDeg` = the knee's interior angle, 90 bent .. 180 straight, `armDegLeft` the
  left knee; the target line runs from the knee) and `movement: "stand"` (`armDeg` = 0 seated .. 1 standing, from the
  knees: (metric - 95) / (target - 95); feet planted, the hips rise forward over them with the trunk leaning up to 35°
  half way; framed on the standing figure so it doesn't jump). The old ghost leg and the text band are gone for them;
  no arm label. Captions: "Straighten your right knee" / "both knees", "Straighter…", "Stand up tall", "Stand tall",
  "Sit down slowly".
- Words: RepCoach `movement` "knee" ("Straighten it a little more.", "And lower it slowly.") and "stand" (no push while
  seated: in sit to stand "lifting" means seated, ready to rise; "And sit down slowly.", "Try sitting down a little more
  slowly."); `DemoNarrator` "knee" / "knee-both" / "stand" ("Lean forward, and stand up." "Stand tall. Hold." "And sit down
  slowly."); the session record tells the AI the target in plain words; a seated lean back (`failed_balance`, torso over
  20°) is explained as leaning back.
- Not yet: no wrong-leg check in one-leg extensions; both knees side on can hide the far leg (the template says to turn
  slightly toward the camera). Real recordings will decide.

## Fixes from run A-121F5771 (v0.19.1)

- The out-to-the-side range check accepted a forward lift (the owner tested it): `ReachCheck` (kind "side") samples each
  arm's `*ArmOutShare` where it passes shoulder height (`ReachSample.abd`, the same rule as reps, `abdArmVerdict`); in
  front -> "That looked like a forward lift. Once more, please…" and the check restarts once; in front again ->
  `skipped: "in_front"`, no range and no references recorded.
- The other arm's new resting place (restEstimate.ts `nextResettle`): readings over 10° above the rest were ignored, so
  when the patient moved their resting hand up for good, the resting arm looked lifted ("That's your right arm", two
  left-arm reps failed isolation). A reading steady within `RESETTLE_STEADY_DEG` 6° for `RESETTLE_MS` 4 s, no more than
  `RESETTLE_MAX_DEG` 45° above, becomes the new rest (interpreter `oppositeResettle`, RepCoach `oppResettle`; only while
  waiting between reps). And abduction's isolation check watches the other arm's abduction angle (as the coach does),
  not its drop-based elevation, which rose 10° whenever the shoulders tilted. Replayed: A-121F5771's Left Arm Out
  counts 6 (EXPECT).
- Hand circles: Coach Lab "Show where the hand should reach" now off by default (testers: more confusing than helpful),
  and one-arm raises only (both arms drew two). The range check still learns the hand position.
- v0.19.2 (run A-0FAC12A3): the side-on positioning outline always faced screen-right; with the right side toward the
  camera the mirrored preview shows the patient facing left. `PositionGuide.faces` flips it (`PositionGuideOverlay` `fx`).
  And side on is now shoulder width / torso under `SIDE_ON_BELOW` 0.45 (was 0.35: seated in a swivel chair the owner
  could not get past "Turn sideways"); the measured ratio is in the log's clinical note.
- The AI's "well above the target" remark is no longer asked for: it said "Ease back to just above your shoulder". The
  between-rep prompt now says never to ask a patient to lift less or stop at the target.

## The owner's first leg run (v0.19.3, run A-0FAC12A3)

- Right, left and both knees: 30 of 30 reps counted once placed (positioning took ~40 s after the v0.19.2 fixes).
- Leaning back is judged against how the patient sits: the lean at rest is learned while waiting between reps
  (`RuntimeRepState.leanRest`), and a rep may lean `LEAN_ABOVE_REST` 12° more than that, or the exercise's
  `maxTorsoLeanDeg`, whichever is larger. Seated against a reclined chair back the owner sat at 15-20°, and seven reps
  had failed "lost balance" on the absolute 20° (EXPECT entries).
- framingMonitor's "both arms equally visible" check is skipped for knee exercises (side on, one side always hides
  the other; it was said in Both Legs Straight).
- Seen, not changed: Both Legs Straight missed 3 reps for "only one side did the movement" (the far knee's score was
  about half the near one's); to look at with more runs.

## The natural voice (v0.20.0, the owner chose OpenAI's "marin" from samples)

- `app/api/tts/route.ts` (was a copy of /api/coach, open to anyone): one line in, mp3 out, from OpenAI's speech model
  (`REHABLY_TTS_MODEL`, default `gpt-4o-mini-tts`; `REHABLY_VOICE`, default `marin`) with a warm-physio instruction.
  Answers only a real session id (checked with the service role, remembered for an hour) or a signed-in user (the Coach
  Lab samples); lines up to 600 characters; at most 400 lines an hour per session or user (per server instance).
  Needs `OPENAI_API_KEY` in Vercel.
- `lib/voice/naturalEngine.ts` `NaturalEngine` (the director's engine, `naturalEngine.test.ts`): plays each line's audio,
  cached by text; falls back to the browser voice when the audio fails or takes over `FETCH_TIMEOUT_MS` 3.5 s (a late
  audio is never played), and a cancelled line is never played. `voice.ts`: `setNaturalVoice`, `setVoiceSession` (the
  session id for /api/tts), `preloadLines`, `setNaturalLog` (VOICE warnings in the log when it falls back). The Coach
  Lab speed maps to `playbackRate` (0.95 = the voice's own pace).
- SessionRunner: on Begin it fetches `COMMON_LINES` and every exercise's coaching strings ahead (up to 80 lines), so the
  usual lines play at once; the AI's lines (greeting, intros, remarks) are fetched when said.
- Coach Lab: "Natural voice (Marin)" (`naturalVoice`, Voice group, default on); the voice samples there use it too.
- `lib/coaching/useRealVoiceCoaching.ts` (unused, an older attempt at an OpenAI voice) is gone.

## Patient mobility profile (v0.21.0, the physio's recommendation)

- `patients.mobility` jsonb (migration `20261130000000_patient_mobility.sql`, applied; `{}` for existing patients):
  sitting, standing, balance, exercisePosture (seated / standing_when_able / standing), affectedSide, limits. Rules in
  `lib/patient/mobility.ts` (pure, `mobility.test.ts`): `cleanMobility`, `armPosture`, `exerciseCheck` (standing
  exercises, `STANDING_EXERCISES`: not for "can't stand" or wheelchair users; a warning for support or fall risk),
  `supportLine`, `mobilitySummary`.
- Admin: a Mobility section on the patient form (create and edit), shown on the patient's page; on Assign Protocol each
  exercise shows the warning and, for arm exercises, whether it runs seated or standing for this patient.
- Session page: arm exercises get `patientPosition` from `armPosture` (the template's posture without a profile);
  `patientProfile.mobility`; the summary goes to the AI coach with the clinical notes ("never ask them to stand").
  SessionRunner `saySafety`: before the first standing exercise, the support line once, for patients who need it.
- Positioning (physio testers: a standing patient was checked with the half figure, "let me see your hips"): arm
  exercises done standing now need the whole body, feet included (`coverage: "full_body"`, the standing outline);
  seated keeps the upper body.
- "Standing when able" runs as either (no posture check, no spoken invitation yet).

## Asking to stand (v0.22.0, the owner's decisions)

- `lib/session/standInvite.ts` `StandInvite` (pure, `standInvite.test.ts`): when the profile says "standing" (`firm`) or
  "standing when able" (`soft`) and the patient can stand (`standAsk` in mobility.ts), the first arm exercise asks ONCE a
  session, after the patient is placed: "If you can, please stand up…" (the support line first for patients who need
  support). Standing up (`PostureWatch`: the legs, or the hips rising `HIP_SHIFT` 0.45 torso lengths when the knees are
  out of the picture, steady 1.5 s) -> "Great job standing up! Let's begin."; the I'll sit button, or staying seated
  `SIT_ACCEPT_MS` (20 s soft, 30 s firm) -> "That's fine, we'll do them seated." Then nothing is enforced: arm exercises
  with an invite take posture "either" (upper body, or the whole body once they chose to stand); standing up later is
  praised ("Great, you're standing now", at most every 45 s), sitting down is not remarked on. Patient comfort and safety
  first: a "firm" setting can still be declined.
- The I'll sit button (`lib/session/handTap.ts`, `handTap.test.ts`): drawn on the camera beside the patient, above the
  shoulder (`placeButton`), pressed by holding a wrist on it for `DWELL_MS` 1.2 s (a green ring fills), or tapped
  (`PositionGuideOverlay` `onSitTap` -> `tapSit`; since v0.23.1 a click fills the same ring over `DWELL_MS` and counts
  only when it is full, the testers' request; the ring has a faint track like the hold ring). Wired in `useFramingIntelligence.evaluateFraming`
  (`configureStandInvite`, called in handleCameraReady); while asking the prerequisite fails as `stand_choice`, so the
  gate's voice says the ask and repeats the short line. STAND entries in the log.
- Each arm exercise's posture is saved as `exercise_results.posture` (standing / seated / mixed, `takePosture`; migration
  `20261130000100_exercise_posture.sql`, applied) and shown on the admin result ("done standing").

## Fixes from run A-D72C855F (v0.22.1, the owner's first full run of every template: 66 of 66 reps)

- Hold countdown: a hold of 2 s or more is counted and the count replaces the hold phrase ("Hold. 3" or just "3" once
  they have the rhythm, then "2", "1"; useCoachingBrain `onHoldStarted`; count lines wait up to 700 ms). "Hold it there"
  took ~1.4 s of a 3 s hold, so only "1" was ever heard.
- One placement for the whole protocol (the owner's request): `planSetup` (positionCoach.ts) gives every exercise the
  largest coverage any exercise in the session needs and head room for standing up / arms overhead (`room`); the setup
  line says "Keep your feet in the picture: later exercises need them" (`forLater`). `useFramingIntelligence.setPlan`,
  called in handleCameraReady with the queue.
- Fewer interruptions once placed (`PositionIssue.soft`, tolerated by the tracker when locked): the head leaving the top
  (and too close) in sit to stand while standing up, top room kept only for later exercises, feet in arm exercises
  or kept only for later. A straightened knee in leg extensions no longer reads as standing (thigh level = seated:
  "Please sit down" was said in Both Legs Straight). Side on is under `SIDE_ON_BELOW` 0.5 (0.46-0.48 failed again and
  again); "either" keeps 0.45 so half turned still can't pass.
- The guide faces the way the patient faces side on (`drawExampleCard` `faceLeft`, from the nose against the shoulders,
  `guideFacesLeftRef`): it was backwards in one-leg extensions and sit to stand. Every forward raise keeps the guide in
  its panel whatever the view: standing up and turning side on brought back the old ghost and a band of text.
- The range check says it isn't an exercise ("First, a quick check, not counted…", "that's the check done", the guide's
  caption "Quick check: …"), and a both-arms check is skipped when each arm had its own (`reachDone`).

## Results for real patients, and the coach's memory (v0.23.0, the owner's request)

- Results and debug logs go through the server: `app/api/session/results` (session_results + exercise_results; fields
  kept by `lib/session/resultsPayload.ts`, `resultsPayload.test.ts`; each exercise's `template_id` from its slug) and
  `app/api/session/log`. Service role, the session id is the key, the patient and clinic come from the session row.
  They used to be written from the browser with the anon client, which RLS only allowed while a physio was signed in.
- `lib/patient/history.ts` (pure, `history.test.ts`): `app/session/page.tsx` loads the patient's last 30 results
  (`pastSessions`; rows without a template are matched to the session's exercises by order); SessionRunner builds
  `buildHistory` in the browser (the patient's own days): streak, days since, sessions this week, per exercise the last
  average, best rep ever, best range and trend. Used by: the greeting prompt (`historyFacts`; a streak mentioned briefly,
  a long gap welcomed back without guilt), the welcome and greeting screens (`welcomeLine`, "🔥 3 days in a row"), the AI
  coach's session record (`SessionLedger.setHistory`: earlier sessions for the current exercise), a live "That's your
  best yet! Brilliant." once per exercise for a counted rep `PB_MARGIN` 2° above every earlier best (`isPersonalBest`,
  HISTORY in the log), and the finale (`sessionSummary` compares with earlier sessions and names a new personal best).

## Voice fixes from run A-1B0CD2D1 (v0.23.3)

- The greeting started in the robotic browser voice, then Marin took over: the AI's ~280-character greeting wasn't back
  from /api/tts within 3.5 s. `NaturalEngine` now waits `waitFor(text)` (3.5 s + 25 ms a character over 60, at most 12 s).
- The hold countdown is ONE line paced by the voice (`lib/voice/countdown.ts` `countdownLine`: "Hold… 3… 2… 1.", or
  "3… 2… 1." once they have the rhythm; preloaded in `COMMON_LINES`), and a counted rep no longer cuts it
  (`stopOwn(..., false)`: queued lines go, the playing one finishes, the praise follows). Separate numbers each took about
  1.2 s to play, so in a 2 s hold the "1" was dropped or cut every time.

## The body scan (v0.24.0, testers' request: "feel something is happening at the camera level")

- `components/session/BodyScanOverlay.tsx`: a sci-fi scan over the camera the first time the patient is placed for
  each exercise (`scanAt`, `scannedRef` per queue index; for arm exercises that is the 3 s resting check, `SCAN_MS`): a
  glowing cyan beam sweeps down and up the body box, joints and bones light up once the beam has passed them, corner
  brackets, faint scan lines, "SCANNING… n%", then "✓ SCAN COMPLETE" in green with a soft Web Audio chime (quiet; not
  when the voice is muted). Mirrored like the preview, mapped like PoseCanvasOverlay; reads `ghostFrameRef`. A look only.
  Coach Lab "Body scan animation" (`bodyScanOn`, Before the exercise, default on).
- v0.24.1 (run A-C37EA57B, the owner: the scan must go with "raise your arm and hold", which patients take as the
  calibration): arm exercises (those with a quick check, `reachKey`) scan during the quick check's lift and hold
  (`ReachCheck.atTop`: up and steady for 0.5 s, or holding; `startScan(STEADY_MS + HOLD_MS)`, completed early when the arm
  comes down, `scanTimeRef`); only exercises without a quick check (legs, sit to stand) scan on being placed.

## Run A-53D1C598 and the owner's ideas (v0.25.0)

- "Keep your arm straight" only once the arm is at least half way up (`repCoach.ts`, `halfUp`): the 3D elbow read bent
  at the start of a straight lift and the cue came under a second in.
- Positioning offers both fixes: "Move back a little, or tilt the camera up/down, so I can see … inside the outline."
- Dominant hand in the patient's profile (`mobility.dominantHand`, admin Mobility section; `buttonSide`: that hand's
  side of the mirrored screen, the other side when it is the affected one, right when unknown). The I'll sit button stays
  on it (`placeButton(…, fixedSide)`; with no side, the first side chosen is kept): it used to jump to whichever side
  had more room.
- "How was today's session?" at the end (the physio's request): after the finale, `FeedbackOverlay` puts three faces
  (😊 Great, 😐 Okay, 😞 Hard) in a column beside the patient on `buttonSide` (`lib/session/handChoice.ts` `placeChoices`,
  `HandChoice`: a wrist held on one for `DWELL_MS`, or a click / touch that fills the same ring), for up to 30 s, before
  the summary screen. Saved as `session_results.patient_feedback` (migration `20261130000200_patient_feedback.sql`,
  applied; with the results, or after them through `app/api/session/feedback`), shown on the admin result ("Patient
  said"), and remembered: `history.lastFeedback` ("felt hard: check in gently") goes into the next greeting.

## The start of a session, smoothed (v0.25.1, the owner's walkthrough of run A-72FF7C2C)

- No silence after Begin: an opener ("Good afternoon, Neeraj. One moment while I get your session ready.",
  `openerLine`, made ahead when the page loads) is said at once; the AI greeting follows without greeting again (two short
  sentences) and always ends with the fixed `cameraLine` ("Your camera will turn on now. Sit where I can see you from head
  to feet…", from the protocol's plan). It used to be ~5.6 s of silence (AI 2.7 s + voice 3 s), and the old ending said
  "upper body" while the plan wanted the whole body.
- The stand question is asked as soon as the patient is seen, before positioning (`invite.update(…, ready)` = person seen),
  so they are placed once, in the posture they chose: "Your profile says you can do these exercises standing, and I can see
  you're sitting. If it's safe, please stand up. Or touch I'll sit to stay seated." (firm: "Your physio has set…"). Its
  reply goes out as `system`, so "Perfect — I can see you clearly. Let's begin." comes after it (it came first).
- Holding still is green, not blue (`PositionGuideOverlay` `COLOR.hold_still`).
- The I'll sit button: chest height beside the patient (`my + 0.5 sw`, no stretching up), bigger (`0.6 sw`), stays put
  unless the patient really moves (over 0.16 of the frame), a thicker ring, more slack (1.4 r), `DWELL_MS` 1 s.

## The stand question and the I'll sit button, safer (v0.25.2, run A-72FF7C2C again)

- The ask waits `ASK_AFTER_MS` (2.5 s) after the patient is first seen, and for the posture (up to 5 s): asked ~1 s after
  the camera started, while tracking warmed up, it played garbled. Meanwhile the prerequisite is `stand_wait` with an
  empty message (never spoken). "…and I can see you're sitting" only when the camera has seen it (`askLines(…, seenSitting)`).
  Both versions of the ask, its short repeat and the replies are made ahead on Begin (`preloadLines`).
- Staying seated counts as choosing to sit only after `SIT_ACCEPT_MS` 35 s (firm 45 s): 20 s ran out while the patient was
  still moving back, which looked like the button firing by itself (the log: "stayed seated", no press).
- The button (`handTap.ts`): smaller (`0.42 sw`); `handOn` needs the wrist inside it AND nearer to it than its own elbow
  (an elbow crossing it never counts); the body must stay put while the ring fills (shoulders moving over 0.3 sw restart it);
  `DWELL_MS` 1.5 s. The words say "hold your hand on I'll sit".
- The exercise intro waits up to 15 s (`MAX_WAIT.intro`): it expired behind the quick check's closing lines and wasn't said.
- v0.25.3 (the owner: "0" and "0 / 6" showed during the scan): the score ring and the REPS card appear only once the
  exercise has started: not while a quick check is due or running (`preExercise` / `preExerciseRef`, from the tick that
  holds the rep counter), nor during a body scan (`scanAt`, `scanTimeRef`). The feedback question hides the exercise layer and the REPS card
  (`exerciseOnScreen` false while `feedbackAsk`), and its faces split (`placeChoices`, three or more): 😊 Great on the other
  side, 😐 Okay and 😞 Hard stacked on the dominant side, from shoulder height (the column ran under the rep count).

## A smoother start, from the owner's photos of run A-039231F2 (v0.36.0)

- The screen: the camera column is as wide as the screen's HEIGHT allows for its 16:10 picture
  (`min(calc((100dvh - 118px) * 1.6), calc(100vw - 500px))`; the 58% cap left a third of the screen empty); the coach
  panel takes the rest. The picture keeps its shape: the skeleton, ghost and scan overlays map by plain x * width.
- Leena never vanishes: from the camera's start, before the first frame, the positioning panel shows with "Turning on
  your camera…" (`startingGuide` / `shownGuide` in SessionRunner); it used to show the exercise's name.
- She checks the patient isn't too close before asking anything (`tooCloseIn`: the nose in the top 16%, or the shoulders
  less than 1.3 shoulder widths below the top, no room for a raised hand; `FirstLook.update(…, tooClose)`, `CLOSE_MS`,
  "You're a little close to the camera. Please move back a bit, so I can see you properly.", issue `look_close`). With
  only the head and shoulders in view she could neither tell sitting from standing nor see a raised hand.
- One steady size: the positioning panel draws her whole figure at `scale` 1.18 in a box `clamp(200px, 36vh, 420px)`
  high (`drawExampleCard` `scale`; the close-up no longer zooms in while she waves); the checklist under her is one
  compact row of chips (`PositioningStep.short`: I see you · Facing · In the picture · Sit or stand · Hold still), and
  "Your whole body fits" is now "You fit in the picture" (it was ticked for upper-body set-ups).
- The hold ring on the camera is at the bottom right (top right it was under the rep count).
- The calibration line is shorter: "Quick calibration now, so I can learn how your arms move. Watch me, then lift … and hold."
- v0.36.1: the camera overlay read the real position guide (`positionGuide!`) while the placeholder was showing, so the
  page crashed ("Application error") the moment the camera started; it now draws `shownGuide`.
- v0.36.2 (run A-51BBDC07, the six shoulder exercises; the owner stood up in Left Arm Out): once placed, "move back, or
  tilt the camera up" for room above the head no longer stops an arm exercise (`softTop` and `too_close` soft for arm
  reaches: the targets, just above the shoulder, stay in view; standing up raised the head and every rep stopped for a
  minute); with either view allowed, a turn read mid-rep (`face_front`, `turn_side`, `wrong_side`) is soft too ("Turn
  around, so your right side faces the screen" paused Right Arm Raise twice while the body twisted with the lift). Both
  are still asked for while placing. The run's two quick failed holds were real (the arm up to 112° and straight down in
  half a second): the rep logic is unchanged; the run's recordings replay as live.

## Answering with a raised hand (v0.35.0, the owner: buttons tested poorly; voice has privacy and noise problems)

- `lib/session/handRaise.ts` (pure, `handRaise.test.ts`): `handsUp` (a wrist clearly above the nose, or a shoulder width
  above the shoulders with no nose, AND its elbow above the shoulder: a hand at the face doesn't count; since v0.44.5 also a natural raise, the owner's report that patients raise a hand in
  front of the chest and nothing happened: the wrist at upper-chest height or above (`CHEST_DROP` 0.35 shoulder widths
  below the shoulders), the forearm pointing up (`FOREARM_UP`), on its own side of the body, not at the face
  (`FACE_NEAR`), not hands clasped together (`CLASP_NEAR`) and not a hand across the chest), `HandRaise` (held
  `RAISE_MS` 1.5 s, a blip under `GAP_MS` doesn't restart it, fires once), `TwoChoiceRaise` (good = a hand raised; hard =
  hands kept down while in view for `DOWN_MS` 8 s; nothing counts until `listen`). Only at question moments, never
  during exercises.
- The stand question: "…please stand up. Or, to stay seated, just raise a hand." (`askLines`); `useFramingIntelligence`
  feeds `handRaiseRef` while asking; `PositionGuide.raise` drives `RaiseBadge` on the camera ("✋ Raise a hand to stay
  seated", its ring filling; a click fills it too); Leena holds her hand up meanwhile (`LeenaCanvas` `raiseHand`). The
  I'll sit button is no longer drawn (`sitButton` undefined).
- The end-of-session question, two choices (the owner's decision): "How was today's session? Raise a hand if it felt
  good. If it felt hard, just keep your hands down." `FeedbackOverlay` (`listen` once that line ends, `feedbackListen`;
  shown up to 45 s): two tiles, "🙌 Felt good · Raise a hand" and "😮‍💨 Felt hard · Keep your hands down", each filling
  as it is chosen (a touch picks too). Saved as "great" / "hard" (the column still takes "okay").
- v0.35.1 (run A-039231F2): the both-arms quick check on one-arm exercises counts the HIGHER arm (the owner lifted only
  the right arm; reading the lower one, it never saw a lift and was skipped), and each arm's form references are taken
  only while that arm is up; a skipped check still marks the upper body calibrated (scanned at rest, silently), so the
  next exercise doesn't calibrate again; the feedback listens only once the voice has been quiet 1.5 s (a fixed 15 s
  fallback fired during an 18 s closing line and took "hard" 2 s after it ended), and "hard" needs `DOWN_MS` 10 s; a
  raised arm whose hand is off the top of the picture counts (elbow 0.45 shoulder widths above the shoulder); STAND log
  lines "hand up seen" / "hands down".

## Leena explains each step and sits with a seated patient (v0.34.0, the owner: "a personalised coach")

- She says why: the camera line is "Now I'll turn on your camera. First, I need to make sure I can see you properly, so I
  can guide you through each exercise."; the positioning panel's header is "LEENA · FIRST, LET ME SEE YOU PROPERLY" with
  "I need to see you clearly to guide you through each exercise." under it.
- "Next:" in the positioning panel says "Calibration, a quick check of how you move" while the quick check or the
  group's scan is still to come (`calibrationNext`), not the exercise.
- Calibration explained: the quick check asks "Now a quick calibration, so I can learn how your arms move today and guide
  you properly. Watch me: …" (caption "Calibration · watch me first"); other scans say `SCAN_START_LINE` "Now a quick
  calibration, so I can follow how you move. Just hold still for a moment."; it ends "All set, I've got what I need…".
- She sits with a seated patient: `PositionGuide.coachSeated` (the stand invite's choice "seated", or, without one, seen
  seated by the first look or a seated set-up); `LeenaCanvas` `seated` slides a chair in beside her (`drawExampleCard`
  `chairIn` 0..1, `CHAIR_MS` 1.1 s, not framed so she stays put), then sits her on it; `fullBody` in the positioning
  panel so the chair shows. Her words: "…I'll grab a chair and sit with you." (`seenLine`, `LINES.sit`).

## The coach and the camera fill the screen (v0.33.0, the owner's request)

- Side by side, the camera column is as wide as the screen's height allows for its 16:10 picture
  (`min(calc((100vh - 150px) * 1.6), 66vw)`), the coach panel takes the rest (at least 320 px); Leena in the positioning
  panel is up to 320 px.
- Everything under them (live coaching, exercise progress, next exercise, camera sees, the session details table and the
  logs) is hidden unless the clinic turns on Coach Lab "Show the details under the coach and camera"
  (`showSessionDetails`, group "Session screen", default off). The local demo with no prescription keeps them. The
  debug log is still saved either way.
- v0.33.1 (the owner: the coach and its bubble were squished, with a bright scroll bar): the camera at most 58% of the
  width and the coach panel at least 440 px; in the positioning panel Leena stands above the bubble, which takes the full
  width (tail up; beside her only when stacked on a phone or portrait screen); a thin dark scroll bar; "EXERCISE i OF n"
  never wraps; the Movement Timeline strip is hidden with the other details.
- Parked (the owner): the on-screen hand buttons (I'll sit, the feedback faces) tested poorly with users; a different
  way to answer is to be worked out.

## Leena looks first, then asks, places and scans (v0.32.0, the owner's run A-5EB18B58)

- The owner: she said "fit your upper body inside the outline" before the camera was on, a standing outline showed while
  she said "one moment", and "your profile says you can do these standing" came out of nowhere. "She needs to see the
  person first, assess if seated or standing, see what the exercise needs and what the profile says, then guide them to
  align, then calibrate."
- The greeting ends with `cameraLine` "Now I'll turn on your camera so I can see you." (no outline words).
- `lib/session/firstLook.ts` `FirstLook` (pure, `firstLook.test.ts`), run first in `useFramingIntelligence.evaluateFraming`
  (`lookRef`, new in `configureStandInvite`): nobody in view -> after `NOBODY_MS` "I can't see you yet…" (every `NAG_MS`);
  someone in view -> `LOOK_MS` for the posture to settle (its own `PostureWatch`, at most `LOOK_MAX_MS`). Meanwhile the
  prerequisite is `looking` (never spoken), the panel says "Looking for you…" / "Let me have a look at you…", and the
  camera shows a soft scan (`LookingOverlay` in PositionGuideOverlay), no outline (`PositionGuide.silhouette` null,
  `looking`). Then: with a stand invite, `invite.settled()` and the ask starts at once with "There you are." (and "I can see
  you're sitting" when seen; already standing: `LINES.alreadyStanding`); without one, `seenLine` says what she saw. The
  placement tracker restarts then, so holding still comes after her words.
- No outline while the stand question is open either; afterwards the outline is drawn in the posture seen or chosen when
  the set-up allows either (`outlineSetup`). The set-up line under the bubble shows only with an outline.
- The greeting screen's words are in a speech bubble under Leena (CoachAvatar), like the positioning panel.
- Talking hands (the owner: "standing too stiff"): `gestureAt(t, env)` / `talkEnvelope` (lib/coach/leena.ts) drive
  `drawExampleCard` `gesture` (`gestureArm`: forearms up and a little out, swaying, each arm on its own rhythm) in every
  `LeenaCanvas` while sound plays.

## Calibrate once: one scan per body group, logged (v0.31.0, the owner's biggest ask)

- The owner: "we should not be calibrating and scanning before every exercise. It is annoying and disrupting." Now
  (`lib/session/scanPlan.ts`, `scanPlan.test.ts`): exercises fall into body groups (`scanGroupOf`): "upper" (arm raises,
  side bends, facing the camera) and "lower" (knee extensions, sit to stand, side on). Each group is scanned once, at its
  first exercise (`ScanPlan.needsScan` / `markScanned`, in SessionRunner `scanPlanRef`); switching group (arms, then legs)
  scans once more. The old per-exercise scan (`scannedRef` per queue index) and per-arm checks (`reachDoneRef`, `reachDone`)
  are gone.
- One quick check for all the arm exercises (`reachPlanFor`, `reachPlanRef`): the first arm exercise's movement, with
  both arms when the session uses both (one-arm exercises for each side, or a both-arms one); its per-arm references
  serve every arm exercise; its range is saved for every exercise of that movement. On a one-arm exercise a both-arms
  check reads the lower of the two arms; the guide shows both arms; no "RIGHT ARM" label during it.
- Scanning again: back after `RESCAN_AWAY_MS` (8 s) out of view (`noteAway`, `wasPresentRef` / `awayStartRef`, a
  `rescanTick` re-runs the scan effect), or a poor scan (`retryPoor`, once per group): Leena says the advice, then scans
  again after 7 s. Scans that aren't the arm quick check are spoken: `SCAN_START_LINE` "Hold still for a moment. I'm
  taking a quick scan." then `SCAN_DONE_LINE` "Got it, I can see you clearly." (made ahead).
- Scan quality (`lib/session/scanQuality.ts` `ScanQuality`, fed every frame while the scan plays, `startScan(ms, why,
  group, speak)`): the group's body points (`SCAN_POINTS`) seen (score >= 0.5) and their mean score, tracking jitter (the
  shoulders' middle in shoulder widths), and lighting every 300 ms from a 32 x 18 copy of the video (`sampleLighting`,
  `lightingOf`: brightness, contrast; dark under 55, bright over 215, flat under 22 contrast); rated good / fair / poor
  with `advice` ("It's a little dark…", "I can't quite see your legs and feet…"). Logged as SCAN (`scanLine`) and saved as
  `session_results.scan_quality` (migration `20261202000000_scan_quality.sql`; `cleanScans` in resultsPayload.ts); the
  admin result shows "Camera scan: Upper body: good · 96% seen · lighting good".

## Leena reacts: "no, no", celebrations, more words (v0.30.0, the owner's request)

- "No, no": when the rep coach calls a wrong move (`wrongArm`, `plane`, `straight`, `both`, and the wrong arm in the
  quick check), `noStartRef` starts `noAt` (lib/coach/leena.ts, `NO_MS` 1.8 s): the guide raises the arm that isn't
  exercising and wags it (`drawExampleCard` `wave` + `waveArm`) and shakes her head (`headShake`, the face turning up to
  25°), while the correction is said.
- Celebration: when the set's last rep counts (once per exercise, `cheeredForRef`), `cheerAt` (`CHEER_MS` 3.4 s): four
  claps in front of the chest, then two hops with her arms up in a V (no hop from a chair), confetti over the card, the
  caption "Yay! Set complete!" (`drawExampleCard` `cheer`; framed so she stays in the card).
- More words: `VARIANTS` (leena.ts: higher, again, straight, down, both) and `wrongArmLines` (repCoach.ts, three
  wordings, each naming both arms) rotate in `RepCoach.say` (the first time is always the original line); all are made
  ahead on Begin.

## Leena guides the placement, and the quick check's timing (v0.29.0, the owner's requests)

- Positioning panel: "LEENA · GETTING YOU IN PLACE"; Leena (`LeenaCanvas`, components/session/CoachAvatar.tsx, which
  CoachAvatar now uses too) stands beside a speech bubble holding the one instruction (coloured by state as the box was,
  with the arrow and the hold bar, a tail toward her); she points toward the camera picture when the instruction changes
  (`pointKey` = the issue id; `drawExampleCard` `point`, `pointAt` in lib/coach/leena.ts, `POINT_MS` 2.6 s), waves when
  placed (`waveKey`), talks with the voice and blinks; the setup line and checklist are a size smaller.
- Quick check (the owner: "bring it down" came seconds late, and nothing said to hold): `ReachCheck` says
  `REACH_HOLD_LINE` ("Hold… 3… 2… 1.") once the arm is up and steady (`atTop`, when the scan starts), then
  `REACH_DOWN_LINE` ("Lovely. And slowly down.") as the hold ends, or `REACH_THANKS_LINE` if the arm is already down;
  these set `urgent`, and SessionRunner says them with `interrupt`, over the rest of the long opening line (they used to
  queue behind it for up to 6 s). `REACH_TIMED_LINES` are made ahead on Begin.
- Leena leads the quick check (the owner: she copied the patient instead of guiding): her arm follows the check's step,
  not the patient (`guideReachLift(stage, msInStage)` in reachCheck.ts; `reachStageSeenRef` in SessionRunner): before the
  lift she demonstrates (up, hold, down, a pause, again, `DEMO_CYCLE_MS` 5.5 s) while saying "First, a quick check, not
  counted. Watch me: lift your right arm forward, as high as is comfortable, and hold it there."; once the patient is up
  she holds at the top; then she lowers over `DOWN_GUIDE_MS`. Her words: "Hold it here. I'm taking a scan." (with the
  scan), "Yes, I can see you properly now. And slowly down.", then "All set. Ready to begin the exercises." (or "…We'll
  work towards a little higher…"). Captions: "Watch me, then lift your arm", "As high as is comfortable…", "Hold it here ·
  scanning…", "I can see you. Slowly down", "All set".
- The exercise guide talks too (the owner: no mouth movement while the coach guides the exercise): SessionRunner's guide
  draw passes `talk: mouthLevel(now)` and `blink`; seen side on, the mouth opens at the front of the face and the eye
  blinks (`drawPerson` profile branch).

## Fixes from run A-63D329CE (v0.28.3)

- The feedback faces took several tries (no answer was saved in that run): they followed the patient until a hand was on
  one, so leaning towards a face moved it away, and each tap restarted a 1.5 s ring, so tapping again never finished.
  Now `HandChoice` places them once and moves them only if the shoulders' middle moves over 0.2 of the frame (`anchor`),
  holds for `CHOICE_DWELL_MS` 0.9 s, takes the wrist within `CHOICE_SLACK` 1.45 radii and refuses only an elbow nearer
  than the hand (`handOn(…, slack, elbowMargin)`); a touch or click picks after a 0.4 s fill that further taps don't
  restart (`TOUCH_FILL_MS`, 1.6 radii to hit).
- Hand buttons (I'll sit and the faces) are sized by `buttonRadius`: 0.3 shoulder widths, kept between 4.5% and 7.5% of
  the frame's height (close to the camera the I'll sit button was a third of the picture high); the I'll sit ring's
  thickness scales with it.
- The dotted target line was already off in that clinic's settings; the dotted marker on the camera is the separate "Show
  the elbow marker" setting. The Coach Lab labels now say which is which: "(guide panel)" and "(camera)".

## The loading screen (v0.28.2, the owner: a blank screen for a few seconds after opening a session)

- `app/session/loading.tsx` shows `components/session/SessionLoading.tsx` at once while page.tsx fetches the session on
  the server (it is dynamic, so Next streams the loading screen first); SessionPageClient's Suspense uses it too. Pure
  CSS (a `<style>` with keyframes, no JavaScript): the Rehably bolt breathing in rippling rings with an orbit and a scan
  light, the wordmark, changing lines ("Getting your session ready…", "Loading your exercises…", "Warming up the camera
  coach…", "Leena is on her way…") and a moving bar; slower for reduced motion.
- v0.28.5 (the owner: users could hardly see it, and fast loads only flashed it): `components/session/LoadingHold.tsx`
  keeps the same screen over the session for at least `MIN_MS` 2.2 s since the page began loading (`holdFor`,
  `lib/session/loadingHold.ts`), then fades it out over `FADE_MS` 0.5 s; skipped for reduced motion. The first status
  line and the rings are already showing on the first frame (negative animation delays) instead of fading in from nothing.

## Standing side bend, left and right (v0.28.0, the owner's request for the investor demo)

- Measured: `sideBendLeftDeg` / `sideBendRightDeg` (`sideBendDeg` in extractMovementFeatures.ts): the hips-to-shoulders
  line's tilt toward that side, degrees from upright, negative the other way. "Left" comes from the anatomical left and
  right hips, so a mirrored or unmirrored image reads the same. Needs both shoulders and both hips, facing the camera.
- Prescriptions `standing_side_bend_left` / `_right` (`sideBend` in buildSessionPrescription.ts): absolute thresholds, no
  resting calibration (`calibrationKindFor` "none"): target = the physio's target, else rom_acceptable_min, else 15°;
  start ~45% of it, finish ~30%. No balance or other-arm checks (leaning is the exercise). Posture "either" (standing or
  sitting tall); positioning front, torso and hips (whole body when standing), room above for the arm.
- Templates (migration `20261201000000_side_bend_templates.sql`: the new `exercise_type` `side_bend`, admin type "Side
  Bend"): Side Bend Left / Right, 4 reps, 5 s hold, counts at 15°, aims for 25°.
- A short attempt fails on height once it gets `min(SHORT_ATTEMPT_DEG, 40% of start-to-target)` past the start
  (repStateMachine.ts): the 15° meant for arms hid half-hearted 11° leans. Arms and legs are unchanged.
- Leena demonstrates it (`drawExampleCard` `movement: "bend"`, seen from the front) and mirrors the patient's lean in a
  rep. Not a rigid tilt (the owner: "too rigid"): the spine curves evenly from the hips (`onSpine`, constant curvature,
  1.7 x the lean by the top; the shoulder line tilts 0.8 of the spine), drawn as a sampled curved trunk, so the outer side
  stretches long and the inner side folds; standing, the hips shift a little the other way with the feet planted; the
  head and neck follow the curve; the top arm goes up first, then carries on the curve with a soft elbow, the forearm
  arcing over the head (`bendArm`); the other hand rests against the outside of the thigh (`slideArm`). Captions "Reach up, lean
  to your left", "A little further…", "Hold… n", "Slowly back up". RepCoach `movement: "bend"` ("Lean a little further,
  if it's comfortable."), DemoNarrator `bend-left` / `bend-right`, the session record and failure words for the AI.
- Tests: buildSessionPrescription.test.ts "standing side bend" (`sideBendFront` in lib/testing/poses.ts): reads each side,
  mirrored the same; a good rep counts each side; the other way never counts; a small lean fails on height, a short hold
  on the hold. No real recording yet.

## Leena, the coach (v0.27.0, the owner's request; named after the owner's wife)

- The coach has a name and a face. `lib/coach/leena.ts` (pure, `leena.test.ts`): `COACH_NAME`, `waveAt` (a 3 s wave: hand
  up, three rocks, down), `mouthAt` (mouth open while the voice speaks), `blinkAt`, `captionAt` (one sentence at a time,
  about `CAPTION_CPS` 15 characters a second of speaking) and `openerFor` ("I'm Leena, your coach" on the first session,
  "It's Leena" after).
- `components/session/CoachAvatar.tsx`: Leena drawn by `drawExampleCard` (the woman, `closeUp` waist up, `wave`, `talk`,
  `blink`, `title: ""`), animated every frame from the voice (lip sync below); she waves when she appears, sways a little, and
  shows the sentence she is saying, not the whole paragraph. On the greeting screen (with the streak and "Last time") and
  the "you're in place" screen.
- Lip sync (v0.28.1, the owner: the mouth didn't match the voice): it used to move on a made-up rhythm whenever a line
  was in progress (`voice.speaking()`), including the second or two while its audio was fetched. Now `voice.ts`
  `isAudible()` is true only while sound plays (the audio's `playing` to `ended`/`pause`, or the browser voice's
  `start` to `end`), and `mouthLevel(now)` follows the sound: the natural voice's audio goes through a Web Audio analyser
  (`createMediaElementSource`, only when the AudioContext is running, else it would play silent; `primeAudio` on the
  first tap or key, Begin and Test sound), its loudness to an open mouth (`lib/voice/lipSync.ts`: `rms`,
  `levelFromRms`, `MouthEnvelope` fast open / slower close, `lipSync.test.ts`); the browser voice opens it on each word
  it reports (`onboundary`, `wordPulse`); without either, a talking rhythm while sound plays. The caption follows
  `isAudible()` too.
- Her words: the greeting prompt makes her talk like a person (contractions, everyday words, exercises described in
  plain words, not read out as written); the coaching prompts (`coachingPromptBuilder`, useCoachingBrain, the finale)
  are written as Leena.
- The woman's hair from the front frames the face and falls to the shoulders (never under the chin: it read as a
  beard), with the bun on top; the hairline rises when she faces you so the eyes show.

## The guide as a person (v0.26.0, the owner's request)

- The guide figure is drawn as a person in a flat illustration style (our own, from the owner's yoga-illustration reference):
  `drawExampleCard` `character` "woman" (default) / "man" / "stick" (the old figure). `LOOKS` in `lib/pose/exampleCard.ts`
  holds each look (skin, hair, top, legwear, shoes, sleeve, shoulder / waist / hip widths, bun); `drawPerson` draws the
  same 3D skeleton as tapered limbs, a curved torso, feet and a head with hair and a face, sorted by depth, far-side limbs
  shaded, the moving limbs outlined in the guide colour (green at the target).
- Coach Lab "The guide" (`guideCharacter`, Guide figure group): the first `kind: "choice"` setting (`options`;
  `resolveCoachSettings` keeps only a listed value). A fuller library of characters is to come; add a look to `LOOKS`
  and an option to the setting.

## Coach Lab (v0.9.0, admin -> Coach Lab)

- `lib/coach/coachSettings.ts`: every adjustable coach behaviour with its default (the tuned value), range, group and
  plain explanation (guide orbit on/off, speed, nearest/furthest angle; sit/stand switch delay; voice speed; demo
  narration; wrong-arm rise and delay; other-arm allowance (isolation); resting-place settle time; "a little higher"
  delay; walk-away pause, countdown and close). `resolveCoachSettings` fills gaps and clamps, so saved values can
  never break a session; `changedFromDefaults` is what gets saved; `orbitYaw` is the guide's turn.
- Saved per clinic in `public.coach_settings` (migration `20261127000200_coach_settings.sql`; RLS: the clinic's
  staff; `clinic_id` defaults to `my_clinic_id()`). The session page reads the row for the session's clinic with the
  service role and passes it to SessionRunner (`coachSettings` -> `coach` / `coachRef`), which configures RepCoach
  (`configure`), the isolation rest settle (`setRestSettleMs`), PostureLatch, `awayState` thresholds, the orbit, the
  voice rate, narration on/off, and patches `maxOppositeArmElevationDeg` on the prescriptions.
- The admin tab (`CoachLabTab` in app/admin/page.tsx): a live guide preview drawn by the session's own
  `drawExampleCard` (seated/standing, arm, target with its plain words, "in front of you"), voice samples at the
  chosen speed, the settings by group with "changed" dots and per-setting default, Save / Undo / Reset to defaults.
  A new setting: add it to `CoachSettings`, `COACH_DEFAULTS` and `COACH_SETTING_DEFS`, then read it in the session.

## Per-patient tolerances (v0.10.0, the owner's decision)

- Clinical tolerances are set per patient, per exercise, when a protocol is assigned (admin, patient -> Assign
  Protocol, "How forgiving"): how far the arm may drift out to the side and still hold (`sidewaysAllowanceDeg`, forward
  raises), how long a slip in the hold is ignored (`holdSlipSeconds`), how far the other arm may move
  (`otherArmAllowanceDeg`, one-arm raises). Presets Standard (the clinic's values) / Gentle / Strict, or sliders.
- `lib/coach/patientTolerances.ts`: `PRESETS`, `cleanTolerances`, `effectiveTolerances` (patient's value, else the
  clinic's Coach Lab default, else built-in), `presetOf`. Saved on `session_block_exercises.tolerances` (only what the
  physio changed; migration `20261127000300_exercise_tolerances.sql`), read by app/session/page.tsx onto
  `ExercisePrescription.tolerances`; SessionRunner applies them when each exercise starts (`setMaxPlaneDeg`,
  `setHoldSlipMs`) and patches `maxOppositeArmElevationDeg`. The Coach Lab keeps these three as clinic defaults.

## Pausing and resuming (v0.8.0, the owner's decisions)

- Statuses: pending -> in_progress (on Begin) -> completed, or `paused` (ended early or walked away with exercises
  left). Migration `20261127000100_session_pause_resume.sql`: `paused` in the check, `sessions.progress`
  (`{ done, total, updated_at }`), `paused_at`, `pause_reason` (`ended`, `walked_away`).
- Saved through `app/api/session/progress` (service role, the session id is the key, only status and progress
  change), because patients are not signed in: on Begin, after each exercise, on End and when walking away.
- `lib/session/resume.ts` `resumePlan`: resumable within 7 days since v0.63.0 (was the same day only), if something was finished and something is
  left and the protocol still has the same number of exercises; Continue runs the unfinished ones (`runIndexes`,
  `fullIndexOf`, `combinedQueue` = the run, `fullQueue` = the protocol), an exercise cut off part way starts again;
  Start over runs them all. The welcome screen says "Welcome back, you finished x of n" with ticks.
- End session asks: Save and finish later (paused), Finish now (completed; not done recorded as not done), Keep going.
- Walking away (`awayState`): nobody seen 10 s -> coaching paused and the coach panel says so; 60 s -> countdown
  "Saving and closing in 30..."; 90 s -> saved as paused, session ends. Seen again or "I'm back" carries on. A hidden
  tab pauses (Resume). Not during positioning or a rest screen.
- Presence (v0.12.2, the owner's run A-F62E49B6: one stray detection in an empty room said "welcome back", five times, and
  reps ran on stray frames): `lib/session/presence.ts` `seenInFrame` (both shoulders clearly seen) and `PresenceTracker`
  (back after 1.5 s steady, gone after 1 s) feed `lastSeenMsRef`. While the patient isn't present, or placement is lost
  mid-exercise, reps stop at any phase (`setFrozen`: a rep in progress is dropped, not failed; "Reps paused" in the log),
  the rep coach is silent (it needs placement throughout now), and the positioning voice guides them back (it used to run
  before the first rep only). "I can't see you" is said at most every 30 s; the wrong-arm call backs off for 20 s after
  three calls with no lift of the right arm (`WRONG_ARM_MAX_CALLS`).
- Closing an assignment (v0.28.4, the owner's request): on the patient's page, "✓ Mark completed" on any pending, in
  progress or paused assignment, and "✓ Mark all n to-do sessions completed" above the list when there are several
  (`handleMarkCompleted`, with a confirm). It sets `status` "completed" and `pause_reason` "closed_by_physio" (the
  physio's own update, RLS `physio_manage_sessions`); the card then says "Marked completed by the physio · x of n
  exercises done" (or "not started"). No results are invented: exercises not done stay not done.
- Admin: paused / in-progress assignments show "x of n exercises done, paused <time>, patient walked away", count
  as to do, and the button reads Continue Session.

## Assignment IDs

- Assigning a protocol to a patient creates a `sessions` row; its id is the assignment. `lib/app/assignment.ts`
  `assignmentCode(id)` is its readable form, `A-` + the first 8 hex characters (e.g. `A-C3CD9D46`), shown on the admin
  session card (click copies the full id), on the session screen, and in the APP entry at the top of every saved debug
  log. Look one up with `replace(sessions.id::text,'-','') ilike '<8 chars>%'`; each run is a `session_results` row
  (`prescription_id`), logs are `session_debug_logs.session_id`, the protocol is `sessions.source_protocol_id`.

## Versions

- The version is `package.json`'s `version` plus the commit Vercel built: `next.config.mjs` puts them in
  `NEXT_PUBLIC_APP_*`, `lib/app/version.ts` (`versionLabel()`, e.g. `v0.2.0 · 2622702`, with the branch on test builds)
  shows them in the admin header and on the session screen, and every saved debug log starts with an `APP` entry
  holding them. Raise the version for changes testers should notice (MINOR for a feature, PATCH for a fix).

## Branches and deploys

- Vercel deploys production from the branch set in the Vercel project; it was `feature/-module20-ghost-split-by-exercise`
  until this branch. Keep `main` as the live code: merge work into `main` and deploy from it.
- Commits are authored as the owner (`neerajgrotra-sketch`).

## The portal's side menu, Account and Billing (v0.106.0, the owner's request)

- `PortalDashboard` has a side menu (240 px; a ☰ drawer at 900 px or less; the section in the URL hash, `#account`):
  Home, Progress, History, Notes, then Account and Billing (`components/portal/AccountPages.tsx`), Sign out and the
  app's version (`versionLabel`). Account: name and sign-in email (shown; changed by the physio), phone (the patient's
  own, `app/api/portal/account`, `checkPortalPhone`), a new password (`auth.updateUser`, `checkPassword`), session video
  (VideoConsent, moved from Home), their physio (the primary on the care team) and clinic contact, the version.
  Billing: no payments in the portal (`billingLines`), the clinic's contact. `lib/portal/account.ts` (pure, tested).

## Long lines in parts (v0.106.1, run A-84145236 round 4, the owner: "after Leena initialized, the robotic voice took over")

- The greeting is joined to the camera line, which carries the set-up plan's words (sitting or standing, the chair,
  the light, the camera, her look): over /api/tts's 600 characters, so it was refused (400) and the browser voice read
  it (every run since the set-up plan, v0.103.0). `NaturalEngine` now says a long line in parts (`splitLine`: whole
  sentences packed to at most `PART_CHARS` 400, then commas, then spaces), all fetched at once and played one after
  another; `preload` makes the parts; `cancel` stops the rest.

## No calibration counted as reps (v0.106.2, run A-84145236 round 5, the owner: "as the user started to move around … it forced into a recalibration and calibration counted towards the set")

- The rep hold (`setRepHold`) only holds before the first rep (`gateClosed` needs `repCount === 0`), so SetupWatch's
  mid-set re-check ("further, turned", after the patient stood up and sat down) ran its quick check with the reps open:
  reps 5 and 6 were counted on the check's lifts, and the struggle watch eased the target during its rest step. Now a
  calibration running or due after a rep has counted freezes the reps (`calibrating` -> frozen "scan", recorded as
  frozen, so the replay agrees), and a re-check is not started mid-set at all (`midSet` in `applyChange`: once reps
  are counted, the resting position is taken again instead; a long break, `back_long`, still re-checks).

## Placement lost after the reps opened, one owner (v0.107.0, docs/OPENING.md step 4, the owner after run A-84145236 round 5: "Leena is firing voice which does not match what the user is doing")

- `ReentryGoal` (lib/conductor/goals/reentry.ts, pure, `reentry.test.ts`), stepped by SessionRunner (`reentryRef`) when
  placement is lost while running, the opening done and no safety check open (Coach Lab `reentryOwner`, default on;
  off = v0.106.2): reps held ("reposition"); one problem at a time (`ISSUE_STEADY_MS`, "hold still" never said,
  `NOBODY_MS`); said when quiet (`QUIET_MS`), repeated after `RETRY_MS`; a posture change once inside the next line
  (`STOOD_PREFIX` / `SAT_PREFIX`); placed: `RESUME_LINE` once (if it spoke; `why` "resume" after a pause), reps open once
  heard (`RESUME_MAX_MS`). Meanwhile quiet: the Playbook's `not_placed` ladder, `noteHandsCut(false)`, the stand
  follower's lines once running (`setReentryOwner`), ResumeGate. REENTRY log lines; `SessionState.reentry`.
- The session check's new rules: `instructions_collide` (an instruction cut by, or replaced by, another once reps were
  counted) and `outline_line_mid_set`. `openingSession.ts` replays re-entries through the goal.
- `hipsGuessedAbove` (fallWatch.ts): frames with the hips guessed above the shoulders are tracking errors (round 5's
  false fall check).

## The set has one voice (v0.108.0, docs/OPENING.md step 5, the owner: "is our conductor concept working properly as it is supposed to have full control of the session")

- `SetVoice` (lib/conductor/setVoice.ts, pure, `setVoice.test.ts`): during a set every coaching line is proposed with
  its kind (`SetKind`: correction, hold, praise, wrapup, cue, again, remark, guide; `RANK`), the moments it is for
  (`phases`, defaults `PHASES`), `whileHeld` (said while the reps are held: the breather, sit back down, move on),
  `join` (a personal best rides on the rep's praise). `step` (SessionRunner `setVoiceStep`, every frame from
  `stageAndPlaybook`) hands at most one to the voice with `stillWanted`; corrections, the hold and praise may cut, the
  rest wait for quiet; `attemptEnded` drops the attempt's count and cues; praise / between-reps / remarks drop when the
  next lift starts; a remark waits `REMARK_PAUSE_MS` at rest and `REMARK_AFTER_MS` after a correction or cue; the guide
  only with nothing else waiting or said within `GUIDE_AFTER_MS`; a new exercise drops all but the wrap-up. `repCueOf`
  maps the rep coach's kinds. SET log lines.
- Parts call `sayInSet(line, legacy)` (lib/voice/setChannel.ts): bound (Coach Lab `setVoiceOwner`, "One voice during the
  set", Coaching cues, default on) it is proposed; off, `legacy` is said as before (v0.107.0).
- `lib/conductor/voiceOwnership.test.ts`: no `voice.say` with a set source anywhere, every direct `voice.say` call listed
  by file with its reason (`VOICE_CALLS`; a new one fails until listed), the browser's speech only in voice.ts and the
  Coach Lab. A new line during a set goes through `sayInSet`.


## Fixes from run A-84145236 round 6 (v0.108.1, the first run with one voice during the set)

- A correction about one attempt ("That's out to the side. Lower your arm…", ~5 s) played on through the next attempt's
  hold, and the hold count waited behind it and expired. `SetVoice` counts attempts (`attemptEnded`) and remembers what
  it last handed over (`playing`): the next attempt's hold count stops a correction from an earlier attempt (`step`
  returns `stop`, SessionRunner `voice.stopOwn`). A correction still waiting goes when the attempt ends (not a breather's).
- "Bring your arm in front of you." cut the count of a rep that then counted: the rep coach's plane call fired 0.7 s into
  a sideways drift while the hold's 1 s slip grace was still running. `repCueOf`: a plane correction is for ready /
  lifting / top (the hold paused for it), and straight / both cues for lifting / top, never during a running hold.
- Not tested in that run: placement lost mid-set (step 4, `ReentryGoal`); the patient stayed in place.

## Captions follow the sound (v0.108.2, the owner: "the text that shows up is actually not in sync with the speech")

- The greeting's caption under Leena (`CoachAvatar`) guessed her pace (`CAPTION_CPS` 15 characters a second of sound),
  so on the long greeting (joined to the camera line and the set-up plan's words) the words fell behind her voice. The
  voice now says what it is playing and how far through (voice.ts `sayingNow`: the natural voice's part and
  `currentTime / duration`; the browser voice's word boundaries), and the caption is the sentence the sound has reached
  (`sentenceAt` in lib/coach/leena.ts); between lines the last sentence stays. The guessed pace is kept only when the
  progress isn't known.

## Fixes from run A-66952209 (v0.108.3, the owner: "Leena voice broke between Leena's voice and a computer voice … she keeps delivering the full voice notes … it should adapt fast")

- The voice flip-flop: OpenAI's speech API answered 429 "You have no credits remaining" (`credit_balance_exhausted`) to
  every line, so lines made in an earlier run (cached) played in Marin and every new one in the browser's voice. Credits
  must be added in OpenAI's billing. Meanwhile one voice: `NaturalEngine` turns the natural voice off for the page after
  `DOWN_AFTER` 3 failed fetches in a row (`isDown`; every line, cached or not, in the browser voice; making lines ahead
  stops), and voice.ts logs the service's reason once ("natural voice refused: 502 Speech service: 429 …").
- Corrections that adapt: a set line can carry `over` (SetVoice), and `stale(moment)` (SessionRunner, every frame
  before `step`) cuts the line being said once `over` has held `OVER_STEADY_MS` 0.4 s, and cuts any correction once a
  hold starts (the patient is doing it right; not a `whileHeld` one). Wrong-arm and wrong-way corrections are over once
  the rep coach no longer sees the wrong limb (`SetMoment.wrongLimb`). That run: three 5 s wrong-arm corrections played
  on after the patient switched arms, and the good lift's hold count waited behind each and expired.
- The stuck look's line for a refused calibration lift ("Could you lift your left arm…") is said only while the check
  still waits for a lift: the picture is seconds old and the patient had already lifted the right arm.
- Distances in feet too: `distanceWords` (setupPlan.ts), "about 2 metres (about 7 feet) back".

## Leena or Shawn (v0.109.0, the owner: "Leena is a girl and we are using man voice … use system voice for now … activate man coach. His name is Shawn")

- Coach Lab `coach` (Guide figure group: Leena, a woman, the default; Shawn, a man). `lib/coach/leena.ts` `COACHES`,
  `setCoach` (SessionRunner, before anything is drawn or said) and the live bindings `COACH` / `COACH_NAME`: the name
  in the opener, the panels, the questionnaire, the look's consent line and every coaching prompt (greeting, intros,
  remarks, finale, the patient summary; the brain gets `coach` in its request, `brainSystem`); the figure on every
  panel (CoachAvatar `COACH.character`; the guide `guideFigure`: `guideCharacter` "coach", the new default, follows the
  coach; woman / man / stick still override); the voice's gender (`setVoiceGender`).
- The browser's voice: `lib/voice/pickVoice.ts` (pure, tested) reads a voice's gender from its name (macOS, Windows,
  Edge, Chrome, Android voices) and prefers natural voices; it took the first English voice matching a short list,
  which on the owner's computer was a man's. The natural voice: /api/tts takes `voice` "male" -> `REHABLY_VOICE_MALE`,
  default OpenAI "cedar" (not yet heard: no credits). The Coach Lab samples follow the coach.
- Patient text that named Leena now says "your coach" where the coach isn't known (the loading screen, the portal,
  the patient summary's tips). The admin's labels still say Leena.

## The first line in the coach's voice (v0.109.1, run A-635414C9, the owner: "leena started with mans voice but she then went to woman voice but was not marin")

- The browser loads its voices a moment after the page opens; the opener said before then got the default voice (a man's
  on the owner's computer), then `pickVoice` found a woman's. The browser voice now waits for `voiceschanged` (at most
  `VOICES_WAIT_MS` 1.2 s) before its first line; a cancel while waiting drops it.
- Not Marin: OpenAI had no credits, so the first three fetches (before Begin) failed and the natural voice went off for
  the page. Begin cleared those log lines; it now keeps VOICE "natural voice…" lines.

## Start while the coach talks (v0.110.0, run A-AF4BADA2, the owner: "they have to wait for Leena to deliver the full voice script before they can start … can Leena react to the change of situation?")

- Each exercise held the reps 17-30 s: the wrap-up of the last one, then a ~15 s intro (the AI's line, the physio's
  note, "Your physio asked me to keep an eye on…"); a lift meanwhile counted for nothing, and one opened mid-lift failed.
- Coach Lab `openWithIntro` (Before the exercise, default on): `OpeningGoal({ openWithIntro })` opens the reps the
  moment the intro starts being said (`OpeningInput.introSaying`, from the director's new `saying(source)`), and,
  in the talk or intro step (never during a calibration), as soon as the patient starts the movement
  (`OpeningInput.started`: SessionRunner `startedNow`, the measured joint past the start line for `STARTED_MS` 0.5 s;
  sit to stand by `guidePhase`): event `opening_started`, the screen stops the wrap-up, intro, praise and guide lines,
  and an intro not yet asked for is asked (the coaching starts afresh) but never said (`introSkipUntilRef`).
- Once the reps are open, an intro still being said stops when the rep starts (the guide phase leaves ready).
- Knees: `RestFirst` doesn't ask a knee seen at rest within `RECENT_REST_MS` 1.2 s of the reps opening to rest first
  (that lift is a real start); a knee held up longer (the scan, run A-C6F01AAD) still must rest first.

## Side bends: the arm reaches up and over (v0.111.0, run A-AF4BADA2, the owner: "users discovered that Leena did not care if arm was up or not")

- A side bend is a reach: leaning to the right, the left arm goes up and over (the templates' words), and the other way
  round. `lib/exercises/bendArm.ts` (pure, `bendArm.test.ts`): `reachingArm`, `leanOf`, `bendArmUp` (the reaching
  wrist above its shoulder, `ARM_UP_DY` 0 picture heights, from `*WristToShoulderDy`; null when unseen, never a fault),
  `armUpLine`. `getFormIssue` gives the new form issue "arm", so the hold runs only with the arm up (the usual slip
  grace) and a lean without it fails as `failed_form` (for side bends: "arm not up and over", clinically "lateral flexion
  without the contralateral arm elevated overhead"). The rep coach's form cue says `armUpLine`; the failed-rep line too.
- Coach Lab `bendArmUp` ("Side bends: the arm must reach up and over", Coaching cues, default on), carried as
  `FormSettings.bendArmUp` (off in older recordings' settings, so they replay as they ran).
- Over that run's recordings with it on: Side Bend Right 6 -> 4, Left 6 -> 1, Left and Right 6 -> 0 (both wrists by
  the sides, about 0.3 picture heights below the shoulders, in every lean that no longer counts); run A-80B599BE's side
  bends, done with the arm up, are unchanged.

## Knees side on, from the leg the camera sees (v0.112.0, run A-AF4BADA2, the owner: "calibrating for knee extensions was painful … both knee extensions was very hard for Leena to detect and count reps")

- The side-on scan: the lower scan needed both legs, and side on the far leg is behind the near one, only guessed by
  the model: every knee scan read "poor, seen 0-3%, least seen: the far knee and ankle", asked them to move back and
  scanned again. `ScanQuality` now needs, each frame, one side whole (`scanPoints`: the shoulder, hip, knee and ankle of
  `nearSide`, the side whose knee and ankle are seen best); `missing` names the joint ("ankle").
- Both Legs: the far leg was guessed (scores 0.3-0.6) bent or unseen while the near leg (0.9+) was straight, so the
  lower knee failed rep after rep or stopped the hold. New features `legSeenLeft/Right` (the lower of the knee's and
  ankle's scores, smoothed); `hiddenLeg` (legReach.ts): a leg under `SEEN_CLEAR` 0.65 while the other is at least that
  clear is left out of `bothKnees` (null, `hidden`) and the participation check, and `bilateralKneeDeg` counts the seen
  leg alone. A far leg seen clearly still counts (one leg left down still fails). That run's six attempts from 80 s all
  count (four had failed, the set ran to 149 s; now done at 115 s); A-80B599BE's one-leg reps still don't (EXPECT).
- A false fall check in Both Arms Raise: the patient walked off the right side close to the camera, head low, and
  vanished ("dropped out of view"). `FallWatch`'s "gone" now needs the body last seen away from the sides (`atSide`:
  the nose within `SIDE` 0.1 of a side edge, or a seen shoulder guessed past one, is leaving by the side). It never
  fires on the saved recordings again.

## The calibration's refusals, one at a time (v0.113.0, run A-AF4BADA2, Left Arm Out's check)

- A second wrong-arm refusal came 4.4 s after the first, 1.5 s into "That's your right arm…" (held behind "Perfect, I can
  see you clearly"): the right arm had dipped to ~26° (rest 21°) and gone up again, which cleared `needDown`, and the
  second refusal is `MAX_FAILS`, so the check gave up before the patient had heard the first. Now (`ReachCheck`) after a
  refusal (`refusal`, `refusalN`) nothing is refused again (`refuseHold`, `refusing`) until its line is over
  (`refusalSaid(n)`: SessionRunner passes it as the voice's `onDone`, said, cut or dropped; `HEARD_MAX_MS` 15 s with no
  word, for replays and tests) and then the arms are seen back down. A lift that breaks a rule meanwhile counts for
  nothing and is asked again silently (never learned from, not an attempt); a good lift meanwhile is taken. The
  calibration replay's pretend voice says when a refusal's line ends.
- The stuck look for that refusal came back once the right arm's check had begun, and "Could you lift your other arm…"
  was said during it: "has its check ended?" was asked of whichever check was running then. Now the check is kept when
  the look is asked (`stuckChecksRef`, by the look's key) and its answer (line and move) acts only while that same check
  runs and isn't done (`stuckCheckOpen`, lib/setup/stuck.ts). The move went to the running check too; now only its own.
- `scripts/pull-logs.mjs` fetches a run's saved log copies one at a time (all at once hit the statement timeout).
- Scorecard (52 arm recordings, rules alone): learned 26 -> 29, standard 8 -> 5; A-AF4BADA2 Left Arm Out learned (111°)
  where it gave up. Full talking unchanged (that recording's second wrong arm there comes after the line and the arm down).

## Facing the camera square on (v0.114.0, run A-880C2AA6, the owner: "user sitting angled and leena had a hard time positioning the user")

- The patient sat turned 30-45° to the camera for Left Arm Up and was placed in 1.5 s as "front": shoulder width over torso
  (0.56-1.27) passes the side-on test. The turn shows in the nose: how far it sits from the middle of the shoulders, over
  the shoulder span (`turnOf`, lib/positioning/positionCoach.ts) was 0.29-0.39 there and at most 0.08 (p90 0.15) on every
  other arm recording facing the camera. Placing now asks "You're turned to one side. Turn your chair so you face the camera
  straight on." (`turned_away`, a facing issue, soft so it is tolerated once placed) when it is over `TURNED_OVER` 0.25 for
  a front view (not side-on views).
- Once placed, `SetupWatch` notices the turn (`isAway`, why `away`, after `CHANGE_MS` like any change) and SessionRunner says
  the line and places them again (`recheckPlacement`), where before it only re-took rest. It counts no recheck.
- Rest: the patient rested with a hand up by the chin (elbow 46-62°), so the rest never steadied. When most of the rest
  tail has the elbow under `HAND_UP_ELBOW` 75°, the "still" nag says `handsDown` ("Rest your hands down…") instead.
- Scorecards: opening, only A-880C2AA6 changes (placed 1.5 -> 38.6 s and 65.2 s; `TURNED` in openingScorecard.test.ts
  expects placement held past live there); the hands-down line is said only in its recordings. Calibration unchanged
  (rules alone learned 30, standard 5). Left for later: the false isolation failures and wrong-arm flicker in that run.

## Too close and stuck, and side on mid-calibration (v0.115.0, run A-880C2AA6 again, the owner: "again leena failed to position the user properly")

- Placing took 55 s. The patient sat too close (hips out of the picture) and couldn't move back. Leena said "A little
  further back" and "That's it, keep going back" by turns. The "keep going" came from single frames where the
  shoulders' width wobbled 6%. A camera move placed them at once. `FitCoach` now judges progress on the median of the last
  `GAUGE_MS` (1 s), and after `STUCK_RETRIES` (2) repeats of a "further back" instruction with no progress it offers the
  camera once (`FIT_LINES.backStuck`).
- Placed facing the camera, the patient turned side on 20 s into Left Arm Raise's calibration and stayed side on through the
  rest step and both lifts (nose 0.6-0.7 shoulder widths off the middle). A forward raise is "either" view, so side on
  still counted as placed; SetupWatch only reads at rest, after the calibration. The check measured a side-on body
  ("lifted out to the side", twice) and gave up. Now `planSetup` makes an "either" exercise "front" when its station's
  other exercises face the camera (and none is side on): one station, one position. Turning side on there loses the
  placement ("Turn to face the screen."), and the calibration waits (`ReachCheck.pause`).
- Checked on every saved forward-raise recording (placement replayed with "front"): only A-880C2AA6-0c changes (placement
  lost for its side-on minute) and A-84145236-0g by a few seconds. Opening scorecard: fewer "keep going back" lines in four
  recordings; A-880C2AA6-0c gets the camera line at 39 s. Calibration scorecard unchanged.

## The coach's set-up report on the summary (v0.116.0, the owner: "I need a user positioning and calibration report from leena at the bottom … I want to see what Leena is actually trying to do or observe")

- `buildSetupReport` (lib/session/setupReport.ts, pure) reads the session's own log (`entriesFromLog`: the in-memory log,
  newest first, times from the page's latest "Beginning") into sections, in order: each placing (what was in the way, in
  plain words (`issueWords`), and for how long; what she said; her looks; when she noticed she was stuck), each calibration
  (refused lifts, waits out of place, looks and lines held back, learned or gave up (`gaveUpWhy`)), and each exercise
  (set-up changes noticed, corrections, placing again, reps). Each has a verdict (smooth, struggled, gave up, not
  finished); "Where she struggled" lists placing over `SLOW_PLACING_S` (20 s), give-ups, looks that found nothing to act
  on, and lines held back. Quick quiet placings (under 3 s, nothing said) are left out. Shawn: he, his (not in quoted lines).
- `SetupReportCard` (components/session/SetupReportCard.tsx) shows it at the bottom of the summary, sections open when
  not smooth. The coach setting `showSetupReport` (on by default, for testing) hides it.
- It reads log messages, so a changed message can drop an item: setupReport.test.ts builds a report from every saved log
  in lib/testing/logs as well as from made-up ones.

## Too close, chin lifts and late lines (v0.117.0, run A-22AEC991, the owner: "user moved closer to camera and leena had no sense of user position, calibration was a mess, user was placing the arm under its chin and leena accepted it")

- For the last 45 s the patient leaned in until the shoulders were twice as wide and the hips and hands were out of the
  picture. The placement stayed locked: leaning in reads as `tilt_down`, a soft issue, and `armLost` dropped its finding
  on alternate frames because a hand under the bottom edge looked like a forward raise. `armLost` now skips the
  forward-raise exemption when the wrist is below the picture (y > 1), so the arm counts as lost and the placement unlocks.
  Placement replayed over every shoulder recording: only A-22AEC991-0c changes (lost for 44.5 s), plus A-84145236-0b by
  0.1 s.
- The calibration lifts were a hand brought to the chin: elbow 92-100°, peak 56°. The bent-arm refusal only looked at real
  lifts (peak at least 15° over the start), so these were taken as "only small lifts" and 56° became the range.
  `ReachCheck` now counts the frames at the top of a small lift and how many were bent (not straight, or an elbow under
  `SMALL_BENT_ELBOW`, 120°). If at least `SMALL_BENT_MIN_FRAMES` (10) frames were at the top and `BENT_SHARE` of them were
  bent, the lift is refused as bent ("Keep your arm straight…"). A straight small lift still gets "That was only a
  small lift".
- Turned side on mid-calibration, "Turn to face the screen" waited behind the check's lines and was dropped twice. It now
  interrupts them (SessionRunner, the calibration's "Waiting: out of place" path). Placed again, "That's better. Carry on
  when you're ready." came 8 s late, after the next instruction. A re-entry's resume line now goes unsaid if the voice is
  still busy `RESUME_LATE_MS` (3 s) after placement, and the log notes it.
- Not changed: a hand resting under the chin during the exercise's rest step was learned as a 15° rest.

## Room for the resting hand, a lift after coming back, the browser voice (v0.118.0, run A-22AEC991 the fourth, the owner: "review the logs and positioning")

- The camera looked down on the patient from above (shoulders 60% of the way down the picture, hips and resting hands below
  it). Placing said "tilt the camera down" for 30 s, then placed them when a hand was raised to the face for a moment:
  `measurable` saw the whole arm, so the framing complaint became advice. With the hand back in the lap on the bottom
  edge, the placement was lost and found five times in four minutes, the calibration's rest step never got still, and
  the calibration ran out of time. Placing now also needs room where the hand rests (`measurable(…, { rest: true })`:
  `REST_REACH` (1.5) upper arms below the shoulder, inside the picture), however the hand is held. Once placed, `armLost`
  still reads only what is seen.
  - Replayed over every arm recording: A-22AEC991-0d placed at 118 s instead of 30 s, lost 3 times instead of 5 (each
    time leaning in after a rep). Three others place later, once the patient had moved back and the hips came into view
    (A-635414C9-0 9 → 38 s, A-25DE63B1-0 28 → 37 s, A-C6F01AAD-0b 11 → 16 s); A-22AEC991-0b (elbows on the bottom edge
    throughout) is no longer placed. The rest move by under 3 s.
- Placed again 23 s into the wait for a lift, "That's better" was followed at once by "I didn't see your left arm lift".
  `ReachCheck.pause` now leaves at least `RESUME_GRACE_MS` (10 s) to lift.
- The arm-lost line was 9.5 s ("I can't see your left arm properly any more…"); it is now "Sit back a little, so I can
  see your left hand." (seen by the camera it is nearly always leaning in).
- The natural voice was off (no OpenAI credits). Chrome's own voice goes quiet on a line over about 15 s and never says
  it ended: the 320-character greeting held the camera back for 57 s, until the director's watchdog. The browser voice
  now says a long line a sentence or so at a time (`speechChunks`, lib/voice/forSpeech.ts, chunks of at most 160
  characters).

## Leena's voice in the physio's player without the natural voice (v0.119.0, the owner: "since we moved to system voice, we dont hear leena in physio recording. Can see leena's mouth moving but no voice")

- The session player (components/admin/SessionReplay.tsx) plays each line again through /api/tts (Marin). With no
  OpenAI credits every request failed, so her mouth moved in silence. When /api/tts can't give a line, the browser's
  own voice says it (`sayInBrowser`): a woman's voice, or a man's when the lines name Shawn. It can only start at the
  beginning of a line, so a line the clock is more than `BROWSER_LATE_MS` (1.5 s) into (after a seek) is left to the
  caption. The note under the player says the browser's voice is being used.

## Praise heard, wrong arm without flicker, no repeating herself (v0.120.0, run A-635414C9 17 Dec, the owner: "identify opportunities for making leena further intelligent", then "Yes" to the first three)

- Praise: the browser's voice takes about 4.2 s for "Hold… 2… 1." (the hold is 2 s). The count went on past the counted
  rep, and the praise waited behind it and expired: six praise lines lost, "That's your best yet! Brilliant." among
  them. `SetVoice.stale` now cuts a hold count still being said once its attempt has ended (`attemptEnded`), so the
  praise is said.
- The wrong arm: `WRONG_ARM_PERSIST_MS` 400 → 700 ms. 0.0-0.5 s flickers (one while turned side on) were called and
  cut "no longer true" at once; the real wrong lifts lasted 1.4 s and more. The left arm went up four times in a
  right-arm set, so from the second call in a set she says which arm as seen in the mirror (`wrongArmMirrorLine`: "Your
  right arm is the one on the right of the screen, like a mirror. Lift that one.").
- Out to the side: "That's out to the side. Lower your arm, and lift it forward, in front of you." (6.7 s) was said on
  three lifts running. Now the second side lift in a row hears it another way (`pathAgainLine`: "Still out to the side.
  Reach straight towards the screen, as if pointing at me."), and after that it isn't repeated until a lift is held the
  right way (`pathRun`); the brain is asked about the repeated fault as before.

## Arm Out enforced, its re-check out to the side, the count on time (v0.121.0, run A-22AEC991 19 Dec, the owner: "as the exercise switched to abduction, it broke… why did shoulder abduction could not detect that user was doing flexion")

- The re-check: a re-check (the patient turned) in Left Arm Out ran the session's planned check, which takes the first
  arm exercise's movement: forward. It refused the patient's correct side lifts twice ("That went out to the side…
  lift it straight in front of you") and gave up on the left arm. `planFor` (lib/session/scanPlan.ts) gives a check the
  movement of the exercise it runs in.
- Forward raises in Arm Out: the "in front" judgement (`abdVerdict`, lib/interpreter/liftPath.ts) needed 4 samples while
  the arm climbed through 60-110°. A quick raise crosses that in 0.3 s, three frames, and was never judged: two forward
  raises counted in Right Arm Out. Once the arm is past the mid-range (`past`), `ABD_PAST_MIN` (2) samples decide. The
  path is also cleared on the way down (a lift begun again from lowering kept the last side lift's readings, which
  outvoted the forward raise), and it is followed while still "ready" above the start, and while the reps wait
  (useInferenceLoop and the replay keep `abdPath` through the gate): Both Arms Out's first lift, a forward raise made
  before the reps opened, counted when they opened at the top.
- In Arm Out an arm lowered while its lift reads "in front" (inside the hold's slip grace) is `failed_form` ("Take your
  arm out to the side, not in front of you"), not `failed_hold`: the forward raises heard "Hold it at the top for the
  full three seconds" six times. Forward raises keep `failed_hold` there (their top-of-lift plane flickers on the way down).
- The count: the browser's voice took 4.4-4.7 s over "Hold… 3… 2… 1." in a 3 s hold, and v0.120.0 cut it at the rep's
  end, so only "Hold… 3…" was heard. The browser voice now says a countdown as its beats a second apart
  (`countdownBeats`, `COUNT_BEAT_MS`; "Hold, 3", "2", "1"); `cancel` ends a count waiting between beats.
- "Whenever you're ready, lift both arms together." at the start of Left Arm Out: the hesitation timer ran from the last
  exercise's final rep. It starts again with each exercise (`hesitationExRef`).
- Replays changed (recordings.test.ts EXPECT): A-22AEC991-4 (5 reps, the forward raises misses on direction),
  A-22AEC991-5 (5), A-AF4BADA2-1 (a diagonal lift, out to the side then swept in front, now counts), A-AF4BADA2-2.
  Tested by abdEnforce.test.ts and abdPath.test.ts.

## The rulebook, step R1 (no version: nothing testers see; the owner, 19 Dec: "Shouldn't all the exercise checks be part of the coaching engine for each exercise… Yes start")

- lib/exercises/rulebook.ts: one entry per movement (Arm Raise, Arm Out, Knee Straightening, Side Bend, Sit to Stand):
  each side's slug and angle, the rep coach's movement, the calibration (`arm` with the lift the range check asks for,
  or `none`), the way the limb must go, every fault (`detect` in words, the miss it gives or null when only coached,
  its sides, its watch-list item) and the words for every miss (`code`, the exercise's coaching `strings` with the
  app's fallback, or `none`). `movementOf`, `ruleFor`, `sideOf`, `missesFor`.
- Measured rules stay in code here; the words a physio edits stay in the coaching spec and the coaching strings.
- Nothing reads it yet. rulebook.test.ts keeps it a true copy: each entry against buildPrescription (angle, other-arm
  and lean limits), calibrationKindFor and reachChecksFor, the watch list, `getFallbackText` (now exported) for every
  miss with and without a template's words, and every recorded session's live and replayed misses. `KNOWN_GAPS` lists
  what it found, to be closed in R2: no words for the other arm joining in unless the template has them, "arms uneven"
  and "legs uneven" said with the height line, and Arm Out's bent elbow on the watch list but not checked.
- Next: R2 Leena's words read it, R3 the counting and calibration, R4 SessionRunner's checks, R5 a draft Arm Out
  coaching spec. R2-R4 must replay every recording with the same reps and misses.

## The rulebook, step R2: Leena's words read it (v0.122.0; the owner, 19 Dec: "Yes" to R2)

- Misses: `getFallbackText` (rep_failed) takes the words from the exercise's rule (`missWords`: the rule's `code`
  line, or the coaching strings' line with the app's fallback; the side from the metric, `sideForMetric`). An exercise
  the rulebook doesn't know keeps the old chain.
- Gaps R1 found, closed: the other arm joining in had no words unless the template had correction_isolation (now
  "Keep your other arm resting by your side."); uneven arms, legs and standing were said with the height line, "Lift a
  little higher." (now "Lift both arms together, to the same height.", "Straighten both legs together.", "Push up
  evenly through both legs."). Left for R3: Arm Out's bent elbow (on the watch list, not checked by the counter).
- During the rep: the rule's `cues` (`pathFirst`, `pathAgain`, `plane`, `together`) are what lib/coaching/repCoach.ts
  says (`cueOf`, `ruleForCoach`), word for word as before; SessionRunner takes the coach's movement from the rule.
- Counting is untouched: every recording replays as before.

## The rulebook, step R3: counting and calibration read it (no version: nothing testers see; the owner, 19 Dec: "yes start step 3")

- The rule gains `group` (upper / lower) and `struggle` (a stalled lift may count at the patient's limit), and
  `ruleForMetric` finds an angle's rule.
- Read from the rule now: the way the limb must go in the rep counter (lib/interpreter/movementInterpreter.ts `mustGo`:
  the Arm Out "in front" check, the Arm Raise path and plane, `liftPlane`), Arm Out's direction miss on lowering
  (repStateMachine `wentInFront`), the calibration kind (lib/engine/calibration.ts `calibrationKindFor`), the range
  check's lift and the scan's body group (lib/session/scanPlan.ts), and the stalled lift (lib/coaching/struggle.ts
  `appliesTo`, `moveOf`). Which feature holds each angle stays where it is (measurement, not a rule).
- Every recording (80) replays identically: reps, misses to the millisecond, rest settles, stalled lifts.
- Arm Out's bent elbow (the one gap left): turning the elbow check on for Arm Out, tried on the 24 Arm Out recordings,
  adds one miss and changes no rep count. Left off until the owner decides.

## Arm Out checks the elbow (v0.123.0; the owner, 19 Dec: "Merge with elbow check on")

- `getFormIssue` (lib/interpreter/movementInterpreter.ts): in Arm Out, after the direction ("in front"), a bent elbow
  is a form issue as in Arm Raise: the hold waits, and a lift lowered with it is `failed_straight_arm` ("Keep your arm
  straight, and lift it from the shoulder."). The rep coach already said "Keep your arm straight." in Arm Out.
- The rulebook's Arm Out `bent_elbow` gives `failed_straight_arm`; its list of known gaps is empty.
- Replays: of 24 Arm Out recordings, one miss changes (A-66952209-0: failed_hold → failed_straight_arm), no rep count.

## The rulebook, step R4: SessionRunner reads it (no version: nothing testers see; the owner, 19 Dec: "then start step 4")

- Every check in components/session/SessionRunner.tsx that worked out the exercise from its name now asks the
  rulebook: `reachOf` (new: the range check's lift, or null for no arm calibration) for the range-check key, the
  re-check, "calibration next" and the hand trace; the rule's `direction.must` for the rep coach's flexion /
  abduction inputs; `coach` for the narrator's movement; `movementOf` for the guide figures, the side-bend lines,
  sit to stand's missing target and the knee readings.
- rulebook.test.ts (R4) keeps the old checks word for word and compares them with the rulebook's answers for every
  exercise name and a few that aren't; replays are identical (the replay doesn't run SessionRunner, hence the test).
- Still reading names: about 70 checks in 22 other files. The live session's (sessionLedger, sessionPlan, brief,
  precautions, positioningSpec, seatedGuard, guidePhase, useInferenceLoop, sideBendFlow) are proposed as R4b; the
  rest are reports and the portal.

## v0.123.1 — the hold's count keeps time (run A-C6F01AAD, the owner: "Hold countdowns are broken now, all it says 3, or 2")

- v0.121.0 said the count as beats, but each number waited for the browser to report the last one ended. Chrome reports
  that about half a second late, so "2" came at about 2 s, "1" at about 3 s, and the rep's end (3 s) cut it, every rep.
- Now (`sayBeats` in lib/voice/voice.ts) each number is asked for on its own second from when the line was handed over
  (`beatAt`), whatever the browser says; a number still playing just queues the next. The line ends with the last
  number. The numbers are said alone ("3", "2", "1"; 5 to 1 for 5 s holds), without "Hold," in front.
- countdown.test.ts plays it against a voice that reports ends late (the old way fails it).

## v0.123.2 — the build is learned again after a change of position (run A-C6F01AAD, the owner: knee extensions "did not work")

- Right Leg Straighten never counted: the person lock compared the patient, now seated side-on, with the build learned
  standing face-on (the 3D shoulders and hips look narrower side-on), found them "not built like the patient", and
  froze the reps for the whole exercise (80 s; the replay shows the knee past the target many times, every rep frozen).
- `PersonLock.newPosition()` (called by SessionRunner at a change of position, through `inferenceLoop.newPosition`)
  forgets the build and learns it again once the patient is placed in the new position (not while they turn or sit);
  meanwhile a return is taken as without 3D. Without a change of position a differently built person in the chair is
  still a stranger (the v0.79.0 tests stand, and a new one checks it).

## v0.124.0 — side bends: "arm up and over the head" per exercise (run A-C6F01AAD, the owner: "leena did not care if the arm was proper over the head.. it should be a setting in the exercise")

- The v0.111.0 check only needed the reaching hand above its shoulder: the run's side bends counted with the hand by the
  ear. New Watch for item `arm_over` ("Arm not up and over the head", lib/brief/watchFor.ts), ticked by default for
  side bends on Assign Protocol; the rulebook's `arm_up` fault points at it.
- Ticked, the form's `bendArmOver` is on for that exercise (SessionRunner `applyForms`, from `brief.watch`) and the hold
  runs only while the hand is over the head: `bendArmOver` (lib/exercises/bendArm.ts), the new `WristOverHead` features
  (the wrist above the nose, in torso lengths) at least `OVER_HEAD` (0.55). Full reaches in the recordings held 0.6-0.9
  and all still count; the run's 0.07-0.5 none. A miss is `failed_form` with "Reach your left arm up and over your head
  as you lean.", counted on the result as the Watch for item. `bendArmOk` picks the check: over the head (the tick),
  above the shoulder (the Coach Lab's `bendArmUp`), or none.
- Protocols assigned before this keep their saved Watch for list (no arm_over), so they keep the Coach Lab's
  above-the-shoulder check until the physio ticks it.
- bendArmOver.test.ts: the run's side bends count 0 with the tick (6 without), full reaches the same either way.

## v0.125.0 — the stall watchdog (the owner, 19 Dec: "we can't seem to have a single session ... that actually runs properly from start to the end")

- The live loop holds the reps for many reasons, each added for one bad run and each holding when unsure; nothing
  noticed one staying stuck (run A-C6F01AAD: the person check froze Right Leg Straighten 80 s, silently).
- `StallWatch` (lib/session/stallWatch.ts), per exercise in useInferenceLoop and mirrored in the replay: each frame, the
  holds that are on (`HoldReason`) and whether the patient is trying (the rep counter, left alone, would have moved).
  When guesses (`RELEASABLE`: the person check with nobody else in view, starting from rest, the set-up check) are all
  that hold a patient who is trying, for 15 s within 45 s, they are let go for the rest of the exercise and logged
  (STALL). Needed holds (placement, calibration, pauses, safety, standing in a seated exercise) are never let go, and
  while one is on nothing is judged. The person check comes back the moment someone else is in view. `totals()` keeps
  each hold's time per exercise, for the report (next step).
- Recordings now keep the person check (`FLAG.people`) apart from the other pauses (`frozen` held both before), so the
  replay can let it go as the loop does. Replays of all recordings are unchanged.
- Replaying the knee recording with its freeze read as the person check: let go at 108 s, then the holds show the next
  problem (the patient lowers at 2.7-2.9 s of a 3 s hold: failed_hold), the next step.

## v0.125.1 — a hold lowered just before its end counts (run A-C6F01AAD, Right Leg Straighten)

- Once the stall watchdog let the knee reps through (v0.125.0), every hold failed: the patient held 2.7-2.9 s of a
  3 s hold and lowered as the count ended; the counter saw a dip before the time was up (failed_hold).
- repStateMachine `HOLD_END_GRACE_MS` (500): a hold that dips within that of its end, its form right all along, is
  done (a rep, judged as one: uneven arms still fail as such). Timed to when the dip began.
- Replays: seven near-miss holds in older recordings now count (EXPECT entries in recordings.test.ts), two now fail
  for the real reason (uneven arms). holdEnd.test.ts: 2.7 s counts, 2.0 s doesn't; the knee recording counts 3+.

## The whole-session check (no version: tests only; step 2 of the plan, the owner, 19 Dec: "Yes")

- lib/testing/wholeSession.ts replays every pulled recording, grouped into the sessions they came from (by
  `sessionId`), in order, and reports per exercise: reps of the target, misses, finished or not, the time the patient
  tried while held (per hold, from the replay's new `heldTrying`) and the longest such stretch (`longestStuckMs`, gaps
  under `STUCK_GAP_MS` joined); 20 s or more is flagged STUCK.
- wholeSession.test.ts compares it with lib/testing/wholeSessionBaseline.json (counts only, no movement data): any change
  to how a recorded session plays out fails, naming each exercise and what changed, until looked at and accepted with
  `UPDATE_WHOLE_SESSION=1 npx vitest run lib/testing/wholeSession.test.ts`. Recordings are local, so it runs where
  they were pulled (a missing file is left out, not a failure). Checked: undoing v0.125.1 fails it on 6 exercises.
- Not lib/testing/sessionCheck.ts, which is the opening's log-based check (docs/OPENING.md).
- First report: 9 recordings where the patient tried 20-38 s in a row while held, most by `repHold` (the session
  holding the reps while Leena talks: intros, demonstrations).

## Main green (no version: tests only; step 3 of the plan, the owner, 19 Dec: "Yes")

- The seven recording tests that had failed on main since later rules changed them now have `EXPECT` entries in
  recordings.test.ts, each compared with what the live session did: five accepted (misses merged or no longer said
  before the reps open, short lifts now said as height misses, a hold started during the scan no longer judged).
- Two lose a rep the live session counted and carry a `review` note, printed as REVIEW on every run until looked at:
  A-22AEC991-0d (probably a false "other arm": its 3D reading stayed resting) and A-C6F01AAD-3 (an old v0.63 rep now
  an out-of-form miss).
- openingScorecard.test.ts: `CARRIED_MOVING`, two of run A-C6F01AAD's recordings that start already placed while the
  patient still moves from the exercise before (no opening to judge).
- `npm test` is green: from now on any failure is new.

## v0.126.0 — each exercise's health in the setup report (step 4 of the plan, the owner, 19 Dec: "Yes")

- At the end of each exercise (and when the session ends) SessionRunner logs a HEALTH line from the stall watchdog
  (`inferenceLoop.healthLine()`, lib/session/stallWatch.ts `healthLine`): every hold that held the reps 2 s or more,
  longest first, with how long the patient tried meanwhile (`triedTotals`), e.g. "Reps held: not sure who the patient
  is 80 s (tried 41 s)".
- fallWatch.test.ts "never fires" gets a 2-minute timeout: it reads every recording and timed out under a full run.
- The setup report (lib/session/setupReport.ts) shows it under the exercise, and STALL lines as "Let go: ...". 10 s or
  more of trying while held (`HEALTH_TRIED_S`) marks the exercise as a struggle and lists it at the top, so where a
  session stalled shows at a glance.

## v0.127.0 — Leena explains when she can't get an exercise going (the owner, 19 Dec: "if Leena is not able to get the exercise started, having trouble, I need it to be able to explain and make a record and say it")

- lib/session/stuckExplain.ts `StuckExplainer`, fed every frame by the live loop (and mirrored in replay.ts, `explains`):
  - a hold has kept a trying patient from being counted for 10 s (`STUCK_TRIED_MS`, from the stall watchdog's
    `triedTotals`): she says why and what she needs (`HOLD_LINES`: placement, calibration, her own talking, out of view,
    checking the position, not sure who the patient is, rest first...). Standing in a seated exercise and safety have no
    line (their own flows already speak).
  - the reps are open and nothing has been counted or missed for 45 s (`NOT_STARTED_MS`), before the first rep: "I haven't
    been able to count one yet. Let's try one together..."; the record says whether the movement ever reached the start line.
  - One explanation at a time, at most every 30 s (`EXPLAIN_EVERY_MS`), the most basic hold first (`HOLD_ORDER`, the
    others named in the record); each line is said at most twice an exercise (`SAY_MAX`), after that only recorded.
- SessionRunner says it in the set (a correction that waits up to 8 s for her current line, not cutting it off) and logs
  it as NOT COUNTING ("Couldn't get going: ..."; STUCK stays the set-up's own look, lib/setup/stuck.ts). The setup
  report shows it under the exercise, marks the exercise as a struggle and lists it at the top.
- Over the 89 local recordings it would have spoken 54 times, mostly holds while she talked and freezes.

## v0.128.0 — the opening, the hold count's last number, the arm over the head eases (run A-E8A38423, 20 Dec)

The owner: "check the starting words for Leena how she recognizes the sessions done, asking for pain etc. Sometimes it
makes no sense how she starts … the hold countdowns were not improved, still said 3, 2 but one was missing … in side
bends, patient struggle to meet the exercise and leena could not make adjustments."
- The opening (lib/coach/opening.ts): ONE thing from earlier sessions (`openingPoint`: an extra round, pain, sorer
  after, a hard session, a long gap, a streak, a second session today, the first session), today's exercises in everyday
  words (`exerciseWords`), and the AI's words checked (`greetingOk`: no question, since she can't hear the answer; short;
  no names, degrees, greetings or lists) else a fixed line (`fallbackGreeting`); logged (GREETING). The run's greeting
  said the last session "felt tough" and "a brilliant run" together, then a garbled list. The camera's words are shorter
  (`cameraWords`: the look at the set-up and "set up the way you did last time" are no longer said), so the camera comes
  on sooner (it took over a minute). A patient who shares the coach's name hears "It's me, your coach" (`openerWords`).
- The hold count: the browser's voice queues each number behind the last, so "1" of a 3 s hold started at about
  2.6-3 s and the rep's end cut it, every rep. A counted rep's count may now finish (lib/conductor/setVoice.ts
  `HOLD_FINISH_MS` 1.5 s; the praise waits for it); a missed rep's is still cut at once.
- Side bends (lib/exercises/sideBendFlow.ts `easedOver`): the reaching hand (0.4-0.7 over the head against the 0.55
  line) kept dipping: "Reach your left arm up and over your head" ten times, holds broken. A miss with the hand under the
  line at the top for 0.5 s lowers it to a little under where the hand usually was, never under `ARM_FLOOR` 0.4, so once
  in practice; said out loud ("That's a good reach…", `armEaseLine`) and logged as an adaptation (BEND). The run before's
  hand-by-the-ear reaches sat about 0.5 too: the first ones are still missed and coached, and the later ones may count
  after her eased line. Not when the clinic allows no easing (easeFloorPct 100). The form's `bendOverMin` holds it.

## v0.129.0 — head shakes that match her words, and fewer words (run A-E8A38423, 20 Dec)

The owner: "Leena observes that something is wrong, shakes her head which is good … how did she correct. Felt
mismatched. She does not have to speak all the time as it can get annoying."
- The run's 43 head shakes, matched to her voice on the recordings' tracks: 31 with the words, 6 with nothing said (the
  shake started when the rep coach ASKED for a correction, and the set voice then dropped it), 6 with other words (the
  hold's count, "Let's go again"), some while the patient was holding the rep right. Corrections were said 34 times,
  "Reach your left arm up and over your head" 9 times in one side bend.
- lib/coach/nudge.ts `Nudger`: the shake starts when the set voice SAYS the correction (`shakeOnSaid`); never while the
  patient is holding, nor within 1.5 s of a counted rep; the same fault again within 15 s of naming it (`QUIET_MS`) gets
  a head shake alone, no words (at most every 4 s); a fault she hasn't named yet is said. On the run: 21 corrections
  said, 13 a shake alone. Every shake is logged (GESTURE: with which words, or none and why).

## v0.130.0 — Leena's coaching numbers in the Coach Lab (step 1 of 3, the owner: "we should be building these as settings in coaching settings to allow us to fine tune")

- New Coach Lab group "How Leena coaches" (lib/coach/coachSettings.ts), defaults = the values each was tuned to:
  don't repeat a correction for 15 s (then a head shake alone; 0: always said), head shakes at most every 4 s, let the
  hold count finish for 1.5 s, explain when she can't get going (on), after 10 s of trying, "nothing counted yet" after
  45 s, one explanation every 30 s, each said at most twice, let a guess go after 15 s, the greeting at most 30 words,
  side bends' arm over the head 0.55 and how far it may ease 0.4 (= the line: never).
- lib/coach/tuning.ts `TUNING`: the live values the modules read at the moment of use (nudge, setVoice, stuckExplain,
  stallWatch, opening); `applyTuning` from the clinic's settings in SessionRunner; tests and replays use the defaults
  unless they apply settings. What changes counting (the side bend arm: `bendOverLine`, `bendOverFloor`) goes with each
  exercise's form settings instead, which recordings keep, so a replay judges as the run did.
- Rule: behaviour (what happens when) stays in code with tests; only numbers are settings. A new coaching number goes
  into the Coach Lab, not a constant.

## v0.131.0 — the old always-on switches are gone (step 2 of 3)

- Coach Lab's openingOwner, reentryOwner, openWithIntro and setVoiceOwner (on since v0.104-0.109) are removed with the
  old paths they could switch back to: the old exercise start (range check / scan / intro without the opening goal), the
  "Perfect — I can see you clearly" line, the intro waiting for placement, the hands-cut placing without the re-entry
  goal, and the resume gate (lib/session/resumeGate.ts is no longer used by the session). Behaviour is unchanged: these
  paths only ran with a switch off, and nobody tested them. A saved value for them is ignored.

## v0.132.0 — the Coach Lab's "Try on recordings" (step 3 of 3)

- Before saving, the Coach Lab (components/admin/CoachPreview.tsx, beside the live preview) replays the clinic's last
  12 recorded exercises in the browser, as they ran and with only the changed settings (lib/testing/preview.ts
  `previewOne`: the recording's own settings, the changed ones laid over them; the module tuning set and put back), and
  lists what would have been different (`diffWords`: reps, misses by reason, eases, explanations, guesses let go).
- What the replay can show (lib/testing/previewKeys.ts): holding (sideways allowance, hold slip), rest settle, easing,
  the struggle rule, the side bend arm, letting a guess go, the stuck explainer. The voice's choices (repeating a
  correction, head shakes, the hold count's finish, the greeting) aren't in a recording's replay: the Coach Lab names
  them as "shows in the next live session". The replay loads only when "Try" is pressed.
- E.g. on run A-E8A38423's side bend: never easing the arm (floor = line) "eased 3 → 2"; a line of 0.45 "missed: hold
  1 → 2; missed: form 2 → 1; eased 3 → 2".

## v0.133.0 — struggle numbers are Coach Lab settings

- The owner, after asking how Leena handles a struggle: make its numbers settings (the v0.130 direction). A new Coach
  Lab group "When a patient struggles": when a lift counts as a struggle (`struggleStallSeconds`, 2.5), reps counted at
  their limit per exercise (`struggleMaxEases`, 2; 0 = always a breather), the breather (`struggleBreatherSeconds`, 12),
  fewer reps after (`struggleFewerAfter`, 3) and by at most (`struggleMaxFewer`, 2; 0 = never), move on after
  (`struggleMoveOnAfter`, 4, kept ≥ the fewer count). Defaults are the old numbers.
- They change counting, so they travel in each exercise's form settings (lib/interpreter/formSettings.ts
  `struggleStallMs` … `struggleMoveOnAfter`, optional; recordings keep them) and lib/coaching/struggle.ts reads them
  through `tuneOf` (unset: the built-in constants, so older recordings replay as they ran). SessionRunner's breather,
  logs and physio notes use the exercise's numbers.
- "Try on recordings" now shows the struggle rule (lib/testing/preview.ts: counted at their limit, breathers, fewer reps,
  moved on). The breather's length isn't in the replay (it doesn't pause the reps), so it is listed as live-only.

## v0.134.0 — the hold count's last number falls on the hold's end

- Run A-A80A615E (the owner: "hold is still not good"): the browser voice said "2" as the hold started and "1" a second
  later, in a 2 s hold. The patient lowered on "1", and the hold broke at about 0.9 s, three times in a row on the right
  arm raise; Leena then kept asking to "hold it for the full two seconds" and chose to demonstrate again.
- lib/voice/countdown.ts `countdownBeats` now leads with "Hold" (also when the line leaves it out), so each number is
  on its second and "1" is asked for at the hold's end (2 s hold: Hold 0 s, 2 at 1 s, 1 at 2 s). The count may finish
  after the rep counts (setVoice `countFinishing`, v0.128).
- The natural voice still plays "Hold… 2… 1." as one clip at its own pace (it was out of credits this run).
## v0.135.0 — arm raises need the body upright

- Run A-A80A615E (the owner: "there is no integrity of exercise maintained, user could do whatever they want"): four of
  six counted reps in Left Arm Raise were side bends with the arm curled over the head (the video shows it). The arm read
  126-152° and "forward", so they counted; the shoulders tilted 31-38°, the body leaned 9-14°. Counted raises in every
  earlier recording stayed within about 15-19° tilt and 8° lean; the one at 29° (A-635414C9) was a twisted diagonal reach.
- lib/interpreter/upright.ts `uprightOk`: at the target, an arm raise (forward or out to the side, one arm or both) needs
  the shoulders tilted at most `uprightTiltDeg` and the sideways lean at most `uprightLeanDeg` (form settings, from the
  Coach Lab "Arm raises: the body must stay upright", 24° and 12°). Otherwise the form fault "upright" (getFormIssue): the
  hold waits, the rep coach says `UPRIGHT_LINE` (a cue, may be a head shake), and an attempt lowered that way misses as
  failed_balance (repStateMachine `missOfForm`). Unset in recordings made before, so they replay as they ran.
- Replayed with the limits on: A-A80A615E-4 counts 2 (the 4 side bends missed for posture), A-635414C9-0d's twisted reach
  is missed, and no other counted rep in any recording changes. upright.test.ts.

## v0.136.0 — when Leena can't see the patient: say what would help, skip with an apology, try again at the end

- Run A-A80A615E (the owner: "as the user moved back and they tried to do side bends, pose tracker seems to leave the
  user body.. failed session"; then: "when Leena is not able to guide the person, we have no guidance to user for
  lighting, repositioning or even skipping the exercise"). In Side Bend Right, leaning toward a dark table in a dark
  top, the tracker put the down arm and the hip on the table's edge (the video shows it). The person check took the bent
  skeleton for someone else and asked a "stranger" to raise a hand, again and again, with only the patient in the room;
  nothing counted for 100 s and nobody told the patient what to change. Brightness at set-up was good (88-90).
- lib/session/seeWatch.ts `SeeWatch` (pure), run on every frame in useInferenceLoop with the signals the recordings keep
  (placed, reps open, not paused). A frame is bad when the person check slipped (unsure, nobody else in view), two or more
  of the exercise's own points are faint inside the picture (`neededForSlug`: the shoulders, hips and working arm; a
  side bend's reaching arm; side on, the better-seen leg), or the torso jumped against the patient's own (a whole-body
  size change, stepping back, doesn't count; the shoulder span is measured tilt-proof for side bends). A quarter of
  10 s bad is trouble; it ends after 10 s almost clear.
- After `tipAfterMs` of trouble, one tip for the measured cause (`TIP_LINES`: the stray points off to the patient's
  right or left: step away from that side; a dark picture: a light; small in the picture: step closer; else more light
  and a plain wall), at most `maxTips`, 15 s apart, each a different cause; "That's better…" once it clears. After
  `skipAfterMs` lost in the exercise: `skipLine` (sorry), the exercise is skipped (not marked done) and, with
  `seeRetryAtEnd`, added once more to the end of the queue (useSessionQueue `appendItem`; `retryLine` as it starts; its
  results row is the retry's own). Never another exercise in its place. Each tip and skip is an adaptation
  (`cant_see`), and lib/review/alerts.ts flags "Skipped: couldn't see" (attention) or "Hard to see the patient" (set-up).
- Coach Lab, "When Leena can't see the patient": tip after 8 s, at most 2 tips, skip after 45 s, retry at the end on.
- lib/people/personLock.ts: a SLIP. The patient followed alone, and the one person still in view stops fitting (nobody
  left the picture or came in): the reps still pause, but no hand is asked for (`slipping`, event "slip").
- Before the first side bend Leena asks for an arm's length of clear space each side, away from tables (`SPACE_LINE`).
- Swept across all 104 recordings: tips only where the tracker really lost the patient (A-A80A615E-6 side bend: "step
  away from what's on your right" at 79 s; two other genuine slips), none in clean runs, no skips. seeWatch.test.ts
  replays A-A80A615E-6 when present.

## v0.137.0 — unfinished protocols close themselves after the clinic's number of days

- The owner: "for the protocols that are left in patient portal unfinished or partially done, how can we close those
  protocols"; then: "make it a setting on number of days, so that each clinic can adjust it. For now default to 2 days".
  Until now an unfinished protocol stayed on the patient's to-do list until the physio pressed Mark completed.
- lib/session/outcome.ts `isOverdue`: started (under way, paused, or finished early) and untouched for the clinic's
  `closeUnfinishedDays` (Coach Lab, group "Patient portal", 1-30, default 2) since its last activity
  (progress.updated_at). Never started stays to do. lib/session/closeOverdue.ts writes it (status completed,
  pause_reason "closed_unfinished", outcome "closed_unfinished") whenever the patient portal, the session link or the
  admin loads the session, so no scheduled job and no schema change.
- What it looks like: the portal moves it from To do to the history as "Not finished in time · X of Y exercises done";
  the admin badge reads "Not finished in time" with the last activity; opened again it is a repeat when the physio
  allows repeats (lib/session/repeats.ts), else "This session has closed, as it wasn't finished in time". Results stay.
  Continue (RESUME_DAYS, 7) only lasts until it closes.

## v0.138.0 — the set-up check: can the camera measure this patient here?

- The owner (run A-76586AA2): "I don't think the purpose of calibration is what it is supposed to be. It is supposed to
  be able to confirm that person is positioned properly, all body parts are visible that is required by the exercise,
  as the person moves their arm side, up, etc, nothing is being cut from the camera, same for the feet. environment is
  safe etc. … Calibration should be a setting in the control panel itself". In that run "calibration" was a range check
  per arm ("That's your comfortable range today") plus a body scan, said over the placement voice, 81 s before the first
  rep. Step 1 of 3 ("Build the split"); then the silent baseline (step 2) and posture words that follow the posture (3).
- lib/conductor/goals/setupCheck.ts `SetupCheckGoal` (id SCAN, so it runs in the station scan's slot): once per position
  (station). A still look (`LOOK_MS`): every needed body point seen (ScanQuality), too dark, bright light behind them
  (`lighting` bright, or `glare` ≥ GLARE_SHARE, now passed in `SessionState.scan.lighting`), clothing that blends in (all
  points found only faintly in good light), the feet in the picture where the position needs them (lower body or a
  standing station). Then, for arm positions, the sweep: "reach both arms up high… out wide… and back down"; a hand or
  elbow at the picture's edge while reaching is cut off (top: step back; picture left = the patient's right hand: move
  to your left). The first problem gets one fix line (`FIX_LINES`), then that part again, `retries` times; then it carries
  on: "I'll do my best with what I can see". Never longer than `budgetMs`. Nothing about range is measured or said.
  Its lines wait for the voice (maxWaitMs, not urgent). Tested in setupCheck.test.ts with the real voice simulator.
- SessionRunner: with `setupCheckOn` it opens instead of the ScanGoal, and the range check (`reachDue`, the reach start,
  the arm re-check) is off; a re-check after a change runs the set-up check again. The beam animation only with
  `bodyScanOn`. The result is logged (SETUP CHECK) and, when something was fixed or left, kept as an adaptation
  (`setup_check`, action fixed / caveat); lib/review/alerts.ts flags a caveat as "Set-up not ideal" (set-up).
- Coach Lab, "Set-up check": on, arm sweep, feet, lighting, clothing (and its confidence, 0.7), fixes before carrying on
  (1), at most 30 s, and "What Leena's AI look should also check": the first free-text setting (kind "text",
  `maxLength`, `cleanText`; a textarea in the admin). The look route (app/api/coach/look) reads it on the server from the
  session's clinic and adds it to the prompt (lib/vision/prompt.ts `lookSystemWith`); never from the browser. The look
  advises; the measurements decide.

## v0.139.0 — the set-up check, step 1b: the room first, the legs, and points that stay on the body

- The owner: "position the person, make sure all the environment is right, lighting conditions are good, no weird light
  is coming from the back … move their hands all the way up, left, ask them to move their feet so you can see the whole
  body … once all the calibration is done, then we know that the body, like the measurement points are fully attached
  to the body properly and the environment is safe".
- The room first (lib/conductor/goals/setupCheck.ts, phase `env`): with the look on (`lookExpected`), the check waits for
  Leena's AI look at the placed patient (`SessionState.scan.lookBusy` = VisionWatch.inFlight; at most ENV_WAIT_MS 10 s,
  or ENV_START_MS 1.5 s when none is sent), and the look's remark goes to the check (`remark`, from lookFor in
  SessionRunner) and is said before anything is asked of the body. Later remarks go the usual way.
- The legs (leg positions, Coach Lab `setupLegsOn`): "lift one foot a little off the floor, then the other" (standing:
  "one heel, then the other"): each ankle rises LIFT (0.08) shin lengths above where it rested in the look; an ankle at
  the bottom edge is the feet fix.
- The points stay on the body (`setupTrackingOn`, lib/session/trackCheck.ts `TrackCheck`) through the arm sweep or the leg
  lift: no bone longer than a real one against the trunk (MAX_BONE; shrinking is normal in a flat picture and doesn't
  count), left and right not swapped, fewer than JUMPS (5) leaps of ≥ 15% of the picture faster than 4 widths a second.
  Fix line: a plain wall behind them and more light (`tracking_arms` / `tracking_legs`). Tuned on the 104 recordings
  in 8-s windows: 2.3% of windows elsewhere (mostly in runs with trouble), 21% in A-A80A615E, the run where the tracker
  left the patient's body (trackCheck.test.ts pins < 4% and > 12% when the recordings are present).
- The arm sweep now ends once the arms are back down (or 1.5 s after out wide), so a hand cut off at full stretch counts.
- The SETUP CHECK log line carries the tracking findings.

## v0.140.0 — run A-C6F01AAD's fixes, and the rule for starting every exercise

- The owner (run A-C6F01AAD): "still says 2 then 5 feet separately … calibration was a mess … she did not even say
  exercise is starting or what exercise … out of camera and she said welcome back lovely to see you again … the rep is
  already done and she is still counting 3 2 1"; then: "after calibration and prior to start of any exercise coach
  should tell that now we are starting this exercise and explain the exercise and use the proper name and simple name
  … this needs to be a well defined rule".
- The exercise announcement (lib/coaching/announce.ts `announceLine`, Coach Lab `announceOn`, on): every exercise's
  intro, after its set-up check, is "Let's start with exercise 1 of 12 / Now exercise N of 12 / Last one…: <simple
  name>, that's <proper name>. <how, one sentence>. Hold it N seconds, then come back slowly. N times.", then the
  physio's note or today's aim; built by the rule, never by the AI (useCoachingBrain `introAnnounce` replaces the AI's
  intro text). Logged as "Exercise announcement".
- The set-up check: the light is a problem only when it costs the points (visibility not good, or mean confidence under
  LIGHT_SCORE 0.8): a white kitchen wall blown out with every point at full confidence had her asking to close the
  curtains, then she ran out of time. The 30 s runs from the body check, not the wait for the room's look.
- The opening's "Perfect, I can see you clearly." is left out when the set-up check runs (`opening.setupCheck`): it was
  said, then "Let me check I can see you properly".
- The guide's demonstration waits for the set-up check (its clock held while `scanHeld()`): "Watch me first" was dropped
  under the check and "And slowly down." came out alone afterwards. It now follows the announcement.
- "Back after away" for the brain only after BACK_AFTER_MS (20 s) out of view: 3.5 s out gave "Welcome back! Lovely to
  see you again."
- The hold count: the browser voice starts a word 115-575 ms after it is asked, so "1" was heard after the rep had
  counted and the line ran to 4.4 s. Each number is now asked early by the voice's measured delay (`lagMs`, a running
  average, `nextLag`; countdown.ts `beatAt(k, lag)`), timed once "Hold" is heard, so "1" is heard as the hold ends.
- "2.5 metres" is said "2 and a half metres" (setupPlan `distanceWords`), and the browser voice's sentence chunks
  (forSpeech `speechChunks`) never split at a decimal point: "about 2." and "5 metres (about 8 feet)" were said apart.

## v0.141.0 — the whole-start replay, and what it found

- The owner: "it is getting annoying that no meaningful progress is being made" (fixes broke other parts of the start,
  and the faults were found in live tests). lib/testing/startReplay.ts `replayStart` plays a recording's frames, on
  one clock, through what runs at an exercise's start in the session: placement, the set-up check (opened when first
  placed, once per position; the AI look out LOOK_BUSY_MS), the opening (external, `announce`), the announcement, the
  guide's demonstration (held while the check runs), the rep machine (held until the reps open, and while placement is
  lost), the hold count beat by beat as `sayBeats` times it, and "back" (lib/session/backWatch.ts, moved out of
  SessionRunner so both use it). Every line goes through the real voice director with a browser-like voice (each
  sentence after a 115-575 ms delay, CPS 14). `transcript` writes it out; `startCheck` judges it on top of the session
  check: talked_over, contradiction, placed_line_during_check, no_announcement / reps_before_announcement /
  rep_before_announcement / announced_twice, demo_during_check, count_after_hold, light_false_alarm,
  back_after_short_absence, number_split, slow_start (placed to reps open over START_BUDGET_MS).
- startReplay.test.ts runs every saved recording (skipped without them; recordings and transcripts are never committed:
  `START_TRANSCRIPTS=<folder>` writes them, lib/testing/transcripts/ is ignored) and the rules on made-up timelines.
  On v0.140.0 it failed 41 of 96 starts (no announcement) and 11 (count after the hold); it passes all of them now.
- What it found, fixed: (1) a patient already moving when the opening reached the intro never heard the announcement
  (v0.109.1's shortcut skipped it). With `announceOn`, the opening's `announce` asks for it and holds the reps until it
  is heard (at most ANNOUNCE_WAIT_MS 4 s), and the screen no longer stops the announcement when they move. (2) The
  count's "1", aimed at the hold's very end, was heard after it whenever the voice's delay ran above its average: the
  numbers are now spaced so the last is heard END_LEAD_MS (300 ms) before the end (`beatAt(k, lag, n)`). (3) The set-up
  check's "All set" and fix lines waited only 5 s behind the sweep's long line and were dropped: they wait
  CLOSE_WAIT_MS (12 s).
- Limits: the patient does what they did live (old recordings never do the sweep, so the check runs to its time limit);
  it cannot judge how natural it sounds; the voice is a model of the browser's.

## The session spec (docs/SESSION_SPEC.md), checked in code

- The owner agreed what a good session is (docs/SESSION_SPEC.md: principles, brain or reflex, rules R1-R16, the
  decisions on the open questions, example scripts). Build against it: a change that affects what the patient hears
  is judged by its rules, and a new complaint becomes a new rule there.
- lib/testing/specRules.ts holds the rules in code (`SPEC_RULES`: target, how checked, met or not today) and maps each
  replay or session check to its rule (`CHECK_RULE`). startReplay.test.ts is a ratchet: a met rule failing on any
  recording fails the test; a not-met rule that passes on every recording must be marked met. It prints the rule
  table on each run. New checks: `announcement_long` (R7, 12 s) and `setup_check_long` (R13, 30 s).
- Status when written (103 recorded starts): R2, R4-R6, R8, R10-R12 met; R7 not met (10 of 103 pass: the
  announcement runs about 14 s); R13 not met (98 of 103: up to 37 s with the room's look and the closing line);
  R1, R3, R9, R14-R16 not checked by the replay yet.
- Decisions that become settings (not built yet): rest between exercises per protocol, the returning-patient start
  time per patient, form tips per Coach Lab.

## v0.142.0: the announcement and the set-up check within the spec (R7, R13)

- R7 (announcement 12 s or less): `announceLine` (lib/coaching/announce.ts) is shorter: "Exercise 1 of 12: Left Arm Out,
  that's shoulder abduction. Left arm out to the side, to shoulder height. Six times, holding for 3 seconds." The
  proper name (`PROPER_SHORT`) is said only the first time the patient does the exercise (`firstTime`, from
  `patientHistory`; the owner's decision); the dose is one sentence; slugs with "alternat" are always both sides.
  announce.test.ts checks every known exercise fits in ANNOUNCE_MAX_MS with the replay's voice model.
- R13 (set-up check 30 s or less): the time limit now runs from the check's start (the wait for the room's look
  included), keeping CLOSE_RESERVE_MS (6.5 s) for the line still playing and the closing line; a fix is asked only with
  FIX_ROOM_MS (13 s) left to act on it, else it is noted for the physio. So with the 30 s default a problem found by
  the sweep is usually noted, not fixed. caveats() says "not_seen" when time ran out before any look.
- Replay: R7 103/103 (was 10), R13 103/103 (was 98); both marked met. R13's 5 s for a returning patient comes with
  step 2 (the baseline).

## v0.143.0: step 2, a returning patient in the same scene is checked quietly (R13, R1)

- The set-up memory (lib/setup/setupMemory.ts) now keeps each position's set-up check result with its body
  (`StationMemory.check`, `MemoryRecorder.checked`, written by SessionRunner's `noteSetupCheck`). `knownScene` gives
  last session's body at a position where that check passed with nothing left for the physio.
- SetupCheckGoal's `known` option (SessionRunner passes `knownScene(lastSetup, station)` when the Coach Lab's
  `setupQuietOn`, default on): phase `quiet` says nothing, looks for QUIET_MS (2.5 s) as the full check's look does
  (points seen, light, feet), and compares the body with last time's (`differences`: size, facing, posture). The same:
  done, no line (`report().quiet`). Different, a problem, a room remark from the AI look, or no steady body by
  QUIET_MAX_MS: CHANGED_LINE ("Things look a little different today. Let me check I can see you properly.") and the
  full check, within the same time limit (`report().changed` says why).
- The replay plays each first start again as a returning patient (`StartOptions.returning`: "same" uses the body as
  placed in that recording, "changed" the same body further away; the announcement drops the proper name). Checks: a
  quiet check 5 s or less (`setup_check_long`, R13), placed to reps open 8 s or less (`slow_return`, R1's app part).
  33 of 38 first starts are quiet (one had points not seen; four recordings end first), opening about 3 s after
  placing. R1 itself (camera on to reps open, 20 s) is checked live: the recordings are first sessions, where placing
  took 8-115 s.

## v0.144.0: the rep count (docs/SESSION_SPEC.md, decisions)

- After each counted rep Leena says its number, at most three words (lib/coaching/repCount.ts `repCountLine`): for six,
  "One." "Good, two." "Three." "Four, two more." "Five, last one." "Six, well done." Praise (Good, Lovely, Nice in turn)
  falls every 2 or 3 reps (`praiseDue`: 2, 4, 7, 9…) or on a really good rep ("Great, three.": `isGoodRep`, at least
  GOOD_MARGIN_DEG past every earlier counted rep in the set, in the exercise's direction). Near the end "two more" and
  "last one" take praise's place. Numbers up to twenty are words.
- SessionRunner passes `count` to `coachingBrain.onRepCompleted` when the Coach Lab's `repCountOn` (default on); off,
  the old `getImmediateRepCue` lines ("Good form on the first one", "Halfway there", "One more"). The exercise's own
  `successVariants` are not used with the count (they can run past three words). An AI note can still ride on it.

## v0.145.0: the demonstration for new exercises only (docs/SESSION_SPEC.md, decisions)

- lib/coaching/demoRule.ts `demoDue(history, now, awayDays)`: shown the first time the patient does an exercise, or
  after `demoAwayDays` (Coach Lab, default 21) away; else not, with the reason (logged as DEMO once per exercise).
- SessionRunner's `demoLead()` gives the guide's clock a DEMO_CYCLE_S head start before the first rep of a familiar
  exercise (the four places that read `ghostReadyStartRef` for the guide: the narration, the "recently active" hold,
  the figure's animation and its viewing angle). So the figure waits at rest and says nothing, and its existing repeat
  after a long pause (and the brain's "demonstrate again") still shows it to a patient who doesn't start.
- Coach Lab `demoNewOnlyOn` (default on): off, every exercise is demonstrated first, as before.
- The replay's returning starts have no demonstration (startReplay.test.ts checks it).

## v0.146.0: fixes from the run on 2026-12-22 (A-C6F01AAD, v0.144.0: "worse than it has ever been")

- The set-up check (setupCheck.ts): v0.142.0's time limit ran from the check's start, so the wait for the room's look
  (5 s) and the look's line (6 s) left the sweep 2 s after its line, then "All set" with the arms still up. Now the
  limit runs from the check's first line (`spokeAt`; the silent wait has its own ENV_WAIT_MS), the sweep is asked only
  with SWEEP_ROOM_MS left and is never cut once asked, and a movement part not seen (`swept` false) is a caveat
  (no_sweep / no_legs), never "All set". With the 30 s default, a fix leaves no time for the sweep: it is noted.
  The start's safety net for it (startBudget.ts HOLD_LIMIT_MS.scan) is 45 s, above the wait and the check together.
- The arms left up made the person lock flicker (1, 2, 3 people), and each flicker dropped the hold: six restarts in
  8 s, each saying the count. A doubt now pauses the reps only after UNSURE_GRACE_MS (1 s, personLock.ts).
- The hold is "Hold." alone by default (Coach Lab `holdNumbersOn` off; HOLD_WORD, said once per attempt within
  HOLD_RESAY_MS): the browser voice's "Hold… 3… 2… 1." ran 1.5 s past every hold, was cut before "1", and the rep's
  number followed ("…2…" "One."). The rep count is the only number.
- The replay: the voice's delay is the run's measured 150-900 ms (was 115-575); R13 is measured from the first line;
  `sweep: true` adds a patient who sweeps when asked (`sweepPose`, smooth), and startReplay.test.ts checks each arm
  position's first start with one: the sweep asked and never cut without a fix, "All set" only with nothing left
  (24 of 30 all set, about 26 s). The replay models the word-only hold (`holdNumbers`).
- Not fixed here: the opening greeting ran 44 s; "And again" after every rep.

## v0.147.0: no rep numbers (the owner, after the run on 2026-12-22)

- "It says hold, then instead of 3, 2, 1 just says 1 … and sometimes you hear 1 while the other rep has started": the
  rep count (v0.144.0) right after "Hold." sounded like a broken countdown, and the browser voice (about 2 s for even
  "One.") was still saying it as the next lift began (in the log: "One." ended at 120.1 s, the arm rising again then).
  The owner chose no rep numbers.
- repCount.ts: `repWordsLine` ("Down." as a hold ends, the last rep "Down. Well done."; a rep without a hold gets praise
  every 2 or 3, "Last one.", "Well done.", else nothing) and `holdWords` (the hold's 3 s of quiet carry the rest: "Good,
  hold." every 2 or 3 reps, "Last one, hold."; holds under HOLD_WORDS_MS just "Hold."). Coach Lab `repCountOn` (now
  off by default) brings the numbers back. The screen shows the count; a silent rep's panel says "n of m".
- setVoice.ts: the next lift ("lifting") stops a rep line still playing (spec R4 allows a cut by the patient starting).
- The replay: each rep's line (`repline`, its length from `shortLineMs`: 1.2 s plus the words at CPS, fitted to the
  run) and each lift (`lift`); a line the lift beats is dropped, one still playing is cut. New spec rule R17
  (`rep_line_late`: more than 0.5 s into the next lift) is met on every recording. Over the 103 recordings, 67 of 393
  rep lines are cut by the next lift (109 with numbers).

## v0.148.0: Leena sits only when she has seen them sitting (the run on 2026-12-22)

- The patient stood all session while Leena's figure sat: framed head to hips, the set-up couldn't read the posture and
  took "seated" as the default for exercises done either way (setup.ts), and her figure followed that choice. Now
  `coachSits` (useFramingIntelligence.ts): what is seen (the legs, or any of Leena's looks), then a posture the exercise
  requires, then the patient's answer, then a choice the set-up saw (`choiceSeen`); nothing known, she stands.
- Every look reports a posture; `postureSeen` takes it as seen (logged POSTURE), not only the stand question's look.
- "Sit back a little, so I can see your right hand." (said to a patient standing) is "Move back a little, …".
- The End button, the end dialog's choices and the stop button are logged (SESSION): the last two runs ended as
  "Finish now" with nothing in the log to say how.

## v0.149.0: a wrong movement held is named, and named again (the owner, after the run on 2026-12-22)

- "In the one arm raise, user lifts both arms or does wrong exercise … and keep holding it in a wrong position, leena
  keeps waiting." In the run: Arm Out lifted in front to 170° at 215 s; the playbook had wrong_move in charge in 0.3 s,
  the rep coach had its line ready 0.7 s later, and the nudge dropped it ("none" while holding, nudge.ts). The rep coach
  had already marked it said (pathCued) so it never came again that lift: 11 s of silence, then the rep failed and a
  generic tip.
- nudge.ts: the wrong movement itself (`WRONG_MOVE_TAGS`: wrongArm, wrongWay, plane, otherUp, held) is named even in a
  hold; a bent elbow or a lean still waits. A line the nudge holds back is `retract`ed (repCoach.ts) and may come again.
- repCoach.ts: a wrong-way lift still held is reminded every HELD_REMIND_MS (5 s), at most HELD_REMINDERS (2) a lift,
  shorter (`heldPathLine`: "Out to the side, please. Lower your arm and start again."), always in words (kind "held",
  `ALWAYS_SAY`). Both arms (or legs) up on a one-side exercise is named as it is held (kind "otherUp": "Just your left
  arm. Rest your right arm down.", every 5 s while it lasts); before, only the rep's failure at the hold's end spoke.
- SessionRunner: these play over a hold (`whileHeld`, any phase for a wrong-way lift: it won't count however it ends).

## v0.150.0: calibration in two steps (the owner: "simplify it and explain to me what you're proposing")

- The objective (the owner): every body part the protocol needs is in the picture, and stays there and on the body as the
  patient moves, so the exercises can be measured with confidence. Before, the screen turned green with only the first
  exercise's joints in view (stepping back was enough), and the set-up check noticed "hands cut off at the top" and then
  said "I'll do my best" and went on (a 30 s limit, a fix asked only with 13 s left).
- Step 1, getting into position (`CALIBRATION.fullBody`, the Coach Lab's `fullBodyOn`, default on; positionCoach.ts):
  every exercise is placed with the whole body, head to feet, and every measurement point seen (`fullBodyPoints`: head,
  hips, knees, feet, and facing the camera the other arm); placement.ts's `missingPoints` holds it, and Leena names the
  part ("I can't see your feet. Move back a little, or tilt the camera, until I can."). On the camera, a checklist
  (`bodyParts`, `PartChips`): Head, Hands, Hips, Knees, Feet, each green once seen.
- Step 2, one movement (setupCheck.ts `tune.simple`): "Raise both arms up high, then lower them." (a leg position:
  "Straighten one leg out in front of you, then lower it."). A hand out of the picture, the points leaving the body, or no
  movement: the fix in one line, then "Try again: …", up to `calibTries` (3) times, the wording changed each time (the
  voice drops a line said word for word again: `STILL_LINES`, "Still not quite."), no time limit. Clean: "Good, I can see
  you clearly." Not after the tries: `limitLine`, what she can't measure ("I still can't see your hands at the top, so I'll
  measure your arm lifts as far up as I can see."). No look at the room, light or clothing; no "All set".
- The movement is asked once per session for each limb (`calibMovedRef`): a later position only needs the whole body in
  the picture. A returning patient in the same scene is still checked quietly.
- The replay's calibration pass (startReplay.test.ts): only 5 of the 35 first arm starts had the whole body in view, so
  most past set-ups (head to hips) will now be asked to step back or tilt the camera; those 5 went through clean, the
  movement in 9.9 s at most.

## v0.151.0: Leena shows the movement when the patient waits (the run on 2026-12-23)

- Both Arms Raise: the patient waited 90 s for Leena to show the movement; she kept saying "lift both arms" (and the
  brain's "Let me show you once more") with her figure still. It moved only when the patient got up and walked out of
  view. The first showing was skipped (done 6 times before, `demoDue`), so the figure waits IDLE_BEFORE_REPEAT_S (8 s) and
  then demonstrates; but the wait is held while the patient moves, and "moves" was any change over 1.5° between frames
  (repCoach `lastActivityMs`): the tracking's wobble with the arms at rest (18-31°, start line 38°) held it the whole time.
- lib/coaching/demoHold.ts `demoHeldByMovement`: a movement holds the demonstration only while it is a real try (an arm at
  DEMO_HOLD_SHARE, 85%, of the start line or past it), or a wrong arm or wrong way being corrected.
- The brain's demonstrate_again now shows it in full even when the first showing was skipped (`demoSkipRef.skip = false`).

## v0.152.0: side-on legs, and the wrong number of limbs named (the full run on 2026-12-24)

- Sit to Stand (side on): "I can't see your knees and your feet" for two minutes with the patient in full view, and the
  session ended there. v0.150.0's whole-body rule asked for both knees and both feet; side on, the far leg is hidden
  behind the near one. `missingPoints(…, sideOn)` and `bodyParts(…, sideOn)`: side on, a pair (hips, knees, feet) is
  seen when either of its points is (placement.ts passes `setup.view === "side"`).
- Both-sides exercises lifted with one limb: "Lift both arms together." was proposed every time and dropped ("its
  moment passed": a cue only in lifting and top, and the one arm was seen once the hold started). Kind "both" is now a
  correction (setVoice `repCueOf`), in any phase, over the hold (`whileHeld`), always in words (nudge `ALWAYS_SAY`,
  `WRONG_MOVE_TAGS`), every 4 s while it lasts.
- One-side exercises lifted with both: "Just your left arm. Rest your right arm down." was said and then cut within a
  second by the next attempt's "Hold." (setVoice: a correction about the last attempt stops when the next hold starts),
  with both arms still up. A correction about a wrong movement still held (`whileHeld`) is no longer stopped.

## v0.153.0: forgiveness when facing the camera (the owner, after the full run on 2026-12-24)

- Side Bend Right lost its placement four times in 30 s ("Turn to face the screen.") while the patient leaned. Facing
  was judged by the shoulders' level span over the torso (over 0.5); leaning tilts the shoulders, and a 40° lean cuts
  the level part by a quarter, so a lean read as turning away. The owner: "there has to be some forgiveness on calibration
  applied to all the exercises as not possible for person to be perfectly facing straight".
- positionCoach.ts: facing is judged by the shoulders' real distance (`facingRatio`), which a lean or tilt doesn't shrink
  (side on is still judged by the level span, so side-on placement is unchanged on the replay). Once placed
  (`assessPosition(…, { placed })`, from placement.ts `tracker.isLocked()`), every exercise has more room to turn:
  facing holds down to FACING_PLACED (0.36, placing needs FACING_TO_PLACE 0.5), side on up to SIDE_ON_PLACED (0.62, placing
  needs SIDE_ON_BELOW 0.5). Turned right away still loses the placement.

## v0.154.0: Leena stands up in the Sit to Stand demonstration (the run on 2026-12-26)

- Leena kept starting to get up from her chair and sinking back for a minute while the patient sat and waited; she
  stood up only once the patient did. v0.151.0's demonstration hold (`demoHeldByMovement`) counts a movement as a real
  try at 85% of the start line. Sitting reads 90-113 on the stand score and its start line is 100, so the seated patient
  restarted her demonstration on every frame.
- Exercises with fixed lines (rulebook `calibration.kind === "none"`: sit to stand, knee straightening, side bends) now
  need a try DEMO_HOLD_PAST_START (35%) of the way from the start line to the target (Sit to Stand: 124.5). Arm
  exercises are unchanged.

## Streamlining step 1: one file per movement (docs/NEW_EXERCISE.md; no version, nothing changes for testers)

- Each movement is one file in lib/exercises/movements/ (shoulderFlexion, shoulderAbduction, kneeExtension, sideBend,
  sitToStand), listed in the registry (`REGISTRY`, movements/index.ts). Types are in movements/types.ts, shared words
  in movements/shared.ts. lib/exercises/rulebook.ts builds `RULEBOOK` and `MOVEMENTS` from the registry and keeps
  every function it had, so nothing that reads it changed.
- New parts of a definition: `kind` (`rep` today; `speed` and `timed` planned for boxing and single-leg balance) and
  `camera` (view, whether the physio may change it, posture, coverage, reach). movements.test.ts checks each `camera`
  against what positionCoach.ts `setupOf` really uses, for every exercise name, posture and camera choice.
- Adding a movement starts with its file and a line in `REGISTRY`. Step 2 moves the name checks onto the registry.
- Step 2a (the review screens): each movement's `review` part says which angles the review draws and reads
  (`angles`), a miss's short words on the coach readout (`missWords`) and in a clinician's words (`clinical`, where
  they differ from the general wording). angleSet.ts, coachReadout.ts and clinicalDetail.ts read it (and
  angleSet's `workedSides` takes the side from the registry) instead of checking the exercise's name. Their output was
  compared with the old code for every exercise name and miss: identical.
- Step 2b (the brief and precautions): each movement's `brief` part says how a stretch target is put in words
  (`stretch`: height, straight_leg, lean, or null for none, which also turns a knee's encourage under 90 into 180 minus
  it) and the precaution it takes (`precaution`: the saved key, kept as `side_bend`, and the right and left features its
  ceiling reads). brief.ts (`stretchFor`, `stretchWords`, `ceilingWords`) and precautions.ts (`movementOfSlug`,
  `ceilingReading`) read it. Compared with the old code: identical for every exercise in exercise_templates; only an
  unknown name starting with "shoulder" now gets the general words instead of a height.
- Step 2c (names, tips, coaching spec, Library rows): each movement's `names` part holds its clinical name and region
  (clinicalNames.ts), its coaching spec key (saved, kept as `side_bend`) and Library name (coachingSpec.ts `specKeyOf`,
  `SPEC_KEY_NAME`), the patient's tips after a miss where they differ from the general ones (patientSummary.ts `tipFor`)
  and the Library's coverage rows (coverage.ts `rowsFor`; "pair" and "pair?" pick one_side or other_arm by side).
  Compared with the old code: identical for every exercise in exercise_templates.
- Step 2d (what the AI coach is told, sessionLedger.ts): each movement's `ai` part holds a miss in a physio's words
  where it differs from the general wording (`explain`, read by `explainFailure`) and how to say the target
  (`targetLine(slug, target)`: arm height, the knee in plain words, standing up fully, the side bend's way). Compared
  with the old code for every exercise, miss and target: identical.
- Step 2e (the inference loop, goals, portal, mobility, norms): useInferenceLoop.ts gives the debug timeline and the
  observation buffer the counter's own angle (`output.activeMetricValue`) instead of working it out again from the
  name (that copy read the elbow for knee straightening, the hip's height for sit to stand and nothing for side bends;
  only the debug timeline's "metric=" showed it). Each movement's `measure` part (`angle`: arm, knee_interior, trunk or
  posture; `restDeg`; `norms`) is read by goals.ts (`goalSlugOk`, `isKnee`), portal.ts (`reachPct`) and
  referenceValues.ts (`movementOf`); mobility.ts `choosesPosture` reads `camera.posture === "prescribed"`. Compared
  with the old code for every exercise: identical.
- Step 2f (session plan, Library video, guide phase, brain limits): `camera` gained `centered` (the whole body is the
  one side: sit to stand's "center", checked against positionSetupFor) and `seatedNote` (the plan's note when the
  patient can't stand: side bends). sessionPlan.ts (`planItemFor`, `planSession`), videoOverlay.ts (`angleJoints`, from
  `review.angles`), guidePhase.ts (any `reach` "stand_up") and SessionRunner's brain limits (no target for a posture)
  read them. Compared with the old code for every exercise, camera choice and mobility: identical. Left for step 3:
  SessionRunner's guide-figure choices; left as they are: sideBendFlow.ts (the side bend's own flow), seatedGuard.ts,
  positioningSpec.ts, captureScripts.ts and the admin page.

## v0.155.0 — the wrong side caught by the way the body points; no "just your left leg" from the hidden leg; moving on when tries keep not counting

- The run on 2026-12-27 (the owner: "For the knee extensions, it failed … could not read the left leg movement and
  accepted the right leg movements … We also need to figure out how can we manage these kinds of situation where coach
  is not able to accept the exercise and user keep trying"). Replaying Left Leg Straighten (A-C6F01AAD-9h):
  - After Right Leg Straighten the patient stayed with their right side to the camera. The quiet set-up check said "all
    set, the same as last time" and the reps opened for 20 s; the side scores (3.4 against 4.0) were under the 0.45 gap
    `wrong_side` needs. When it finally fired ("Turn around…"), the patient stood, turned and sat again.
  - Turned the right way, the left knee read about 10° less straight than the right had (135-145° against 150°), so
    nearly every try fell just short; the tries were a second each, so the struggle rule (2.5 s stall) fired twice and
    never moved on. About 60 tries missed and 4 counted in 4.5 minutes, then the owner ended the session.
  - "Just your left leg. Rest your right leg down." six times with the right leg down: side on, the hidden right knee
    read 118-138 whenever the left straightened.
- lib/positioning/positionCoach.ts `facingSideOf`: side on, the nose (`FACING_NOSE` 0.15 torso off the shoulders' middle)
  and, seated, the knees (`FACING_KNEES` 0.5 off the hips' middle) point the way the patient faces: raw camera high x
  with the right side to it, low x with the left. When that says the other side (and the two don't disagree) it is
  `wrong_side`, placed or not, whatever the scores. Over all 103 recordings: the 20 s in 9h, and 7 stray frames in one
  other set (not enough to lose placement). positionCoach.test.ts flips a seated body (fails on the old code).
- lib/coaching/repCoach.ts `oppositeHidden`: SessionRunner sets it for one-leg extensions (filmed side on, the other leg
  behind); then "both up" (`otherUp`) isn't judged from the far leg. The other leg alone up still is. repCoach.test.ts.
- lib/session/noCountWatch.ts `NoCountWatch` (pure), run in useInferenceLoop with the see watch's reps-open signal:
  misses since the last counted rep and the time open since then. One tip at `tipMisses` ("Let's slow it right down. Go
  as far as you comfortably can, and hold it there for me."); a skip at `skipMisses` with `skipOpenMs` open, or
  `hardMisses` with 40 s open (quick misses). The skip goes through the see skip's path in SessionRunner (not marked
  done; with "Try a skipped exercise once more at the end", appended once, `noCountRetryLine` as it starts:
  `seeSkipRef.why`). Words that blame nobody (`noCountSkipLine`: "That's alright, we've given … a good try"). Each tip
  and skip is an adaptation (`no_count`, with the best reading and the target); lib/review/alerts.ts flags "Moved on:
  tries didn't count" (attention), asking the physio to check the video: target too high, or the camera angle.
- Coach Lab, "When tries keep not counting": tip after 5 misses, move on after 8 misses with 75 s trying, or 15 quick
  misses (with 40 s). Over the 103 recordings: only 9h moves on (at 108 s, not 280 s); tips in six other sets.
- Not changed: the knee's target or how it is measured. The owner: the left knee was straightened properly. The camera
  read a straight knee at about 140-150° on both legs (the right scraped past 150, the left, turned more towards the
  camera, read 5-10° lower): the 2D angle under-reads a leg pointing partly at the lens. A 2D correction (the shin's
  true drop from its length at rest) failed on the recordings: the tracked shin changes length by 30-40%. Next: the knee
  angle from the 3D world points, recorded and logged beside the 2D one before it counts.
- The run's 16 newer recordings (later runs of A-C6F01AAD) are not in the replay set yet: three general replay checks
  fail on them on the old code too (FallWatch, the start sweep, the 5b default expectation); they need a look of their own.

## v0.156.0 — the knee angle from the 3D points, logged and recorded beside the 2D one

- The run on 2026-12-27 (v0.155.0): the owner's left knee, straightened fully, read 135-150° from the picture, turned
  partly towards the camera; the right, turned less, scraped past the 150° target. A 2D correction failed (the tracked
  shin changes length by 30-40%), so the 3D world points come first, without changing what counts.
- lib/biomechanics/world3d.ts `knee3D`/`knees3D`: the interior angle at each knee from BlazePose keypoints3D (hip, knee,
  ankle; null under score 0.5). knee3d.test.ts turns the same leg 0-60° and reads the same angle.
- useInferenceLoop: `getKnee3D` now and `getKnee3DPeak` (each side's highest from leaving "ready" to the rep's result).
  The TRACE line adds `knee3d=right/left`; in knee exercises each REP line adds "3D knee peak right …, left … (2D peak …)".
- Recordings: each row adds the two 3D knees after the arms (lib/testing/recording.ts; older rows decode as null,
  `DecodedFrame.knee3d`), so the next leg session can be replayed against them.
- Next, after a session with the leg exercises: if a straight knee reads about 170-180° in 3D whichever way the patient
  is turned, the knee exercises count from it.
- Step 4 (the pretend patient and the checklist): lib/testing/pretendPatient.ts `PRETEND`, a Record over every
  Movement (a new movement doesn't build without its entry): the template values, the body at a value of its measure
  (lib/testing/poses.ts builders; sit to stand blends seated into standing, 0..1), rest, a good peak, a short one, and
  the other limb. `pretendSet`/`pretendPlay` play a still start then reps through lib/testing/replay.ts.
  lib/exercises/movements/checklist.test.ts runs every slug in the registry: built with a camera set-up and a guide;
  three good reps count three with no misses; a short try doesn't count and is missed for a reason the movement has
  words for (both-sides exercises say failed_bilateral_participation); a cut hold is failed_hold; the other limb doesn't
  count. Test-only: the bodies stay out of the app. `KNOWN_GAPS` lists what it found, checked to still be so: Sit to
  Stand's half stand is neither counted nor missed (nothing is said).

## v0.157.0 — Arm Raise Right and Left (alternating), the first exercise added the streamlined way

- The owner's request (27 Dec): "alternate flexion - raise arms one after another". `shoulder_flexion_alternating`,
  "Arm Raise Right and Left": the right arm forward and up, held, lowered, then the left, in turn; 6 reps = 3 each arm,
  the one-arm raise's values (counts at 110°, aims for 160°, holds 2 s), facing the camera (camera_position front) so
  both arms are seen, standing or seated. Template: supabase/migrations/20270104000000_arm_raise_alternating.sql.
- Alternating is now any movement's, not the side bend's alone. A movement with `slugs.alternating` gives `alternate`
  (lib/exercises/movements/types.ts: `first`, `describe(side)`, `switchLine(to)`). lib/exercises/sideBendFlow.ts
  `isAlternating` reads the registry (`sideOf(slug) === "alternating"`); `SideBendFlow` switches side for every
  alternating exercise (side, the movement's metric for that side, target, description: `pointTo`), and keeps its
  easing (lean target, arm over the head) for side bends only. useInferenceLoop runs it for side bends and any
  alternating exercise; the replay always did. `switchLine(to, slug)`: "Now your left arm." / "Now lean to your left.".
- buildSessionPrescription: the alternating raise is the right arm's exercise with its own id, description and framing.
  Words: SessionRunner's requirement lines, announce.ts (proper name "shoulder flexion, right and left in turn"; "One
  arm up in front, then the other"), the AI coach's target line.
- The checklist (checklist.test.ts) gained three checks for every alternating exercise: four good reps in turn count
  four with the switches in order; the same side twice doesn't count the second; the movement says where it starts.
  The pretend patient raises the arms facing the camera for it, right first.

## v0.158.0 — Bicep Curl (right and left), the pilot new movement

- The owner's pilot for adding exercises after the streamlining. lib/exercises/movements/elbowFlexion.ts:
  `elbow_flexion_right`/`_left`, "Bicep Curl". Side on, standing or sitting tall with the arm hanging; elbow flexion =
  180 - the elbow's interior angle (`rightElbowFlexionDeg`, getMetricValue), 0 straight, so it rises like every lift.
  Fixed lines (`curl` in buildSessionPrescription: start 40% of the target, finish 30%, at least 20°), counts at 100°,
  aims for 140°, holds 2 s, 8 reps; body swing (maxTorsoLeanDeg 15) is failed_balance. Right and left only: a both-arms
  curl would need its own together-check (getBilateralParticipationOk reads the shoulders).
- Template: supabase/migrations/20270105000000_bicep_curl.sql (adds `elbow_flexion` to the exercise type check).
- Made general: positionCoach `setupOf` falls back to the movement's `camera` (Reach gains "curl"); the movement's
  `cues.higher/slower/down` are the rep coach's lines (`lineOf`); one `Figure` type (movements/guide.ts). The figure
  draws a curl arm (exampleCard `curlArm`) with the target line from the elbow; the review screens read the elbow
  (`review.angles` kind "elbow"); the demo narrator, announce.ts and SessionRunner have its words; the watch list lists
  it under trunk lean, rushing and short hold. The pretend patient's `curlSide` body (lib/testing/poses.ts).
- docs/NEW_EXERCISE.md lists what the pilot still edited by hand outside the movement file, for step 5.
- Step 5 (the template generated from the definition, and the curl pilot's hand edits moved into the movement file):
  movement files may carry `readings` (an angle the general code doesn't read: `getMetricValue` and `featureKeysFor`
  fall back to it), `prescribe` (its own exercise: buildSessionPrescription calls it before its switch), `words`
  (SessionRunner's requirement and position lines, announce.ts `properName`/`announceLine`, demoNarrator for a figure
  it doesn't list) and `templates` (its exercise_templates rows). lib/brief/watchFor.ts adds each movement to the
  items its faults name. The bicep curl's code now lives in elbowFlexion.ts alone (its edits elsewhere removed); the
  alternating raise's template is in shoulderFlexion.ts. lib/exercises/movements/templateSql.ts writes the migration
  from `templates` (`templateRows`, `insertSql`, `templateSql`, `exerciseTypes`: the type check keeps the legacy types and
  adds each movement's), run by scripts/template-sql.ts (vite-node); the generated rows matched the live rows of all
  three new templates field for field. The pretend patient is played with the file's template rows when it has them
  (`templateOf`). The checklist checks each part reaches the app. docs/NEW_EXERCISE.md has the recipe.

## v0.158.1 — the Exercise Library shows the bicep curls

- The owner couldn't see Right and Left Bicep Curl in the Exercise Library: they were in the database, but the
  library's grouped view (app/admin/page.tsx) only showed the types in `TYPE_ORDER`, and `elbow_flexion` wasn't
  there. It is now (with its label and icon in `EXERCISE_TYPE_META`, and in `ExerciseType`), and any type not in
  `TYPE_ORDER` is shown after it, so a new movement's templates can't be hidden that way again.

## v0.159.0 — arm exercises place on head to hips

- The owner's curl run on 2026-12-28 (A-0CE95CA1): "lots of issues positioning … too finicky especially for right".
  The Coach Lab's whole-body setting (`CALIBRATION.fullBody`, step 1) asked every exercise for the knees and feet;
  standing side on they kept slipping out of the picture's bottom, so Right Bicep Curl took 19.5 s to place and lost
  its placement twice mid-set (20.5 s and 5 s: "I can't see your knees", "…so I can see your feet"), each slip also
  restarting "Hold still". The owner's choice: arms need head to hips.
- positionCoach.ts `fullBodyPoints(view, coverage)`: an upper-body exercise (the arm raises, arm out, the curl) needs the
  head, hips (and the other arm facing the camera); side bends, knee and sit-to-stand exercises keep the knees and
  feet. `positionSetupFor` keeps such an exercise's coverage `upper_body`; `bodyParts` lists only Head, Hands and Hips
  for it (useFramingIntelligence passes the coverage); `softBottom` covers every upper-body exercise (the curl's reach
  is `curl`, so the feet could still stop it once placed).
- Replayed on the owner's recordings (time to place, before -> after): Right Bicep Curl 19.3 -> 6.0 s; the
  alternating raise's tries 23.1 -> 7.6, 31.1 -> 18.5, 15.0 -> 6.3 s; no knee or feet issues left on the arm exercises.
  placementRecordings.test.ts keeps the curl's (skipped without the recording).
- The turn towards the screen (the owner: patients turn to see it): measured on the same run, the patient stood
  0.1-0.3 (shoulder span over torso) through both curls, well inside the limits (0.5 to place, about 40° of turn; 0.62
  once placed, about 50°), so they are unchanged: more turn bends the curl's flat reading. The 3D elbow angle would
  not mind the turn, but it read 15-20° under the side-on reading at the top of the curl, so it waits for a goniometer
  check, like the 3D knee.
- Found by replaying the owner's new recordings: the alternating raise's and the curl's announcements ran 12.6-13.7 s
  (R7: at most 12 s). Shorter: "Right arm up in front, then left, in turn." (announce.ts) and "Elbow by your side, curl
  your hand to your shoulder." (elbowFlexion.ts `words.how`; the side is in the name). The checklist now holds every
  exercise's longest announcement to 11 s at 15 characters a second.
- startReplay.ts R2 (`slow_start`) counts only the time the patient was placed (A-DEB0A357-0c: placed, then out of the
  picture for 35 s). startReplay.test.ts: the sweep floor is 75% (was 80%): two of the new checks rightly ended not all
  set (never settled; hands out of the top). The calibration replay's word filter is `turn on a light` (it caught the
  simple calibration's own tracking fix line, "…more light in front of you, would help.").
- calibration.test.ts step 1: the arm exercise needs head, hips and the other arm; a knee exercise the knees and feet.

## v0.160.0 — Both Arms Bicep Curl

- The owner, after the curl run on 2026-12-28: "we need to add bilateral bicep curls where user curls both arms at the
  same time". `elbow_flexion_bilateral` ("Both Arms Bicep Curl"), all in elbowFlexion.ts (the step 5 recipe): side on,
  either side towards the camera, upper body.
- Side on, the far arm hides behind the body: in the owner's side-on curls its shoulder, elbow and wrist were all seen
  in 1-2% of frames (0% on the left). So `bilateralElbowFlexionDeg` reads the lower of the two arms when both are seen
  and the near arm otherwise, and the both-sides check judges a side only when it is seen: the movement's new `pair`
  (types.ts; getBilateralParticipationOk uses it before the arm-elevation default, which barely moves in a curl). One
  arm curling while the other is seen hanging is missed (`failed_bilateral_participation`, "Curl both hands up
  together."). A version facing the camera, where both arms are seen, waits for the 3D elbow angle's goniometer check.
- The template was the generator's first new one: supabase/migrations/20270106000000_bicep_curl_both.sql (the right and
  left rows are already there and are skipped). Pretend patient: poses.ts `curlBoth`. bilateralCurl.test.ts.

## v0.161.0 — The move lab (Leena's skeleton, PR B)

- docs/LEENA_SKELETON.md step B. The owner, 28 Dec 2026: build the move lab and don't hard-code moves; keep it simple,
  test it, then go on; the stick figure stays as the fall back. Coach Lab now ends with the Move lab
  (components/admin/MoveLab.tsx): the stick figure turned with a slider, a slider per joint held inside `LIMITS`, key
  poses on a timeline (add, delete, time), Play (loops), Mirror / Copy right to left / Reset, Save (download and the
  JSON box) and Load (box or file). The draft is kept in the browser (`rehably.moveLab.draft`). Nothing in sessions
  changes yet.
- lib/pose/moves.ts (pure): `Move` (JSON: `v`, `name`, `posture`, `keys` `{ at, pose }`, `plant`), `ANGLES` (the
  sliders), `poseAt` (eased, looped), key editing, `toJSON` / `fromJSON` (clamped, unknown fields dropped).
- Remaking today's six figures in the lab (scripts/remake-figures.cjs drives its page) found two gaps, now in the lab:
  where the hips are (`pelvis` sliders) and "Feet stay planted" (`plant`, skeleton.ts `plantLegs`: two-bone inverse
  kinematics from the side) for sit to stand; and a floor under the first key's feet with a chair for seated moves
  (stickFigure `chair`). The six moves are in lib/pose/library/*.json (library.test.ts).
- Browser check: `node scripts/move-lab-check.cjs` against `next dev -p 3123` (page `/dev/move-lab`, not served in
  production; Coach Lab needs a signed-in physio).
- Known for C: the trunk tilts rigidly from the hips (today's drawing curves the spine in a side bend); side-to-side
  hip shifts slide the feet (planting is front-to-back only).

## v0.161.1 — Leena drawn from moves (Leena's skeleton, PR C)

- docs/LEENA_SKELETON.md step C. The guide figure's body (both looks and the stick figure) now comes from the move
  library and the skeleton: lib/pose/figurePose.ts takes the figure's one number (`armDeg`) and sets the driven joint
  exactly, carrying the rest of the body the same share of the way from the move's first key to its peak (`FOLLOW`: which
  joint each figure follows; the side bend's reaching arm leads, `lead`). exampleCard.ts takes shoulders, hips, head,
  arms, legs, toes and the waist from `pointsOf` when `fromMoves` is set; Leena's own gestures (wave, point, cheer,
  talking hands, the chair) keep their arms until PR D.
- Coach Lab → Guide figure → "Draw the guide from moves (new)" (`guideFromMoves`, on by default; off is the old drawing,
  the owner's fall back). Passed by SessionRunner's guide panel and the Coach Lab preview.
- Comparing old and new (page `/dev/figure-sheet?yaw=0|35|90`, not served in production) found the side bend's spine:
  the skeleton now curves it (`TOP_CURVE`: the shoulder line turns 1.5 times the hips-to-neck tilt; `waist` bows out, and
  the torso is drawn through it). The side bend's arms and sit to stand's half-way hips were corrected in the lab
  (scripts/remake-figures.cjs). Left as they are: no sideways hip shift in a standing side bend, and seated, the bend-side
  hand hangs beside the chair instead of resting on the lap; the seated knee extension's foot points up with the shin.

## v0.161.2 — Leena's own gestures from moves (Leena's skeleton, PR D)

- docs/LEENA_SKELETON.md step D. Leena's wave (and the "no, no" wag, the same move mirrored onto the other arm), her
  point toward the camera picture, the cheer (claps, then arms up) and her talking hands are moves made in the move lab
  (lib/pose/library/gesture-*.json, made by scripts/remake-figures.cjs). Their timing stays in lib/coach/leena.ts;
  lib/pose/gesturePose.ts says which keys each timing value blends between (`GESTURES`) and keeps the old order of which
  gesture wins. The head shake, the cheer's hop and the chair sliding in stay in the drawing.
- Behind the same Coach Lab switch (`guideFromMoves`). Her avatar (CoachAvatar, LeenaCanvas) now follows it too, through
  `setGuideFromMoves` beside `setCoach` in SessionRunner (leena.ts `GUIDE_FROM_MOVES`).
- Compared old and new on `/dev/figure-sheet?gestures=1&yaw=0|35`: they match. The forearm comes up slightly later at
  the start of a wave, and seated with nothing to do her hands rest on her lap (the seated rest pose).

## v0.162.0 — Knee Raise (standing hip flexion), right and left

- docs/NEW_EXERCISE.md item 2 and docs/LEENA_SKELETON.md step E. lib/exercises/movements/hipFlexion.ts: standing, side
  on, whole body, one leg at a time (the leg nearer the camera), fixed lines (a rep starts at 40% of the target and ends
  back under 30%); target 80 (the thigh nearly level). Faults: too low, leaning back to lift it (maxTorsoLeanDeg 15), a
  short hold; rushing coached. Slugs `hip_flexion_right`/`_left` ("Right/Left Knee Raise").
- The new reading: `rightHipAngleDeg`/`leftHipAngleDeg` (shoulder-hip-knee on the same side, extractMovementFeatures),
  and the metrics `right/leftHipFlexionDeg` = 180 minus it (the file's `readings`). Review screens and the Library video
  show the hip (`review.angles.kind` "hip").
- Leena's figure "raise" is the first made only in the move lab (lib/pose/library/knee-raise.json, figurePose `raise`):
  it has no hand-drawn version, so it is drawn from its move even with "Draw the guide from moves" off.
- Template migration supabase/migrations/20270107000000_knee_raise.sql (generated by scripts/template-sql.ts).
- Not yet: seated (starts at 90, needs its own lines), left and right in turn (side on, the far hip is hidden),
  marching (the `rhythm` kind, designed in docs/NEW_EXERCISE.md).

## v0.162.1 — Alternating exercises: a miss is tried again on the same side

- Run A-38ECBED2 (the owner, 29 Dec: "leena could not figure out alternating side bends, keep getting confused"). The
  alternating flow switched sides after every attempt, counted or missed, while Leena's correction for a miss asked for
  the same side again ("Reach your right arm up and over your head as you lean"): the patient redid that side and heard
  "Other way!" four times; 1 rep counted in two minutes, and the session was ended.
- lib/exercises/sideBendFlow.ts: a missed attempt on an alternating exercise is tried again on the same side (`retry`
  event, logged); the side switches after a counted rep, or after `MISSES_TO_SWITCH` (2) misses in a row on one side,
  said as `moveOnLine` ("Let's leave that side for now. Now lean to your right."). Side bends and Arm Raise Right and Left.
- lib/coaching/repCoach.ts: `SWITCH_GRACE_MS` (3 s) after the side changes before "wrong way" or "wrong arm" is judged,
  so the switch line is heard first (it was cut off within a second).
- SessionRunner: the set-up watch reads "at rest" on a side bend only when upright (within `UPRIGHT_DEG` 8°): leaning
  the other way read as at rest, and the head over to one side as "You're turned to one side" (twice in that run).

## v0.163.0 — Leena's spine bends as a curve

- The owner, 29 Dec: "I thought that with the joints model it will look more flexible, especially with the spine, but I
  really didn't see a huge difference." Drawn from moves, her torso was a straight wedge tipping over, the hips still,
  the reaching arm almost straight; at the library's 15° target she hardly leaned.
- lib/pose/skeleton.ts: the spine is `SPINE_SEGS` (4) segments, each turned a little more than the one under it (an even
  C, the top `TOP_CURVE` 2 x the bend, was 1.5), scaled to end at the neck, so the hips-to-neck line (what the camera
  measures) keeps the bend's angle. `BodyPoints.spine`; the waist is its middle. The head turns 1.5 x (eyes nearer level).
- lib/pose/exampleCard.ts: the torso is drawn along the spine's curve (a smooth line through its points, edges along its
  own normal). lib/pose/stickFigure.ts draws the spine's segments.
- The side bend move, remade in the lab (scripts/remake-figures.cjs): 28° at the peak (was 20), the hips shifting out
  the other way 0.1 with the legs angled 4° so the feet stay put, the reaching arm's elbow 50 (arcing over the head), the
  other hand down the side of the leg. Seated, the hips stay on the chair (figurePose `posture`).
- /dev/figure-sheet?only=bend shows one figure's rows, and a 15° side bend row.

## v0.164.0 — Celebration sounds

- The owner, 29 Dec: "do the cheapest option that does not need any special credits. If you can have a few different
  files so that each exercise feels different in terms of achievements… we can always add more files as we go".
- scripts/make-celebrations.mjs synthesises the sounds (filtered noise claps, bells, marimba, brass, plucks, a drum
  roll; seeded, so it remakes the same files): no AI, no recordings, no cost. public/sounds/celebrate/ holds seven WAVs
  (about 1.4 MB), each timed to `cheerAt`: four claps as Leena's hands meet (0, 0.375, 0.75, 1.125 s), a flourish as her
  arms go up (1.5 s).
- lib/coach/celebrations.ts lists them by achievement: `set` (five, in turn, never the same twice running), `perfect`
  (no missed reps in the set: a fanfare), `final` (the session's last exercise: a grand finale); `achievementOf`,
  `pickCelebration` (an achievement with no files borrows the next one down). A new file is dropped in the folder and
  listed there.
- lib/voice/celebrate.ts plays it on an <audio> element, eased down to 35% while Leena talks. Coach Lab, Voice:
  "Celebration sounds" (on) and "Celebration volume" (60%). The log says which played and why (CHEER).
- /dev/celebrations lists every sound with a player (served on the live site, to listen to them).

## v0.164.1 — Arm raises: no "no" for going high

- The owner, 29 Dec: "when user is doing flexion and they raise their hand very high, why does coach says no? Why force
  them to bring it down? Users were confused as they thought they can go higher and stretch more." Run A-38ECBED2: at
  148-157° the sideways reading (0 in front, 90 out to the side) jumped to 81-100° on genuine forward raises: an arm
  pointing at the ceiling has no front or side. Leena shook her head with "Bring your arm in front of you" seven times,
  and three high reps were missed for form. Going higher than the target was never meant to be wrong.
- lib/interpreter/formSettings.ts: `OVERHEAD_DEG` (125) and `sidewaysAtTop`: the sideways limit at the top is judged
  only below that height. Used by the form check (movementInterpreter), Leena's cue (RepCoach's wrongPlane) and the
  guide's turn. A real side raise is still caught on the way up (liftPath.ts), where the two lifts read far apart.
- Replays: five recordings judged differently, every one a high forward raise now counted or missed for its real reason
  (recordings.test.ts EXPECT, wholeSessionBaseline.json).

## v0.165.0 — Hip rotation, and the cross-body knee raise move

- The owner, 29 Dec (a picture of a standing cross-body knee raise, hands behind the head): "can Leena do this kind of
  motion?" then "add hip rotation and build the move". Leena could do most of it; the shin couldn't turn about the thigh.
- lib/pose/skeleton.ts: `hipER` (rotation out, negative in; limits -35..45), the knee's bend and the foot turned about the
  thigh as the shoulder's rotation turns the elbow's (`about(leg.n, leg.u, ...)`): turned out, a bent knee's foot comes in
  toward the other leg. A move lab slider ("Hip rotation out (−in)"), reset with the legs when a move changes posture.
- lib/pose/library/cross-knee-raise.json, made in the lab (scripts/remake-figures.cjs): hands behind the head (shoulders
  out 125, rotated out 90, elbows 140), then the right knee up (hip 100, knee 110) and across (hip across 20, turned out
  10), the trunk turning 15 and bending 8 toward it; the knee down, then the arms. A move only, no exercise yet.
- exampleCard `pose`: draws any pose from the skeleton, with no exercise highlight. /dev/figure-sheet?move=cross-knee-raise
  shows it through time from three sides.
- Then (the owner: "Are you sure Leena is able to rotate the elbow and hip and move towards the hip as it is lifted up?
  Have you tested the full range of motion?"): no, it hadn't been. A sweep showed hip rotation sound, the hands about
  15 cm off the head, and the elbow unable to come within 40 cm of the knee: her lean hinges at the hips with the back
  straight. Added `trunk.curl` (−20..60): the spine rounds forward segment by segment, in the body's own frame (turned,
  the shoulders stay level), the neck where the curled spine ends; the lean is unchanged. Slider "Spine curl forward
  (−arch back)". The move lab's elbow-to-knee.json (standing elbow to knee): curl 50, turn 40, side 10, lean 10, the
  knee at 110 and the left elbow brought forward (shoulder forward 90), found by searching her limits: the elbow 9 cm
  from the knee at the joints (more side bend reached 7.6 cm but folded her over sideways from the front).
- lib/pose/rangeOfMotion.test.ts: every joint minimum to maximum (standing and seated), past a limit holding, rotations
  sweeping the chord they should with the upper bone still, 1000 random mixed poses, every bone its length throughout,
  the curl's frame, and the reaches the two moves need (elbow to knee, knee up and across, hands by the head).

## v0.165.1 — The alternating side bend can be finished, its side changes are heard, and an honest ending

- The owner, 29 Dec (run A-38ECBED2, continued): "Leena could not finish the alternating side bends. It skipped it …
  at the end the side bends came back, leena understanding of left and right was messed up … It abruptly ended the
  session. It should say that she is still having difficulty so lets end the session now and physio will investigate."
- Can't-see skip (lib/session/seeWatch.ts `seeSpecFor`): the alternating side bend required both arms; the arm hanging by
  the side reads faintly, so 300-700 frames were "bad" and it was skipped twice (tracking 96% sure, reps counting).
  Either arm is now enough there (`eitherArm`). Upper-body exercises filmed side on (the curls) are watched side on (the
  near arm, the better-seen side enough, no shoulder squash), which gave false "more light" tips. Replayed over every
  recording: tips 13 -> 1, only those exercises changed.
- The side change heard (lib/conductor/setVoice.ts `keep`): "Now lean to your left" was replaced by "Let's go again", and
  the move-on line after two misses was dropped as the next lean began, so the patient kept leaning the old way and was
  told "Other way!". The switch line is now ranked with praise, kept against newer lines (a word or two goes in front),
  not dropped or cut by the next lean, and said at any moment but the hold.
- The ending (lib/session/closing.ts `closingLine`): an exercise still undone after its retry is said plainly ("I still
  couldn't get … working properly for you today, so let's end the session here … I'll let your physio know"), in place
  of the fixed celebration; its own apology had been cut as the session closed.
- Not changed, for the owner to decide: the side bend's arm-over-head check. The run's video shows the arm arched over
  the head on the "missed" reps (hand 0.25-0.38 torso lengths over the nose, 0.20-0.27 past it toward the lean), but the
  owner's own v0.124.0 run (A-C6F01AAD-6), judged then "not proper over the head", looks the same.

## v0.166.0 — Graded reps and the live target (docs/GRADED_REPS.md, step 2)

- The owner, 29-30 Dec: "It cannot be a yes or no … coach should encourage … and then from there maybe even dynamically
  drop the level … if they're able to push themselves higher … readjust it … and increase it to go higher."
- lib/coaching/grade.ts `GradeWatch` (pure; after the rep machine in the loop and the replay): each try graded on height
  and hold, full / partial / not yet (a miss for form, balance, the other arm or both arms: "form", unchanged). A
  partial try (a height or hold miss above the floor) counts (`partialCounts`): the rep state is turned into a counted
  rep in the frame it was judged. The live target drops after `dropAfter` short tries to just under them, rises to just
  under the height they held when they go past it, steps up after `raiseAfter` steady reps (never above what they've
  held, less the margin), never below the floor or above the goal, not raised while reps shrink; a change waits until
  the rep is over. Holds the same way (to 5% of the goal's time under what they held). "beyond": past a lowered target
  mid-rep (for step 3's words).
- With grading on, lib/coaching/struggle.ts's mid-lift lowering uses grading's floor with no limit of two; only stalls
  under the floor count as struggles (breather, fewer reps, moving on).
- Settings: Coach Lab group "Meeting the patient where they are" (gradeOn, on by default, and ten numbers), carried in
  each exercise's form settings (`gradeOn`, `grade`), kept in recordings (old ones replay as they ran: off), previewed by
  Try on recordings (partial tries counted, live target lowered / raised). SessionRunner logs GRADE lines and keeps each
  live-target move for the physio (adaptations "ease" / "encourage_more").
- Over 106 saved recordings with grading on: 528 -> 538 reps; one recording one fewer (its last try, after the target
  rose to a level held earlier). Not yet: side bends, sit to stand, alternating exercises, form graded partial, words.

## v0.167.0 — Leena's words for graded reps (docs/GRADED_REPS.md, step 3)

- The owner, 30 Dec: "coach should encourage … oh, that's okay, you know what, great that you're trying … there you go,
  you can do it." lib/coaching/gradeWords.ts `GradeWords` picks the words for lib/coaching/grade.ts's events, one per
  exercise: a partial rep counted, "That one counts" (or "Nearly there") after the usual praise, on the first and every
  `gradeTellEvery`th; the live target dropping, "That's okay, it's great that you're trying. Let's aim for about here for
  now" (holds: "a little shorter"), at rest and kept until said; past it mid-lift, "There you go! Higher (Straighter)
  than before"; rising, "You can do it!" / "See if you can go a touch higher", and "That's the full movement. Brilliant."
  at the goal; `gradeNotYetReassure` tries under the floor in a row, "That's okay. Just go as far as is comfortable".
  Never "no" (height and hold misses never had a head shake).
- SessionRunner: the praise lines wait for the rep's own praise (onRepCompleted, later in the same frame) and join it
  (`gradeAfterRepRef`), so the count's praise doesn't replace them; logged as GRADE "Says". Lines made ahead
  (GRADE_LINES) with grading on. Settings (Coach Lab, voice only): gradeTellPartial, gradeTellEvery, gradeSayMoves,
  gradeNotYetReassure.

## v0.167.1 — the curl starts from the arm hanging (the owner's Test 001)
- The owner, 30 Dec: "when Leena switched to third one, somehow the user was resting their arm and elbow on their lap
  and it counted it. It also did not explain properly what the exercise is." An arm resting bent on the lap reads about
  70°, past the curl's 40° start line: the rep counter took it as a curl under way, the struggle rule eased the target to
  just under it, and a rep counted without moving; the opening took the same reading as "the patient started" and cut
  the intro.
- lib/session/scanHold.ts: rest-first (`restFirstApplies`) covers elbow flexion as well as the knee: a curl starts only
  after the arm is seen below the start line, with its own words (`restFirstLine`: "Before we start, let your arm hang
  straight down by your side"). A rest seen while held counts for 5 s for the curl (`restRecentMs`, the knee keeps
  1.2 s: A-0CE95CA1-1 curled again as the words ended). `RestFirst.moving()`: for the curl (`restNeedsMove`), the stall watch
  may let rest-first go only while the limb moves (MOVING_DEG 10 in MOVING_MS 3 s), so a still arm on the lap isn't a
  patient trying; not for the knee, whose patients hold a straight leg still while trying (A-C6F01AAD).
- SessionRunner `startedNow`: for a movement that starts from rest, "the patient started" needs the joint seen below the
  start line in this exercise first, so a bent resting arm doesn't cut the intro.
- lib/coaching/grade.ts: a try short of the live target is held for the time it stayed within NEAR_PEAK_DEG 8° of its
  peak (`nearPeakMs`), and needs the hold floor like any other (the rep's grade is its lowest criterion). Before, any
  short try above the floor counted, held or not (Test 001: an arm flicked to 93° and back counted, "held 0 s of 2 s").
  Over the recordings as they ran: no change except Test 001's curl (6 reps to its 4 real curls). With grading on:
  544 -> 550 reps (551 before), 16 partial counted (36 before), the rest held near their peak under 1.2 s.
- `fatigued` caps each peak at the goal: Test 001's first arm raise went to 139° of 110°, so every later rep looked tired
  and the eased target never rose again, even after a full 127° rep. Now it rises (to 102.6°). Raises over the
  recordings 12 -> 20, no rep count changed.

## v0.167.2 — every exercise demonstrated again; Both Arms Bicep Curl not offered (the owner's Test 002)
- The owner, 30 Dec: "coach took forever to show what the exercise is, there is also no rotation so that user can see
  exactly what is needed". Since v0.145.0 the guide demonstrated only exercises new to the patient (`demoNewOnlyOn`, on),
  so a tester doing them daily never saw a demonstration or the guide turning (the log: "no first demonstration (done 7
  times before)"). The default is now off: the guide demonstrates every exercise first, every session. The Coach Lab
  switch still turns the new-only rule back on (the clinic's saved settings didn't hold it, so the default applies).
- lib/library/notReady.ts `NOT_READY`, `isReady`: exercises the protocol builder can't pick until the coach can check
  them, each with its reason. Both Arms Bicep Curl: side on the far arm hides behind the body, and Test 002 counted six
  one-arm curls as full. Old protocols and sessions still name it.
- Not fixed here (Test 002): telling the left leg from the right side on (the tracker labels the leg nearest the camera
  "right"; every counted rep read the right knee at 140-150° with full confidence, so the wrong-leg check had nothing to
  catch), and the knee set-up's 98 s. Next: an angled view, checked on recordings first.

## v0.167.3 — the guide turns on side-on exercises; a curl with the wrong arm is named (the owner's Test 003)
- The owner, 30 Dec: "Coach did not correct, wave hand, rotate to show the proper extension. Right arm curl … coach again
  did not rotate to show, neither she corrected when wrong arm was lifted." The walk-round only ever existed for the
  forward arm raise (`yaw: "orbit"`); knee extension, the curl, sit to stand and the knee raise were fixed side on.
- lib/session/guideFrame.ts `turnedYaw`: a one-side movement with a fixed side-on view (TURN_MIN_FIXED 60° and more,
  not both sides) starts each showing nearly facing the patient (TURN_FROM_DEG 25°), so the side that moves is plain, and
  turns side on over TURN_S 2.8 s (the rise and into the hold); between showings and during reps it walks up to
  TURN_SWING_DEG 35° off side on with the orbit's rhythm (side on when the orbit is off). Checked on the figure sheet.
- lib/coaching/peakHold.ts: a one-arm curl's far arm, side on, is hidden while it hangs and flickers while it curls.
  `farElbowFlexion` reads its bend only with the hand up near the shoulder (wrist no more than FAR_DROP_MAX 0.35 torso
  lengths below it: a hand resting on the lap, seated, reads 80-126° bent but 0.42+ below), `PeakHold` keeps its highest
  reading over FAR_ARM_HOLD_MS 1.5 s, and repCoach `oppositeLiftDeg` (FAR_CURL_DEG 60) judges it on that angle alone (no
  learned rest). Words: `wrongCurlLine`, then the mirror line; the head shake comes with them. Only the wrong arm alone
  is called (`oppositeHidden`), not "both up". On the recordings: Test 003's three left curls are named (7, 15.6, 27 s),
  Test 002's left curls at 62-70 s too (no rep counted there, the right hand down), nothing in Test 001 (hand on the lap)
  or the four other one-arm curls.
- Still open: the left knee from the right, side on (both knees read straight together when one lifts, Test 003
  right/left 146.6/141.7°): Test 004 with the patient turned halfway, checked on its recording before anything is built.

## Engine step 1 — the behaviour contract (31 Dec; no version: nothing changes on screen)
- The owner, after Test 003: "we keep fixing things that should have been done by now as part of the delivery engine";
  the audit (docs/EXERCISE_AUDIT.md) showed why: each coach behaviour was built for whichever exercise last failed.
- lib/coaching/limbChecks.ts `coachChecks(slug, side)`: which checks run (the other limb and how it's read, far limb
  hidden, one side only, wrong way, wrong plane, straight arm, upright), from the movement file, where SessionRunner
  worked them out inline by name (limbChecks.test.ts keeps the old answers). `shakeFaults`: the head-shake faults.
- Every movement file declares `behaviours` (types.ts `BEHAVIOUR_KEYS`: demo, turn, wrongSide, bothTogether, gesture,
  restFirst, graded, camera) per kind of side: works (with proof: live, recordings, tests), unreliable, missing or n/a,
  with a reason short of works (helpers in behaviourHelpers.ts).
- lib/exercises/behaviours.ts `built` works each one out from the code the session runs (guideYaw, coachChecks,
  restFirstApplies, gradeApplies, COACH_DEFAULTS.demoNewOnlyOn); behaviours.test.ts fails when a declaration and the
  code disagree, and when docs/EXERCISE_MATRIX.md isn't what `npm run matrix` writes. Checked by planting false claims
  (the knee raise's wrong leg, the arm out's turn) and v0.145's default: each failed.
- lib/library/notReady.ts `MUST_HAVES` (empty: the owner's choice to make) and `whyNotReady`: the builder holds back an
  exercise missing a must-have, saying why.
- Next: the mistake recordings (the owner records each deliberate mistake once per exercise; each becomes a permanent
  test and turns its cell's proof into recordings), and set-up time budgets per exercise.

## v0.168.0 — Test 004 fixes: Sit to Stand sits, the far leg is caught (1 Jan)
- The owner's Test 004 (A-EFF2B059): "Sit to stand did not care how the exercise was done. Even slight bends while
  standing was counted"; "no correction from coach with hand and head moves for knee extensions, sit to stand".
- Sit to Stand: the tracker's seated flag comes on once the knees bend, so dips while standing (knees 134-160°, hips
  half way down) ended reps. lib/interpreter/sitDepth.ts `sitsDown`: seated also needs the hips at least SIT_SHARE (75%)
  of the way from standing to the seat seen at the start (movementInterpreter learns both heights). The hips' height is
  now smoothed to 3 decimals (it was rounded to 0.1, useless for this). Over the owner's four runs: Test 004 0 reps
  (stood once, then three dips), A-38ECBED2 0 (half sits), A-80B599BE 6 and A-AF4BADA2 5 (real sits; the sixth was a dip).
  repCoach `sitCheck`: a dip and back up without sitting says SIT_DOWN_LINE with a head shake (nudge "sitDown").
- One-leg straighten, side on: peakHold.ts `FarLegWatch`: the far knee ≥ 115° while the exercising knee ≤ 110°, for 60%
  of 2 s, drives the wrong-leg call (and its head shake). The far reading copies the near one when both are up, which is
  why it was switched off in v0.155.0. Over the twelve one-leg recordings: Test 004's deliberate wrong leg (23 s) and a
  real one in A-80B599BE-9 (47 s), nothing else (peakHold.test.ts).
- The behaviour contract made both declare it: knee one side wrongSide/gesture works (recordings), Sit to Stand gesture works.
- Side bends in Test 004: the recording, video and log show all four leans the way asked (left, right, left, right), with
  her figure leaning the same way; the owner's report of the wrong direction is still to be understood.

## v0.169.0 — side bends ease while held; no false "wrong arm" after a curl (Test 005)
- Side bends (lib/exercises/sideBendFlow.ts `LIVE_*`): a lean held steady short of the target (no new best by 1° for
  2.5 s, at least half way, within 1° of its best) lowers that side's target to just under it there and then, so the
  hold starts; never below the 75% floor, at most `MAX_EASES` per side, shared with the ease after a miss. Leena says
  `liveEaseLine`; logged as "during the lean (held short)". Before, only a miss eased it, and a near miss (14.4 of 15)
  moved it less than `MIN_STEP`, so nothing changed while the owner held for 20 s.
- Curl far arm (peakHold.ts `farCurlHeld`): the far arm is read only while the exercising arm is down; its hold is
  cleared while the near arm curls, so a side-on right curl no longer gets "that's your left arm" as it comes down.

## v0.170.0 — Knee Raise catches the wrong leg; must-haves switched on (engine standard, step 1 of 3)
- Knee Raise, one side (limbChecks `knee_raise`, peakHold.ts `KNEE_RAISE_*`, a `FarLegWatch` on hip flexion): side on, the
  far leg comes out from behind when it lifts. The other hip at least 50° with the exercising one at most 25°, for most of
  2 s, says `wrongKneeLine` ("That's your left leg. Rest it down and lift your right knee.") with a head shake. Test 004's
  four wrong lifts (81-95°) are caught; normal reps read the far leg at most 27°, nothing called in the other three runs.
- `MUST_HAVES` = demo, wrongSide (the owner, 2 Jan: standardise delivery before adding exercises). Nothing offered is held
  back by them. "Doesn't apply" (n/a) now counts as met; it used to count as missing. Next in force: graded (after side
  bends, Sit to Stand and the alternating raise are graded), then gesture and bothTogether (after Both Legs Straight
  catches one leg). Then set-up against a time budget.

## v0.171.0 — every exercise graded; Both Legs Straight catches one leg (engine standard, step 2 of 3)
- Grading (lib/coaching/grade.ts) covers every exercise with a movement file. A movement's `grading` says how it
  differs: `target: "flow"` (side bends; alternating exercises always) grades each rep and counts partials but never
  moves the target, which SideBendFlow owns; Sit to Stand `partialCounts: false, zero: 95` grades how far up from the
  seat, and a half stand is partial but never counted. `flowOwnsTarget`, `partialMayCount`, `gradeZero`.
- Both Legs Straight, one leg only (peakHold.ts `OneLegWatch`): of the last 1.2 s of frames with both knees read, 70%
  have one knee 35° past the start line and the other 30° lower and no more than 20° past it. The old per-frame check
  wanted the lower leg under the start line; in Test 005 it sagged to 109-126° and nothing was said.
- `MUST_HAVES` = demo, wrongSide, graded, gesture: all 18 offered exercises still pass. Not yet bothTogether (Sit to
  Stand doesn't judge standing up mostly on one leg). Next: set-up against a time budget.

## v0.172.0 — faster between exercises; the gap is logged (engine standard, step 3 of 3)
- Test 005 took 18-57 s from one exercise's end to the next one's first try. Before the demo she said "Down. Well done.",
  then "Well done — exercise complete." (3.5 s), then "Perfect, I can see you clearly." (3.2 s, the patient kept in
  place), then the announcement (18-19.5 s: the browser voice, the natural voice out of credits).
- The wrap-up is left out when another exercise follows (the last exercise keeps it). "Perfect, I can see you clearly"
  isn't said when the flow kept the placement (`placeKeptRef`: the framing check resets as an exercise starts, so
  "placed now" read false).
- Every live session logs `TRANSITION <exercise>: N s from the last exercise's end to the first try (R3: at most 15 s)`,
  a warning over budget. The set-up limits already checked on every recording (R2 placed to reps open 60 s, R7
  announcement 12 s, R13 set-up check 15 s) are unchanged.

## v0.172.1 — the free voice by default
- The owner: "I don't want to add any credits, we will develop a low cost solution." The paid natural voice (OpenAI,
  `naturalVoice`) is off by default; the browser's own voice speaks, at 1.1 (0.95 made Test 005's announcements
  18-19.5 s). A clinic can still switch it on in the Coach Lab, now labelled "paid". Next: a pre-recorded line library
  made once with a free open-source voice, played first, the browser voice as the fallback.

## v0.172.2 — Test 006 fixes: facing at the last position, the build when sitting down, stand up first, retries
- Both Arms Raise (the physio left the camera either way) was the only exercise at station front#2. The plan said
  "please turn to face the camera", but an "either" exercise took side on as placed (1.5 s), and the raise was measured
  side on (the far arm hidden: "lift both arms together", "posture") until the session was given up. A station named
  front ("front", "front#2") is now done facing the camera (`planSetup`'s `station`).
- Standing, then seated side on in the same position: the build learned standing read 0.15-0.18 different seated, "not
  built like the patient", and Left Leg Straighten held its reps 52 s ("raise a hand"), then was skipped as "light". A new
  set-up in the same position (sitting down, standing up) now learns the build again (`inferenceLoop.newPosition`).
- Left Knee Raise after a seated curl: 20 s of "tilt the camera down, so I can see your feet" before "Please stand up".
  A standing exercise asks a seated patient to stand first.
- A skipped exercise tried again at the end was announced "Next, exercise 11 of 9"; now "Once more: …". Its retry line
  and the change of position are said together (the "turn to face the camera" was dropped, waited too long).

## v0.173.0 — the recorded voice (free, no service)
- The owner: "I don't want to add any credits, we will develop a low cost solution." Leena's lines are recorded once
  with Kokoro (82M, Apache 2.0, voice `af_heart`), made on our own machine, and kept as small mp3s in public/voice/
  (`<hash>.mp3`, `manifest.json`): no cost per session, no wait, the same voice on every device. Only Leena's (female)
  voice is recorded; Shawn uses the browser voice.
- lib/voice/library.ts (pure): `lineKey`, `keyHash`, `piecesOf`, `planLine`: a line plays whole if recorded, else from
  recorded pieces (sentences, and the announcement's lead-in before the colon), else the whole line goes to the other
  voice (natural if on, else the browser's): never half one voice, half the other. lib/voice/libraryEngine.ts plays the
  clips; a countdown plays recorded beat words ("Hold", "3", "2", "1") on its seconds. Lines it couldn't say are logged
  once each ("recorded voice: not recorded …"). Coach Lab `recordedVoice` (on).
- The line list: `NODE_USE_ENV_PROXY=1 npx vite-node --config vitest.config.ts scripts/voice-lines.ts` writes
  scripts/voice/lines.json (exported `…_LINE(S)` constants, the line builders, the exercise library's coaching strings,
  the announcement and watch line in pieces for every exercise, place up to 15 and dose, the opener without a name, and
  what the saved logs say was said, without AI lines, greetings or names). Then `scripts/make-voice.py --model DIR`
  records the new ones (set-up in its header; about 14 min for all 1,137). `scripts/voice-coverage.ts` reports how much
  of what the logs say was said the library covers (98% of 3,874 lines in 42 logs; the misses are AI lines and
  greetings with a name). After changing wording: run both scripts and commit public/voice. library.test.ts fails if a
  listed line has no file.
- The recorded announcement takes about 8 s (the browser voice took 18-19.5 s in Test 005).

## v0.173.1 — Sit to Stand: standing up is the movement
- Test 007 (the owner: "coach had a lot of trouble for sit and stand"): after three counted reps, standing up lost the
  placement ("Please sit down on your chair", five times, reps paused), and the build learned seated read 0.17-0.26
  different standing ("not built like the patient", three times). Once placed, `sit_down` is soft for an exercise that
  stands up (`reach: "stand_up"`); and in sit to stand the people check doesn't judge by build
  (`PersonLock.setPostureMoves`, set as each exercise starts). Three more lines recorded.

## v0.174.0 — Mini Squat (the investor demo's lower body batch, 1 of 3)
- `lib/exercises/movements/miniSquat.ts`: side on, standing, both knees; measured as knee flexion (`kneeFlexionDeg`,
  180 - hip-knee-ankle, both averaged); target 45°, hold 2 s, 8 reps; misses: not bent enough, leaning far forward,
  hold cut short. Leena's figure is a move as data (`lib/pose/library/mini-squat.json`, planted feet, hips down and
  back, arms forward; figure `squat`, drawn from the skeleton like the knee raise). Once placed, bent knees that read
  "seated" are soft (`reach: "squat"`), and the people check doesn't judge by build during it. Template:
  supabase/migrations/20270108000000_mini_squat.sql (generated). Not yet seen live.

## v0.175.0 — Standing Elbow to Knee (the full-body exercise for the investor demo)
- The owner: "a full body exercise that shows the upper and lower body motion together ... including hip rotation".
  `lib/exercises/movements/elbowToKnee.ts`: facing the camera, standing, hands behind the head; one knee up and across
  to the opposite elbow, held 2 s, back to standing tall. Right, left and alternating (right first).
- Measured as the knee-to-opposite-elbow gap in torso lengths (`rightKneeToLeftElbow`, `leftKneeToRightElbow`, in
  extractMovementFeatures and smoothMovementFeatures), turned into a score 0 (standing tall, 2.2) to 100 (touching,
  0.4) by `crossScore`; target 60 (rom_unit "normalised"). A hand dropped (the wrist below its elbow) reads far, so an
  arm hanging by the side can't count, and `handsUp` false gets "Keep your hands behind your head, elbows out wide"
  with the head shake. The other knee to the other elbow is the wrong side (`cross_knee`, `wrongCrossLine`).
- Leena's figure is the move-lab move `elbow-to-knee.json` (hip rotation, trunk turn and curl), played from the hands
  up (key 1) to knee and elbow together (key 2) (`FOLLOW.cross`, `from`). Template: 20270109000000_elbow_to_knee.sql
  (generated). Not yet seen live.

## v0.175.1 — Elbow to Knee: Leena's figure reads clearly
- Screenshots of the new figures (the owner asked for them): head-on, the lifted thigh pointed at the viewer and looked
  short, and half way the arm swung out as it blended from behind the head to the elbow at the knee. Leena is now drawn
  three-quarter on (`guide.yaw` 35), and the move has a key half way each way (the arm chosen by measurement: the hand
  stays within 0.51 torso lengths of the head all the way, was 0.63), so the figure follows keys 1 to 3 (`FOLLOW.cross`).
  The end pose is unchanged: the elbow within 0.21 torso lengths of the knee (rangeOfMotion.test.ts).
