-- 0445 — webhook events for pipeline deals (2026-12-06; Engage plan E3, feature menu line 13; Gong F31.8 "webhooks per
-- event"). Re-runnable.
--
-- Until now a company's webhook endpoints heard about door pitches (session.*, deal.closed = a door pitch marked sold),
-- "Send to CRM" and agents, but nothing when a pipeline deal was created or moved stage — so a CRM kept in step by
-- webhooks drifted from the board. Two new events:
--   · deal.created        — a pipeline deal (remote_prospects) is added:
--                           { dealId, repId, createdBy, createdAt }
--   · deal.stage_changed  — a stage event (remote_prospect_events kind 'stage') that actually changes the stage:
--                           { dealId, repId, status, stage, fromStatus, fromStage, changedBy, changedAt }
--                           (status is open|won|lost; stage is the company's stage name or null; "from" is the deal's
--                           previous stage event, null on its first). Saving the same stage again sends nothing.
-- Payloads hold ids, the stage and times only — never the deal's name or organisation (a customer's name), so the queue
-- holds no customer words and erasure (§3.1.1) needs nothing new; a database check pins each event's keys.
-- As with 0286, a webhook never breaks the write it reports on: any failure in the trigger is swallowed with a warning,
-- and nothing is queued for a company with no active endpoint taking that event (rss_webhook_enqueue's filter).

alter table public.webhook_endpoints drop constraint if exists webhook_endpoints_events_check;
alter table public.webhook_endpoints add constraint webhook_endpoints_events_check
  check (cardinality(events) > 0 and events <@ array['session.scored', 'session.closed', 'deal.closed', 'call.to_crm', 'agent.ran', 'deal.created', 'deal.stage_changed']);
alter table public.webhook_deliveries drop constraint if exists webhook_deliveries_event_check;
alter table public.webhook_deliveries add constraint webhook_deliveries_event_check
  check (event in ('session.scored', 'session.closed', 'deal.closed', 'ping', 'call.to_crm', 'agent.ran', 'deal.created', 'deal.stage_changed'));
-- The two new events carry these keys and no others (no names, no free text beyond the company's stage name).
alter table public.webhook_deliveries drop constraint if exists webhook_deliveries_deal_keys_only;
alter table public.webhook_deliveries add constraint webhook_deliveries_deal_keys_only check (
  (event <> 'deal.created' or (payload - array['dealId', 'repId', 'createdBy', 'createdAt']) = '{}'::jsonb)
  and (event <> 'deal.stage_changed' or (payload - array['dealId', 'repId', 'status', 'stage', 'fromStatus', 'fromStage', 'changedBy', 'changedAt']) = '{}'::jsonb)
);

create or replace function public.rss_webhook_on_deal_created() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  begin
    perform rss_webhook_enqueue(new.company_id, 'deal.created', jsonb_build_object(
      'dealId', new.id, 'repId', new.rep_id, 'createdBy', new.created_by, 'createdAt', new.created_at));
  exception when others then
    raise warning 'rss_webhook_on_deal_created skipped for deal %: %', new.id, sqlerrm;
  end;
  return new;
end $$;
revoke all on function public.rss_webhook_on_deal_created() from public, anon, authenticated;
drop trigger if exists rss_webhook_on_deal_created on public.remote_prospects;
create trigger rss_webhook_on_deal_created after insert on public.remote_prospects
  for each row execute function public.rss_webhook_on_deal_created();

create or replace function public.rss_webhook_on_deal_stage() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  prev jsonb;
  rep uuid;
begin
  if new.kind <> 'stage' then
    return new;
  end if;
  begin
    if not exists (select 1 from webhook_endpoints e where e.company_id = new.company_id and e.active and 'deal.stage_changed' = any (e.events)) then
      return new;
    end if;
    select ev.value into prev from remote_prospect_events ev
      where ev.prospect_id = new.prospect_id and ev.kind = 'stage' and ev.id < new.id
      order by ev.id desc limit 1;
    -- Saved again unchanged is not a change (the same rule as the deal's History, fieldHistory.ts).
    if prev is not null and (prev ->> 'status') is not distinct from (new.value ->> 'status')
       and nullif(prev ->> 'label', '') is not distinct from nullif(new.value ->> 'label', '') then
      return new;
    end if;
    select p.rep_id into rep from remote_prospects p where p.id = new.prospect_id;
    perform rss_webhook_enqueue(new.company_id, 'deal.stage_changed', jsonb_build_object(
      'dealId', new.prospect_id, 'repId', rep,
      'status', new.value ->> 'status', 'stage', nullif(new.value ->> 'label', ''),
      'fromStatus', prev ->> 'status', 'fromStage', nullif(prev ->> 'label', ''),
      'changedBy', new.actor_id, 'changedAt', new.created_at));
  exception when others then
    raise warning 'rss_webhook_on_deal_stage skipped for deal %: %', new.prospect_id, sqlerrm;
  end;
  return new;
end $$;
revoke all on function public.rss_webhook_on_deal_stage() from public, anon, authenticated;
drop trigger if exists rss_webhook_on_deal_stage on public.remote_prospect_events;
create trigger rss_webhook_on_deal_stage after insert on public.remote_prospect_events
  for each row execute function public.rss_webhook_on_deal_stage();
