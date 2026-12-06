-- v0.55.0 (station set-up): what Leena learned about the patient's set-up during a session (each arm check's range or
-- what she saw instead, each exercise's resting position, and every time she took it again or re-checked because the
-- patient moved, turned, sat or stood, or came back). Written by app/api/session/results (service role), cleaned by
-- lib/session/learned.ts cleanLearned; shown on the admin result as "What Leena learned". Row level security is
-- unchanged (the clinic's staff read their results).
alter table public.session_results add column if not exists calibration jsonb;
comment on column public.session_results.calibration is
  'v0.55.0: what Leena learned about the set-up: [{ at, station, kind: arm | rest | change, text }], at most 60.';
