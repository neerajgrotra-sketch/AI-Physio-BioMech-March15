-- ============================================================
-- 20261209000000_ai_usage.sql
-- ============================================================
-- v0.44.1 (the owner: "how many tokens used and cost per session"). One row per paid AI call: the coaching
-- lines (/api/coach), Leena's decisions (/api/coach/decide) and the voice (/api/tts). Tokens as Claude reports them;
-- speech by characters (OpenAI reports no usage, so its cost is an estimate, lib/ai/pricing.ts). cost_usd is worked
-- out when the call is made, at the prices then.
--
-- Written only by the server with the service role (lib/server/usageLog.ts); the clinic's staff read their rows.
-- A call made from a patient's session carries session_id; a signed-in user's (the Coach Lab samples) carries user_id.
-- Nothing personal: ids, model, counts, cost.
-- ============================================================

create table if not exists public.ai_usage (
  id                  uuid primary key default gen_random_uuid(),
  created_at          timestamptz not null default now(),
  session_id          uuid references public.sessions(id) on delete cascade,
  user_id             uuid references auth.users(id) on delete set null,
  clinic_id           uuid references public.clinics(id) on delete cascade,
  route               text not null check (route in ('coach','decide','tts')),
  model               text,
  input_tokens        integer not null default 0,
  output_tokens       integer not null default 0,
  cache_read_tokens   integer not null default 0,
  cache_write_tokens  integer not null default 0,
  chars               integer not null default 0,
  ms                  integer,
  ok                  boolean not null default true,
  cost_usd            numeric(12,6) not null default 0
);

create index if not exists ai_usage_session_idx on public.ai_usage (session_id, created_at);
create index if not exists ai_usage_clinic_idx on public.ai_usage (clinic_id, created_at);

alter table public.ai_usage enable row level security;
drop policy if exists staff_read_ai_usage on public.ai_usage;
create policy staff_read_ai_usage on public.ai_usage for select using (clinic_id = public.my_clinic_id());

comment on table public.ai_usage is 'One row per paid AI call (coach, decide, tts): tokens, characters and cost in USD (tts estimated). Service role writes; clinic staff read.';
