-- v0.53.0 (the owner: no limit of three on what Leena watches for, the usual faults pre-selected). The physio may now tick
-- every fault that fits an exercise (at most 7 today); the check rises from 6 to 12 (lib/brief/watchFor.ts MAX_STORED).

alter table public.session_block_exercises
  drop constraint if exists session_block_exercises_watch_for_small;

alter table public.session_block_exercises
  add constraint session_block_exercises_watch_for_small check (cardinality(watch_for) <= 12);
