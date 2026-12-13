-- 0490 — a feature request must sit on a real line of its call (review 2026-12-13 of 0488). Re-runnable.
--
-- 0488's erasure step blanks a call's requests from the transcript lines the 0442 legal-erasure step deletes; a request filed
-- with a line number the call doesn't have (straight through the API, or before the call was transcribed) was outside
-- that reach, and its title can quote the customer (§3.1.1). The insert policy now also requires the line to exist on
-- that call, readable by the person filing (so a trimmed or hidden line can't be flagged), and refuses the literal
-- '[erased]' title, which the list reads as an erased request. Nothing else changes; rows already filed stay as they are.

drop policy if exists feature_requests_insert on public.feature_requests;
create policy feature_requests_insert on public.feature_requests for insert to authenticated
  with check (company_id = auth_company_id() and actor_id = auth.uid()
              and lower(btrim(title)) <> '[erased]'
              and exists (select 1 from coaching_sessions s where s.id = feature_requests.session_id and s.company_id = auth_company_id())
              and exists (select 1 from coaching_transcript_segments_current l where l.session_id = feature_requests.session_id and l.seq = feature_requests.seq));
