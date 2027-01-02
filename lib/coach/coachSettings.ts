// ============================================================
// lib/coach/coachSettings.ts
// ============================================================
// The coach's adjustable behaviour (the owner's request: controls in admin
// to see how the coach behaves). Each setting has a default (today's tuned
// value), a range and a plain explanation; the Coach Lab in /admin edits them,
// they are saved per clinic in public.coach_settings, and the session page
// reads them so test runs use them. `resolveCoachSettings` fills gaps with
// defaults and keeps every value inside its range, so a bad or old saved
// value can never break a session. Pure. Tested by coachSettings.test.ts.
// ============================================================

export type CoachSettings = {
  // The guide figure
  guideOrbitOn: boolean;
  guideOrbitSeconds: number;
  guideOrbitNearDeg: number;
  guideOrbitFarDeg: number;
  postureSwitchSeconds: number;
  showGuideTargetLine: boolean;
  /** v0.161.1 (docs/LEENA_SKELETON.md, PR C): the guide's body drawn from the move library and the skeleton. Off: the old drawing. */
  guideFromMoves: boolean;
  /** v0.26.0: who the guide is drawn as (a person; "stick" is the old figure). More to come. */
  guideCharacter: "coach" | "woman" | "man" | "stick";
  /** v0.109.0: who coaches: Leena (a woman) or Shawn (a man): the name, the figure on every panel, the voice. */
  coach: "leena" | "shawn";
  /** v0.33.0: the panels under the coach and camera (live coaching, progress, next exercise, what the camera sees,
   *  session details and the logs). Off: the coach and the camera fill the screen. */
  showSessionDetails: boolean;
  /** v0.116.0 (the owner's request): Leena's own report of placing and calibrating, at the bottom of the summary. */
  showSetupReport: boolean;
  /** v0.24.0: a sci-fi body scan over the camera when the patient is first placed for an exercise. */
  bodyScanOn: boolean;
  // Before the exercise
  reachCheckOn: boolean;
  // v0.131.0: openingOwner, reentryOwner, openWithIntro and setVoiceOwner are gone: always on since v0.104-0.109, their old
  // paths untested. A saved value for them is ignored.
  recordSessions: boolean;
  // On the camera
  showHandTarget: boolean;
  showElbowMarker: boolean;
  /** v0.74.0: every measured angle (both sides, the elbow, the counted number) drawn on the camera, for checking the
   *  readings against an instrument. Off for real patients. */
  showAnglesLive: boolean;
  // Voice
  voiceRate: number;
  naturalVoice: boolean;
  /** v0.173.0: the recorded voice (lib/voice/library.ts). */
  recordedVoice: boolean;
  /** v0.164.0: claps and a flourish with Leena's celebration (lib/coach/celebrations.ts), and how loud (0-100). */
  celebrationSoundOn: boolean;
  celebrationVolume: number;
  demoNarrationOn: boolean;
  /** v0.145.0 (docs/SESSION_SPEC.md): the guide's first demonstration only for an exercise new to the patient, or
   * not done for `demoAwayDays` (lib/coaching/demoRule.ts). */
  demoNewOnlyOn: boolean;
  demoAwayDays: number;
  /** v0.44.0: Leena's brain decides what to do at calm moments (lib/brain). */
  brainOn: boolean;
  /** v0.56.0: Leena's look: a few still pictures of the set-up (face pixelated, never stored) go to the AI (lib/vision). */
  visionOn: boolean;
  /** v0.61.0: track several people and follow only the patient (lib/people/personLock.ts). */
  multiPerson: boolean;
  /** v0.83.0: crossed arms held pause the session and Leena asks if they want to stop (lib/conductor/goals/stop.ts). */
  stopSignalOn: boolean;
  /** v0.88.0: a lift that stalls short: Leena reassures, may count it at their limit, offers a breather (lib/coaching/struggle.ts). */
  struggleOn: boolean;
  /** v0.111.0: side bends count only with the reaching arm up and over. */
  bendArmUp: boolean;
  // Watching the other arm
  wrongArmRiseDeg: number;
  wrongArmSeconds: number;
  otherArmAllowanceDeg: number;
  restSettleSeconds: number;
  /** v0.78.0: the lowest target Leena may ease to, % of the target; 100 = never lowers it. */
  easeFloorPct: number;
  // Holding at the target
  sidewaysAllowanceDeg: number;
  holdSlipSeconds: number;
  // Coaching cues
  stallSeconds: number;
  // Walking away
  awayPauseSeconds: number;
  awayCountdownSeconds: number;
  awayEndSeconds: number;
  // Movement Library (v0.43.0): video of Record new sessions, and the review screen
  captureVideo: boolean;
  videoQuality: "480" | "360" | "240";
  videoMaxSeconds: number;
  captureAwayEndSeconds: number;
  videoRetention: "30" | "60" | "90" | "180" | "365" | "keep";
  reviewShowVideo: boolean;
  // Session video (v0.69.0): video of therapy sessions, with the patient's session video consent
  therapyVideo: boolean;
  therapyVideoQuality: "480" | "360" | "240";
  therapyVideoRetention: "30" | "60" | "90" | "180" | "365" | "keep";
  reviewShowSkeleton: boolean;
  reviewShowAngles: boolean;
  // v0.130.0 (the owner: "we should be building these as settings in coaching settings to allow us to fine tune"):
  // how Leena coaches, read live by the modules through lib/coach/tuning.ts (or, for the side bend arm, the form).
  quietCorrectionSeconds: number;
  shakeGapSeconds: number;
  holdCountFinishSeconds: number;
  stuckExplainOn: boolean;
  stuckTriedSeconds: number;
  notStartedSeconds: number;
  explainEverySeconds: number;
  explainSayMax: number;
  stallReleaseSeconds: number;
  greetingMaxWords: number;
  armOverLine: number;
  armOverFloor: number;
  /** v0.133.0: how Leena handles a struggle (lib/coaching/struggle.ts), carried in each exercise's form settings. */
  struggleStallSeconds: number;
  struggleMaxEases: number;
  struggleBreatherSeconds: number;
  struggleFewerAfter: number;
  struggleMaxFewer: number;
  struggleMoveOnAfter: number;
  /** v0.166.0 (docs/GRADED_REPS.md): graded reps and the live target (lib/coaching/grade.ts), carried in each
   *  exercise's form settings. */
  gradeOn: boolean;
  gradeFloorPct: number;
  gradeAcceptablePct: number;
  gradeHoldFloorPct: number;
  gradePartialCounts: boolean;
  gradeDropAfter: number;
  gradeDropMarginDeg: number;
  gradeRaiseByPct: number;
  gradeRaiseAfter: number;
  gradeStepPct: number;
  gradeFatiguePct: number;
  /** v0.167.0 (step 3): Leena's words for graded reps (lib/coaching/gradeWords.ts). */
  gradeTellPartial: boolean;
  gradeTellEvery: number;
  gradeSayMoves: boolean;
  gradeNotYetReassure: number;
  /** v0.135.0: arm raises need the body upright (lib/interpreter/upright.ts). */
  uprightOn: boolean;
  uprightTiltDeg: number;
  uprightLeanDeg: number;
  /** v0.136.0: when Leena can't see the patient well enough (lib/session/seeWatch.ts). */
  seeTipAfterSeconds: number;
  seeMaxTips: number;
  seeSkipAfterSeconds: number;
  seeRetryAtEnd: boolean;
  /** v0.155.0: when tries keep not counting (lib/session/noCountWatch.ts). */
  noCountTipMisses: number;
  noCountSkipMisses: number;
  noCountSkipSeconds: number;
  noCountHardMisses: number;
  /** v0.137.0: a protocol started but not finished closes itself after this many days (lib/session/closeOverdue.ts). */
  closeUnfinishedDays: number;
  /** v0.138.0: the set-up check (lib/conductor/goals/setupCheck.ts), once per position, in place of the body scan and the
   * range check: can the camera measure this patient here? */
  setupCheckOn: boolean;
  setupSweepOn: boolean;
  /** v0.139.0: the leg lift, and the points staying on the body through the sweep or lift (lib/session/trackCheck.ts). */
  setupLegsOn: boolean;
  setupTrackingOn: boolean;
  setupFeetOn: boolean;
  setupLightOn: boolean;
  setupClothingOn: boolean;
  setupClothingScore: number;
  setupRetries: number;
  setupBudgetSeconds: number;
  /** v0.143.0 (docs/SESSION_SPEC.md R13): a returning patient at the same position as last time, where last time's
   * check passed, is checked quietly (nothing said) and only gets the full check if something has changed. */
  setupQuietOn: boolean;
  /** The clinic's own instructions for the AI look at the set-up (app/api/coach/look), added to its prompt. */
  setupLookNotes: string;
  /** v0.140.0: each exercise starts with the fixed announcement (lib/coaching/announce.ts). */
  announceOn: boolean;
  /** v0.144.0 (docs/SESSION_SPEC.md, rep count): after each rep, its number (lib/coaching/repCount.ts). */
  repCountOn: boolean;
  /** v0.146.0: the hold counted in numbers ("Hold… 3… 2… 1."); off (default), just "Hold.". */
  holdNumbersOn: boolean;
  /** v0.150.0: calibration needs the whole body in the picture, head to feet, every measurement point seen. */
  fullBodyOn: boolean;
  /** v0.150.0: tries at the calibration's movement check before Leena says what she can't measure. */
  calibTries: number;
};

export type SettingDef = {
  key: keyof CoachSettings;
  group: "Guide figure" | "Before the exercise" | "On the camera" | "Voice" | "Holding at the target" | "Other arm" | "Coaching cues" | "How Leena coaches" | "When a patient struggles" | "Meeting the patient where they are" | "When Leena can't see the patient" | "When tries keep not counting" | "Patient portal" | "Set-up check" | "Walking away" | "Session screen" | "Session video" | "Movement Library";
  label: string;
  help: string;
  kind: "number" | "boolean" | "choice" | "text";
  /** For kind "text": the most characters kept. */
  maxLength?: number;
  /** For kind "choice": the allowed values and their labels. */
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
};

export const COACH_DEFAULTS: CoachSettings = {
  guideOrbitOn: true,
  guideOrbitSeconds: 14,
  guideOrbitNearDeg: 18,
  guideOrbitFarDeg: 62,
  postureSwitchSeconds: 4,
  showGuideTargetLine: true,
  guideFromMoves: true,
  guideCharacter: "coach",
  coach: "leena",
  bodyScanOn: true,
  showSessionDetails: false,
  showSetupReport: true,
  reachCheckOn: true,
  recordSessions: true,
  // v0.19.1: off by default (the owner's testers found the circles confused more than they helped);
  // the range check still learns the hand position, so turning it on works from rep 1.
  showHandTarget: false,
  showElbowMarker: true,
  showAnglesLive: false,
  // v0.172.1 (the owner: "I don't want to add any credits, we will develop a low cost solution"): the paid natural
  // voice is off by default and the browser's own voice speaks, a little quicker (0.95 made Test 005's announcements
  // 18-19.5 s). A clinic can still switch the natural voice on in the Coach Lab.
  voiceRate: 1.1,
  naturalVoice: false,
  recordedVoice: true,
  celebrationSoundOn: true,
  celebrationVolume: 60,
  demoNarrationOn: true,
  demoNewOnlyOn: false, // v0.167.2: off (the owner's Test 002: no demonstration, no turning, on exercises done daily)
  demoAwayDays: 21,
  brainOn: true,
  visionOn: true,
  multiPerson: true,
  stopSignalOn: false,
  struggleOn: true,
  bendArmUp: true,
  wrongArmRiseDeg: 30,
  wrongArmSeconds: 0.4,
  otherArmAllowanceDeg: 35,
  restSettleSeconds: 3,
  easeFloorPct: 75,
  sidewaysAllowanceDeg: 75,
  holdSlipSeconds: 1,
  stallSeconds: 1.5,
  awayPauseSeconds: 10,
  awayCountdownSeconds: 60,
  awayEndSeconds: 90,
  captureVideo: true,
  videoQuality: "480",
  videoMaxSeconds: 180,
  captureAwayEndSeconds: 20,
  videoRetention: "90",
  reviewShowVideo: true,
  therapyVideo: false,
  therapyVideoQuality: "360",
  therapyVideoRetention: "90",
  reviewShowSkeleton: true,
  reviewShowAngles: true,
  quietCorrectionSeconds: 15,
  shakeGapSeconds: 4,
  holdCountFinishSeconds: 1.5,
  stuckExplainOn: true,
  stuckTriedSeconds: 10,
  notStartedSeconds: 45,
  explainEverySeconds: 30,
  explainSayMax: 2,
  stallReleaseSeconds: 15,
  greetingMaxWords: 30,
  armOverLine: 0.55,
  armOverFloor: 0.4,
  struggleStallSeconds: 2.5,
  struggleMaxEases: 2,
  struggleBreatherSeconds: 12,
  struggleFewerAfter: 3,
  struggleMaxFewer: 2,
  struggleMoveOnAfter: 4,
  gradeOn: true,
  gradeFloorPct: 60,
  gradeAcceptablePct: 80,
  gradeHoldFloorPct: 60,
  gradePartialCounts: true,
  gradeDropAfter: 2,
  gradeDropMarginDeg: 3,
  gradeRaiseByPct: 5,
  gradeRaiseAfter: 2,
  gradeStepPct: 10,
  gradeFatiguePct: 15,
  gradeTellPartial: true,
  gradeTellEvery: 2,
  gradeSayMoves: true,
  gradeNotYetReassure: 2,
  uprightOn: true,
  uprightTiltDeg: 24,
  uprightLeanDeg: 12,
  seeTipAfterSeconds: 8,
  seeMaxTips: 2,
  seeSkipAfterSeconds: 45,
  seeRetryAtEnd: true,
  noCountTipMisses: 5,
  noCountSkipMisses: 8,
  noCountSkipSeconds: 75,
  noCountHardMisses: 15,
  closeUnfinishedDays: 2,
  setupCheckOn: true,
  setupSweepOn: true,
  setupLegsOn: true,
  setupTrackingOn: true,
  setupFeetOn: true,
  setupLightOn: true,
  setupClothingOn: true,
  setupClothingScore: 0.7,
  setupRetries: 1,
  setupBudgetSeconds: 30,
  setupQuietOn: true,
  setupLookNotes: "",
  announceOn: true,
  repCountOn: false,
  holdNumbersOn: false,
  fullBodyOn: true,
  calibTries: 3,
};

export const COACH_SETTING_DEFS: SettingDef[] = [
  { key: "coach", group: "Guide figure", kind: "choice", label: "The coach",
    options: [{ value: "leena", label: "Leena (a woman)" }, { value: "shawn", label: "Shawn (a man)" }],
    help: "Who coaches the patient: the name they hear and see, the figure in every panel, and a woman's or a man's voice. With the natural voice off, the computer's own voice is used, a woman's or a man's where the computer has one." },
  { key: "guideCharacter", group: "Guide figure", kind: "choice", label: "The guide",
    options: [{ value: "coach", label: "The coach" }, { value: "woman", label: "Woman" }, { value: "man", label: "Man" }, { value: "stick", label: "Simple figure (the old one)" }],
    help: "Who demonstrates the exercises in the guide panel. \"The coach\" (the default) is Leena or Shawn, as chosen above." },
  { key: "guideOrbitOn", group: "Guide figure", kind: "boolean", label: "Walk round the patient",
    help: "The guide slowly turns between a three-quarter view and nearly facing the patient during the exercise." },
  { key: "guideOrbitSeconds", group: "Guide figure", kind: "number", min: 6, max: 40, step: 1, unit: "s", label: "Time for one turn",
    help: "How long one full turn out and back takes. Lower is faster." },
  { key: "guideOrbitNearDeg", group: "Guide figure", kind: "number", min: 0, max: 50, step: 1, unit: "°", label: "Closest to facing",
    help: "0 faces the patient head on; higher stays more side on." },
  { key: "guideOrbitFarDeg", group: "Guide figure", kind: "number", min: 30, max: 90, step: 1, unit: "°", label: "Furthest to the side",
    help: "90 is fully side on (best for seeing how high the arm goes)." },
  { key: "postureSwitchSeconds", group: "Guide figure", kind: "number", min: 1, max: 20, step: 0.5, unit: "s", label: "Sit/stand change after",
    help: "How long the patient's legs must be seen in the other posture before the guide sits down or stands up. When the legs can't be seen (a desk, a laptop close by) the guide keeps its posture." },
  { key: "guideFromMoves", group: "Guide figure", kind: "boolean", label: "Draw the guide from moves (new)",
    help: "The guide's body is drawn from the moves made in the Move lab, on a skeleton with every joint. It should look the same as before; switch it off to go back to the old drawing if anything looks wrong." },
  { key: "showGuideTargetLine", group: "Guide figure", kind: "boolean", label: "Show the target line (guide panel)",
    help: "A dotted line from the guide's shoulder pointing at the target height, in the guide panel. The guide's arm still turns green when the patient reaches the target. The marker on the camera is \"Show the elbow marker\" below." },
  { key: "bodyScanOn", group: "Before the exercise", kind: "boolean", label: "Body scan animation",
    help: "When the patient is placed for an exercise (the 3-second resting check for arm exercises), a glowing beam sweeps over their body on the camera and the joints light up, ending on \"Scan complete\" with a soft chime. A look only; it changes nothing measured." },
  { key: "reachCheckOn", group: "Before the exercise", kind: "boolean", label: "Range check before the first rep",
    help: "Before each arm's first forward raise, the patient lifts the arm as high as is comfortable and holds it, once. It records today's comfortable range for the physio and places the hand circle correctly from the first rep. Not a rep; skipped when continuing a paused session." },
  { key: "announceOn", group: "Before the exercise", kind: "boolean", label: "Announce each exercise the same way",
    help: "Before each exercise's reps (after the set-up check), Leena always says, in this order: which exercise of how many (\"Exercise 1 of 12\", \"Next, exercise 2 of 12\", \"Last one, exercise 12 of 12\"), its simple name, and its proper name the first time the patient does it (\"Left Arm Out, that's shoulder abduction\"), how to do it in one sentence, then how many times and the hold in one sentence; then the physio's note or today's aim. Off: the AI writes the intro, as before." },
  { key: "fullBodyOn", group: "Set-up check", kind: "boolean", label: "Whole body in the picture",
    help: "On (the default): the patient is placed only once the camera sees them from head to feet, sitting or standing as the exercise needs, with every measurement point clear (head, hips, knees, feet, and the other arm). Off: only the points the exercise measures." },
  { key: "calibTries", group: "Set-up check", kind: "number", min: 1, max: 5, step: 1, label: "Tries at the movement check",
    help: "How many times Leena asks the patient to raise their arms (or straighten a leg) again after a hand or foot left the picture, before she says plainly what she can't measure and carries on." },
  { key: "holdNumbersOn", group: "Coaching cues", kind: "boolean", label: "Count the hold in numbers",
    help: "On: \"Hold… 3… 2… 1.\" through each hold. Off (the default): just \"Hold.\" when the hold starts, so the rep's own number after it (\"Good, two.\") is the only number the patient hears. The browser voice is often too slow to finish the count inside a short hold, and then the two sets of numbers run into each other." },
  { key: "repCountOn", group: "Coaching cues", kind: "boolean", label: "Say the rep number after each rep",
    help: "On: the rep's number after each rep (\"One.\" \"Good, two.\" \"Five, last one.\"). Off (the default since v0.147.0): no numbers; \"And down.\" when a hold ends, praise every two or three reps, and \"Two more.\", \"Last one.\", \"Well done.\" near the end. The count stays on screen. Heard straight after \"Hold.\", the number sounded like a countdown missing 3 and 2." },
  { key: "recordSessions", group: "Before the exercise", kind: "boolean", label: "Record sessions for testing",
    help: "Saves the body points the camera tracked (no pictures or video) for each exercise, so the team can replay a real session to check a fix before it reaches patients." },
  { key: "showHandTarget", group: "On the camera", kind: "boolean", label: "Show where the hand should reach",
    help: "A glowing circle where the hand gets to with a straight arm at the target; it turns green with a tick when reached." },
  { key: "showElbowMarker", group: "On the camera", kind: "boolean", label: "Show the elbow marker (camera)",
    help: "On the camera picture: a short bar at the height the elbow must reach, with a dot on the patient's elbow (labelled only when the hand circle is off)." },
  { key: "showAnglesLive", group: "On the camera", kind: "boolean", label: "Show the measured angles (for checking)",
    help: "For testing and validation only, not for patients: every angle the camera measures is drawn on the picture throughout the session, with its number: both shoulders and the elbow for arm exercises, both knees for knee exercises and sit to stand, the trunk's lean for side bends, and the number the repetitions are counted with. Hold a goniometer or inclinometer on the patient and compare. The elbow says 3D (the camera's depth estimate) or 2D (the flat picture)." },
  { key: "recordedVoice", group: "Voice", kind: "boolean", label: "Recorded voice (free)",
    help: "Leena's lines were recorded once with a free, natural-sounding voice and play from the app's own files: no cost per session, no wait, the same voice on every device. A line that wasn't recorded (a name, an unusual number) is said by the natural voice if it is on, otherwise by the device's built-in voice; a line is never half one voice, half the other. Only Leena's voice is recorded so far." },
  { key: "naturalVoice", group: "Voice", kind: "boolean", label: "Natural voice (Marin, paid)",
    help: "A natural human-sounding voice for everything the coach says, from OpenAI: each session costs money, and it needs credits on the account. Off (the default) uses the device's built-in voice, free. If the natural voice is slow or unavailable, the built-in voice says the line instead." },
  { key: "celebrationSoundOn", group: "Voice", kind: "boolean", label: "Celebration sounds",
    help: "When an exercise is finished, claps and a little flourish play with Leena's celebration. A finished set rotates through five sounds, a set with no missed reps gets a fanfare, and the last exercise of the session a grand finale. The sounds are made by the app (no AI, no cost) and go quieter while Leena talks." },
  { key: "celebrationVolume", group: "Voice", kind: "number", min: 0, max: 100, step: 10, unit: "%", label: "Celebration volume",
    help: "How loud the celebration sounds are, from 0 (silent) to 100. They always drop lower while Leena is speaking." },
  { key: "voiceRate", group: "Voice", kind: "number", min: 0.7, max: 1.2, step: 0.05, unit: "×", label: "Speaking speed",
    help: "1 is normal speed; lower is slower and clearer for older patients. The default is 1.1: the built-in voice is slow at 1." },
  { key: "visionOn", group: "Coaching cues", kind: "boolean", label: "Leena looks at the set-up (AI, photo)",
    help: "At each new position, and when something isn't working (a poor scan, placing taking long, several missed reps in a row), Leena sends one small still picture to the AI, with the face blurred, and it checks the chair, space, light, camera angle and clothing. She says one line if something needs fixing. Pictures are never stored: only what the AI said is kept for you. Patients are told on the welcome screen." },
  { key: "multiPerson", group: "Coaching cues", kind: "boolean", label: "Follow only the patient when others are in view",
    help: "The camera sees everyone in the picture and Leena locks on to the patient once they are in place, by where they are and their size, so a caregiver or someone walking past is never counted. She also learns the patient's build (body proportions, never the face), so someone else sitting in their chair isn't taken for them. When she can't tell who the patient is (someone right beside them, or others in view as they are placed), the repetitions pause and she asks the patient to raise a hand; a caregiver on the patient's profile is greeted. Off: the earlier one-person tracking; a sudden jump to someone else still pauses the repetitions." },
  { key: "stopSignalOn", group: "Coaching cues", kind: "boolean", label: "Cross your arms to stop (being tested)",
    help: "The patient can stop without talking: arms crossed over the chest and held for a moment pause the session at once, and Leena asks \"Do you want to stop?\". Kept crossed for 3 more seconds ends it (saved to finish later); arms down, or Carry on, carries on. Leena tells the patient about it as the camera comes on. It works facing the camera only. Off by default while it is tested: it never went off by accident in our recorded sessions, but how reliably it catches a real crossing is still being measured. Off, crossings are only written in the session log." },
  { key: "brainOn", group: "Coaching cues", kind: "boolean", label: "Leena decides what to do (AI)",
    help: "Between repetitions, when something starts (tiring, two misses in a row, the same fault again, stopping short, not trying for a while), Leena's AI chooses one move: a specific tip, a rest, showing it again, easing the exercise a little within safe limits (never above your target, at most a fifth of the way back to the start, at most 2 fewer reps, once per exercise), or moving on. Everything she changes is listed on the session result. Off: the earlier remarks between reps." },
  { key: "struggleOn", group: "Coaching cues", kind: "boolean", label: "When a patient struggles, be forgiving",
    help: "When a lift stalls short of the target (at least half way there, no higher for a while), Leena stops asking for higher. If they are at or above the lowest target below, she lowers the target to where they are and the rep counts at their limit (the lower target kept for the rest of the exercise), then praises it. Further down, she reassures them, asks them to bring it down and gives them a breather, then invites another try; that attempt isn't counted as a miss. After a few struggles in an exercise she asks for fewer reps, and after more she moves on. The numbers are under When a patient struggles. Arm raises and knee extensions (side bends have their own easing). Every change is listed on the session result for the physio. Off: she keeps encouraging and stalled lifts are recorded as missed." },
  { key: "bendArmUp", group: "Coaching cues", kind: "boolean", label: "Side bends: the arm must reach up and over",
    help: "A side bend is a reach: leaning to the right, the left arm goes up and over the head, and the other way round. On, the hold only runs while that arm's hand is above its shoulder; a lean without the arm up isn't counted, and Leena says \"Reach your left arm up and over your head as you lean.\" Off: only the lean is judged. Stricter for one patient's exercise: tick \"Arm not up and over the head\" in its Watch for list on Assign Protocol (ticked by default for new side bends), and the hand must be over the head." },
  { key: "easeFloorPct", group: "Coaching cues", kind: "number", min: 75, max: 100, step: 5, unit: "%", label: "Leena may lower a target to no less than",
    help: "When a patient keeps stopping just short, Leena may lower the target a little for the rest of that exercise: her AI (at most a fifth of the way back to the start, once per exercise) side bends that stop close, and a rep counted at a struggling patient's limit (for knees, measured from a knee bent at 90°). This is the lowest she may go, as a share of the target. 100% = she never lowers a target; near misses are simply recorded as missed. Every change she makes is listed on the session result. Fewer reps or a shorter hold are separate (her AI only)." },
  { key: "demoNewOnlyOn", group: "Voice", kind: "boolean", label: "Demonstrate only exercises that are new to the patient",
    help: "Before the first rep, the guide shows the movement only the first time the patient does an exercise, or when they haven't done it for a while (below). A patient who knows it starts straight after the announcement. If they don't start, the guide still shows it after a pause, and Leena can still demonstrate again when they struggle. Off: the guide demonstrates every exercise first, every session." },
  { key: "demoAwayDays", group: "Voice", kind: "number", min: 7, max: 90, step: 7, unit: "days", label: "Demonstrate again after this long away",
    help: "An exercise the patient hasn't done for this long counts as new again, and is demonstrated first." },
  { key: "demoNarrationOn", group: "Voice", kind: "boolean", label: "Talk through the demonstration",
    help: "\"Watch me first… up to here… and slowly down… your turn.\"" },
  { key: "sidewaysAllowanceDeg", group: "Holding at the target", kind: "number", min: 45, max: 90, step: 5, unit: "°", label: "Arm may drift out to the side by",
    help: "During a forward raise the hold counts while the arm is within this angle of straight in front (90 = straight out to the side). Higher is more forgiving for patients with limited mobility. On the way up (shoulder to head height) the arm must stay 15° inside this, or the lift counts as a side raise and won't count however it ends. Clinic default: the physio can change it for each patient when assigning a protocol." },
  { key: "holdSlipSeconds", group: "Holding at the target", kind: "number", min: 0.3, max: 3, step: 0.1, unit: "s", label: "Hold ignores slips shorter than",
    help: "A brief drift out to the side or a softened elbow during the hold is ignored for this long. Longer slips pause the hold; it carries on (not from zero) when the arm comes back. Clinic default: the physio can change it for each patient when assigning a protocol." },
  { key: "wrongArmRiseDeg", group: "Other arm", kind: "number", min: 15, max: 60, step: 1, unit: "°", label: "Wrong-arm call when lifted by",
    help: "How far above its resting place the other arm must rise (with the exercise arm down) before \"That's your left arm\". Lower is more sensitive." },
  { key: "wrongArmSeconds", group: "Other arm", kind: "number", min: 0.1, max: 2, step: 0.1, unit: "s", label: "Wrong-arm call after",
    help: "How long the wrong arm must stay up before the call." },
  { key: "otherArmAllowanceDeg", group: "Other arm", kind: "number", min: 15, max: 70, step: 1, unit: "°", label: "Other arm may move by",
    help: "During a rep, the other arm may rise this far above its resting place; more fails the rep as \"keep the other arm still\". Clinic default: the physio can change it for each patient when assigning a protocol." },
  { key: "restSettleSeconds", group: "Other arm", kind: "number", min: 1, max: 10, step: 0.5, unit: "s", label: "Resting place settles over",
    help: "How quickly the app re-learns where the other arm rests between reps. Slower ignores camera glitches better." },
  // v0.130.0: how Leena coaches (lib/coach/tuning.ts). Defaults are the values each was tuned to on real runs.
  { key: "quietCorrectionSeconds", group: "How Leena coaches", kind: "number", min: 0, max: 60, step: 1, unit: "s", label: "Don't repeat a correction for",
    help: "When the same fault comes back this soon after Leena named it (\"out to the side\", \"other arm\"), she shakes her head instead of saying it again. 0: she always says it. Run A-E8A38423: 15 s turned 13 of 34 spoken corrections into a head shake." },
  { key: "shakeGapSeconds", group: "How Leena coaches", kind: "number", min: 1, max: 15, step: 0.5, unit: "s", label: "Head shakes at most every",
    help: "The shortest gap between two head shakes without words, so she doesn't shake her head non-stop." },
  { key: "holdCountFinishSeconds", group: "How Leena coaches", kind: "number", min: 0, max: 3, step: 0.5, unit: "s", label: "Let the hold count finish for",
    help: "After a counted rep, the countdown may finish its last number for this long before the praise. The browser voice queues each number, so \"1\" often starts just as the hold ends. 0: the count stops the moment the rep is counted." },
  { key: "stuckExplainOn", group: "How Leena coaches", kind: "boolean", label: "Explain when she can't get an exercise going",
    help: "When something keeps the reps from counting while the patient is trying (placing, calibration, her own talking, not seeing them), Leena says why and what she needs, and it is recorded in the setup report." },
  { key: "stuckTriedSeconds", group: "How Leena coaches", kind: "number", min: 5, max: 60, step: 1, unit: "s", label: "Explain after the patient has tried for",
    help: "How long the patient tries while the reps are held before Leena explains why she isn't counting." },
  { key: "notStartedSeconds", group: "How Leena coaches", kind: "number", min: 20, max: 180, step: 5, unit: "s", label: "Nothing counted yet: say so after",
    help: "The reps are open but nothing has been counted or missed yet: after this long she says so and asks for one slowly." },
  { key: "explainEverySeconds", group: "How Leena coaches", kind: "number", min: 10, max: 120, step: 5, unit: "s", label: "One explanation at most every",
    help: "The shortest gap between two explanations (the most basic reason is explained first)." },
  { key: "explainSayMax", group: "How Leena coaches", kind: "number", min: 0, max: 5, step: 1, label: "Say each explanation at most (times per exercise)",
    help: "After this, an explanation is only recorded, not said. 0: never said, only recorded." },
  { key: "stallReleaseSeconds", group: "How Leena coaches", kind: "number", min: 5, max: 60, step: 1, unit: "s", label: "Let a guess go after",
    help: "When only a guess holds a trying patient (not sure who the patient is, waiting for the limb at rest, the set-up check), it is let go for the rest of the exercise after this long. Safety holds are never let go." },
  { key: "greetingMaxWords", group: "How Leena coaches", kind: "number", min: 15, max: 50, step: 1, unit: "words", label: "Opening greeting at most",
    help: "The AI's greeting after \"Good evening\" is said only if it is this short (and asks no question); otherwise a fixed line is said." },
  { key: "armOverLine", group: "How Leena coaches", kind: "number", min: 0.3, max: 0.9, step: 0.05, label: "Side bends: how far over the head",
    help: "With \"Arm not up and over the head\" ticked, the reaching hand must be this far above the nose, in torso lengths. Full reaches in our recordings sit 0.6-0.9; a hand by the ear 0.07-0.5." },
  { key: "armOverFloor", group: "How Leena coaches", kind: "number", min: 0.3, max: 0.9, step: 0.05, label: "Side bends: Leena may ease that to",
    help: "When the hand keeps dipping under the line, Leena may lower it, never under this. Set it equal to the line above to never ease." },
  { key: "uprightOn", group: "Coaching cues", kind: "boolean", label: "Arm raises: the body must stay upright",
    help: "An arm raise (forward or out to the side) counts only with the body upright at the top: no leaning or bending to the side to get the arm higher. If they lean, the hold waits, Leena says \"Keep your body upright, and lift from your shoulder.\" and a rep lowered that way is missed for posture. Off: only the arm is judged." },
  { key: "uprightTiltDeg", group: "Coaching cues", kind: "number", min: 15, max: 45, step: 1, unit: "°", label: "Arm raises: shoulders may tilt at most",
    help: "How far the line between the shoulders may tilt at the top. Good raises in our recordings stayed within about 15-19°; side bends passed off as raises tilted 29-38°." },
  { key: "uprightLeanDeg", group: "Coaching cues", kind: "number", min: 6, max: 30, step: 1, unit: "°", label: "Arm raises: body may lean sideways at most",
    help: "How far the body may lean to the side at the top. Good raises in our recordings stayed within 8°; side bends passed off as raises leaned 9-14°." },
  { key: "struggleStallSeconds", group: "When a patient struggles", kind: "number", min: 2, max: 10, step: 0.5, unit: "s", label: "A lift counts as a struggle after",
    help: "How long a lift must stay short of the target, at least half way there and no higher, before Leena treats it as a struggle (\"A little higher\" comes first). Needs \"When a patient struggles, be forgiving\" on." },
  { key: "struggleMaxEases", group: "When a patient struggles", kind: "number", min: 0, max: 5, step: 1, label: "Count a rep at their limit at most (times per exercise)",
    help: "Each time, the target is lowered to just under where they reached (never under the lowest target in Coaching cues) and kept there for the rest of the exercise. 0: never; every struggle gets a breather instead." },
  { key: "struggleBreatherSeconds", group: "When a patient struggles", kind: "number", min: 5, max: 30, step: 1, unit: "s", label: "A breather lasts",
    help: "When she can't count it, Leena reassures them, asks them to bring it down and pauses the reps this long, then invites another try. That attempt isn't counted as a miss." },
  { key: "struggleFewerAfter", group: "When a patient struggles", kind: "number", min: 1, max: 6, step: 1, label: "Fewer reps after (struggles in an exercise)",
    help: "Once this many struggles have happened in one exercise, Leena asks for fewer reps (once per exercise)." },
  { key: "struggleMaxFewer", group: "When a patient struggles", kind: "number", min: 0, max: 4, step: 1, unit: "reps", label: "At most this many fewer reps",
    help: "Never fewer than the reps already counted plus one. 0: she never lowers the rep target." },
  { key: "struggleMoveOnAfter", group: "When a patient struggles", kind: "number", min: 2, max: 8, step: 1, label: "Move on after (struggles in an exercise)",
    help: "Once this many struggles have happened and at least half the reps were tried, Leena moves to the next exercise. Never fewer than the fewer-reps count above." },
  // v0.166.0 (docs/GRADED_REPS.md, the owner: "It cannot be a yes or no"): graded reps and the live target.
  { key: "gradeOn", group: "Meeting the patient where they are", kind: "boolean", label: "Grade reps and follow the patient's level",
    help: "Each try is graded on how far and how long it was held: full (the physio's goal), partial (between the lowest that counts and the goal) or not yet. Leena keeps a live target between those two that drops after honest tries that fall short and rises again as soon as the patient does more. Off: today's pass or fail. For arm raises, arm out, knee straightening, curls and knee raises; not yet side bends, sit to stand or the alternating exercises. With this on, \"Count a rep at their limit\" in When a patient struggles is replaced by it (a breather still comes under the lowest that counts)." },
  { key: "gradeFloorPct", group: "Meeting the patient where they are", kind: "number", min: 30, max: 100, step: 5, unit: "%", label: "The least that counts",
    help: "As a share of the way from rest to the physio's goal (a knee from bent at 90°, an arm from hanging down). Leena never accepts less, and the live target never drops below it. 100: only the goal counts." },
  { key: "gradeAcceptablePct", group: "Meeting the patient where they are", kind: "number", min: 50, max: 100, step: 5, unit: "%", label: "\"Nearly there\" from",
    help: "A partial rep at or above this share of the goal is marked \"nearly there\" for the physio (and, in the next step, in Leena's words)." },
  { key: "gradeHoldFloorPct", group: "Meeting the patient where they are", kind: "number", min: 30, max: 100, step: 5, unit: "%", label: "The least of the hold that counts",
    help: "As a share of the physio's hold time. A hold let go before this isn't counted, and the live hold never drops below it." },
  { key: "gradePartialCounts", group: "Meeting the patient where they are", kind: "boolean", label: "Partial reps count toward the reps",
    help: "On: a partial rep counts, and is recorded as partial for the physio. Off: it's recorded but not counted, so the patient does more tries for the same reps." },
  { key: "gradeDropAfter", group: "Meeting the patient where they are", kind: "number", min: 1, max: 5, step: 1, label: "Lower the target after (short tries in a row)",
    help: "Tries in a row that fall short of the live target (not high enough, or the hold let go) before it drops to just under what they reached." },
  { key: "gradeDropMarginDeg", group: "Meeting the patient where they are", kind: "number", min: 0, max: 10, step: 1, unit: "°", label: "The lowered target sits under what they reached by",
    help: "So the next honest try succeeds. (A lowered hold sits 5% of the physio's hold time under what they held.)" },
  { key: "gradeRaiseByPct", group: "Meeting the patient where they are", kind: "number", min: 1, max: 25, step: 1, unit: "%", label: "Raise to their new best when they go past it by",
    help: "As a share of the way from rest to the goal. A rep that goes this far past the live target raises it to just under that rep. Never above the goal." },
  { key: "gradeRaiseAfter", group: "Meeting the patient where they are", kind: "number", min: 0, max: 5, step: 1, label: "Step up after (reps in a row at the target)",
    help: "Reps in a row at the live target before it rises a step on its own, so Leena invites a little more. 0: only when they go past it." },
  { key: "gradeStepPct", group: "Meeting the patient where they are", kind: "number", min: 0, max: 50, step: 5, unit: "%", label: "One step up is",
    help: "As a share of the way still left to the goal (at least 1°; a hold at least a quarter second)." },
  { key: "gradeFatiguePct", group: "Meeting the patient where they are", kind: "number", min: 5, max: 50, step: 5, unit: "%", label: "Don't raise when reps shrink by",
    help: "If the last two reps are this much (of the way to the goal) under their best earlier in the set, the patient is tiring: the target isn't raised." },
  // v0.167.0 (step 3): Leena's words for graded reps.
  { key: "gradeTellPartial", group: "Meeting the patient where they are", kind: "boolean", label: "Tell the patient a partial rep counts",
    help: "After the usual praise, Leena adds \"That one counts\" (or \"Nearly there, that counts\" above the \"nearly there\" line). Off: partial reps get the usual praise only." },
  { key: "gradeTellEvery", group: "Meeting the patient where they are", kind: "number", min: 1, max: 5, step: 1, label: "…on every this many partial reps",
    help: "1: every partial rep. 2 (the default): the first, the third, the fifth… so it doesn't become a refrain." },
  { key: "gradeSayMoves", group: "Meeting the patient where they are", kind: "boolean", label: "Say when the target moves",
    help: "When it drops: \"That's okay, it's great that you're trying. Let's aim for about here for now.\" Going past it mid-rep: \"There you go! Higher than before.\" When it rises: \"You can do it!\", and at the goal again \"That's the full movement. Brilliant.\" Off: the target line still moves, without words." },
  { key: "gradeNotYetReassure", group: "Meeting the patient where they are", kind: "number", min: 0, max: 5, step: 1, label: "Reassure after (tries under the lowest that counts, in a row)",
    help: "Then Leena says \"That's okay. Just go as far as is comfortable, and take your time.\" No \"no\", no head shake for it. 0: never." },
  { key: "seeTipAfterSeconds", group: "When Leena can't see the patient", kind: "number", min: 3, max: 30, step: 1, unit: "s", label: "Give a tip after",
    help: "How long the camera must keep losing the patient during an exercise (the body points slipping off them, too faint, or jumping) before Leena says what would help: step away from the furniture on one side, turn on a light, step closer, or more light and a plain wall. Each tip is for the cause she measured." },
  { key: "seeMaxTips", group: "When Leena can't see the patient", kind: "number", min: 0, max: 4, step: 1, label: "At most this many tips per exercise",
    help: "Each a different cause where there is one, at least 15 s apart. Once it clears she says \"That's better\". 0: no tips (it can still skip)." },
  { key: "seeSkipAfterSeconds", group: "When Leena can't see the patient", kind: "number", min: 20, max: 180, step: 5, unit: "s", label: "Skip the exercise after",
    help: "Time in one exercise that she couldn't see them, in all. Then she apologises and moves on; the summary marks it \"skipped: couldn't see\" and the physio gets an alert. She never swaps in an exercise the physio didn't prescribe." },
  { key: "seeRetryAtEnd", group: "When Leena can't see the patient", kind: "boolean", label: "Try a skipped exercise once more at the end",
    help: "After the last exercise, she tries each one skipped for this reason once more (\"Before we finish, let's try...\"). If she still can't see them it is left there." },
  { key: "noCountTipMisses", group: "When tries keep not counting", kind: "number", min: 0, max: 12, step: 1, label: "Give a tip after (missed tries in a row)",
    help: "Tries since the last counted rep that didn't count (too low, not held, not lowered...). Then once per exercise Leena says to slow down, go as far as is comfortable and hold. 0: no tip." },
  { key: "noCountSkipMisses", group: "When tries keep not counting", kind: "number", min: 4, max: 20, step: 1, label: "Move on after (missed tries in a row)",
    help: "With the time below also reached, Leena says it's fine, leaves the exercise and, if \"Try a skipped exercise once more at the end\" is on, comes back to it at the end. A counted rep starts the count again. The physio gets an alert with how close the tries came." },
  { key: "noCountSkipSeconds", group: "When tries keep not counting", kind: "number", min: 30, max: 240, step: 5, unit: "s", label: "…and at least this long trying",
    help: "Time the reps were open (placed, not paused or resting) since the last counted rep." },
  { key: "noCountHardMisses", group: "When tries keep not counting", kind: "number", min: 8, max: 40, step: 1, label: "Or move on after this many, quickly",
    help: "Many quick misses (a second each) also move on once 40 s were spent trying." },
  { key: "closeUnfinishedDays", group: "Patient portal", kind: "number", min: 1, max: 30, step: 1, unit: "days", label: "Close unfinished protocols after",
    help: "A protocol the patient started but didn't finish (stopped, left, or finished early) closes itself this long after they last worked on it: it leaves their to-do list and shows as \"Not finished in time\". What they did stays saved. Until then they can continue where they left off. Protocols never started stay to do." },
  { key: "setupCheckOn", group: "Set-up check", kind: "boolean", label: "Check the set-up before each position's exercises",
    help: "Once per position (sitting, standing, side on...), before its first exercise: can the camera measure this patient here? First the room: she waits for her AI look at the set-up (when on) and says what it found, then the body. Leena checks, from the body points, what is switched on below, and for the first problem says one fix (\"step back a little\", \"close the curtains behind you\"), checks once more, and then carries on either way, noting what was left for the physio (the summary and the results). It is not a range check: nothing about the patient's range is measured or said. Replaces the body scan and the range check; off, those run as before." },
  { key: "setupSweepOn", group: "Set-up check", kind: "boolean", label: "Arm sweep (arm exercises)",
    help: "\"Reach both arms up high, then out wide, and back down\": the hands and elbows must stay in the picture. A hand that leaves the picture gets the way to move (step back, move left or right)." },
  { key: "setupLegsOn", group: "Set-up check", kind: "boolean", label: "Leg lift (leg exercises)",
    help: "\"Lift one foot a little off the floor, then the other\" (standing: \"one heel, then the other\"): each foot must lift where the camera can see it, and stay in the picture." },
  { key: "setupTrackingOn", group: "Set-up check", kind: "boolean", label: "The points stay on the body while moving",
    help: "Through the arm sweep or the leg lift, the body points must follow the body: no bone longer than a real one, left and right never swapped, no point leaping across the picture (a point caught on the wall or the chair). If they don't, Leena asks for a plain wall behind them and more light. Tuned on the recorded sessions: it found the run where the tracker left the patient's body, and stays quiet in good ones." },
  { key: "setupFeetOn", group: "Set-up check", kind: "boolean", label: "Feet in the picture (standing and leg exercises)",
    help: "For positions standing up or with leg exercises, both ankles must be in the picture, or Leena asks the patient to step back." },
  { key: "setupLightOn", group: "Set-up check", kind: "boolean", label: "Lighting",
    help: "Too dark, or bright light behind the patient (a window: part of the picture blown out white), which makes the body points unreliable." },
  { key: "setupClothingOn", group: "Set-up check", kind: "boolean", label: "Clothing that blends in",
    help: "In good light, every point found but only faintly: usually a top close to the colour of the wall behind. Leena suggests a top that stands out, or more light." },
  { key: "setupClothingScore", group: "Set-up check", kind: "number", min: 0.5, max: 0.9, step: 0.05, unit: "", label: "Clothing: faint when the points' confidence is under",
    help: "The camera's average confidence in the body points (0 to 1) below which, in good light, the clothing is called out. Lower is more forgiving." },
  { key: "setupRetries", group: "Set-up check", kind: "number", min: 0, max: 3, step: 1, unit: "", label: "Fixes to ask for before carrying on",
    help: "How many times Leena asks for a fix and checks again. After that she carries on with the problem noted." },
  { key: "setupBudgetSeconds", group: "Set-up check", kind: "number", min: 10, max: 90, step: 5, unit: "s", label: "The check takes at most",
    help: "However it is going, the check ends by then and the exercise starts, with what is left noted for the physio." },
  { key: "setupQuietOn", group: "Set-up check", kind: "boolean", label: "Returning patients: a quiet check when nothing has changed",
    help: "When last session's check passed at the same position and the patient sits or stands the same way (the same size in the picture, facing the camera the same way, the same posture), Leena checks in about 3 seconds without saying anything and goes straight to the exercise. If anything is different, or the light or the picture isn't good enough, she says \"Things look a little different today\" and does the full check." },
  { key: "setupLookNotes", group: "Set-up check", kind: "text", maxLength: 600, label: "What Leena's AI look should also check",
    help: "Your clinic's own instructions, added to what the AI look at the set-up checks (when \"Leena looks at the set-up\" is on), for example \"Patients after hip surgery must use a chair with arms\". It already checks the space around them, the camera, the light, the clothing, the furniture and others in view. It only advises; the measurements decide." },
  { key: "stallSeconds", group: "Coaching cues", kind: "number", min: 0.5, max: 5, step: 0.5, unit: "s", label: "\"A little higher\" after",
    help: "How long the arm must stop short of the target before the coach asks for a little more." },
  { key: "showSessionDetails", group: "Session screen", kind: "boolean", label: "Show the details under the coach and camera",
    help: "The panels under the session screen: live coaching, exercise progress, the next exercise, what the camera sees, the session details table and the logs. Off (the default), Leena and the camera fill the screen. The logs are still saved either way." },
  { key: "showSetupReport", group: "Session screen", kind: "boolean", label: "Show Leena's set-up report on the summary",
    help: "At the bottom of the summary: how placing and each calibration went, what Leena saw, said and tried, and where she got stuck. For testing; switch it off for patients." },
  { key: "awayPauseSeconds", group: "Walking away", kind: "number", min: 3, max: 60, step: 1, unit: "s", label: "Pause when not seen for",
    help: "Nobody in view this long: the coach pauses and says \"I can't see you\"." },
  { key: "awayCountdownSeconds", group: "Walking away", kind: "number", min: 10, max: 300, step: 5, unit: "s", label: "Start the countdown at",
    help: "When the \"Saving and closing in…\" countdown appears." },
  { key: "awayEndSeconds", group: "Walking away", kind: "number", min: 20, max: 600, step: 5, unit: "s", label: "Save and close at",
    help: "When the session is saved as paused and closed." },
  { key: "captureVideo", group: "Movement Library", kind: "boolean", label: "Record video in Record new sessions",
    help: "Only when the person has signed the video consent. Video is recorded only during the calibration and each attempt (not while getting into place or resting), to keep the files small. Therapy sessions are filmed only with \"Film therapy sessions\" (Session video) and the patient's own session video consent." },
  { key: "videoQuality", group: "Movement Library", kind: "choice", label: "Video quality",
    options: [{ value: "480", label: "480p (clearest, ~2.5 MB a minute)" }, { value: "360", label: "360p (~1.5 MB a minute)" }, { value: "240", label: "240p (smallest, ~0.8 MB a minute; faces and hands are hard to make out)" }],
    help: "The size of the saved video. 15 frames a second. Measurements don't depend on it: they are taken from the full camera picture." },
  { key: "videoMaxSeconds", group: "Movement Library", kind: "number", min: 60, max: 300, step: 15, unit: "s", label: "Most video per recording",
    help: "When this much video has been recorded, the recording ends and goes to the check of attempts." },
  { key: "captureAwayEndSeconds", group: "Movement Library", kind: "number", min: 10, max: 120, step: 5, unit: "s", label: "End a recording when nobody is seen for",
    help: "Once the recording has started, nobody in view this long ends it (what was recorded is kept)." },
  { key: "videoRetention", group: "Movement Library", kind: "choice", label: "Keep videos for",
    options: [{ value: "30", label: "30 days" }, { value: "60", label: "60 days" }, { value: "90", label: "90 days" }, { value: "180", label: "6 months" }, { value: "365", label: "1 year" }, { value: "keep", label: "Until consent is withdrawn" }],
    help: "Videos are deleted this long after they are recorded (the body points and labels stay). A withdrawn video consent deletes them at once. Applies to videos recorded from now on." },
  { key: "therapyVideo", group: "Session video", kind: "boolean", label: "Film therapy sessions",
    help: "Records a video of each exercise in a patient's sessions, for their physio to watch, only for patients who have given session video consent (on their page, or in their portal). Only the exercises are filmed, not getting ready, resting or walking away; no sound. Off until you've tried it on your clinic's computers." },
  { key: "therapyVideoQuality", group: "Session video", kind: "choice", label: "Session video quality",
    options: [{ value: "480", label: "480p (clearest, ~2.5 MB a minute)" }, { value: "360", label: "360p (~1.5 MB a minute)" }, { value: "240", label: "240p (smallest, ~0.8 MB a minute)" }],
    help: "The size of the saved video, 15 frames a second. Measurements don't depend on it." },
  { key: "therapyVideoRetention", group: "Session video", kind: "choice", label: "Keep session videos for",
    options: [{ value: "30", label: "30 days" }, { value: "60", label: "60 days" }, { value: "90", label: "90 days" }, { value: "180", label: "6 months" }, { value: "365", label: "1 year" }, { value: "keep", label: "Until consent is withdrawn" }],
    help: "Session videos are deleted this long after they are recorded; the session's results and body points stay. Withdrawing the consent deletes them at once." },
  { key: "reviewShowVideo", group: "Movement Library", kind: "boolean", label: "Review: show the video",
    help: "The review screen plays the video, when the recording has one." },
  { key: "reviewShowSkeleton", group: "Movement Library", kind: "boolean", label: "Review: show the stick figure",
    help: "The body points the camera tracked, drawn over the video (or on their own when there is no video)." },
  { key: "reviewShowAngles", group: "Movement Library", kind: "boolean", label: "Review: show the measured angles",
    help: "The angle the system measures, written at the joint on the video, so it can be checked against a goniometer or inclinometer." },
];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Free text from the Coach Lab: printable characters only, trimmed, at most `max`. */
export function cleanText(v: string, max: number): string {
  return v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim().slice(0, max);
}

/** Saved (possibly partial, old or bad) values -> a complete, safe set. */
export function resolveCoachSettings(saved: unknown): CoachSettings {
  const src = (saved && typeof saved === "object" ? saved : {}) as Record<string, unknown>;
  const out: CoachSettings = { ...COACH_DEFAULTS };
  for (const d of COACH_SETTING_DEFS) {
    const v = src[d.key];
    if (d.kind === "boolean") {
      if (typeof v === "boolean") (out as any)[d.key] = v;
    } else if (d.kind === "text") {
      if (typeof v === "string") (out as any)[d.key] = cleanText(v, d.maxLength ?? 600);
    } else if (d.kind === "choice") {
      if (typeof v === "string" && d.options?.some(o => o.value === v)) (out as any)[d.key] = v;
    } else if (typeof v === "number" && Number.isFinite(v)) {
      (out as any)[d.key] = clamp(v, d.min ?? -Infinity, d.max ?? Infinity);
    }
  }
  // Keep the pairs in order.
  if (out.guideOrbitNearDeg > out.guideOrbitFarDeg) out.guideOrbitNearDeg = out.guideOrbitFarDeg;
  out.awayCountdownSeconds = Math.max(out.awayCountdownSeconds, out.awayPauseSeconds + 1);
  out.awayEndSeconds = Math.max(out.awayEndSeconds, out.awayCountdownSeconds + 5);
  if (out.armOverFloor > out.armOverLine) out.armOverFloor = out.armOverLine;
  if (out.struggleMoveOnAfter < out.struggleFewerAfter) out.struggleMoveOnAfter = out.struggleFewerAfter;
  return out;
}

/** Only the values that differ from the defaults (what gets saved). */
export function changedFromDefaults(s: CoachSettings): Partial<CoachSettings> {
  const out: Partial<CoachSettings> = {};
  for (const k of Object.keys(COACH_DEFAULTS) as (keyof CoachSettings)[]) {
    if (s[k] !== COACH_DEFAULTS[k]) (out as any)[k] = s[k];
  }
  return out;
}

/** The guide's viewing angle on its slow walk round the patient, at time t (s). */
export function orbitYaw(s: CoachSettings, tSeconds: number): number {
  const mid = (s.guideOrbitNearDeg + s.guideOrbitFarDeg) / 2;
  const half = (s.guideOrbitFarDeg - s.guideOrbitNearDeg) / 2;
  if (!s.guideOrbitOn) return s.guideOrbitFarDeg;
  return mid + half * Math.sin(tSeconds * (2 * Math.PI / s.guideOrbitSeconds));
}

/** v0.109.0: the figure the guide panel draws: the coach's, unless the clinic chose another. */
export function guideFigure(s: Pick<CoachSettings, "guideCharacter" | "coach">): "woman" | "man" | "stick" {
  if (s.guideCharacter !== "coach") return s.guideCharacter;
  return s.coach === "shawn" ? "man" : "woman";
}
