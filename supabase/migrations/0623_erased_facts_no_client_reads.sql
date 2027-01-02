-- 0623 (review round 76): no person reads erased_call_tracker_facts.
--
-- 0622 keeps, for an erased call, which trackers fired on it (call, tracker, company, rep; no words, no time), so the
-- deal's stage checklist stays met. Its select policy let a company's people read those rows, and it had no hide-by-phrase
-- policy: a manager who sees no hits on a call hidden from them saw its facts once the call was erased, and for a
-- customer-side tracker with one phrase a fact says what the matched phrase said. Nothing in the app reads the table: only
-- rss_stage_missing does, as its owner (security definer). So no client role keeps any privilege on it, and the select
-- policy goes; the restrictive mfa_required policy stays.
--
-- Append-only: the service role keeps select only, and no role but the owner (the trigger that writes a fact runs as the
-- owner) may insert, change or remove a row. No rule is added: keyword_trackers turns every delete into nothing and
-- companies are never deleted while their trackers exist, so the foreign keys' cascade cannot run; a rule here would only
-- change that if those tables ever changed. Re-runnable.

drop policy if exists erased_call_tracker_facts_select on public.erased_call_tracker_facts;
revoke all on public.erased_call_tracker_facts from public, anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.erased_call_tracker_facts from service_role;
grant select on public.erased_call_tracker_facts to service_role;
