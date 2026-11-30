-- v0.22.0: how each exercise was done, as the camera saw it: standing, seated or a mix
-- (arm exercises, when the session asked the patient to stand).
alter table public.exercise_results
  add column if not exists posture text check (posture in ('standing', 'seated', 'mixed'));
comment on column public.exercise_results.posture is 'standing / seated / mixed, as the camera saw it (v0.22.0)';
