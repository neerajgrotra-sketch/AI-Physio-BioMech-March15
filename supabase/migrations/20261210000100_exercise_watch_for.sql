-- The Session Brief, S2 (v0.48.0, docs/LEENA.md): what to watch for. The physio picks up to three faults per exercise
-- on Assign Protocol from a shared library (lib/brief/watchFor.ts ids, e.g. 'bent_elbow', 'shoulder_hiking'); Leena
-- says she will watch them, her AI corrects them first, and the measured ones are counted on the session result.
-- RLS is unchanged: session_block_exercises' existing policies cover the new column.

alter table public.session_block_exercises
  add column if not exists watch_for text[] not null default '{}';

alter table public.session_block_exercises
  add constraint session_block_exercises_watch_for_small check (cardinality(watch_for) <= 6);
