-- ============================================================
-- 20261217000000_portal_link.sql — every patient's own portal link (v0.62.0)
-- ============================================================
-- The owner: the link should be made when the patient is registered and stay on
-- their profile, ready to copy and send. Supabase's own links work once and
-- expire within the hour, so the portal now has its own: /portal/join/<token>.
--
-- A patient with an email gets a token (two random uuids, 244 bits) as soon as
-- the row is saved, valid `portal_link_days` (30) days. The join page lets the
-- holder set a password (app/api/portal/join, service role), which makes or
-- updates the patient's account and clears the token, so the link works until
-- it is used once. "Make a new link" (app/api/portal/invite) replaces it, also
-- for a patient whose portal is active (a forgotten password).
--
-- The token is readable by the clinic's staff (the patients policies already
-- allow them the row); patients never read the patients table.
-- ============================================================

alter table public.patients
  add column if not exists portal_token text unique,
  add column if not exists portal_token_expires_at timestamptz;

create or replace function public.new_portal_token()
returns text language sql volatile as $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
$$;

-- A patient who has an email and no portal yet gets a link; a new email
-- before the portal is set up gets a fresh one.
create or replace function public.patients_portal_token()
returns trigger language plpgsql as $$
begin
  if coalesce(trim(new.email), '') = '' then
    if new.portal_activated_at is null then
      new.portal_token := null;
      new.portal_token_expires_at := null;
    end if;
    return new;
  end if;
  if new.portal_activated_at is null and (
       new.portal_token is null
       or (tg_op = 'UPDATE' and lower(trim(coalesce(old.email, ''))) <> lower(trim(new.email)))
     ) then
    new.portal_token := public.new_portal_token();
    new.portal_token_expires_at := now() + interval '30 days';
  end if;
  return new;
end $$;

drop trigger if exists patients_portal_token on public.patients;
create trigger patients_portal_token before insert or update of email on public.patients
  for each row execute function public.patients_portal_token();

-- Existing patients with an email and no portal yet.
update public.patients
   set portal_token = public.new_portal_token(),
       portal_token_expires_at = now() + interval '30 days'
 where coalesce(trim(email), '') <> '' and portal_activated_at is null and portal_token is null;
