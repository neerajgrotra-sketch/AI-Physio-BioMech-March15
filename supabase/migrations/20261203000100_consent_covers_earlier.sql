-- ============================================================
-- A recordings consent can cover recordings made before it (Movement Library, step 0b PR 1)
-- ============================================================
-- library_recordings counted a consent only for recordings made after it was given, so a person who consents later
-- (the owner, for the 62 test recordings made before the library existed) could not bring earlier recordings in.
-- `covers_earlier`, chosen when the consent is recorded and never changed afterwards, says it also covers them.
-- ============================================================

alter table public.consents add column if not exists covers_earlier boolean not null default false;

create or replace function public.consents_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if old.withdrawn_at is not null then raise exception 'consent % is already withdrawn', old.id; end if;
  if (new.subject_id, new.kind, new.version, new.given_at, new.given_via, new.recorded_by, new.recorded_at, new.clinic_id,
      new.covers_earlier)
     is distinct from
     (old.subject_id, old.kind, old.version, old.given_at, old.given_via, old.recorded_by, old.recorded_at, old.clinic_id,
      old.covers_earlier) then
    raise exception 'a consent record cannot be changed, only withdrawn';
  end if;
  if new.withdrawn_at is not null and new.withdrawn_recorded_by is null then new.withdrawn_recorded_by := auth.uid(); end if;
  return new;
end $$;

create or replace view public.library_recordings with (security_invoker = true) as
select r.id, r.clinic_id, r.session_id, r.exercise_index, r.slug, r.template_id, r.template_version, r.subject_id,
       r.source, r.script, r.context, r.stage, r.storage_path, r.video_path, r.frame_count, r.byte_size,
       r.app_version, r.created_at
from public.session_recordings r
where r.subject_id is not null
  and (r.source = 'capture'
       or exists (select 1 from public.consents c
                  where c.subject_id = r.subject_id and c.kind = 'recordings' and c.withdrawn_at is null
                    and (c.covers_earlier or c.given_at <= r.created_at)));
