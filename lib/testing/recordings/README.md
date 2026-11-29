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
