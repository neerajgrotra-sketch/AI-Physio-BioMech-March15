-- ============================================================
-- The Movement Library, data (docs/ARCHITECTURE.md D3, D4, step 0b PR 1)
-- ============================================================
-- subjects            one per person in the library, by a pseudonymous code (S-XXXXXX), patient or volunteer
-- subject_identities  a volunteer's name and contact, kept apart from everything else (the owner's decision 1a)
-- consent_texts       the exact wording agreed to, per kind and version (docs/consent/)
-- consents            per person, per kind (coached / recordings / video), versioned; rows are only added,
--                     withdrawal is a date on the row (taken on paper at first: given_via 'paper')
-- exercise_templates  a version number, raised when a rule changes, with a copy of each version
-- session_recordings  template and version, subject, source (capture / therapy), script, context, stage,
--                     and the file in Storage (bucket "recordings", <clinic_id>/<recording_id>.json.gz)
-- library_recordings  what the Library shows: captures, and therapy recordings whose person had a current
--                     recordings consent when they were made
--
-- Withdrawal (the owner's decision 2): capture recordings are deleted (rows and files, by the app); therapy
-- recordings leave the Library (the view) and stay with the session record unless the person asks for deletion.
-- Existing recordings are kept: linked to their template (by slug), version 1, source therapy, and a subject for
-- their patient. Their bytes stay in `data` until scripts/move-recordings-to-storage.mjs copies them to Storage;
-- `data` is dropped in a later migration once every file is checked.
-- Everything is under row level security for the clinic's staff. Nothing personal goes in the files or paths.
-- ============================================================

-- ── Subjects ────────────────────────────────────────────────

create table if not exists public.subjects (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null default public.my_clinic_id() references public.clinics(id) on delete cascade,
  code        text not null,
  kind        text not null check (kind in ('patient', 'volunteer')),
  patient_id  uuid unique references public.patients(id) on delete set null,
  -- age_band (18-39, 40-59, 60-69, 70-79, 80+), sex (optional), condition, affected_side, dominant_hand, mobility
  profile     jsonb not null default '{}'::jsonb,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (clinic_id, code),
  check (code ~ '^S-[0-9A-F]{6}$'),
  -- a patient subject whose patient row was deleted keeps its recordings, unlinked
  check (kind = 'patient' or patient_id is null)
);

create index if not exists subjects_clinic_idx on public.subjects (clinic_id);

-- A fresh code for a clinic: S- and six hex digits, not used there yet.
create or replace function public.new_subject_code(p_clinic uuid)
returns text language plpgsql volatile set search_path = public as $$
declare c text;
begin
  loop
    c := 'S-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    exit when not exists (select 1 from public.subjects where clinic_id = p_clinic and code = c);
  end loop;
  return c;
end $$;

create or replace function public.subjects_fill_code()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.code is null or new.code = '' then new.code := public.new_subject_code(new.clinic_id); end if;
  return new;
end $$;

drop trigger if exists subjects_fill_code on public.subjects;
create trigger subjects_fill_code before insert on public.subjects
  for each row execute function public.subjects_fill_code();

-- The subject for a patient, made on first use with the patient's mobility as its profile. Used by the server
-- (service role) when a therapy recording arrives; not callable from the browser.
create or replace function public.ensure_patient_subject(p_patient uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare sid uuid; cid uuid; mob jsonb;
begin
  select id into sid from public.subjects where patient_id = p_patient;
  if sid is not null then return sid; end if;
  select clinic_id, coalesce(to_jsonb(p) -> 'mobility', '{}'::jsonb) into cid, mob from public.patients p where p.id = p_patient;
  if cid is null then return null; end if;
  insert into public.subjects (clinic_id, kind, patient_id, profile, created_by)
    values (cid, 'patient', p_patient, jsonb_build_object('mobility', mob), null)
    on conflict (patient_id) do nothing
    returning id into sid;
  if sid is null then select id into sid from public.subjects where patient_id = p_patient; end if;
  return sid;
end $$;

revoke all on function public.ensure_patient_subject(uuid) from public, anon, authenticated;
grant execute on function public.ensure_patient_subject(uuid) to service_role;

-- ── Volunteers' identities (kept apart) ─────────────────────

create table if not exists public.subject_identities (
  subject_id  uuid primary key references public.subjects(id) on delete cascade,
  clinic_id   uuid not null default public.my_clinic_id() references public.clinics(id) on delete cascade,
  full_name   text not null,
  contact     text,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);

-- ── Consent ─────────────────────────────────────────────────

create table if not exists public.consent_texts (
  kind          text not null check (kind in ('coached', 'recordings', 'video')),
  version       text not null,
  body          text not null,
  sha256        text not null,
  status        text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  published_at  timestamptz not null default now(),
  primary key (kind, version)
);

-- The drafts in docs/consent/ (the text after the --- line), word for word; status draft until reviewed.

insert into public.consent_texts (kind, version, body, sha256) values ('coached', 'coached-v1', $c$[Clinic] uses Rehably to guide your exercises with your device's camera.

While you exercise, the camera picture is analysed on your device. Only the positions of points on your body (for example your shoulder, elbow and wrist) and your exercise results are saved. Pictures and video are never saved.

Your physiotherapist uses this information to follow your progress and adjust your exercises. It is stored in Canada and is seen only by [Clinic]'s staff.

You can stop using Rehably at any time. Stopping will not affect your care.

Questions or concerns: [privacy contact, phone, email].$c$, encode(sha256(convert_to($c$[Clinic] uses Rehably to guide your exercises with your device's camera.

While you exercise, the camera picture is analysed on your device. Only the positions of points on your body (for example your shoulder, elbow and wrist) and your exercise results are saved. Pictures and video are never saved.

Your physiotherapist uses this information to follow your progress and adjust your exercises. It is stored in Canada and is seen only by [Clinic]'s staff.

You can stop using Rehably at any time. Stopping will not affect your care.

Questions or concerns: [privacy contact, phone, email].$c$, 'UTF8')), 'hex'))
  on conflict do nothing;

insert into public.consent_texts (kind, version, body, sha256) values ('recordings', 'recordings-v1', $c$This is optional. Saying no will not change your care in any way.

With your permission, the body-point recordings from your exercises may also be used to test and improve how accurately Rehably measures movement. A recording holds the positions of points on your body over time. It holds no pictures, video or sound.

Your recordings are stored under a code, not your name, together with general facts about you: your age range, your condition, which side is affected, and whether you exercised seated or standing. Your name and contact details are kept separately by [Clinic].

They are stored in Canada and seen only by [Clinic]'s staff and named researchers working on Rehably. They are not sold or shared with anyone else.

You can withdraw at any time by telling [Clinic]. Your recordings will then be removed from the improvement library and left out of any future versions of it. Recordings made in a session set up only for this purpose will be deleted. Recordings from your own therapy sessions stay in your clinical record unless you ask for them to be deleted too.

Questions or concerns: [privacy contact, phone, email].$c$, encode(sha256(convert_to($c$This is optional. Saying no will not change your care in any way.

With your permission, the body-point recordings from your exercises may also be used to test and improve how accurately Rehably measures movement. A recording holds the positions of points on your body over time. It holds no pictures, video or sound.

Your recordings are stored under a code, not your name, together with general facts about you: your age range, your condition, which side is affected, and whether you exercised seated or standing. Your name and contact details are kept separately by [Clinic].

They are stored in Canada and seen only by [Clinic]'s staff and named researchers working on Rehably. They are not sold or shared with anyone else.

You can withdraw at any time by telling [Clinic]. Your recordings will then be removed from the improvement library and left out of any future versions of it. Recordings made in a session set up only for this purpose will be deleted. Recordings from your own therapy sessions stay in your clinical record unless you ask for them to be deleted too.

Questions or concerns: [privacy contact, phone, email].$c$, 'UTF8')), 'hex'))
  on conflict do nothing;

insert into public.consent_texts (kind, version, body, sha256) values ('video', 'video-v1', $c$This is optional and separate from any other consent. Saying no will not change your care in any way.

With your permission, a video of you doing the exercises may be recorded during a session set up for recording. Physiotherapists use it to check Rehably's measurements, and it may be used to compare methods of tracking body movement. Video is never recorded in your ordinary therapy sessions.

The video shows your face and body. It is stored in Canada, under a code, not your name, and only [named roles] can see it.

It is kept for [period] or until you withdraw, whichever comes first, and then deleted. You can withdraw at any time by telling [Clinic].

Questions or concerns: [privacy contact, phone, email].$c$, encode(sha256(convert_to($c$This is optional and separate from any other consent. Saying no will not change your care in any way.

With your permission, a video of you doing the exercises may be recorded during a session set up for recording. Physiotherapists use it to check Rehably's measurements, and it may be used to compare methods of tracking body movement. Video is never recorded in your ordinary therapy sessions.

The video shows your face and body. It is stored in Canada, under a code, not your name, and only [named roles] can see it.

It is kept for [period] or until you withdraw, whichever comes first, and then deleted. You can withdraw at any time by telling [Clinic].

Questions or concerns: [privacy contact, phone, email].$c$, 'UTF8')), 'hex'))
  on conflict do nothing;

create table if not exists public.consents (
  id                     uuid primary key default gen_random_uuid(),
  clinic_id              uuid not null default public.my_clinic_id() references public.clinics(id) on delete cascade,
  subject_id             uuid not null references public.subjects(id) on delete cascade,
  kind                   text not null,
  version                text not null,
  given_at               timestamptz not null default now(),
  given_via              text not null default 'paper' check (given_via in ('paper', 'in_app', 'verbal_witnessed')),
  recorded_by            uuid default auth.uid(),
  recorded_at            timestamptz not null default now(),
  withdrawn_at           timestamptz,
  withdrawn_recorded_by  uuid,
  foreign key (kind, version) references public.consent_texts(kind, version),
  check (withdrawn_at is null or withdrawn_at >= given_at)
);

create index if not exists consents_subject_idx on public.consents (subject_id, kind);

-- Consents are only added; afterwards only the withdrawal may be filled in, once.
create or replace function public.consents_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if old.withdrawn_at is not null then raise exception 'consent % is already withdrawn', old.id; end if;
  if (new.subject_id, new.kind, new.version, new.given_at, new.given_via, new.recorded_by, new.recorded_at, new.clinic_id)
     is distinct from
     (old.subject_id, old.kind, old.version, old.given_at, old.given_via, old.recorded_by, old.recorded_at, old.clinic_id) then
    raise exception 'a consent record cannot be changed, only withdrawn';
  end if;
  if new.withdrawn_at is not null and new.withdrawn_recorded_by is null then new.withdrawn_recorded_by := auth.uid(); end if;
  return new;
end $$;

drop trigger if exists consents_guard on public.consents;
create trigger consents_guard before update on public.consents
  for each row execute function public.consents_guard();

-- Each person's newest consent per kind, and whether it holds now.
create or replace view public.subject_consent_now with (security_invoker = true) as
select distinct on (c.subject_id, c.kind)
  c.subject_id, c.clinic_id, c.kind, c.version, c.given_at, c.withdrawn_at, (c.withdrawn_at is null) as active
from public.consents c
order by c.subject_id, c.kind, c.given_at desc;

-- ── Template versions ───────────────────────────────────────

alter table public.exercise_templates add column if not exists version integer not null default 1;

create table if not exists public.exercise_template_versions (
  template_id  uuid not null references public.exercise_templates(id) on delete cascade,
  version      integer not null,
  snapshot     jsonb not null,
  created_at   timestamptz not null default now(),
  primary key (template_id, version)
);

-- A change to a rule (what is measured, reps, hold, targets, set-up) raises the version (before the update) and
-- keeps a copy of each version (after it, so a new template's row exists for the foreign key).
create or replace function public.exercise_templates_bump()
returns trigger language plpgsql set search_path = public as $$
begin
  if (new.exercise_type, new.default_reps, new.default_hold_ms, new.target_metric_degrees, new.bilateral,
      new.laterality, new.rom_start_degrees, new.rom_norm_degrees, new.rom_max_degrees, new.rom_acceptable_min,
      new.patient_position, new.camera_position, new.required_coverage, new.measurement_spec)
     is distinct from (
      old.exercise_type, old.default_reps, old.default_hold_ms, old.target_metric_degrees, old.bilateral,
      old.laterality, old.rom_start_degrees, old.rom_norm_degrees, old.rom_max_degrees, old.rom_acceptable_min,
      old.patient_position, old.camera_position, old.required_coverage, old.measurement_spec) then
    new.version := old.version + 1;
  else
    new.version := old.version;
  end if;
  return new;
end $$;

create or replace function public.exercise_templates_keep_version()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.version <> old.version then
    insert into public.exercise_template_versions (template_id, version, snapshot)
      values (new.id, new.version, to_jsonb(new) - 'version')
      on conflict (template_id, version) do nothing;
  end if;
  return null;
end $$;

drop trigger if exists exercise_templates_bump on public.exercise_templates;
create trigger exercise_templates_bump before update on public.exercise_templates
  for each row execute function public.exercise_templates_bump();
drop trigger if exists exercise_templates_keep_version on public.exercise_templates;
create trigger exercise_templates_keep_version after insert or update on public.exercise_templates
  for each row execute function public.exercise_templates_keep_version();

-- Version 1 of every existing template.
insert into public.exercise_template_versions (template_id, version, snapshot)
select t.id, t.version, to_jsonb(t) - 'version' from public.exercise_templates t
on conflict do nothing;

-- ── Recordings, extended ────────────────────────────────────

alter table public.session_recordings
  add column if not exists template_id       uuid references public.exercise_templates(id) on delete set null,
  add column if not exists template_version  integer,
  add column if not exists subject_id        uuid references public.subjects(id) on delete set null,
  add column if not exists source            text not null default 'therapy' check (source in ('capture', 'therapy')),
  add column if not exists script            text,
  -- posture, side, camera, target and thresholds, reps, hold, tolerances, form settings, app version and
  -- commit, device, pose model (lib/library/recordingContext.ts)
  add column if not exists context           jsonb not null default '{}'::jsonb,
  add column if not exists stage             text not null default 'captured'
                                             check (stage in ('captured', 'labelled', 'reviewed', 'second_review', 'in_dataset')),
  add column if not exists storage_path      text unique,
  add column if not exists video_path        text unique;

alter table public.session_recordings alter column data drop not null;
alter table public.session_recordings drop constraint if exists session_recordings_has_body;
alter table public.session_recordings add constraint session_recordings_has_body
  check (data is not null or storage_path is not null);
alter table public.session_recordings drop constraint if exists session_recordings_capture_subject;
alter table public.session_recordings add constraint session_recordings_capture_subject
  check (source <> 'capture' or subject_id is not null);

create index if not exists session_recordings_template_idx on public.session_recordings (template_id, created_at desc);
create index if not exists session_recordings_subject_idx on public.session_recordings (subject_id);

-- Existing recordings: their template (the clinic's own wins over the system one with the same slug), version 1,
-- and a subject for their patient.
update public.session_recordings r
set template_id = (
      select t.id from public.exercise_templates t
      where t.slug = r.slug and (t.clinic_id = r.clinic_id or t.is_vanilla or t.clinic_id is null)
      order by (t.clinic_id = r.clinic_id) desc nulls last, t.created_at limit 1),
    template_version = 1
where r.template_id is null;

do $$
declare p uuid;
begin
  for p in select distinct s.patient_id from public.session_recordings r
           join public.sessions s on s.id = r.session_id where s.patient_id is not null loop
    perform public.ensure_patient_subject(p);
  end loop;
end $$;

update public.session_recordings r
set subject_id = sub.id,
    context = r.context || jsonb_build_object('app', r.app_version, 'backfilled', true)
from public.sessions s join public.subjects sub on sub.patient_id = s.patient_id
where s.id = r.session_id and r.subject_id is null;

-- What the Library shows (the owner's decision 2 and D4: therapy recordings without a recordings consent that
-- held when they were made never enter it, and leave it on withdrawal).
create or replace view public.library_recordings with (security_invoker = true) as
select r.id, r.clinic_id, r.session_id, r.exercise_index, r.slug, r.template_id, r.template_version, r.subject_id,
       r.source, r.script, r.context, r.stage, r.storage_path, r.video_path, r.frame_count, r.byte_size,
       r.app_version, r.created_at
from public.session_recordings r
where r.subject_id is not null
  and (r.source = 'capture'
       or exists (select 1 from public.consents c
                  where c.subject_id = r.subject_id and c.kind = 'recordings'
                    and c.given_at <= r.created_at and c.withdrawn_at is null));

-- ── Row level security ──────────────────────────────────────

alter table public.subjects enable row level security;
alter table public.subject_identities enable row level security;
alter table public.consent_texts enable row level security;
alter table public.consents enable row level security;
alter table public.exercise_template_versions enable row level security;

drop policy if exists staff_read_subjects on public.subjects;
create policy staff_read_subjects on public.subjects for select using (clinic_id = public.my_clinic_id());
drop policy if exists staff_insert_subjects on public.subjects;
create policy staff_insert_subjects on public.subjects for insert with check (clinic_id = public.my_clinic_id());
drop policy if exists staff_update_subjects on public.subjects;
create policy staff_update_subjects on public.subjects for update
  using (clinic_id = public.my_clinic_id()) with check (clinic_id = public.my_clinic_id());

-- Every account is a physio today (no clinic_admin yet), so the clinic's staff read names; nothing else joins them.
drop policy if exists staff_read_identities on public.subject_identities;
create policy staff_read_identities on public.subject_identities for select using (clinic_id = public.my_clinic_id());
drop policy if exists staff_insert_identities on public.subject_identities;
create policy staff_insert_identities on public.subject_identities for insert with check (clinic_id = public.my_clinic_id());
drop policy if exists staff_update_identities on public.subject_identities;
create policy staff_update_identities on public.subject_identities for update
  using (clinic_id = public.my_clinic_id()) with check (clinic_id = public.my_clinic_id());
drop policy if exists staff_delete_identities on public.subject_identities;
create policy staff_delete_identities on public.subject_identities for delete using (clinic_id = public.my_clinic_id());

drop policy if exists signed_in_read_consent_texts on public.consent_texts;
create policy signed_in_read_consent_texts on public.consent_texts for select to authenticated using (true);

drop policy if exists staff_read_consents on public.consents;
create policy staff_read_consents on public.consents for select using (clinic_id = public.my_clinic_id());
drop policy if exists staff_insert_consents on public.consents;
create policy staff_insert_consents on public.consents for insert
  with check (clinic_id = public.my_clinic_id()
              and exists (select 1 from public.subjects s where s.id = subject_id and s.clinic_id = public.my_clinic_id()));
drop policy if exists staff_withdraw_consents on public.consents;
create policy staff_withdraw_consents on public.consents for update
  using (clinic_id = public.my_clinic_id()) with check (clinic_id = public.my_clinic_id());

drop policy if exists read_template_versions on public.exercise_template_versions;
create policy read_template_versions on public.exercise_template_versions for select using (
  exists (select 1 from public.exercise_templates t where t.id = template_id
          and (t.is_vanilla or t.clinic_id = public.my_clinic_id())));

-- Staff label and review their clinic's recordings (stage, script, context) and delete captures on withdrawal.
drop policy if exists staff_update_session_recordings on public.session_recordings;
create policy staff_update_session_recordings on public.session_recordings for update
  using (clinic_id = public.my_clinic_id()) with check (clinic_id = public.my_clinic_id());
drop policy if exists staff_delete_capture_recordings on public.session_recordings;
create policy staff_delete_capture_recordings on public.session_recordings for delete
  using (clinic_id = public.my_clinic_id() and source = 'capture');

-- ── Storage ─────────────────────────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recordings', 'recordings', false, 8000000, array['application/gzip', 'application/json'])
on conflict (id) do update set public = false;

-- Files are <clinic_id>/<recording_id>.json.gz. The server writes them with the service role; the clinic's staff
-- read their own and delete a capture's file on withdrawal (the app deletes the file first, then the row; therapy
-- recordings' files can't be deleted from the browser).
drop policy if exists staff_read_recording_files on storage.objects;
create policy staff_read_recording_files on storage.objects for select
  using (bucket_id = 'recordings' and (storage.foldername(name))[1] = public.my_clinic_id()::text);
drop policy if exists staff_delete_recording_files on storage.objects;
create policy staff_delete_recording_files on storage.objects for delete
  using (bucket_id = 'recordings' and (storage.foldername(name))[1] = public.my_clinic_id()::text
         and exists (select 1 from public.session_recordings r
                     where r.storage_path = name and r.source = 'capture' and r.clinic_id = public.my_clinic_id()));
