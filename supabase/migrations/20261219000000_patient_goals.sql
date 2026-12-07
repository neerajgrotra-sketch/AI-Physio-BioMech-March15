-- ============================================================
-- Patient goals and trophies (v0.66.0, the owner's request: "a way for the physio to set goals and the goals to show
-- up on the patient portal so the patient can see and track against them … trophies for achieving their goals").
-- ============================================================
-- A goal is set by the physio on the patient's page. Three kinds:
--   movement:    reach a range in one exercise (`exercise_slug`, `target_deg` in the measured units: arms from straight
--                down, knees the interior angle, side bends from upright). Progress is the average counted rep of each
--                session, from where they started (`baseline_deg`, the last result before the goal was set, else the
--                first after) to the target. Reached when a session's average is at or above it.
--   consistency: exercise on `days_per_week` days in a week, `weeks` weeks in a row (Monday to Sunday weeks).
--   personal:    a goal in the patient's own words ("walk to the shop"), its stage set by the physio.
-- Movement and consistency goals are marked achieved by the server when results are saved (app/api/session/results);
-- any goal can be marked achieved by the physio. An achieved goal is a trophy on the portal, and notifies the patient.
-- Patients read their goals only through the portal (service role, filtered by their patient id); no patient policy.
-- ============================================================

create table if not exists public.patient_goals (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null default public.my_clinic_id() references public.clinics(id),
  patient_id uuid not null references public.patients(id) on delete cascade,
  kind text not null check (kind in ('movement', 'consistency', 'personal')),
  title text not null check (char_length(title) between 1 and 140),
  why text check (why is null or char_length(why) <= 300),
  exercise_slug text,
  target_deg numeric,
  baseline_deg numeric,
  days_per_week integer check (days_per_week is null or days_per_week between 1 and 7),
  weeks integer check (weeks is null or weeks between 1 and 26),
  stage text not null default 'not_started' check (stage in ('not_started', 'on_the_way', 'nearly', 'achieved')),
  status text not null default 'active' check (status in ('active', 'achieved', 'archived')),
  due_date date,
  achieved_at timestamptz,
  achieved_by text check (achieved_by is null or achieved_by in ('auto', 'physio')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind <> 'movement' or (exercise_slug is not null and target_deg is not null)),
  check (kind <> 'consistency' or (days_per_week is not null and weeks is not null))
);
create index if not exists patient_goals_patient on public.patient_goals (patient_id, created_at desc);

alter table public.patient_goals enable row level security;
create policy staff_read_patient_goals on public.patient_goals for select
  using (clinic_id = public.my_clinic_id());
create policy staff_insert_patient_goals on public.patient_goals for insert
  with check (clinic_id = public.my_clinic_id() and public.is_staff());
create policy staff_update_patient_goals on public.patient_goals for update
  using (clinic_id = public.my_clinic_id() and public.is_staff())
  with check (clinic_id = public.my_clinic_id());
create policy staff_delete_patient_goals on public.patient_goals for delete
  using (clinic_id = public.my_clinic_id() and public.is_staff());

create or replace function public.patient_goals_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if new.status = 'achieved' and (tg_op = 'INSERT' or old.status is distinct from 'achieved') then
    new.achieved_at := coalesce(new.achieved_at, now());
    new.stage := 'achieved';
  elsif new.status = 'active' then
    new.achieved_at := null;
    new.achieved_by := null;
  end if;
  return new;
end $$;
drop trigger if exists patient_goals_touch on public.patient_goals;
create trigger patient_goals_touch before insert or update on public.patient_goals
  for each row execute function public.patient_goals_touch();

-- Notifications: a goal achieved is a trophy for the patient.
alter table public.patient_notifications add column if not exists goal_id uuid references public.patient_goals(id) on delete cascade;
alter table public.patient_notifications drop constraint if exists patient_notifications_kind_check;
alter table public.patient_notifications add constraint patient_notifications_kind_check
  check (kind in ('protocol_assigned', 'note', 'portal_welcome', 'goal_set', 'goal_achieved'));

create or replace function public.notify_patient_goal()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' and new.status = 'active' then
    insert into public.patient_notifications (patient_id, clinic_id, kind, title, body, goal_id)
    values (new.patient_id, new.clinic_id, 'goal_set', 'A new goal from your physio', new.title, new.id);
  elsif new.status = 'achieved' and (tg_op = 'INSERT' or old.status is distinct from 'achieved') then
    insert into public.patient_notifications (patient_id, clinic_id, kind, title, body, goal_id)
    values (new.patient_id, new.clinic_id, 'goal_achieved', '🏆 Goal achieved!', new.title, new.id);
  end if;
  return new;
end $$;
drop trigger if exists patient_goals_notify on public.patient_goals;
create trigger patient_goals_notify after insert or update of status on public.patient_goals
  for each row execute function public.notify_patient_goal();
