-- v0.54.0, the session plan (lib/plan/sessionPlan.ts): Leena groups a session's exercises by position (facing the
-- camera, side on) so the patient moves as little as possible, keeping the physio's order within each position.
-- The physio can keep their own order instead ("Keep my order" on Assign Protocol).
alter table public.sessions add column if not exists keep_order boolean not null default false;
comment on column public.sessions.keep_order is 'Run the exercises in the physio''s order instead of grouping them by position (lib/plan/sessionPlan.ts).';
