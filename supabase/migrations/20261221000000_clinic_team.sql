-- ============================================================
-- 20261221000000_clinic_team.sql — the clinic, its team and each patient's care team (v0.68.0)
-- ============================================================
-- The owner: "there is no menu for clinic settings (name, address); the clinic will have various physios or doctors,
-- we have no way to set these, and no way to associate a patient with one or more physios."
--
-- 1. clinics: city, region, postal code, website (name, address, phone, email, timezone already existed).
--    A clinic admin may update their own clinic.
-- 2. physio_profiles: title (Physiotherapist, Doctor…), phone, email (for the team list; auth emails can't be read by
--    the browser), active, invited_at, joined_at. A deactivated account loses access: my_clinic_id() and is_staff()
--    only count active staff. Staff read their colleagues' rows and names.
-- 3. is_clinic_admin(). The oldest staff account of a clinic with no admin becomes its admin.
-- 4. handle_new_user no longer takes 'clinic_admin' or 'super_admin' from sign-up data (anyone can sign up at /login);
--    admins are made only by /api/clinic/staff (service role).
-- 5. patient_physios (existed, unused): any active staff member of the clinic manages a patient's care team; the
--    clinic is set from the patient; one primary per patient (setting one unsets the others); whoever registers a
--    patient joins their care team as primary.
-- ============================================================

-- 1. The clinic
alter table public.clinics
  add column if not exists city text,
  add column if not exists region text,
  add column if not exists postal_code text,
  add column if not exists website text;

-- 2. Staff details
alter table public.physio_profiles
  add column if not exists title text,
  add column if not exists phone text,
  add column if not exists email text,
  add column if not exists active boolean not null default true,
  add column if not exists invited_at timestamptz,
  add column if not exists joined_at timestamptz;

update public.physio_profiles pp set email = lower(u.email) from auth.users u where u.id = pp.id and pp.email is null;
update public.physio_profiles set joined_at = created_at where joined_at is null and invited_at is null;

create or replace function public.my_clinic_id()
returns uuid language sql stable security definer set search_path = public as $$
  select clinic_id from public.physio_profiles where id = auth.uid() and active
$$;

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p join public.physio_profiles pp on pp.id = p.id
    where p.id = auth.uid() and p.role in ('physio', 'clinic_admin', 'super_admin') and pp.active
  )
$$;

-- 3. Clinic admins
create or replace function public.is_clinic_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p join public.physio_profiles pp on pp.id = p.id
    where p.id = auth.uid() and p.role in ('clinic_admin', 'super_admin') and pp.active
  )
$$;
grant execute on function public.is_clinic_admin() to authenticated;

update public.profiles set role = 'clinic_admin'
where id in (
  select distinct on (pp.clinic_id) pp.id
  from public.physio_profiles pp join public.profiles p on p.id = pp.id
  where pp.clinic_id is not null and p.role = 'physio'
    and not exists (
      select 1 from public.physio_profiles a join public.profiles ap on ap.id = a.id
      where a.clinic_id = pp.clinic_id and ap.role in ('clinic_admin', 'super_admin')
    )
  order by pp.clinic_id, p.created_at
);

-- 4. Sign-up can't make an admin
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_role text;
  v_full_name text;
  v_clinic_id uuid;
begin
  v_role := coalesce(new.raw_user_meta_data->>'role', 'physio');
  if v_role not in ('physio', 'patient') then v_role := 'physio'; end if;
  v_full_name := coalesce(new.raw_user_meta_data->>'full_name', new.email);
  v_clinic_id := coalesce((new.raw_user_meta_data->>'clinic_id')::uuid, '00000000-0000-0000-0000-000000000001'::uuid);

  insert into public.profiles (id, role, full_name, created_at)
  values (new.id, v_role, v_full_name, now())
  on conflict (id) do nothing;

  if v_role = 'physio' then
    insert into public.physio_profiles (id, clinic_id, clinic_name, email, created_at)
    select new.id, c.id, c.name, lower(new.email), now()
    from public.clinics c where c.id = v_clinic_id
    on conflict (id) do nothing;
  end if;

  return new;
end;
$$;

-- Policies: the clinic, colleagues, names
drop policy if exists clinic_admin_update_clinic on public.clinics;
create policy clinic_admin_update_clinic on public.clinics for update
  using (id = public.my_clinic_id() and public.is_clinic_admin())
  with check (id = public.my_clinic_id() and public.is_clinic_admin());

drop policy if exists staff_read_colleagues on public.physio_profiles;
create policy staff_read_colleagues on public.physio_profiles for select
  using (public.is_staff() and clinic_id = public.my_clinic_id());

drop policy if exists staff_read_colleague_profiles on public.profiles;
create policy staff_read_colleague_profiles on public.profiles for select
  using (public.is_staff() and id in (select pp.id from public.physio_profiles pp where pp.clinic_id = public.my_clinic_id()));

-- 5. Care teams
create or replace function public.set_patient_physio_clinic()
returns trigger language plpgsql set search_path = public as $$
begin
  select clinic_id into new.clinic_id from public.patients where id = new.patient_id;
  if new.is_primary then
    update public.patient_physios set is_primary = false
    where patient_id = new.patient_id and id <> new.id and is_primary;
  end if;
  return new;
end;
$$;
drop trigger if exists patient_physios_clinic on public.patient_physios;
create trigger patient_physios_clinic before insert or update on public.patient_physios
  for each row execute function public.set_patient_physio_clinic();

create unique index if not exists patient_physios_one_primary on public.patient_physios (patient_id) where is_primary;

drop policy if exists physio_manage_patient_physios on public.patient_physios;
drop policy if exists staff_manage_care_team on public.patient_physios;
create policy staff_manage_care_team on public.patient_physios for all
  using (public.is_staff() and clinic_id = public.my_clinic_id())
  with check (
    public.is_staff() and clinic_id = public.my_clinic_id()
    and exists (select 1 from public.physio_profiles pp where pp.id = physio_id and pp.clinic_id = public.my_clinic_id())
  );

create or replace function public.add_registering_physio()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and exists (
    select 1 from public.physio_profiles where id = auth.uid() and clinic_id = new.clinic_id and active
  ) then
    insert into public.patient_physios (patient_id, physio_id, clinic_id, is_primary)
    values (new.id, auth.uid(), new.clinic_id, true)
    on conflict (patient_id, physio_id) do nothing;
  end if;
  return new;
end;
$$;
revoke execute on function public.add_registering_physio() from public, anon, authenticated;
revoke execute on function public.set_patient_physio_clinic() from public, anon;
drop trigger if exists patients_add_registering_physio on public.patients;
create trigger patients_add_registering_physio after insert on public.patients
  for each row execute function public.add_registering_physio();

-- 6. Staff invite links: `/join/<token>` (like the patient portal's lasting links, v0.62.0), 14 days, one use.
--    Kept apart from physio_profiles so colleagues (who can read those rows) never see a token; no policies, so only
--    the service role (/api/clinic/staff, /api/clinic/join) reads or writes it.
create table if not exists public.staff_invites (
  physio_id uuid primary key references public.physio_profiles(id) on delete cascade,
  token text not null unique,
  expires_at timestamptz not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.staff_invites enable row level security;
