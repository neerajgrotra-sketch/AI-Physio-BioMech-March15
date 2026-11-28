# Recorded sessions

Each file is one exercise of a real session, as the rep loop saw it (body points only, no images), in the format of
`lib/testing/recording.ts`. `lib/testing/recordings.test.ts` replays every file here and checks the same reps and
failure reasons come out as were counted live.

Name a file after the assignment and exercise, for example `A-A8452F67-0-shoulder_flexion_right.json.gz`, and say in
the commit what the run showed. If a change to the engine is meant to change a recording's outcome (a fix), keep the
file and add the new expectation to `EXPECT` in the test, with the reason.

To get one: the `session_recordings` table (Supabase ai-physio-v2), one row per exercise. With the SQL editor or the
Supabase tools: `select encode(data, 'base64') from session_recordings where session_id = '<uuid>' and exercise_index = 0`,
then `base64 -d > file.json.gz`. Long rows can be read in slices with `substring(encode(data,'base64') from N for 200000)`.
