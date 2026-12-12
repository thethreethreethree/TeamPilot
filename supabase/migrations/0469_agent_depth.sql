-- 0469 — agent depth (Gong gaps C-AI-18 conditions, C-AI-19 triggers, C-AI-20 actions; founder picker 2026-12-12
-- "Agent depth"). Re-runnable. Only rss_valid_agent changes — the CHECK on agents (0379) calls it — and it accepts
-- everything it accepted before (a superset), so no saved agent turns invalid.
--
--   · Trigger "contact_added": a contact joins a deal, optionally only with one role (decision maker, champion, user).
--   · Trigger "field_changed": the deal's amount or close date changes.
--   · "when" on ANY trigger: conditions the deal must meet when it fires — min_amount (the deal's amount is at least
--     this; a deal with no amount doesn't meet it) and/or reps (only deals of these people, 1 to 50). The trigger's own
--     shape is checked with "when" taken off, so the exact-shape kinds (gone quiet, next call tomorrow, call linked)
--     take conditions too.
--   · Action "set_category": put the deal in a forecast category with a reason — the same fixed lists the deal panel
--     uses (0412), never free text, written as an event on the deal by the agent's owner (§3.1).

create or replace function public.rss_valid_agent_when(p_when jsonb) returns boolean
  language sql immutable as $$
  -- case, not and: jsonb "-" raises on a scalar, and SQL doesn't promise to test the type first.
  select case when jsonb_typeof(p_when) <> 'object' then false else
         p_when <> '{}'::jsonb
     and (p_when - 'min_amount' - 'reps') = '{}'::jsonb
     and (not p_when ? 'min_amount'
          or (jsonb_typeof(p_when -> 'min_amount') = 'number'
              and case when jsonb_typeof(p_when -> 'min_amount') = 'number' then (p_when ->> 'min_amount')::numeric between 0 and 1000000000000 else false end))
     and (not p_when ? 'reps'
          or (jsonb_typeof(p_when -> 'reps') = 'array'
              and jsonb_array_length(p_when -> 'reps') between 1 and 50
              and not exists (select 1 from jsonb_array_elements(p_when -> 'reps') r
                               where jsonb_typeof(r) <> 'string'
                                  or (r #>> '{}') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')))
         end
$$;

create or replace function public.rss_valid_agent(p_trigger jsonb, p_actions jsonb) returns boolean
  language sql immutable as $$
  select case when jsonb_typeof(p_trigger) <> 'object' or jsonb_typeof(p_actions) <> 'array' then false else
         (not p_trigger ? 'when' or public.rss_valid_agent_when(p_trigger -> 'when'))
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
       -- 0389/0390/0392: nothing but the kind (and, since 0469, conditions).
       ((p_trigger - 'when') = '{"kind": "deal_gone_quiet"}'::jsonb)
       or
       ((p_trigger - 'when') = '{"kind": "next_call_tomorrow"}'::jsonb)
       or
       ((p_trigger - 'when') = '{"kind": "call_linked"}'::jsonb)
       or
       -- 0469: a contact joins a deal, optionally only with one role.
       (coalesce(p_trigger ->> 'kind', '') = 'contact_added'
        and (p_trigger - 'when' - 'kind' - 'role') = '{}'::jsonb
        and (not p_trigger ? 'role' or coalesce(p_trigger ->> 'role', '') in ('decision_maker', 'champion', 'user')))
       or
       -- 0469: the deal's amount or close date changes.
       (coalesce(p_trigger ->> 'kind', '') = 'field_changed'
        and (p_trigger - 'when' - 'kind' - 'field') = '{}'::jsonb
        and coalesce(p_trigger ->> 'field', '') in ('amount', 'close_date')))
     and jsonb_typeof(p_actions) = 'array'
     and jsonb_array_length(p_actions) between 1 and 5
     and not exists (
       select 1 from jsonb_array_elements(p_actions) a
        where case when jsonb_typeof(a) <> 'object' then true else
              coalesce(a ->> 'kind', '') not in ('brief', 'notify', 'todo', 'webhook', 'playbook', 'add_to_flow', 'set_category')
           -- 0432: a flow by id, and optionally only the deal's contacts with one role.
           or (a ->> 'kind' = 'add_to_flow' and (coalesce(a ->> 'flow_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                                                 or (a ? 'role' and coalesce(a ->> 'role', '') not in ('decision_maker', 'champion', 'user'))))
           or (a ->> 'kind' = 'notify' and coalesce(a ->> 'to', '') not in ('rep', 'owner'))
           or (a ->> 'kind' = 'todo' and (length(btrim(coalesce(a ->> 'title', ''))) not between 1 and 200
                                          or coalesce(a ->> 'due_days', '0') !~ '^[0-9]{1,3}$'))
           -- 0469: the fixed category and reason lists of 0412 (dealCategory.ts), nothing else on the action.
           or (a ->> 'kind' = 'set_category' and ((a - 'kind' - 'category' - 'reason') <> '{}'::jsonb
                                                  or coalesce(a ->> 'category', '') not in ('commit', 'best_case', 'pipeline', 'omitted')
                                                  or coalesce(a ->> 'reason', '') not in ('confirmed_timing', 'budget_approved', 'decision_maker_engaged', 'paperwork_started', 'slipped', 'lost_momentum', 'not_this_quarter', 'other')))
              end)
         end
$$;
