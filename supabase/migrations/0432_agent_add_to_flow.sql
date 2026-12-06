-- 0432 — an agent can add a deal's contacts to a flow (2026-12-06; Engage plan E24; Gong F27.4 "add to flow"). Re-runnable.
--
--   · action kind 'add_to_flow' { flow_id, role? }: the deal's current contacts (deal_contacts_current, not 'removed'),
--     or only those with one role, are enrolled in the flow as the deal's rep (0377's rss_enrolment_consistent still
--     checks rep, company and a live flow). Who may be used: a live flow of the agent's company that is a company flow
--     or the agent owner's own — checked on save (the caller's RLS) and again at run time (canUseFlow, agents.ts).
--   · Someone who asked not to be contacted on any flow is never enrolled (the enrol route's rule, one function:
--     engage/optOut.ts). Already in the flow → counted, not an error (engage_enrolments_once).
--   · Flow steps are tasks for the rep (E1 manual sending): enrolling sends nothing to the customer.
--   · No new table, column or policy; no personal data in the action (an id and a role).
-- The function below is 0392's with the new action.

create or replace function public.rss_valid_agent(p_trigger jsonb, p_actions jsonb) returns boolean
  language sql immutable as $$
  select jsonb_typeof(p_trigger) = 'object'
     and (
       (coalesce(p_trigger ->> 'kind', '') = 'deal_stage'
        and (p_trigger ->> 'status' is null or p_trigger ->> 'status' in ('open', 'won', 'lost'))
        and (p_trigger ->> 'label' is null or length(btrim(p_trigger ->> 'label')) between 1 and 60)
        and (p_trigger ? 'status' or p_trigger ? 'label'))
       or
       (coalesce(p_trigger ->> 'kind', '') = 'tracker_heard'
        and coalesce(p_trigger ->> 'tracker_id', '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
       or
       (coalesce(p_trigger ->> 'kind', '') = 'close_date_near'
        -- case, not and: SQL doesn't promise to test the pattern before the cast
        and case when coalesce(p_trigger ->> 'days', '') ~ '^[0-9]{1,2}$' then (p_trigger ->> 'days')::int between 1 and 60 else false end)
       or
       -- 0389: nothing but the kind — "quiet" is dealRisk's rule (QUIET_DAYS), not a per-agent number.
       (p_trigger = '{"kind": "deal_gone_quiet"}'::jsonb)
       or
       -- 0390: nothing but the kind — "tomorrow" is the company's day after today (the nightly job's dayIn).
       (p_trigger = '{"kind": "next_call_tomorrow"}'::jsonb)
       or
       -- 0392: a call is added to a deal. Nothing but the kind.
       (p_trigger = '{"kind": "call_linked"}'::jsonb))
     and jsonb_typeof(p_actions) = 'array'
     and jsonb_array_length(p_actions) between 1 and 5
     and not exists (
       select 1 from jsonb_array_elements(p_actions) a
        where jsonb_typeof(a) <> 'object'
           or coalesce(a ->> 'kind', '') not in ('brief', 'notify', 'todo', 'webhook', 'playbook', 'add_to_flow')
           -- 0432: a flow by id, and optionally only the deal's contacts with one role.
           or (a ->> 'kind' = 'add_to_flow' and (coalesce(a ->> 'flow_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                                                 or (a ? 'role' and coalesce(a ->> 'role', '') not in ('decision_maker', 'champion', 'user'))))
           or (a ->> 'kind' = 'notify' and coalesce(a ->> 'to', '') not in ('rep', 'owner'))
           or (a ->> 'kind' = 'todo' and (length(btrim(coalesce(a ->> 'title', ''))) not between 1 and 200
                                          or coalesce(a ->> 'due_days', '0') !~ '^[0-9]{1,3}$')))
$$;
