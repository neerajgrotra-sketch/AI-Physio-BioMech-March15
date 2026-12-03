-- ============================================================
-- 20261204000000_capture_mode.sql
-- ============================================================
-- Step 0b PR 3 (docs/ARCHITECTURE.md D4): "Record new", the Movement Library's capture mode.
--
-- A capture is a one-exercise session run with Leena as usual, for a person in the Library (a volunteer or a patient,
-- by subject, never by name) following a script. The session row says so:
--   capture_subject_id  who is being recorded (the session has no patient_id, so a capture never counts as therapy
--                       and never enters a patient's history);
--   capture_script      the script followed (lib/library/captureScripts.ts), null for free movement;
--   capture_posture     seated / standing / either, chosen when the capture was set up.
-- app/api/session/recording saves a capture session's recording as source 'capture' with that subject and script, and
-- refuses it if the person's recordings consent is not active.
--
-- recording_labels: what was done in each attempt of a recording. Observations, not verdicts (lib/testing/labels.ts):
-- reached the person's own target, held, faults. Source 'script' rows come from the capture's script, checked by the
-- operator afterwards (as_planned false = it went differently, and the row says what actually happened); 'physio' rows
-- come from the review screen (step 0b PR 4) with a grade and a comment. Saved by app/api/session/labels (service role,
-- the session id is the key, like the recording) and read by the clinic's staff.
-- ============================================================

alter table public.sessions add column if not exists capture_subject_id uuid references public.subjects(id) on delete cascade;
alter table public.sessions add column if not exists capture_script text;
alter table public.sessions add column if not exists capture_posture text;
alter table public.sessions drop constraint if exists sessions_capture_posture_check;
alter table public.sessions add constraint sessions_capture_posture_check
  check (capture_posture is null or capture_posture in ('seated', 'standing', 'either'));
alter table public.sessions drop constraint if exists sessions_capture_not_patient;
alter table public.sessions add constraint sessions_capture_not_patient
  check (capture_subject_id is null or patient_id is null);
create index if not exists sessions_capture_subject_idx on public.sessions (capture_subject_id) where capture_subject_id is not null;

create table if not exists public.recording_labels (
  id              uuid primary key default gen_random_uuid(),
  recording_id    uuid not null references public.session_recordings(id) on delete cascade,
  clinic_id       uuid references public.clinics(id) on delete cascade,
  attempt         integer not null check (attempt >= 0 and attempt < 200),
  source          text not null check (source in ('script', 'physio')),
  reached         boolean,
  held            boolean,
  faults          text[] not null default '{}',
  approx_peak_deg real,
  note            text check (char_length(note) <= 300),
  as_planned      boolean,
  grade           text check (grade in ('full', 'partial', 'attempted', 'would_not_count')),
  comment         text check (char_length(comment) <= 1000),
  labelled_by     uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now()
);
create unique index if not exists recording_labels_script_once on public.recording_labels (recording_id, attempt) where source = 'script';
create index if not exists recording_labels_recording_idx on public.recording_labels (recording_id);

alter table public.recording_labels enable row level security;
drop policy if exists staff_read_labels on public.recording_labels;
create policy staff_read_labels on public.recording_labels for select using (clinic_id = public.my_clinic_id());
drop policy if exists staff_insert_labels on public.recording_labels;
create policy staff_insert_labels on public.recording_labels for insert with check (clinic_id = public.my_clinic_id());
drop policy if exists staff_update_labels on public.recording_labels;
create policy staff_update_labels on public.recording_labels for update
  using (clinic_id = public.my_clinic_id()) with check (clinic_id = public.my_clinic_id());
drop policy if exists staff_delete_labels on public.recording_labels;
create policy staff_delete_labels on public.recording_labels for delete using (clinic_id = public.my_clinic_id());
