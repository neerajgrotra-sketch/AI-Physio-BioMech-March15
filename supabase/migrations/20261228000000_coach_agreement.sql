-- The coaching scoreboard (docs/COACH_PLAN.md C5, v0.87.0): the physio's agreement with how Leena coached each planned
-- exercise of a run ({ "exercises": { "<index>": { "choice": "agree" | "partly" | "disagree", "note", "by", "at" } } }),
-- written with the physio's own client (the existing policy physio_update_session_results: the clinic's staff).
alter table public.session_results add column if not exists coach_agreement jsonb;
