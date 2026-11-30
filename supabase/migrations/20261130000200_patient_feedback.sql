-- v0.24.2: the patient's answer to "How was today's session?" at the end of a session (hand buttons or touch).
alter table public.session_results
  add column if not exists patient_feedback text check (patient_feedback in ('great', 'okay', 'hard'));
comment on column public.session_results.patient_feedback is 'great / okay / hard, chosen by the patient at the end (v0.24.2)';
