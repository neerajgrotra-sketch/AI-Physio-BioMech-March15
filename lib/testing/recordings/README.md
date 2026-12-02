# Recorded sessions

Each file is one exercise of a real session, as the rep loop saw it (body points only, no images), in the format of
`lib/testing/recording.ts`. `lib/testing/recordings.test.ts` replays every file here and checks the same reps and
failure reasons come out as were counted live.

**These files are never committed** (`.gitignore`): they are movement data about real people and this repository is
public. They live in the database (`public.session_recordings`, readable only by the clinic's staff) and are pulled
here when needed:

```bash
NODE_USE_ENV_PROXY=1 node scripts/pull-recordings.mjs A-30156354
```

That needs a Supabase secret key for ai-physio-v2, as `SUPABASE_SECRET_KEY` or as the cloud environment's network
secret for the project host (header `apikey`). With no files here, the real-recording tests are skipped.

If a change to the engine is meant to change a recording's outcome (a fix), add its new expectation to `EXPECT` in
the test, keyed by the file name (`<A-code>-<exercise index>-<slug>.json.gz`), with the reason; the file itself stays
out of git.

## Labels and the scoreboard (docs/ARCHITECTURE.md, the abduction proof)

Next to a recording, `<recording>.labels.json` says what SHOULD have happened, attempt by attempt;
`lib/testing/scoreboard.test.ts` replays the recording and scores the rep engine against it (reps right, good reps
failed, bad reps passed, fault reasons right) and checks the proof's pass criteria. Labels are never committed either.

For the owner's scripted abduction runs (the 8-rep order in docs/ARCHITECTURE.md), one line is enough:

```json
{ "recording": "A-1234ABCD-0-shoulder_abduction_left.json.gz", "script": "abduction" }
```

For anything else, list the attempts (faults: in_front, bent_elbow, too_low, hold, other_arm, one_side, other):

```json
{ "recording": "A-…json.gz", "source": "review",
  "attempts": [ { "kind": "counted" }, { "kind": "missed", "fault": "in_front" } ] }
```

Run it with `npx vitest run lib/testing/scoreboard.test.ts`; the report is printed.
