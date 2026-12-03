-- ============================================================
-- 20261206000000_capture_plans.sql
-- ============================================================
-- Step 0b PR 5 (docs/ARCHITECTURE.md D4): each template's capture plan and readiness, per clinic.
--
-- capture_plans: the coverage grid's goal (different people per cell) and its profile columns, and the template's
-- readiness (draft -> measured -> physio_agreed -> ready) with the evidence it was moved on (a snapshot of the
-- scoreboard, the physio agreement and the real users at that moment), who moved it and when. The grid itself is worked
-- out from the labels (lib/library/coverage.ts); nothing personal is stored here.
-- ============================================================

create table if not exists public.capture_plans (
  id                  uuid primary key default gen_random_uuid(),
  clinic_id           uuid not null default public.my_clinic_id() references public.clinics(id) on delete cascade,
  template_id         uuid not null references public.exercise_templates(id) on delete cascade,
  goal_people         integer not null default 3 check (goal_people between 1 and 50),
  profiles            text[] not null default array['normal','older','limited','hypermobile']
                        check (profiles <@ array['normal','older','limited','hypermobile']),
  readiness           text not null default 'draft' check (readiness in ('draft','measured','physio_agreed','ready')),
  readiness_evidence  jsonb,
  readiness_by        uuid references auth.users(id) on delete set null,
  readiness_at        timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (clinic_id, template_id)
);

alter table public.capture_plans enable row level security;
drop policy if exists staff_read_plans on public.capture_plans;
create policy staff_read_plans on public.capture_plans for select using (clinic_id = public.my_clinic_id());
drop policy if exists staff_insert_plans on public.capture_plans;
create policy staff_insert_plans on public.capture_plans for insert with check (clinic_id = public.my_clinic_id());
drop policy if exists staff_update_plans on public.capture_plans;
create policy staff_update_plans on public.capture_plans for update
  using (clinic_id = public.my_clinic_id()) with check (clinic_id = public.my_clinic_id());
