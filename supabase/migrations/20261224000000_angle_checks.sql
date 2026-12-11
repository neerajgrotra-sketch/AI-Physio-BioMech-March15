-- ============================================================
-- Checks against an instrument (v0.76.0, the physio validating the measured angles with a goniometer)
-- ============================================================
-- With Coach Lab "Show the measured angles (for checking)" on, the session screen has a 📏 Check button: it keeps
-- the app's readings at that moment (every joint the exercise shows, and the number the reps are counted with) and
-- the reading the physio took with the instrument, so the app's error can be measured per exercise, joint, camera
-- view and posture (lib/review/angleChecks.ts, shown in the Movement Library). Body points only (the 17 landmarks):
-- no picture is stored. Written only by app/api/session/angle-check (service role, the session id is the key, only
-- while the clinic has the setting on); the clinic's staff read them and may delete a mistaken one.
-- ============================================================

create table if not exists public.angle_checks (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  clinic_id       uuid not null references public.clinics(id) on delete cascade,
  session_id      uuid not null references public.sessions(id) on delete cascade,
  template_id     uuid references public.exercise_templates(id) on delete set null,
  exercise_slug   text not null,
  taken_at        timestamptz not null,
  joint           text not null,
  label           text not null,
  app_deg         real,
  counted_deg     real,
  readings        jsonb not null default '[]'::jsonb,
  instrument      text not null check (instrument in ('goniometer', 'inclinometer', 'other')),
  instrument_deg  real not null check (instrument_deg between -180 and 360),
  view            text,
  posture         text,
  phase           text,
  points          jsonb,
  note            text check (note is null or char_length(note) <= 300),
  app_version     text
);

create index if not exists angle_checks_clinic_slug on public.angle_checks (clinic_id, exercise_slug, taken_at desc);
create index if not exists angle_checks_session on public.angle_checks (session_id);

alter table public.angle_checks enable row level security;

drop policy if exists staff_read_angle_checks on public.angle_checks;
create policy staff_read_angle_checks on public.angle_checks for select
  using (public.is_staff() and clinic_id = public.my_clinic_id());

drop policy if exists staff_delete_angle_checks on public.angle_checks;
create policy staff_delete_angle_checks on public.angle_checks for delete
  using (public.is_staff() and clinic_id = public.my_clinic_id());
