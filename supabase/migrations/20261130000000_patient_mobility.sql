-- ============================================================
-- Patient mobility profile (v0.21.0, the physio's recommendation)
-- ============================================================
-- How the patient sits, stands and balances, and how the physio wants them to
-- exercise (seated only / standing when able / standing), affected side and
-- limits. Read by the session page (seated or standing arm exercises, safety
-- line, AI coach context) and the admin (which exercises suit the patient).
-- Keys and values: lib/patient/mobility.ts. Covered by the patients table's
-- existing row level security (the clinic's staff).
alter table public.patients add column if not exists mobility jsonb not null default '{}'::jsonb;
comment on column public.patients.mobility is
  'Mobility profile: sitting, standing, balance, exercisePosture, affectedSide, limits (lib/patient/mobility.ts).';
