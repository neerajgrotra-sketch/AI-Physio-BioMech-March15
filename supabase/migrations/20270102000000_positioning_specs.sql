-- ============================================================
-- 20270102000000_positioning_specs.sql
-- ============================================================
-- v0.100.0 (the owner: a positioning requirement per exercise, in the coaching section, carried to Leena and used to
-- place the patient before each exercise, or once for the exercises done in one position).
--
-- positioning_specs: one row per clinic and movement (`exercise_key`, lib/coach/coachingSpec.ts specKeyOf, the same
-- keys as coaching_specs). `spec` is checked and clamped by cleanPositioning (lib/positioning/positioningSpec.ts):
-- points that must be in the picture beyond the joints measured, the room above the target, the joint score, the edge
-- margin, the arm size, and whether framing complaints are only advice. It can only ask for more than the code's floor,
-- so it needs no approval step: a saved change applies to sessions opened after it. No row: the defaults.
-- RLS: the clinic's staff, like coaching_specs. The session page reads it with the service role.
-- ============================================================

create table if not exists public.positioning_specs (
  id            uuid primary key default gen_random_uuid(),
  clinic_id     uuid not null default public.my_clinic_id() references public.clinics(id) on delete cascade,
  exercise_key  text not null check (exercise_key ~ '^[a-z0-9_]{2,60}$'),
  spec          jsonb not null default '{}'::jsonb,
  updated_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (clinic_id, exercise_key)
);

create or replace function public.positioning_specs_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists positioning_specs_touch on public.positioning_specs;
create trigger positioning_specs_touch before update on public.positioning_specs
  for each row execute function public.positioning_specs_touch();

alter table public.positioning_specs enable row level security;

drop policy if exists staff_read_positioning on public.positioning_specs;
create policy staff_read_positioning on public.positioning_specs for select using (clinic_id = public.my_clinic_id());
drop policy if exists staff_insert_positioning on public.positioning_specs;
create policy staff_insert_positioning on public.positioning_specs for insert
  with check (clinic_id = public.my_clinic_id() and public.is_staff());
drop policy if exists staff_update_positioning on public.positioning_specs;
create policy staff_update_positioning on public.positioning_specs for update
  using (clinic_id = public.my_clinic_id() and public.is_staff())
  with check (clinic_id = public.my_clinic_id() and public.is_staff());
drop policy if exists staff_delete_positioning on public.positioning_specs;
create policy staff_delete_positioning on public.positioning_specs for delete
  using (clinic_id = public.my_clinic_id() and public.is_staff());
