-- 0485 — the missing-contract alert (Gong gap C-DEAL-26: "Gong will alert teams if a deal has progressed and no sales
-- contract exists or has been drafted"; founder standing go-ahead 2026-12-13). Re-runnable.
--
-- 1. A deal's contract is a fact on its own append-only log: event kind 'contract', { status } with status 'drafted',
--    'sent' or 'signed', or null to clear (a mistake undone). The latest event decides. EloState records THAT a contract
--    exists and how far it got — never its text, terms or file; no legal wording is drafted anywhere.
-- 2. A stage in the company's list may carry needs_contract: true — from this stage on, a deal should have one.
-- 3. The nightly revenue job tells a deal's owners in the bell ('contract_missing') when an OPEN deal sits at or past
--    the first such stage with no contract recorded: once per person, deal and stage (a deal that moves on to a later
--    gated stage still without one is told again). The payload holds the deal id and the stage id only — never names.

alter table public.remote_prospect_events drop constraint if exists remote_prospect_events_kind_check;
alter table public.remote_prospect_events add constraint remote_prospect_events_kind_check
  check (kind in ('name', 'organization', 'stage', 'amount', 'next_call', 'source', 'close_date', 'account', 'forecast_category', 'region', 'product_line', 'deal_type', 'contract'));
alter table public.remote_prospect_events drop constraint if exists remote_prospect_events_contract;
alter table public.remote_prospect_events add constraint remote_prospect_events_contract
  check (kind <> 'contract' or (
    jsonb_typeof(value) = 'object' and value ? 'status'
    and (value -> 'status' = 'null'::jsonb or (value ->> 'status') in ('drafted', 'sent', 'signed'))
    and (value - 'status') = '{}'::jsonb
  ));

-- The stage list validator: 0482's text, plus the needs_contract term.
create or replace function public.rss_valid_stage_list(p jsonb) returns boolean
  language sql immutable as $$
  select jsonb_typeof(p) = 'array'
     and jsonb_array_length(p) between 1 and 20
     and not exists (
       select 1 from jsonb_array_elements(p) s
        where jsonb_typeof(s) <> 'object'
           or jsonb_typeof(s -> 'name') <> 'string'
           or length(btrim(s ->> 'name')) not between 1 and 60
           or coalesce(s ->> 'kind', '') not in ('open', 'won', 'lost')
           -- 0372: an optional whole number of days a deal may sit in this stage
           or (s ? 'stall_days' and jsonb_typeof(s -> 'stall_days') <> 'null'
               and not (jsonb_typeof(s -> 'stall_days') = 'number' and (s ->> 'stall_days') ~ '^[0-9]+$'
                        and (s ->> 'stall_days')::int between 1 and 365))
           -- 0446/0448: an id, when present, is text of 1–80 characters
           or (s ? 'id' and (jsonb_typeof(s -> 'id') <> 'string' or length(s ->> 'id') not between 1 and 80))
           -- 0482: requires, when present, is an array of at most 10 distinct tracker ids
           or (s ? 'requires' and not (
                 jsonb_typeof(s -> 'requires') = 'array'
                 and jsonb_array_length(s -> 'requires') <= 10
                 and not exists (select 1 from jsonb_array_elements(s -> 'requires') r
                                  where jsonb_typeof(r) <> 'string'
                                     or (r #>> '{}') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
                 and (select count(distinct r #>> '{}') from jsonb_array_elements(s -> 'requires') r) = jsonb_array_length(s -> 'requires')))
           -- 0485: needs_contract, when present, is true or false
           or (s ? 'needs_contract' and jsonb_typeof(s -> 'needs_contract') <> 'boolean'))
     -- one name once (case and edge spaces ignored), and at least one open stage
     and (select count(distinct lower(btrim(s ->> 'name'))) from jsonb_array_elements(p) s) = jsonb_array_length(p)
     and exists (select 1 from jsonb_array_elements(p) s where s ->> 'kind' = 'open')
     -- 0446: one id once
     and (select count(distinct s ->> 'id') from jsonb_array_elements(p) s where s ? 'id')
       = (select count(*) from jsonb_array_elements(p) s where s ? 'id')
$$;

alter table manager_notifications drop constraint if exists manager_notifications_type_check;
alter table manager_notifications
  add constraint manager_notifications_type_check
  check (type in (
    'strong_session', 'deal_closed', 'pitch_score_corrected', 'recording_comment', 'recording_share_requested',
    'pattern_coached', 'pattern_clip_disputed', 'feedback_requested', 'training_attempted', 'call_ready',
    'comment_mention', 'score_disputed', 'dispute_answered', 'call_scored', 'call_access_granted',
    'agent_ran', 'call_needs_voice', 'forecast_due', 'door_pitch_failed', 'door_recording_lost',
    'account_churn_risk', 'renewal_due', 'deal_back', 'contract_missing'
  ));

create unique index if not exists manager_notifications_contract_missing_once
  on manager_notifications (recipient_id, (payload ->> 'deal_id'), (payload ->> 'stage_id'))
  where type = 'contract_missing';
