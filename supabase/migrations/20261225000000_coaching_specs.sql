-- ============================================================
-- 20261225000000_coaching_specs.sql
-- ============================================================
-- docs/COACH_PLAN.md step C1 (v0.84.0): each exercise's coaching spec, per clinic.
--
-- coaching_specs: one row per clinic and exercise (`exercise_key`: today "shoulder_flexion" for Right / Left / Both Arms
-- Raise, lib/coach/coachingSpec.ts specKeyOf; after the taxonomy step T1 the exercise's id). `spec` is the structured
-- spec (objectives, why, phases, faults with cue ladders, easier / harder, when to stop), checked by cleanSpec in the
-- app. `status` draft or approved: only an approved spec reaches a session. Any change to the spec raises `version`
-- and sends it back to draft (a physio approves the new wording); each approved version is copied to
-- coaching_spec_versions, so a session's log can say which version coached it. RLS: the clinic's active staff.
--
-- ai_usage gains the route 'spec' (Claude drafting a spec from the Library).
--
-- exercise_phases (44 rows) and phase_coaching_scripts (empty) were an earlier start on scripted coaching per phase;
-- nothing reads them. The spec replaces them; they are dropped in the taxonomy step (T1), not here.
-- ============================================================

create table if not exists public.coaching_specs (
  id            uuid primary key default gen_random_uuid(),
  clinic_id     uuid not null default public.my_clinic_id() references public.clinics(id) on delete cascade,
  exercise_key  text not null check (exercise_key ~ '^[a-z0-9_]{2,60}$'),
  spec          jsonb not null,
  status        text not null default 'draft' check (status in ('draft','approved')),
  version       integer not null default 1,
  drafted_by    text not null default 'physio' check (drafted_by in ('physio','claude','starter')),
  draft_model   text,
  updated_by    uuid references auth.users(id) on delete set null,
  approved_by   uuid references auth.users(id) on delete set null,
  approved_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (clinic_id, exercise_key)
);

create table if not exists public.coaching_spec_versions (
  spec_id      uuid not null references public.coaching_specs(id) on delete cascade,
  version      integer not null,
  spec         jsonb not null,
  approved_by  uuid references auth.users(id) on delete set null,
  approved_at  timestamptz not null default now(),
  primary key (spec_id, version)
);

-- A changed spec is a new version, back to draft; an approval stamps it and keeps a copy.
create or replace function public.coaching_specs_versioning() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and new.spec is distinct from old.spec then
    new.version := old.version + 1;
    if new.status = 'approved' and old.status = 'approved' then
      new.status := 'draft';
    end if;
  end if;
  if new.status = 'approved' and (tg_op = 'INSERT' or old.status <> 'approved' or new.version <> old.version) then
    new.approved_by := auth.uid();
    new.approved_at := now();
  elsif new.status = 'draft' then
    new.approved_by := null;
    new.approved_at := null;
  end if;
  return new;
end $$;

drop trigger if exists coaching_specs_versioning on public.coaching_specs;
create trigger coaching_specs_versioning before insert or update on public.coaching_specs
  for each row execute function public.coaching_specs_versioning();

create or replace function public.coaching_specs_keep_approved() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' then
    insert into public.coaching_spec_versions (spec_id, version, spec, approved_by, approved_at)
    values (new.id, new.version, new.spec, new.approved_by, coalesce(new.approved_at, now()))
    on conflict (spec_id, version) do nothing;
  end if;
  return null;
end $$;

drop trigger if exists coaching_specs_keep_approved on public.coaching_specs;
create trigger coaching_specs_keep_approved after insert or update on public.coaching_specs
  for each row execute function public.coaching_specs_keep_approved();

alter table public.coaching_specs enable row level security;
alter table public.coaching_spec_versions enable row level security;

drop policy if exists staff_read_specs on public.coaching_specs;
create policy staff_read_specs on public.coaching_specs for select using (clinic_id = public.my_clinic_id());
drop policy if exists staff_insert_specs on public.coaching_specs;
create policy staff_insert_specs on public.coaching_specs for insert
  with check (clinic_id = public.my_clinic_id() and public.is_staff());
drop policy if exists staff_update_specs on public.coaching_specs;
create policy staff_update_specs on public.coaching_specs for update
  using (clinic_id = public.my_clinic_id() and public.is_staff())
  with check (clinic_id = public.my_clinic_id() and public.is_staff());
drop policy if exists staff_delete_specs on public.coaching_specs;
create policy staff_delete_specs on public.coaching_specs for delete
  using (clinic_id = public.my_clinic_id() and public.is_staff());

drop policy if exists staff_read_spec_versions on public.coaching_spec_versions;
create policy staff_read_spec_versions on public.coaching_spec_versions for select
  using (exists (select 1 from public.coaching_specs s where s.id = spec_id and s.clinic_id = public.my_clinic_id()));

alter table public.ai_usage drop constraint if exists ai_usage_route_check;
alter table public.ai_usage add constraint ai_usage_route_check check (route in ('coach','decide','tts','look','spec'));
