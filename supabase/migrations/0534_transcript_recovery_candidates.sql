-- 0534 — The transcript recovery sweep reads only calls that may need it (cron review 2026-12-14). Re-runnable.
--
-- What was wrong [OBSERVED in transcriptRecoverySweep.ts]: the sweep read the OLDEST 200 sessions with saved audio and
-- no auto_recover_attempted_at, then skipped the healthy ones in code. Only a recovery stamps that marker, so healthy
-- recordings were never stamped and stayed oldest: once 200 of them existed they filled the window on every run, and a
-- dropped call newer than them was never looked at — its audio aged to the purge with no transcript, while the run
-- reported skipped: 200 as a normal hour. Recordings marked saved keep their audio forever, so the window never cleared.
--
-- This returns the candidates with the healthy ones already excluded, so the window holds only calls that may need a
-- re-read. The exclusion MIRRORS isRecoverable (src/lib/coach/v5/transcriptRecovery.ts) term for term (CLAUDE.md §2.2):
--   not recoverable  =  (agent > 0 and customer > 0)                    -- two-sided, canonical
--                    or (customer > 0 and agent = 0 and unknown = 0)    -- customer-only: a rep's answer
-- The sweep still applies isRecoverable to every row it gets, so a drift here can only waste a read, never re-read a
-- healthy call. The harness claim for 0534 exercises every branch. Service role only.

create or replace function public.transcript_recovery_candidates(p_limit int, p_company uuid default null)
returns table (id uuid, company_id uuid, agent_id uuid)
language sql
stable
security invoker
set search_path = public
as $$
  select s.id, s.company_id, s.agent_id
  from coaching_sessions s
  left join lateral (
    select count(*) filter (where t.speaker = 'agent')                                  as agent,
           count(*) filter (where t.speaker = 'customer')                               as customer,
           count(*) filter (where t.speaker is null or t.speaker not in ('agent', 'customer')) as unknown
    from coaching_transcript_segments_current t
    where t.session_id = s.id
  ) x on true
  where s.audio_asset_url is not null
    and s.auto_recover_attempted_at is null
    and (p_company is null or s.company_id = p_company)
    and not ((x.agent > 0 and x.customer > 0) or (x.customer > 0 and x.agent = 0 and x.unknown = 0))
  order by s.started_at asc, s.id asc
  limit greatest(1, least(coalesce(p_limit, 200), 1000));
$$;

revoke all on function public.transcript_recovery_candidates(int, uuid) from public, anon, authenticated;
grant execute on function public.transcript_recovery_candidates(int, uuid) to service_role;
