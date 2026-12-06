-- 0453 — learning resources on the in-person (door) scorecard too (2026-12-06; OPEN.md rss-p14b; Gong F15.16). Re-runnable.
--
-- 0416 attached resources to elements of the phone & video rubric only, so a door score never showed them. The two
-- scorecards reuse some element ids for different questions ("intro.who", "disc.usage"), so a resource must say which
-- scorecard it belongs to, or a phone resource would show under a door score. Rows written before this are the phone &
-- video scorecard's (the default). The element id itself is checked against that scorecard's list by the route (the
-- rubrics live in code); the database checks the value. Append-only as before (§3.1): nothing existing is rewritten —
-- adding a column with a default is not an edit of anyone's row's meaning.

alter table public.element_resources add column if not exists rubric text not null default 'remote';
alter table public.element_resources drop constraint if exists element_resources_rubric_check;
alter table public.element_resources add constraint element_resources_rubric_check check (rubric in ('remote', 'in_person'));
