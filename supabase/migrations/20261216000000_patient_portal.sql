-- ============================================================
-- 20261216000000_patient_portal.sql — the patient portal (v0.60.0)
-- ============================================================
-- Patients get their own sign-in. The physio sends an activation link from the
-- patient's page; the patient sets a password and sees their sessions, progress,
-- notes from the physio and notifications at /portal.
--
-- The portal reads through the server (service role, after checking the
-- signed-in user is the patient: patients.user_id = auth.uid()), so no table
-- gains a policy that lets a patient read clinic data directly. What a patient
-- account could do on its own with the anon key is closed here:
--   * profiles / physio_profiles: the own-row policies allowed ALL, so any
--     signed-in account could write its own staff row (any clinic_id) or change
--     its role. Accounts are made by handle_new_user (security definer), and no
--     app code writes these tables, so they become read-only for their owner.
--   * vanilla templates could be updated, and the exercise-media bucket written,
--     by ANY signed-in account; now staff only.
-- ============================================================

-- 1. The patient's account
alter table public.patients
  add column if not exists user_id uuid unique references auth.users(id) on delete set null,
  add column if not exists portal_invited_at timestamptz,
  add column if not exists portal_activated_at timestamptz;

-- 2. Staff check (a role in profiles AND a clinic in physio_profiles)
create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p join public.physio_profiles pp on pp.id = p.id
    where p.id = auth.uid() and p.role in ('physio', 'clinic_admin', 'super_admin')
  )
$$;

-- 3. Own profile rows: read only (writes were never made by the app)
drop policy if exists own_profile on public.profiles;
create policy own_profile_read on public.profiles for select using (id = auth.uid());

drop policy if exists physio_own_profile on public.physio_profiles;
create policy physio_own_profile_read on public.physio_profiles for select using (id = auth.uid());

-- 4. Templates and exercise media: staff only
drop policy if exists physio_update_vanilla_templates on public.exercise_templates;
create policy physio_update_vanilla_templates on public.exercise_templates for update
  using (is_vanilla = true and public.is_staff())
  with check (is_vanilla = true and public.is_staff());

drop policy if exists exercise_media_physio_write on storage.objects;
create policy exercise_media_physio_write on storage.objects for insert
  with check (bucket_id = 'exercise-media' and public.is_staff());
drop policy if exists exercise_media_physio_update on storage.objects;
create policy exercise_media_physio_update on storage.objects for update
  using (bucket_id = 'exercise-media' and public.is_staff());
drop policy if exists exercise_media_physio_delete on storage.objects;
create policy exercise_media_physio_delete on storage.objects for delete
  using (bucket_id = 'exercise-media' and public.is_staff());

-- 5. Notes from the physio (shown to the patient in the portal)
create table if not exists public.patient_notes (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id),
  author_id uuid references auth.users(id) on delete set null,
  author_name text,
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists patient_notes_patient on public.patient_notes (patient_id, created_at desc);
alter table public.patient_notes enable row level security;
create policy staff_manage_patient_notes on public.patient_notes for all
  using (clinic_id = public.my_clinic_id())
  with check (clinic_id = public.my_clinic_id()
    and patient_id in (select id from public.patients where clinic_id = public.my_clinic_id()));

-- 6. Notifications for the patient
create table if not exists public.patient_notifications (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id),
  kind text not null check (kind in ('protocol_assigned', 'note', 'portal_welcome')),
  title text not null,
  body text,
  session_id uuid references public.sessions(id) on delete cascade,
  note_id uuid references public.patient_notes(id) on delete cascade,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  emailed_at timestamptz
);
create index if not exists patient_notifications_patient on public.patient_notifications (patient_id, created_at desc);
alter table public.patient_notifications enable row level security;
create policy staff_read_patient_notifications on public.patient_notifications for select
  using (clinic_id = public.my_clinic_id());

-- A new assignment (not a Library capture) notifies the patient.
create or replace function public.notify_protocol_assigned()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.patient_id is not null and new.capture_subject_id is null then
    insert into public.patient_notifications (patient_id, clinic_id, kind, title, body, session_id)
    values (new.patient_id, new.clinic_id, 'protocol_assigned',
            'New exercises from your physio', coalesce(new.title, 'A new session'), new.id);
  end if;
  return new;
end $$;
drop trigger if exists sessions_notify_patient on public.sessions;
create trigger sessions_notify_patient after insert on public.sessions
  for each row execute function public.notify_protocol_assigned();

-- A new note notifies the patient.
create or replace function public.notify_patient_note()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.patient_notifications (patient_id, clinic_id, kind, title, body, note_id)
  values (new.patient_id, new.clinic_id, 'note',
          'A note from ' || coalesce(nullif(new.author_name, ''), 'your physio'),
          left(new.body, 140), new.id);
  return new;
end $$;
drop trigger if exists patient_notes_notify on public.patient_notes;
create trigger patient_notes_notify after insert on public.patient_notes
  for each row execute function public.notify_patient_note();
