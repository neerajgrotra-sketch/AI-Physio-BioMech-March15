-- v0.93.0: when a patient gives the session a thumbs down, Claude reads their comment, the run and its log, and writes
-- an updated commentary for the physio and Leena's own self-review (lib/review/feedbackReview.ts), saved here by
-- app/api/coach/feedback-review (service role). The thumbs and the comment live in session_results.questionnaire.
-- ai_usage gains the route 'feedback_review'.
alter table public.session_results add column if not exists feedback_review jsonb;
comment on column public.session_results.feedback_review is 'Claude''s review of a run the patient gave a thumbs down (v0.93.0).';
alter table public.ai_usage drop constraint if exists ai_usage_route_check;
alter table public.ai_usage add constraint ai_usage_route_check check (route in ('coach','decide','tts','look','spec','plan','plan_review','feedback_review'));
