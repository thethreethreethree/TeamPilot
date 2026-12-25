-- 0593 — adding a hide phrase is claimed first (sweep 2026-12-25). Re-runnable. 0591's pattern.
--
-- POST /api/coach/remote/hide-phrases checks the company's active phrases and then inserts. Two adds of the same phrase
-- at the same moment (a second tab, a press after a lost answer) both found it missing and both inserted it.
--
-- A unique index on hide_phrases cannot say "one ACTIVE phrase per company": a phrase is retired by a row in
-- hide_phrase_retirements (0337), and an index predicate can only see its own row. hide_phrases cannot be updated or
-- deleted (0337's rules), so no column can carry "retired" and duplicates already there could not be removed either.
-- Instead the route holds (hide_phrase, "<company id>:<sha256 of the normalized phrase>") in 0567's once_claims while it
-- checks and inserts, and gives it back after. The key holds an id and a hash, never the phrase's words.
--
-- Nothing here reads or changes hide_phrases, so phrases already there, duplicates included, stay as they are and
-- nothing can block this migration.

alter table public.once_claims drop constraint if exists once_claims_scope_check;
alter table public.once_claims
  add constraint once_claims_scope_check check (scope in ('checklist_review', 'callback_task', 'rep_digest', 'api_upload', 'hide_phrase'));
