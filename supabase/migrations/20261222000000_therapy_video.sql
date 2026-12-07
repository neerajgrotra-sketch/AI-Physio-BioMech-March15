-- ============================================================
-- 20261222000000_therapy_video.sql — video of therapy sessions (v0.69.0, docs/SESSION_REVIEW.md step 4)
-- ============================================================
-- The owner chose step 4: "video of therapy sessions". Only with the patient's own consent for it (a new kind,
-- session_video, docs/consent/session-video-v1.md: the Library's video-v1 says video is never recorded in therapy
-- sessions), given on the patient's page (paper, or verbal with a witness) or by the patient in their portal, and only
-- when the clinic has turned on "Film therapy sessions" (Coach Lab).
--
-- session_videos: one file per exercise of a run (only while exercising, lib/library/captureVideo.ts ClipGate), timed
-- on the body-point recording's clock (meta.segments, epoch ms). Written only by the server (service role,
-- app/api/session/therapy-video); the clinic's staff read them. Files in the private bucket therapy-videos,
-- <clinic_id>/<session_id>/<exercise>-<t>.webm; staff read their clinic's folder. Kept for the clinic's retention
-- period (expires_at, the sweep) and deleted when the consent is withdrawn.
-- ============================================================

alter table public.consent_texts drop constraint if exists consent_texts_kind_check;
alter table public.consent_texts add constraint consent_texts_kind_check check (kind in ('coached', 'recordings', 'video', 'session_video'));

insert into public.consent_texts (kind, version, body, sha256) values ('session_video', 'session-video-v1', $c$This is optional and separate from any other consent. Saying no will not change your care in any way.

With your permission, Rehably records a video of you while you do your exercises in your therapy sessions, so your physiotherapist can watch how you move and guide you better. Only the exercises are recorded, not the time getting ready, resting or away from the camera. There is no sound.

The video shows your face and body. It is stored in Canada with your clinical record and only [Clinic]'s staff who look after you can see it. It is not used for anything else and is not shared with anyone else.

It is kept for [period] or until you withdraw, whichever comes first, and then deleted. You can withdraw at any time in your Rehably portal or by telling [Clinic]; your videos are then deleted.

Questions or concerns: [privacy contact, phone, email].$c$, encode(sha256(convert_to($c$This is optional and separate from any other consent. Saying no will not change your care in any way.

With your permission, Rehably records a video of you while you do your exercises in your therapy sessions, so your physiotherapist can watch how you move and guide you better. Only the exercises are recorded, not the time getting ready, resting or away from the camera. There is no sound.

The video shows your face and body. It is stored in Canada with your clinical record and only [Clinic]'s staff who look after you can see it. It is not used for anything else and is not shared with anyone else.

It is kept for [period] or until you withdraw, whichever comes first, and then deleted. You can withdraw at any time in your Rehably portal or by telling [Clinic]; your videos are then deleted.

Questions or concerns: [privacy contact, phone, email].$c$, 'UTF8')), 'hex'))
  on conflict do nothing;

create table if not exists public.session_videos (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics(id) on delete cascade,
  session_id      uuid not null references public.sessions(id) on delete cascade,
  patient_id      uuid not null references public.patients(id) on delete cascade,
  exercise_index  integer not null,
  slug            text,
  title           text,
  path            text not null unique,
  bytes           integer not null,
  meta            jsonb not null,
  started_at      timestamptz not null,
  expires_at      timestamptz,
  created_at      timestamptz not null default now()
);
create index if not exists session_videos_session_idx on public.session_videos (session_id, started_at);
create index if not exists session_videos_patient_idx on public.session_videos (patient_id);
create index if not exists session_videos_expiry_idx on public.session_videos (expires_at) where expires_at is not null;

alter table public.session_videos enable row level security;
drop policy if exists staff_read_session_videos on public.session_videos;
create policy staff_read_session_videos on public.session_videos for select
  using (public.is_staff() and clinic_id = public.my_clinic_id());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('therapy-videos', 'therapy-videos', false, 20000000, array['video/webm', 'video/mp4'])
on conflict (id) do nothing;

drop policy if exists staff_read_therapy_videos on storage.objects;
create policy staff_read_therapy_videos on storage.objects for select
  using (bucket_id = 'therapy-videos' and (storage.foldername(name))[1] = (public.my_clinic_id())::text and public.is_staff());
