-- 0563 — account activity, one row per call with its session id, so it can be paged (2026-12-20; accounts review).
-- Re-runnable.
--
-- rss_account_activity (0375) returns one row per two-way call in the last year for up to 150 accounts, with no key and
-- no order. The accounts list read it in one request, and PostgREST's max_rows (1,000) cut it without a word: an
-- account's activity level, "Disengaging" and "Ready for a deal" were worked out from whichever calls survived.
-- rss_account_activity_calls is the same read (same rule, security invoker, so RLS — hidden and private calls included —
-- decides what the caller sees) with the session id added, so the reader orders by (account_id, session_id), a unique
-- pair (a call links to one deal, remote_prospect_calls_once in 0303, and a deal has one current account), and pages
-- past 1,000. 0375's function stays for any older caller.

create or replace function public.rss_account_activity_calls(p_accounts uuid[])
returns table (account_id uuid, session_id uuid, call_at timestamptz)
  language sql stable security invoker set search_path = public as $$
  select acc.account_id, s.id, s.started_at
    from (
      -- each deal's CURRENT account (the latest 'account' event)
      select distinct on (e.prospect_id) e.prospect_id, nullif(e.value ->> 'account_id', '')::uuid as account_id
        from remote_prospect_events e
       where e.kind = 'account'
       order by e.prospect_id, e.id desc
    ) acc
    join remote_prospect_calls c on c.prospect_id = acc.prospect_id
    join coaching_sessions s on s.id = c.session_id
   where acc.account_id = any (p_accounts)
     and s.started_at > now() - interval '365 days'
     and exists (select 1 from coaching_transcript_segments_current t where t.session_id = s.id and t.speaker = 'customer')
$$;
revoke all on function public.rss_account_activity_calls(uuid[]) from public, anon;
grant execute on function public.rss_account_activity_calls(uuid[]) to authenticated, service_role;
