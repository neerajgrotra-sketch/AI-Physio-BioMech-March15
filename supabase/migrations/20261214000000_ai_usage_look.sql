-- v0.56.0: Leena's look (app/api/coach/look): one still picture of the set-up, face pixelated, sent to Claude.
-- Its tokens and cost are logged in ai_usage as route 'look'. The picture itself is never stored.
alter table public.ai_usage drop constraint if exists ai_usage_route_check;
alter table public.ai_usage add constraint ai_usage_route_check check (route in ('coach','decide','tts','look'));
