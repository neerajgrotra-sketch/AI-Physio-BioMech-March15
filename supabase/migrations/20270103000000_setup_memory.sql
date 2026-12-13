-- v0.102.0 (docs/LEENA.md M1): how the patient was set up in this run, so the next session starts from it.
-- { v, at, arms: [{ side, kind, station, outcome, range, rest, plane, elbow, at }],
--   stations: [{ station, body: { torso, shoulderW, facing, posture, armShare }, at }], room }
-- Written only by app/api/session/results (service role, lib/setup/setupMemory.ts cleanMemory).
-- Body proportions and choices only: no picture, no face, nothing identifying.
alter table public.session_results add column if not exists setup_memory jsonb;
