-- ============================================================
-- The calibration record, saved with each run (v0.71.0, the owner: "calibration results should be recorded as part
-- of session logs so that the physio can verify").
-- ============================================================
-- One entry per arm check (lib/session/calibrationRecord.ts CalibrationCheck): which arm and movement, where the arms
-- rested in the rest step and whether they were still, every lift with what it was judged (accepted, the wrong arm,
-- both arms, out to the side, in front, the elbow bent, not held still, a small lift), what was learned (the range,
-- the resting place, each arm's form references, any reference refused) or that the usual settings were used, whether
-- the arm came back down to rest, and the AI's view of the calibration picture (which arm, forward or out to the
-- side, the elbow, the posture) and whether it agreed. Text and numbers only: no picture is stored. Read by the
-- clinic's staff through session_results' existing policies.
-- ============================================================

alter table public.session_results add column if not exists calibration_checks jsonb;
