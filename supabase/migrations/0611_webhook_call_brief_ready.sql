-- 0611 — every call's summary and next steps go to the company's CRM by themselves (2027-01-02; Gong C-PLAT-19
-- "automatic CRM updates and activity logging"). Re-runnable.
--
-- Until now a call reached the CRM only when someone pressed "Send to CRM" on its Highlights (call.to_crm, 0330). A new
-- webhook event, call.brief_ready, is queued when a phone or video sales call's brief (remote_call_briefs: key points
-- and next steps) is stored — once per transcript version, so a corrected transcript sends the call again with its
-- new version. An admin opts in per endpoint (Protection → Webhooks); it is never switched on for an existing
-- endpoint.
--
-- The queue holds ids only: { sessionId, transcriptVersion }. As with call.to_crm, the send job assembles the call
-- (brief, summary, follow-up, deal) at send time, company-pinned, and holds back a call that is hidden or private
-- (send-cron's hide check) — so the queue keeps no customer words and erasure needs nothing new. A database check pins
-- the two keys.
--
-- The summary is written alongside the brief, not before it, so a call.brief_ready delivery waits 10 minutes before
-- its first try (rss_webhook_due), giving the summary time to land; every other event is unchanged.
-- As with 0286/0445, a webhook never breaks the write it reports on: any failure in the trigger is swallowed with a
-- warning, and nothing is queued for a company with no active endpoint taking the event (rss_webhook_enqueue's filter).

alter table public.webhook_endpoints drop constraint if exists webhook_endpoints_events_check;
alter table public.webhook_endpoints add constraint webhook_endpoints_events_check
  check (cardinality(events) > 0 and events <@ array['session.scored', 'session.closed', 'deal.closed', 'call.to_crm', 'agent.ran', 'deal.created', 'deal.stage_changed', 'call.brief_ready']);
alter table public.webhook_deliveries drop constraint if exists webhook_deliveries_event_check;
alter table public.webhook_deliveries add constraint webhook_deliveries_event_check
  check (event in ('session.scored', 'session.closed', 'deal.closed', 'ping', 'call.to_crm', 'agent.ran', 'deal.created', 'deal.stage_changed', 'call.brief_ready'));
alter table public.webhook_deliveries drop constraint if exists webhook_deliveries_brief_keys_only;
alter table public.webhook_deliveries add constraint webhook_deliveries_brief_keys_only check (
  event <> 'call.brief_ready' or (payload - array['sessionId', 'transcriptVersion']) = '{}'::jsonb
);

create or replace function public.rss_webhook_on_call_brief() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  begin
    if not exists (select 1 from webhook_endpoints e where e.company_id = new.company_id and e.active and 'call.brief_ready' = any (e.events)) then
      return new;
    end if;
    -- Phone and video sales calls only: a meeting or huddle is not a customer call.
    if not exists (
      select 1 from coaching_sessions s
      where s.id = new.session_id and s.company_id = new.company_id
        and s.context in ('phone', 'video') and coalesce(s.session_kind, 'sales') not in ('meeting', 'huddle')
    ) then
      return new;
    end if;
    perform rss_webhook_enqueue(new.company_id, 'call.brief_ready', jsonb_build_object(
      'sessionId', new.session_id, 'transcriptVersion', new.transcript_version));
  exception when others then
    raise warning 'rss_webhook_on_call_brief skipped for session %: %', new.session_id, sqlerrm;
  end;
  return new;
end $$;
revoke all on function public.rss_webhook_on_call_brief() from public, anon, authenticated;
drop trigger if exists rss_webhook_on_call_brief on public.remote_call_briefs;
create trigger rss_webhook_on_call_brief after insert on public.remote_call_briefs
  for each row execute function public.rss_webhook_on_call_brief();

-- 0286's due list, column for column, plus the 10-minute wait for call.brief_ready.
create or replace function public.rss_webhook_due(p_limit integer) returns table (
  delivery_id bigint, company_id uuid, endpoint_id uuid, url text, event text, payload jsonb, created_at timestamptz, attempts integer)
  language sql stable security definer set search_path = public as $$
  select d.id, d.company_id, d.endpoint_id, e.url, d.event, d.payload, d.created_at, coalesce(a.n, 0)::integer
  from webhook_deliveries d
  join webhook_endpoints e on e.id = d.endpoint_id and e.active
  left join lateral (
    select count(*) as n, bool_or(x.ok) as delivered, max(x.created_at) as last_at
    from webhook_attempts x where x.delivery_id = d.id
  ) a on true
  where d.created_at > now() - interval '3 days'
    and not coalesce(a.delivered, false)
    and coalesce(a.n, 0) < 6
    and (a.last_at is null or a.last_at < now() - (power(2, coalesce(a.n, 0) - 1) * interval '1 minute'))
    and (d.event <> 'call.brief_ready' or d.created_at < now() - interval '10 minutes')
  order by d.created_at
  limit greatest(1, least(p_limit, 200))
$$;
revoke all on function public.rss_webhook_due(integer) from public, anon, authenticated;
grant execute on function public.rss_webhook_due(integer) to service_role;
