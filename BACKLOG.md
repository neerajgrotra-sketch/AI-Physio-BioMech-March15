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

## The investor demo: what the coach must show (the owner, 2027-01-02; the measure we refer back to as the product grows)

The owner's list, in their words, with where each stood on 2 Jan 2027 (v0.173.1; see the session notes for proof):

1. **Can the coach guide the patient to do the rep.** Ready: Leena demonstrates, announces, counts and corrects; Test
   007 finished all 8 exercises. Weak: 18-45 s between exercises (R3 wants 15 s), mostly the set-up checks.
2. **Can the coach reliably detect that the patient is struggling and encourage them to meet the target, but if the
   patient continues to struggle, adjust in real time.** Built (the struggle watch, graded reps and the live target
   since v0.166-0.171, moving on after repeated struggles); proven in tests and recordings, not yet shown live on
   purpose. Next: a test protocol where the patient deliberately falls short.
3. **Does the coach show full mobility like a real human, with joints and motion that reliably show the exercises.**
   Partly: Leena's skeleton moves the shoulders, elbows, hips (with rotation), knees, trunk (lean, side, turn, curl),
   neck and pelvis, all from move-lab data. No wrists, ankles or hands; a clean figure, not a lifelike human.
4. **Rehab needs object detection (a chair or other objects): can the coach reliably deliver the exercise using the
   objects.** Not built: seated or standing is read from the body's angles; the chair itself is never seen. An object
   detector in the browser (chair, and later steps, walls, bands) is the way.
5. **Can the coach reliably show a sense of a safe environment.** Partly: whole body in view, nobody else in the
   frame, "hold on to a chair back". No check for clear space or trip hazards (builds on 4).
6. **Can it provide accurate AI-assisted session commentary for the physio.** At risk: the AI lines need Anthropic
   credits, which ran out (every call 400). The counts, misses and angles on the review screens don't depend on it.
7. **Can the physio review the sessions, add commentary, and use the sessions to refine the protocol.** To check:
   review screens and the protocol builder exist; comments on a session feeding back into the protocol need auditing.

More points are to come from the owner.

## The whole shoulder: the six movements (the physio's feedback, the owner, 2026-12-28; gap analysis, waiting on the owner's sessions)

The physio: the shoulder moves in six ways (flexion, extension, abduction, adduction, internal rotation, external
rotation), and we should show the coach can do them all. The owner runs sessions first; then we come back to this.

**What we have (v0.158.1):**

| Movement | Templates | Camera | State |
|---|---|---|---|
| Flexion (arm forward and up) | Right, Left, Both Arms Raise; Arm Raise Right and Left | side on (facing works, rougher) | tested in many sessions |
| Abduction (arm out to the side and up) | Right, Left, Both Arms Out | facing | tested in many sessions |
| Extension (arm straight back behind you) | none | — | gap |
| Adduction | none | — | gap |
| External rotation | none | — | gap |
| Internal rotation | none | — | gap |

**The gaps, easiest first:**

1. **Extension: easy, about the curl's effort.** Side on, the arm swings back behind the body. It's the same angle as
   flexion (the upper arm against the trunk), measured the other way. A new movement file (`shoulderExtension.ts`), a
   metric (`rightShoulderExtensionDeg`/`left`), the pretend body (flexionSide with a negative angle) and a figure
   (Leena's arm back). Typical range 0-50°, so a target of about 30-40°; the faults to watch are leaning forward to fake
   it and bending the elbow. Standing (a chair back is in the way when seated).
2. **Adduction: decide what the physio means first.**
   - *Lowering from out to the side* is already part of Arm Out (the way down), so on its own it adds nothing.
   - *Horizontal adduction* (arm at shoulder height, sweeping across the chest) is the usual exercise. It moves in the
     horizontal plane, towards the camera when facing it, so a flat 2D view sees it badly; it needs the 3D world
     points (as the 3D knee and elbow readings use) or a camera above. Medium effort.
   - *Adduction against a band* (pulling the arm down to the side) is a strength exercise; the angle is the same as
     abduction going down, with a different count. Easy once the physio confirms.
3. **External and internal rotation: the hardest, the most valuable.** Two ways they're done:
   - *Elbow at the side, bent to 90°, forearm forward; the hand swings out (external) or in across the tummy
     (internal).* The forearm turns in the horizontal plane, straight at the camera when facing, so 2D barely sees it.
     Needs the 3D world points (the forearm's direction from above: the angle between the forearm and straight ahead),
     checked against a goniometer on real sessions. Also needs the elbow kept at 90° and tucked in (the curl's elbow
     reading helps: the elbow angle and the elbow staying by the side are the faults).
   - *90/90: the arm out to the side at shoulder height, elbow bent 90°; the forearm turns up (external) or down
     (internal).* The forearm turns forward and back, so side on sees it well in 2D: the forearm's angle from
     horizontal. Easier to measure, but harder for older or post-surgery patients. A good first rotation to build.
   - Both need a new figure for Leena's demo (a bent arm turning) and new words; internal rotation behind the back
     (hand up the spine) is a separate, mostly clinic-only test, not for the camera.

**Shared work these need:**
- **3D world points as a reading** for movements in the horizontal plane (horizontal adduction, rotation with the
  elbow at the side). The detector already gives them (lib/pose/multiPoseDetector.ts) and the 3D knee and elbow angles
  already use them; a forearm direction and an upper-arm direction from above would be new. Validate against a
  goniometer before trusting them for scoring, as with the 3D knee.
- **A bent-arm figure** for Leena's demonstration (rotations), and an arm-back one (extension).
- Each one then follows docs/NEW_EXERCISE.md (movement file, metric, pretend body, checklist, generated template).

**Both directions in one exercise (the owner, 2026-12-28): a complete range of motion.** Protocols should be able
to have one exercise that goes both ways through the joint's full range: flexion then extension (forward and up, then
back behind), external then internal rotation (out, then in across the tummy), abduction then adduction (out to the
side, then across the body). Today every exercise moves one way from rest and back. What it needs:
- **A rep with two ends.** The measured angle goes positive one way and negative the other, from the same zero
  (flexion +, extension -; external +, internal -). The rep machine counts a rep when the patient reaches the target
  at one end and then the other end (in either order, or the order the physio sets), with a target, hold and faults
  for each end. It's like the alternating side bend (left, then right) but on one limb, through the middle.
- **Both ends must be measurable from the same camera view**: flexion-extension and 90/90 rotation are both side on,
  so they work in 2D; elbow-at-the-side rotation and abduction-adduction across the body need the 3D reading.
- **A movement file part**, like `alternate`: say `ends: { a: { metric sign, target, words }, b: { ... } }`, so
  the movement says what each end is called and what Leena says ("Forward and up… now back behind you").
- **The results and review show both ends**: the range reached each way and the total arc (e.g. 140° forward + 35°
  back = 175° of movement), against the norms for each.
- **Coaching**: cues for each end (higher at the front, further back at the back), and the switch line at the middle.
- **Protocol builder**: one exercise "Arm Forward and Back" (or "Shoulder Rotation Out and In") with targets for both
  ends, alongside the one-way exercises.
- The one-way exercises (extension alone, external rotation alone) come first, since each end is built and
  validated on its own, then combined.

**Suggested order, after the owner's sessions:** extension (easy, completes the side-on set), then 90/90 external and
internal rotation (2D, side on), then the 3D reading, then elbow-at-the-side rotation and horizontal adduction on it. Then both directions in one exercise, starting with flexion-extension (both 2D, side on).
Before building: ask the physio which adduction they mean, and which rotation position they prescribe most.

## Text on screen on or off (a patient's feedback, the owner, 2026-12-14; not a priority)

- Not everyone needs Leena's words written out. Add a switch so the patient's screen can be voice only, with Leena
  shown bigger when the text is off.
- Two switches:
  - The intro text: the greeting's caption and her speech bubbles (CoachAvatar, the positioning panel's bubble).
  - All other text on screen during the exercises: "Hold… 3… 2… 1", the instruction band, the guide's captions
    ("Reach up…", "Slowly down"), and the rep coach's lines.
- Where the switches live, still to decide:
  - per clinic, in the Coach Lab, as the default;
  - per patient (the profile's Communication section: hearing would want the text on, vision may want it bigger);
  - possibly a toggle on the session screen itself.
- Keep on regardless: the rep count, the score ring, the arm label, the pause card, and the safety cards (fall check,
  stop signal). Those are not just her words read out.
- With the text off, give her panel the room: her canvas grows into the space the bubble used.

## Direct to consumer: sign up, an AI survey, a protocol, then a physio (the owner, 2026-12-13; parked, leads first)

The owner: besides clinics, people should be able to sign up themselves. An AI-guided survey learns their goals and
designs a protocol for them, Leena coaches it, and they can upgrade to a remote physio. The first purpose is to capture
leads for our physios.

**Why now: a competitor.** RehabPal (rehabpal.ai, read 2026-12-13) sells straight to patients:
- an injury questionnaire builds a program, with real-time form correction and a program that changes each week;
- pitched at athletes, people after surgery and people with chronic pain;
- $19.99 a month (early bird $9.99), with a table comparing it to a $150-200 physio visit;
- claims it doesn't back up ("clinically proven … 90%+ functionality", "40% faster").

It has no physio in the loop. That gap is our angle: Leena, plus a real physio one tap away.

**The funnel, in phases**

1. **Leads only (first).**
   - A public page and sign-up form: name, email, region, what hurts or what they want to improve, how they heard.
   - A short AI-guided survey (Claude, one structured tool call like the plan routes).
   - Saved to a `leads` table: the service role writes, staff read.
   - Each lead goes to a physio as "New lead" with the survey summary, to contact them. No exercising yet.
2. **Self-guided trial.** The account becomes a patient of a Rehably-run "direct" clinic, and the survey's protocol runs
   through the normal session (Brief, plan, review, portal).
3. **Upgrade to a physio.** A paid step links the person to a physio, who:
   - reviews the survey and the runs;
   - takes over the protocol (the existing assign flow);
   - can meet them live ("Live physio connect").
   The person's history moves with them.
4. **Paid plans** (Stripe), later.

**The survey (to design)**
- Goals in the person's words.
- Where it hurts, the pain level, and since when.
- Surgery or injury and its date.
- What they can do: sit, stand, balance, aids. This fills `patients.mobility`.
- Red flags first, which stop the self-guided path and send them to a physio or a doctor:
  - recent surgery without clearance;
  - a fall;
  - chest pain, numbness or loss of bladder control;
  - pain at night or at rest;
  - unexplained weight loss.
- Adaptive: one question at a time, skipping what doesn't apply. The output is checked like `cleanPlan`.

**Designing the protocol: guardrails**
- Only exercises the camera measures, and only with an approved coaching spec. A conservative dose (Gentle
  tolerances). Precautions taken from the answers.
- Claude chooses from the library; it never invents exercises or targets.
- A physio may need to approve each protocol before the first session. Decide with the regulator question below.

**Open questions**
- **Regulation.** An app that prescribes exercise without a clinician may be a medical device: Health Canada (software
  as a medical device), the FDA, and app store health rules. Possible routes: keep it to wellness until a physio
  approves, or have every protocol approved by a physio. Needs legal advice before phase 2.
- **Licensing.** A physio may only treat people in the province or state where they're licensed. Leads must be routed by
  region.
- **Who gets the lead.** Our own physios, or partner clinics: by region, a round robin, or a marketplace. What does a
  clinic pay for a lead?
- **Consent and privacy** for people with no clinic yet: whose record is it, and what happens when they move to a
  clinic's care.
- **Where it lives in the portals.** Ties to "Three portals" above (the platform owns the direct clinic) and to
  BACKLOG "Live physio connect".
- **The home page:** a consumer page beside the clinic page, not instead of it. (The 2026-12-13 review of the clinic
  home page also found claims to correct: "video can remain on device", "US & Canada data residency", the unsourced
  94% / 3× / <2s figures, and demo buttons that link nowhere.)

## Three portals: platform (Rehably), clinic, patient (the owner, 2026-12-06; parked, think it through first)

The owner: the clinic app holds too much (Coach Lab, exercise templates, AI settings) that is really Rehably's own.
The global level is where Rehably's intellectual property is made, and it is pushed down to the clinics. Not now: the
focus is Leena's intelligence, patients reaching their portal, Leena guiding them through the whole assigned protocol,
and the clinic getting the results and seeing progress. Later, decide what moves where and build the focused portals.

**Who owns what (the owner's split)**

- **Platform** (new, e.g. `/platform`, Rehably's team, `super_admin`): the exercise catalog (measurement rules, coaching
  words, guide, versions), coach behaviour defaults (today's Coach Lab), AI settings (models, prompts, guardrails, cost
  limits), consent texts, the Movement Library and each exercise's readiness, feature flags. New exercises are made and
  checked here, then published to clinics.
- **Clinic** (today's `/admin`, slimmed down): sees the exercises from the global catalog and changes their basic
  settings (reps, hold, target, wording, within what the platform allows); builds its own protocols from them; registers
  patients and invites them to the portal; keeps clinical notes; sees each patient's progress and session results.
- **Patient** (`/portal`, v0.60.0): sessions waiting and done, progress, notes from the physio, notifications.

**What exists already**

- Templates have `is_vanilla` (global) vs `clinic_id` rows, a `version` raised on rule changes and
  `exercise_template_versions`; every session records the template version it ran.
- The Movement Library's readiness (draft -> measured -> physio agreed -> ready for patients) is the natural gate before
  an exercise is published.
- Settings already resolve with clamping (`resolveCoachSettings`), and per-patient tolerances sit under the clinic's
  values (`effectiveTolerances`): platform -> clinic -> patient is mostly a matter of adding locks and ranges.
- `profiles.role` already allows `super_admin` and `clinic_admin` (unused today).

**The catch**

- An exercise is partly code today (a case in `buildSessionPrescription`, coach words, the guide's drawing), so "a new
  exercise is available" means shipping code and then publishing it. The architecture plan's declarative exercise specs
  (docs/ARCHITECTURE.md) are what make the catalog truly data; do them before promising clinics a stream of exercises.

**Decisions to take**

1. Clinics only adjust catalog exercises, or may they create their own? (Suggested: adjust only; measurement rules stay
   with Rehably, which is where the clinical accuracy is.)
2. New exercises: clinics switch them on (opt-in) or get them automatically? New versions: followed automatically, or
   pinned until the clinic moves?
3. Which settings each level may change, and which are locked (e.g. AI model and cost limits locked; voice speed, guide
   character, tolerances open within ranges).
4. One catalog for everyone, or packs / tiers (shoulder, knee…) tied to plans?
5. Data: may recordings from clinic patients feed the global Movement Library? Needs consent and a data-sharing
   agreement with each clinic.
6. Roles and sign-up: platform admins, clinic admins, physios invited by their clinic (closes the open registration at
   `/login`; the unapplied security_hardening migration is part of this).
7. Which of today's admin tabs move to the platform (Coach Lab, Exercise Library, Movement Library) and what the clinic
   keeps of each.

## A protocol every day, made automatically (the owner, 2026-12-06, with the patient portal)

- Once the patient portal (v0.60.0) is in use: each day a new session for the patient from the physio's plan (a
  repeating protocol, or one that steps up with progress), shown as waiting in the portal with a notification. Needs a
  scheduled job (Vercel cron or a Supabase scheduled function), the physio's rules (which days, how long, when to step
  up or back), and a way for the physio to review what was made. Decide with the owner before building.

## Product roadmap: after Leena (the owner's decision, 2026-12-06)

Order: first show Leena as an intelligent agent (the Leena track and the measurement steps in docs/ARCHITECTURE.md),
then build these. They are the important roadmap items; the design is worked out as we go. Keep the market in mind
(2026-12-06 review): Hinge Health and Sword Health (which bought Kaia in January 2026) sell to employers and health
plans with their own physios, hundreds of exercises and their own trackers; our strengths are live in-rep coaching and
the physio in charge; our gaps are measurement shown to be accurate, the number of exercises, and trust (consent
reviewed, the security migration, `/api/coach` open, no Health Canada or FDA position). Each item below should build
on those strengths and close those gaps, so the product is worth paying for.

1. **A patient portal, apart from the physio's admin.** Today the physio's back end and the patient's side are mixed:
   a patient only has a session link. Patients need their own place (sign in, or a magic link) to: see the protocols
   assigned to them and start one; see what is pending, and what they have signed (consents); be notified when a new
   protocol is assigned (email, text, push); see their history and track their results over time (range, reps, streaks,
   in plain words, never degrees). To decide: how patients sign in, what they see of the physio's notes and results,
   reminders, and the move off `/session?prescription=` links as the only way in.
2. **Clinics sign up.** There is no concept of a clinic signing itself up: one default clinic, every account a
   `physio`. Needed: a clinic signs up (and later pays), invites its physios (roles: clinic admin, physio), adds and
   invites patients, who then get AI exercise sessions at home and live physio sessions (item 4). Ties in with the
   unapplied `20261125000100_security_hardening.sql` (sign-up must stop trusting the role and clinic sent from the
   browser), per-clinic Coach Lab settings (already per clinic), and billing.
3. **Direct to consumer.** Anyone can sign up without a clinic, answer a guided series of questions (what hurts, goals,
   mobility, precautions and red flags that send them to a clinician instead), and the AI designs an exercise program
   from the answers, from our own templates and within guardrails (no exercise their answers rule out, conservative
   targets, the profile and precautions filled in as for a clinic patient), and they start. To decide: the questions,
   red-flag screening and safety wording, whether a physio reviews AI-made programs, pricing, and the regulatory line
   (wellness vs medical device) for an AI-designed program.
4. **Live physio sessions** (see "Live physio connect" below): a physio joins a session when help is needed (the patient
   raises a hand, or Leena flags something), or a live guided session is booked ahead. Needs scheduling, video, and the
   hand-over between Leena and the physio.

## A stop signal: cross both arms and hold (the owner's idea, 2026-12-04)

With no talk-back (the owner's decision), the patient has no hands-free way to say "stop" or "pause". A raised hand
already means "yes" or "stay seated" at question moments. The owner's idea is to cross both arms in front of the chest
and hold. It is a Safety situation in the Playbook (docs/LEENA.md, part 4, step S4).

**What goes for it**
- It is deliberate and widely understood as "stop / no".
- None of our exercises pass through it: arm raises, side bends, knee extensions and sit to stand all keep the wrists
  apart or at the sides.
- It works seated.
- It needs no hand above the head. That matters: a patient with a painful shoulder may not manage a raised hand, which
  is when they most need to stop.

**What goes against it**
- **People cross their arms to rest or keep warm**, especially while listening to an intro or a rest screen. Treating
  it as a final "stop" would cause false stops.
- **The tracking is weakest exactly there.** Crossed wrists in front of the chest hide each other. BlazePose's wrist
  scores drop, and it can swap left and right as the arms cross. The detector must rely on the forearms' crossing (each
  elbow-to-wrist line crossing the body's midline, at chest height) more than on clean wrist points.
- **Side on it is invisible**: knee extensions and sit to stand are filmed side on. There it needs another signal (see
  below).
- A patient in real pain may not be able to cross their arms either.

**How to make it safe: pause first, then confirm**
- Arms crossed at chest height, forearms crossing the midline, held `CROSS_MS` (about 1.5 s; to be tuned) → Leena
  **pauses at once** (reps frozen, the hold stopped) and asks: "Do you want to stop? Keep your arms crossed to end the
  session, or put them down to carry on."
- Still crossed for about 3 s more → the session ends and is saved as paused, with the reason `stop_signal`. Arms down →
  carry on, with the rep in progress dropped, not failed.
- A false alarm costs a few seconds. A missed stop could cost an injury. So the trigger leans toward pausing, and the
  confirmation decides the rest.
- During an intro, a rest screen or a question, crossed arms only pause. Nothing ends without the confirmation.

**Other ways to stop, alongside the gesture (never instead of it)**
- A big Pause button that is always visible, and the space bar or Escape key on a computer.
- Leena tells the patient about the stop signal once, in the greeting, and shows it on screen while she does.

**How to find out if it is worth it, before building the screen part**
1. **False alarms**: run a crossed-arms detector over every recording we have (therapy
   recordings and Library captures) and count how often it would have fired. It should be never. The arms at rest crossed in a lap may trigger
   it; if so, require chest height.
2. **Hits**: record a short Library capture script ("cross your arms and hold" at different moments, seated and
   standing, facing the camera and turned slightly) with three or four people. Measure how many are caught, and how fast.

**Assessment so far (v0.82.1, 2026-12-12)**
- The detector is `lib/safety/stopSignal.ts` (`crossRead`, `StopSignalWatch`): facing the camera, each wrist at least
  `PAST_MID` 0.2 shoulder widths past the body's middle onto the other side (by the anatomical labels, so mirroring
  doesn't matter), both wrists at chest height (0.15 above to 1.25 shoulder widths below the shoulders, so not the lap),
  both elbows below the shoulders, wrists seen at a looser 0.3; held 1.5 s.
- Step 1, false alarms: **none**. Over 43 real recordings (192,242 frames, every exercise in therapy and captures), it
  never fired; the longest crossed stretch was 0.6 s (A-D6252B9C, arms crossed low at the bottom of the picture, seated
  close: perhaps arms really folded for a moment, which is the resting worry above). Every other recording stayed at
  least 0.06 shoulder widths short of crossing. `stopSignal.test.ts` keeps this as a test.
- Step 2, hits: not yet. Record a Free movement capture (any template, Record new) crossing the arms and holding about
  3 s, five or six times, at different moments, seated and standing, facing and turned slightly; write down how many.
  Pull it and rename it with `stop` in the name (for example `A-…-0-stop-seated.json.gz`): the test reports how many
  were caught and the longest hold seen. A known risk to look for: BlazePose swapping left and right wrists as they
  cross, which would read as uncrossed.
- Meanwhile every session logs it (STOP lines: "the stop signal would fire (log only)", and any crossing of 0.5 s or
  more), so testers' runs show what it would have done. Nothing happens on screen or in the voice.
- v0.83.0 (the owner: "Build"): the pause and confirm are built, behind Coach Lab "Cross your arms to stop (being
  tested)", off by default until the hits are measured (`lib/conductor/goals/stop.ts`, StopCheckCard). Not built yet
  from the list above: a signal for side-on exercises, and an always-visible Pause button (Pause in the header exists).
3. **People**: ask two or three older testers to try it. Is it natural? Do they remember it? Is a painful shoulder a
   problem?

If 1 and 2 pass, build it in step S4. If side-on exercises need one, the candidate is standing still with both hands on
the thighs for a few seconds, or a pause button only. Test it the same way.

## More of the body: feet, wrists, neck, trunk, hands (the owner's question, 2026-12-04)

Today: BlazePose "full" gives 33 points but `lib/pose/normalizePoseFrame.ts` keeps 17 (it drops the heel, toe, mouth
and the base of the thumb, index and little finger). No neck joint, no spine points, no finger joints. The plan:

- **Keep all 33 points** (about a day plus recording format version 2): feet and the base of the hands recorded from then
  on, so the Movement Library collects them before they are used.
- **Feet and ankles** (easy): ankle up / down, heel and toe raises, from the heel and toe points.
- **Wrist, roughly** (easy to medium): bending up / down side on, rough palm turning, from the hand base points.
- **Neck** (medium, about 2-3 weeks): MediaPipe's face model (about 470 points and the head's 3D angle): turning and
  tilting measured well, chin down / look up less so; chin tucks.
- **Trunk** (easy to medium a movement): forward and back bending, sitting tall; side bend exists. Twisting is hard on one
  camera (mostly depth); single vertebrae are impossible.
- **Hands and fingers** (biggest, about 4-6 weeks): MediaPipe's hand model (21 points a hand); a close-up set-up (hand
  40-60 cm from the camera, at a table: new placement, words and outline); fingers hide each other (only some hand angles
  reliable); Leena needs drawn hands and their animation; load only the model a group needs (speed on cheap laptops); a
  new recording version.
- **When**: after the Leena track's L1 and measurement steps 1-2 (one movement engine, exercises as data), which make a new
  body part an addition rather than weeks of patches. Then neck, trunk, ankles, hands last as their own mode.
- **Extra tracking switches on with the exercise** (the owner's decision, 2026-12-08, from MediaPipe's Holistic demo: body,
  face mesh, hands and fingers together ran at about 11 frames a second): the body model stays the only one always on.
  As exercises for a body part are built, the model that part needs is loaded and run only while those exercises are on:
  the hand model (21 points a hand) for hand and finger exercises, the face model (head direction) for neck exercises,
  each turned off again when the exercise ends; never all at once. Each exercise declares the tracking it needs (with
  the exercises-as-data step), the session preloads those models when its plan has such exercises (so the switch doesn't
  stall the camera), and a laptop too slow for them gets told so before the exercise, not mid-rep. The foot points
  need no extra model (they are in the body model's 33). Things to keep in mind from the demo: a hidden limb is guessed,
  not dropped (the far leg drawn bent in mid-air), so new points need the same confidence and plausibility checks as
  the legs; the face mesh adds little side on or looking down; hands must be large in the picture for the fingers to be
  tracked. Face points are used live only, never stored (as Leena's look pixelates faces).

## Live physio connect (the owner's decision, 2026-12-04)

The patient does not talk to Leena: speech from the patient is too complex and raises too many privacy concerns. Talking
happens only with a live physio: a physio joins a session (video and voice), sees what Leena sees (the camera, the angles,
her session state and what she has adapted), and can take over or hand back. To design: when it is offered (booked, on
request by a raised hand, when Leena flags something), consent and recording rules, and how Leena steps back and hands
over a summary.
2026-12-06 (the owner): two ways in, both on the roadmap above: on demand, when help is needed during a session, and
scheduled, a live guided session booked ahead (the physio's calendar, reminders, the patient's portal showing it).

## Making the Movement Library data count (the owner's question, 2026-12-04, after v0.43.0 video)

The owner asked how useful the labelled videos will be across hundreds of people. As built, they show whether the engine
counts reps as a physio would (per exercise and per profile), and let the rules be tuned per group and small models be
trained on the body points (roughly 300 people x 6 exercises x 8 attempts is about 15,000 labelled attempts). They
cannot prove the angles: a physio judging by eye is off by 5-10°. Parked, the owner's decision ("put that in backlog"):

- **An instrument reading per attempt**: the physio measures the top of each attempt with a goniometer or inclinometer
  and types it into the capture check or the review screen (a field beside the physio's marks in `recording_labels`).
  This turns captures into a validation study (accuracy in degrees, by angle range and profile); it is the same work as
  "Camera against an inclinometer" below, done inside Record new.
- **Keep the videos for the dataset**: the long-term value is re-running better pose models on the same videos later;
  90-day retention throws that away. Consent wording for long-term research and model training (the drafts in
  `docs/consent/`, reviewed under Canadian health privacy law), then "keep" for people in the dataset only.
- **A second physio on about 1 in 5 recordings**: how often physios agree is the ceiling the engine is judged against
  (the review screen already allows a second review).
- **A held-out test group**: people never used for tuning, only for scoring the engine.
- **Recruit to the coverage grid**: older, limited, standing, both sexes, different rooms, devices, clothing and mobility
  aids; not only the clinic's own set-up. Scripted faults are acted, so keep therapy recordings in the mix.

## Reference values: what's still to do (v0.42.0, the owner's decisions 2026-12-03)

The physio's result screen now places the comfortable range against published age and sex norms (docs/clinical/
reference-values.md), marked approximate. Still to do:

- **Camera against an inclinometer** (the owner: "for inclinometer, let's put that in backlog"): a physio measures a
  set of people's shoulder flexion and abduction with an inclinometer, standing and seated, while Rehably records the
  same lifts; compare per angle range (the camera reads lower near overhead). When the gap is known (and corrected, or
  shown to be small), the "≈" comes off the comparisons, and the norms could guide default targets.
- **Timed five-stand sit to stand**: a timed variant (five stands, arms folded, as fast as is safe) would give a
  percentile against the CS-5 values already in `lib/clinical/referenceValues.ts`. Held while the architecture plan is
  underway (no new exercises).
- **Trunk side bend norms for older adults**: none found yet.
- **Knee norms**: verify the CDC normal joint range of motion dataset against its source files before using it.
- **OUTDOOR ACTIVE supplement tables** (older adults' joint ranges): get the supplements.

## A patient who doesn't respond (the owner's report, run A-6F600ED1, 2026-12-05)

- In that run the patient made no attempt for about 40 s (08:40:05-08:40:47): Leena checked in once (AI) and the guide
  demonstrated again, then nothing more. She has no plan for someone who is there but not responding.
- To design (a Situation Playbook entry, docs/LEENA.md S4): a ladder, e.g. ask simply ("Shall we try one more?"), then
  offer a choice by raised hand (carry on / move to the next exercise / finish for today), then pause the exercise and
  say so, logged for the physio. It must tell apart someone resting, someone confused (show again, slower), someone in
  discomfort (never push; suggest stopping) and someone who has stepped out of view (already the walk-away pause).
- Open: how long before each step, and whether to ask the physio for a per-patient setting.

## Slouching: encourage sitting up straight (the owner's report, run A-6F600ED1, 2026-12-05)

- The patient sat slouched throughout and Leena said nothing. A physio would ask them to sit up tall before starting,
  and remind them if they slump between reps.
- Measure: from the side, the trunk's lean and the head forward of the shoulders; facing the camera, harder (the
  shoulders dropping towards the hips, torso length against the one seen at the start). Needs real recordings to set
  thresholds, and care with patients who can't sit straight (kyphosis): a profile note or the physio's setting to turn it off.
- Say it gently, once at placement and at most once an exercise ("Sit up nice and tall for me, if you can."), never as a failure.

## Alerting someone after a possible fall (parked, the owner's decision 2026-12-05)

- Decided for now (docs/LEENA.md, decision 4): on a possible fall Leena pauses and asks on screen. It is logged for the
  physio, and the screen says to call someone or emergency services if help is needed.
- Parked: after about 30 s with no answer, alert the physio or an emergency contact (email or SMS).
- Why it is parked: the owner doesn't want Rehably to take on responsibility for patient safety. An alert would make
  people rely on it as a safety device, which brings legal expectations.
- It would also need consent wording, the contact details, and an alert channel that can be relied on.
- Revisit only with legal advice.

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
- Baseline assessment mode (best reach per joint, saved as the patient's starting point).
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
