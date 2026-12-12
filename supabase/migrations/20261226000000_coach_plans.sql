-- ============================================================
-- 20261226000000_coach_plans.sql
-- ============================================================
-- docs/COACH_PLAN.md step C2 (v0.85.0): today's plan for each exercise, made by Claude before Begin from the approved
-- coaching spec, the physio's settings and the patient's history (lib/coach/exercisePlan.ts). Saved with the run as a
-- list (aim, focus faults and their first cues, the ease order, what success looks like, why, the spec's version),
-- cleaned by cleanSavedPlans; shown on the admin result. Text only. ai_usage gains the route 'plan'.
-- ============================================================

alter table public.session_results add column if not exists coach_plans jsonb;

alter table public.ai_usage drop constraint if exists ai_usage_route_check;
alter table public.ai_usage add constraint ai_usage_route_check check (route in ('coach','decide','tts','look','spec','plan'));
