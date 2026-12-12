-- ============================================================
-- 20261227000000_plan_cycle.sql
-- ============================================================
-- docs/COACH_PLAN.md C3 and C4 (v0.86.0): the plan's full cycle per run, for the physio (lib/coach/planCycle.ts).
-- session_results.plan_cycle = { built: when and from what the plans were made, track: how each exercise's plan went
-- live (lib/coach/planTrack.ts), review: Claude's review after the session (lib/coach/planReview.ts, written by
-- app/api/coach/plan/review with the service role) }. Text only. ai_usage gains the route 'plan_review'.
-- ============================================================

alter table public.session_results add column if not exists plan_cycle jsonb;

alter table public.ai_usage drop constraint if exists ai_usage_route_check;
alter table public.ai_usage add constraint ai_usage_route_check check (route in ('coach','decide','tts','look','spec','plan','plan_review'));
