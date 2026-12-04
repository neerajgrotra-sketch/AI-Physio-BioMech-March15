-- v0.44.0, Leena's brain (lib/brain): what the AI coach did during a session, for the physio.
-- Each entry: when, which exercise, the situations that started (tiring, struggling, ...), the move
-- (say, demonstrate_again, offer_rest, ease, encourage_more, move_on, flag_for_physio, or refused),
-- its detail (an eased target, reps or hold; a rest's length; a note), what was said, why, and anything
-- the guardrails refused. Written with the results through app/api/session/results (service role,
-- cleaned by lib/session/resultsPayload.ts cleanAdaptations); read by the clinic's staff like the rest
-- of the row (existing RLS on session_results).
alter table public.session_results
  add column if not exists adaptations jsonb;

comment on column public.session_results.adaptations is
  'v0.44.0: what Leena''s brain did in the session (lib/brain/gate.ts Adaptation[]), cleaned by resultsPayload.cleanAdaptations.';
