-- ============================================================
-- 20261205000000_recording_review.sql
-- ============================================================
-- Step 0b PR 4 (docs/ARCHITECTURE.md D4): the physio's review of a recording.
--
-- recording_reviews: one per physio per recording: their comment on the whole recording and when. A second physio's
-- review is a second row (the sample for agreement, Cohen's kappa, later).
-- recording_labels: physio rows (source 'physio') are one per attempt per physio, with the attempt's time in the
-- recording (from_ms, to_ms: the attempts the review screen found in the angle), and are written by that physio only:
-- the staff policies now allow inserting, changing and deleting your own physio rows, never the script's (those come
-- from app/api/session/labels with the service role).
-- ============================================================

create table if not exists public.recording_reviews (
  id            uuid primary key default gen_random_uuid(),
  recording_id  uuid not null references public.session_recordings(id) on delete cascade,
  clinic_id     uuid references public.clinics(id) on delete cascade,
  reviewer      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  comment       text check (char_length(comment) <= 2000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (recording_id, reviewer)
);
create index if not exists recording_reviews_recording_idx on public.recording_reviews (recording_id);

alter table public.recording_reviews enable row level security;
drop policy if exists staff_read_reviews on public.recording_reviews;
create policy staff_read_reviews on public.recording_reviews for select using (clinic_id = public.my_clinic_id());
drop policy if exists staff_insert_own_review on public.recording_reviews;
create policy staff_insert_own_review on public.recording_reviews for insert
  with check (clinic_id = public.my_clinic_id() and reviewer = auth.uid());
drop policy if exists staff_update_own_review on public.recording_reviews;
create policy staff_update_own_review on public.recording_reviews for update
  using (clinic_id = public.my_clinic_id() and reviewer = auth.uid())
  with check (clinic_id = public.my_clinic_id() and reviewer = auth.uid());
drop policy if exists staff_delete_own_review on public.recording_reviews;
create policy staff_delete_own_review on public.recording_reviews for delete
  using (clinic_id = public.my_clinic_id() and reviewer = auth.uid());

alter table public.recording_labels add column if not exists from_ms integer;
alter table public.recording_labels add column if not exists to_ms integer;
alter table public.recording_labels alter column labelled_by set default auth.uid();
create unique index if not exists recording_labels_physio_once on public.recording_labels (recording_id, attempt, labelled_by) where source = 'physio';

drop policy if exists staff_insert_labels on public.recording_labels;
create policy staff_insert_labels on public.recording_labels for insert
  with check (clinic_id = public.my_clinic_id() and source = 'physio' and labelled_by = auth.uid());
drop policy if exists staff_update_labels on public.recording_labels;
create policy staff_update_labels on public.recording_labels for update
  using (clinic_id = public.my_clinic_id() and source = 'physio' and labelled_by = auth.uid())
  with check (clinic_id = public.my_clinic_id() and source = 'physio' and labelled_by = auth.uid());
drop policy if exists staff_delete_labels on public.recording_labels;
create policy staff_delete_labels on public.recording_labels for delete
  using (clinic_id = public.my_clinic_id() and source = 'physio' and labelled_by = auth.uid());
