-- The physio's review of a run (v0.90.0, the owner: "where does the physio provide their own commentary when they review
-- the session?"): a comment per exercise beside the run's own notes (physio_notes, v0.89.0), as
-- { "<sequence_order>": { "text", "by", "at" } }, and who last wrote the run's notes and when. Written with the physio's
-- own client (the existing policy physio_update_session_results: the clinic's staff). Never read by the patient portal
-- (it selects named columns) nor sent to Leena.
alter table public.session_results add column if not exists physio_exercise_notes jsonb;
alter table public.session_results add column if not exists physio_notes_by uuid references auth.users (id) on delete set null;
alter table public.session_results add column if not exists physio_notes_at timestamptz;
