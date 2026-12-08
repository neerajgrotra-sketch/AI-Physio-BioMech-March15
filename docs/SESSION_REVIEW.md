# Session review: what the patient reads, what the physio reviews

2026-12-07, the owner's request: "need a way to read the session analysis and the physio's comments on the session
summary", then: "simplify what we show the patient and move the clinical summary to the physio to review against the
session and add their own commentary … a recording with video that has the patient and the body markers on it; the
physio can turn off the markers and analyse the video only, or turn off the video and see the markers only … then give
their final summary. This will be perhaps one of the most valuable features." Built slowly, one step per PR. Tick each
step off in the PR that does it.

## Decisions (the owner, 2026-12-07)

- The patient sees a simple summary; the clinical summary is for the physio only.
- The session score stays for the patient (it may prompt them to strive for better).
- Any physio in the clinic may review any of its sessions.
- Therapy sessions will be recorded on video, with the body markers drawn over it and each layer switchable.
- The patient reads the physio's comments; no replies (no patient talk-back, BACKLOG.md).

## What there was (2026-12-07)

- One AI call at the end of a session wrote a clinical report, and the end screen showed it to the patient under "Your
  Coach Says". `summary_patient` and `summary_clinical` existed but were never written (0 of 115 results);
  `physio_notes` was never written either.
- Body points: 117 therapy recordings across 31 sessions (`session_recordings`, one per exercise, keyed by the
  assignment), replayable by the Movement Library's review screen (`ReviewPage`, `BodyView`, `AngleGraph`).
- Video: only Record new captures, with video consent (`lib/library/captureVideo.ts`, `lib/session/videoCapture.ts`,
  bucket `capture-videos`, retention sweep); none recorded yet. `BodyView` already draws the video with the stick figure
  and angles over it, each switchable.

## Steps

### Step 1, v0.64.0: two summaries; a simple one for the patient — done

- `lib/session/patientSummary.ts`: a headline from the numbers, one thing that went well and one for next time (the AI,
  fast model, JSON, checked for degrees and clinical words; else `fallbackSummary` from the reps and failure reasons),
  saved as JSON in `summary_patient`. The clinical text is saved as `summary_clinical` (and `claude_summary`).
- The end screen: headline, session score, what went well, for next time, each exercise's reps, what's not done yet. No
  clinical text, no degrees. "View Debug Logs" only with the clinic's session details on.
- The portal: Leena's two lines on the last session and in History; "How it went" on a stopped session's card;
  `?session=<result id>` opens a run (for the notification links of step 3). Older runs show the facts only.

### Step 2, v0.65.0: the physio's session list — done

- On a patient's page: every run with date, status (completed / finished early / paused), exercises done, reps counted
  of planned, the score, reach as % of target, the main faults, how the patient felt, Reviewed / Not reviewed.
- A clinic-wide "To review" list (newest first, runs not yet reviewed), as an admin tab.
- Built: `lib/review/runs.ts` (`runSummary`, `faultsOf`, `endedWords`, `toReview`), `components/admin/SessionRuns.tsx`
  (`loadRuns`, `RunsList`), "Session runs" on the patient's page, the "📥 To review" tab, and Mark reviewed on a run's
  result (`session_results.physio_reviewed`, with `reviewed_at` / `reviewed_by` from migration
  `20261218000000_run_review.sql`, applied). Library captures are left out.

### Step 3: the session review page, and the physio's commentary

- One page per run: the numbers; the AI clinical summary to check against the session; a whole-session timeline
  (exercises as blocks, each rep ✓ / ✕ with its reason, and what Leena did: placement, scans, corrections, decisions,
  walk-aways, from the run's debug log); per exercise the body-point replay (reusing the Library review: stick figure,
  angle graph, attempts) and a rep table.
- Commentary: a private clinical note (clinic only), a comment for the patient (portal "From your physio" on that
  session, the bell, the optional email), Mark reviewed.
- Data: the review lives on the run itself (`session_results`: `physio_reviewed`, `reviewed_at`, `reviewed_by` since
  step 2; the private clinical note in the existing `physio_notes`), `patient_notes.result_id`
  (the patient comment, so the existing notification trigger and email work), and a `run_id` made at Begin and sent with
  the results and every recording and video, so each belongs to its run (a resumed session has several runs, and
  recordings are keyed by the assignment today).

### Step 4: video of therapy sessions (built in v0.69.0)

Built as planned, with these choices: its own consent kind `session_video` (the Library's video-v1 says video is
never recorded in therapy sessions), docs/consent/session-video-v1.md (draft); the clinic's Coach Lab "Film therapy
sessions" is off by default until tried on the clinic's computers; files in their own private bucket
`therapy-videos`, rows in `session_videos` (not tied to the recordings, paired with a run by time); the run's videos
play on its result ("Session video"). Not yet measured: CPU on a mid-range laptop with both the pose model and the
recorder running.


- Consent first: the patient's `video` consent (the consent records the Library uses, through the patient's subject),
  asked for in the portal or by the physio on paper; without it, no video, and the body points still work.
- Recording, made efficient (reusing the capture pipeline):
  - the camera picture copied to a canvas at 360p, 15 frames a second, recorded with MediaRecorder (WebM; MP4 on Safari),
    about 1.5 MB a minute;
  - only while exercising: each exercise from its first rep to its last (the calibration too), not placement, rests,
    the greeting or walk-aways (`ClipGate`, widened from attempts to the exercise); a typical 15-minute session is about
    6-8 minutes of video, about 10 MB; since v0.72.0 the whole exercise from its start (step 5a);
  - one file per exercise, uploaded at the exercise's end straight into private storage with a signed link (no request
    size limit, nothing lost if the browser closes later), timed on the body-point recording's clock so markers and
    picture line up;
  - kept for the clinic's retention period, then deleted (the existing sweep); deleted on consent withdrawal.
- No face blurring for therapy video (the physio is the patient's own clinician), to be confirmed in the consent
  wording (docs/consent).
- Measured before turning it on: CPU on a mid-range laptop (the pose model and the recorder together), upload size,
  and that the session's rep counting is unchanged.

### Step 5: review with video, and the final summary

- v0.72.0 (the owner, after watching the first therapy videos: "without what Leena guided … and without body parts
  mapping, it has no meaning"): step 5a records what the player needs. Each exercise is filmed whole (the
  explanation, demonstration, placing and calibration too; `MAX_THERAPY_SECONDS` 420), and each exercise's recording
  carries `tracks` (lib/replay/sessionTrack.ts): the voice's lines with when each started, was heard and ended, Leena's
  figure (what drew her, 10 times a second) and her "no, no" and celebration. Step 5b, the player: the video with the
  body points and angles, Leena redrawn beside it, her voice replayed (Marin, by text) at the logged moments with
  captions, each layer switchable, markers for each lift and calibration attempt. 5c (optional): one combined file.
- v0.73.0, step 5b done: "Session replay" on the run's result (components/admin/SessionReplay.tsx, lib/replay/player.ts):
  the timeline marks reps counted and missed and Leena's corrections (calibration attempts are marked through their
  corrections; their own times aren't in the recording yet). Still to do from this step: the physio's final summary.
- The review page plays each exercise's video with the layers switchable: video, body markers, angles (as `BodyView`),
  the rep timeline under it (click a rep to jump), speeds 0.5-2x, frame by frame.
- The physio writes their final summary for the run (clinical, private) and, if they want, the comment for the patient;
  the AI summary can be copied in as a starting point.

### Step 6: from review to action

- "Adjust next session" from the review: the existing session editor, filled in (target, reps, hold, how forgiving),
  with the reason kept; goals and precautions edited from the same place; later, trends across sessions.
- Goals exist since v0.66.0 (`patient_goals`, the patient's page and the portal, with trophies); the review should link
  to them and show which a run moved forward.
