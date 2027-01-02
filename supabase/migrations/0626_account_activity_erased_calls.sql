-- 0626 — an erased call still counts toward its account's activity (cross-exam round 78). Re-runnable.
--
-- 0624 keeps, for an erased call, that the customer spoke (erased_call_deal_facts, no words), and rss_deal_signals reads
-- it, so a deal's warnings don't change because of an erasure. The accounts list reads the same fact a second way:
-- rss_account_activity_calls (0563) counts a call only while a customer line of it exists, so after an erasure the
-- account lost that call, and its activity level, "Disengaging", "Ready for a deal" and the Most active order changed
-- because of the erasure alone. Both account reads now also count a call whose customer_spoke fact was kept. Still
-- security invoker: the fact's own select rule (0624: the call's company, the call visible to the reader, not hidden
-- from them) is the same rule the transcript lines had, so nobody counts a call they couldn't count before.
-- 0375's rss_account_activity has no caller left in the app; it gets the same rule so the two never disagree.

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
     and (exists (select 1 from coaching_transcript_segments_current t where t.session_id = s.id and t.speaker = 'customer')
          or exists (select 1 from erased_call_deal_facts f where f.session_id = s.id and f.fact = 'customer_spoke'))
$$;
revoke all on function public.rss_account_activity_calls(uuid[]) from public, anon;
grant execute on function public.rss_account_activity_calls(uuid[]) to authenticated, service_role;

create or replace function public.rss_account_activity(p_accounts uuid[])
returns table (account_id uuid, call_at timestamptz)
  language sql stable security invoker set search_path = public as $$
  select acc.account_id, s.started_at
    from (
      select distinct on (e.prospect_id) e.prospect_id, nullif(e.value ->> 'account_id', '')::uuid as account_id
        from remote_prospect_events e
       where e.kind = 'account'
       order by e.prospect_id, e.id desc
    ) acc
    join remote_prospect_calls c on c.prospect_id = acc.prospect_id
    join coaching_sessions s on s.id = c.session_id
   where acc.account_id = any (p_accounts)
     and s.started_at > now() - interval '365 days'
     and (exists (select 1 from coaching_transcript_segments_current t where t.session_id = s.id and t.speaker = 'customer')
          or exists (select 1 from erased_call_deal_facts f where f.session_id = s.id and f.fact = 'customer_spoke'))
$$;
revoke all on function public.rss_account_activity(uuid[]) from public, anon;
grant execute on function public.rss_account_activity(uuid[]) to authenticated, service_role;
