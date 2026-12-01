-- v0.31.0: each body scan's quality, saved with the session's results (the owner: "log the scan data on how good the
-- scan was, lighting, etc."). An array of { at, group, why, rating, seenPct, meanScore, jitter, brightness, contrast,
-- lighting, visibility, missing } (lib/session/scanQuality.ts, cleaned by lib/session/resultsPayload.ts cleanScans).
alter table public.session_results add column if not exists scan_quality jsonb;
