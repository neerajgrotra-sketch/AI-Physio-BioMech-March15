-- ============================================================
-- Session recordings for replay tests (v0.16.0, the rebuild's step 4)
-- ============================================================
-- One row per exercise of a session: what the rep loop saw each frame (body
-- points only, no images), gzipped JSON in the format of
-- lib/testing/recording.ts. Written by app/api/session/recording with the
-- service role (patients are not signed in); the clinic's staff can read
-- their own. Replayed by lib/testing/recordings.test.ts.
-- ============================================================

create table if not exists public.session_recordings (
  id             uuid primary key default gen_random_uuid(),
  session_id     uuid not null references public.sessions(id) on delete cascade,
  clinic_id      uuid references public.clinics(id) on delete set null,
  exercise_index integer not null,
  slug           text not null,
  app_version    text,
  frame_count    integer not null,
  byte_size      integer not null,
  encoding       text not null default 'gzip' check (encoding in ('gzip', 'json')),
  data           bytea not null,
  created_at     timestamptz not null default now()
);

create index if not exists session_recordings_session_idx on public.session_recordings (session_id);

alter table public.session_recordings enable row level security;

create policy physio_read_session_recordings on public.session_recordings
  for select using (clinic_id = public.my_clinic_id());
