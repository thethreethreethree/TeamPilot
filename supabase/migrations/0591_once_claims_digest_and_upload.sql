-- 0591 — two more once-only claims in 0567's once_claims (2026-12-24). Re-runnable.
--
-- rep_digest: the weekly rep digest (cron weekly-digest-cron, Mondays) emails each rep their week. A rerun of the job
-- (a manual run, a platform retry) emailed every rep again: nothing recorded that this week's email had gone out. It now
-- claims (rep_digest, "<rep id>:<UTC Monday>") before sending; a rerun the same week finds the claim and sends nothing.
-- A send that fails gives the claim back, so a rerun tries that rep again.
--
-- api_upload: two public API uploads with the same Idempotency-Key at the same moment both found no earlier call and
-- made two. The key is held as (api_upload, "<api key id>:<idempotency key>") while the call is made and recorded, then
-- given back; from then on the call's audit record is what a retry finds. A hold left by a request that died part-way is
-- replaced after ten minutes.
--
-- Keys hold ids, a date and the caller's own idempotency token only, never an address or a name. once_claims stays
-- service role only.

alter table public.once_claims drop constraint if exists once_claims_scope_check;
alter table public.once_claims
  add constraint once_claims_scope_check check (scope in ('checklist_review', 'callback_task', 'rep_digest', 'api_upload'));
