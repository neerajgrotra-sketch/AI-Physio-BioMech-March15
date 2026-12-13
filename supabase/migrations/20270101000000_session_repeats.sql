-- v0.95.0: doing a finished session again (lib/session/repeats.ts).
-- The physio chooses on Assign Protocol whether the patient may repeat the session once it is finished, and how many
-- extra rounds a day (repeat_limit; null = as many as they like). A repeat is another run of the same assignment:
-- session_results.repeat_round is 1, 2, … for the extra rounds that day (null for an ordinary run).
-- Existing assignments keep today's behaviour (a finished session could already be opened again): allowed, no limit.

alter table public.sessions
  add column if not exists repeats_allowed boolean not null default true,
  add column if not exists repeat_limit integer;

alter table public.sessions
  drop constraint if exists sessions_repeat_limit_check;
alter table public.sessions
  add constraint sessions_repeat_limit_check check (repeat_limit is null or (repeat_limit between 1 and 10));

alter table public.session_results
  add column if not exists repeat_round integer;

alter table public.session_results
  drop constraint if exists session_results_repeat_round_check;
alter table public.session_results
  add constraint session_results_repeat_round_check check (repeat_round is null or repeat_round between 1 and 100);

comment on column public.sessions.repeats_allowed is 'v0.95.0: the patient may do this session again once finished.';
comment on column public.sessions.repeat_limit is 'v0.95.0: extra rounds a day (clinic day); null = no limit.';
comment on column public.session_results.repeat_round is 'v0.95.0: an extra round the patient chose (1, 2, … that day); null = an ordinary run.';
