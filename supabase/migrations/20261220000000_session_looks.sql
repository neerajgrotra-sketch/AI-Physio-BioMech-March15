-- ============================================================
-- Leena's looks, saved with each run (v0.67.0, the owner: "a Claude AI analysis of the patient's space and
-- surroundings, stored as part of the session summary … it will be great to see how AI sees the patient and
-- surroundings; we can learn a lot for the future from it").
-- ============================================================
-- One entry per look (lib/vision/look.ts LookRecord): when and why she looked, the scene line, the issues, what she
-- said, and `space`: the set-up in fixed choices (room, seating, clear space, floor, lighting, the camera's height,
-- distance and tilt, the body in view, clothing, aids seen, others in view) and a few sentences of notes for the
-- physio. Text only: the picture is never stored. Read by the clinic's staff through session_results' existing policies.
-- ============================================================

alter table public.session_results add column if not exists looks jsonb;
