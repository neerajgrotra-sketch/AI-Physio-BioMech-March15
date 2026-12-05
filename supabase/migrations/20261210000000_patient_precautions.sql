-- The Session Brief, S2 (v0.48.0, docs/LEENA.md; the owner's decision 2): precautions with a ceiling, set by the
-- physio per patient and movement. A list of { movement, side, maxDeg, until?, note? }, cleaned by
-- lib/brief/precautions.ts. Leena never coaches past a ceiling; a rep past it still counts and is flagged.
-- How to talk with the patient (hearing, vision, understanding, pace) goes in the existing, unused
-- patients.coaching_preferences (lib/brief/communication.ts); the aids go in patients.mobility. RLS is unchanged:
-- the patients table's existing policies cover the new column.

alter table public.patients
  add column if not exists precautions jsonb not null default '[]'::jsonb;

alter table public.patients
  add constraint patients_precautions_is_array check (jsonb_typeof(precautions) = 'array');
