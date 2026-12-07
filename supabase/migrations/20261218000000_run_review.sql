-- v0.65.0 (docs/SESSION_REVIEW.md step 2): who reviewed a session run, and when.
-- session_results.physio_reviewed already existed (always false until now). Any physio in the clinic may review
-- (the owner's decision): the existing policy physio_update_session_results (clinic_id = my_clinic_id()) covers it.
alter table public.session_results add column if not exists reviewed_at timestamptz;
alter table public.session_results add column if not exists reviewed_by uuid references auth.users(id) on delete set null;
create index if not exists session_results_to_review on public.session_results (clinic_id, started_at desc) where physio_reviewed = false;
