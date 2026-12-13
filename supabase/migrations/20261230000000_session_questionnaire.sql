-- v0.92.0: the after-session questions (lib/session/questionnaire.ts): pain during the exercises (0-10), pain now
-- against before, how hard it was, and two about the coach. { v, answers: { pain, pain_change, effort, clear, helpful },
-- skipped, at }. Written by app/api/session/results and app/api/session/feedback (service role); read by the clinic's
-- staff under the existing session_results policies.
alter table public.session_results add column if not exists questionnaire jsonb;
comment on column public.session_results.questionnaire is 'The patient''s answers to the after-session questions (v0.92.0).';
