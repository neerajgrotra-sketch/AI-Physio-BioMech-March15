-- ============================================================
-- 20261207000000_capture_video.sql (v0.43.0)
-- ============================================================
-- Video of "Record new" sessions (the owner: physios find the stick figure alone hard to review). Only for captures,
-- only with the person's active video consent (checked by app/api/session/video), and only during the calibration and
-- the attempts. Files go to a private bucket of their own, never into table rows:
--   capture-videos/<clinic_id>/<session_id>-<time>.webm (or .mp4 on Safari)
-- Uploads are made by the browser with a signed upload URL the server issues after its checks, so the anon key can't
-- write here directly. The clinic's staff read their own folder (the review screen) and delete from it (withdrawal,
-- the retention sweep).
-- ============================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('capture-videos', 'capture-videos', false, 20000000, array['video/webm', 'video/mp4'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists staff_read_capture_videos on storage.objects;
create policy staff_read_capture_videos on storage.objects for select to authenticated
  using (bucket_id = 'capture-videos' and (storage.foldername(name))[1] = (public.my_clinic_id())::text);

drop policy if exists staff_delete_capture_videos on storage.objects;
create policy staff_delete_capture_videos on storage.objects for delete to authenticated
  using (bucket_id = 'capture-videos' and (storage.foldername(name))[1] = (public.my_clinic_id())::text);

alter table public.session_recordings
  add column if not exists video_meta jsonb,            -- quality, type, size, and the recorded stretches (epoch ms) that map video time to recording time
  add column if not exists video_bytes integer,
  add column if not exists video_expires_at timestamptz; -- null: kept until the video consent is withdrawn

create index if not exists session_recordings_video_expiry on public.session_recordings (video_expires_at) where video_path is not null;

-- The Library's view lists its columns, so it gains the video's details (added at the end: `create or replace view`
-- may only add columns). Same rows and security_invoker as 20261203000100.
create or replace view public.library_recordings with (security_invoker = true) as
 select id, clinic_id, session_id, exercise_index, slug, template_id, template_version, subject_id, source, script,
   context, stage, storage_path, video_path, frame_count, byte_size, app_version, created_at,
   video_meta, video_bytes, video_expires_at
   from public.session_recordings r
  where subject_id is not null and (source = 'capture' or exists (
    select 1 from public.consents c
     where c.subject_id = r.subject_id and c.kind = 'recordings' and c.withdrawn_at is null
       and (c.covers_earlier or c.given_at <= r.created_at)));
