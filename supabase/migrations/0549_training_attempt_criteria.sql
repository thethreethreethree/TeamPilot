-- 0549 — a practice attempt keeps its grade on each rubric item (gap C-ENAB-17 follow-on: the per item grades were
-- shown to the rep once and lost, so a manager could not see which items a rep missed on an assigned scenario).
-- Re-runnable.
--
--   · training_attempts.criteria — an array of { id, label, grade } for the rubric items the scenario is tagged with,
--     grade one of hit, partial, missed, not_graded. Null for a scenario with no items, and for every attempt before this.
--   · Only the grade is kept, never the rep's quoted words: this table is append-only (0282's no-update and no-delete
--     rules are unchanged), so nothing here may be text that someone could later need removed.
--   · The existing select policy (the rep, or their manager in the tree) already covers the new column.

alter table public.training_attempts add column if not exists criteria jsonb;
alter table public.training_attempts drop constraint if exists training_attempts_criteria_check;
alter table public.training_attempts add constraint training_attempts_criteria_check
  check (criteria is null or (jsonb_typeof(criteria) = 'array' and jsonb_array_length(criteria) <= 8));
