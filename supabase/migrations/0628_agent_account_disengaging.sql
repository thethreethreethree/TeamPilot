-- 0628 — an agent trigger on an account turning Disengaging (Gong gap C-AI-60, always-on agents evaluating accounts).
-- Re-runnable.
--
-- rss_valid_agent is 0608's exact body plus one trigger kind, "account_disengaging" with nothing but conditions. A
-- superset: every saved agent stays valid. The nightly job runs it on an account the accounts list judges Disengaging
-- (engaged before, no two-way call or logged reply for 30 days, an open deal or a customer), through the account's open
-- deal with the most at stake or, with none open, its latest won deal; once per agent and quiet spell (agent_fires
-- "acctquiet:<account>:<last contact>"), so a retry the same night never acts twice.

create or replace function public.rss_valid_agent(p_trigger jsonb, p_actions jsonb) returns boolean
  language sql immutable as $$
  -- 0551: coalesce(..., false). A clause that reads a missing key yields null, and a CHECK lets null through; the rule
  -- must answer true or false, never null.
  select coalesce(case when jsonb_typeof(p_trigger) <> 'object' or jsonb_typeof(p_actions) <> 'array' then false else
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
       -- 0486: a deal is added. Nothing but the kind (and conditions).
       ((p_trigger - 'when') = '{"kind": "deal_created"}'::jsonb)
       or
       -- 0606 (C-ENG-04): the buyer opened collateral sent from the deal. Nothing but the kind (and conditions).
       ((p_trigger - 'when') = '{"kind": "collateral_opened"}'::jsonb)
       or
       -- 0608 (C-AI-60): an open deal turns at risk (the nightly job, dealRisk's level). Nothing but the kind (and conditions).
       ((p_trigger - 'when') = '{"kind": "deal_at_risk"}'::jsonb)
       or
       -- 0628 (C-AI-60): an account turns Disengaging (the nightly job, activity.ts's rule); it acts through one of the
       -- account's deals. Nothing but the kind (and conditions).
       ((p_trigger - 'when') = '{"kind": "account_disengaging"}'::jsonb)
       or
       -- 0505: a manager's comment on one of a deal's calls carries this #tag: 1-40 of a-z, 0-9, '_' or '-', no '#'
       -- (agentSchema.ts AGENT_TAG; a narrower set than commentTags.ts, so every saved tag is one a comment can carry).
       -- Nothing else on the trigger but conditions.
       (coalesce(p_trigger ->> 'kind', '') = 'comment_tagged'
        and (p_trigger - 'when' - 'kind' - 'tag') = '{}'::jsonb
        and jsonb_typeof(p_trigger -> 'tag') = 'string'
        and (p_trigger ->> 'tag') ~ '^[a-z0-9_-]{1,40}$')
       or
       -- 0469: a contact joins a deal, optionally only with one role.
       (coalesce(p_trigger ->> 'kind', '') = 'contact_added'
        and (p_trigger - 'when' - 'kind' - 'role') = '{}'::jsonb
        and (not p_trigger ? 'role' or coalesce(p_trigger ->> 'role', '') in ('decision_maker', 'champion', 'user')))
       or
       -- 0469: the deal's amount or close date changes. 0550: or one of the company's own deal fields (0470), by its
       -- stable id (aiFields.ts ID_RE, 0470's pattern); nothing else on the trigger.
       (coalesce(p_trigger ->> 'kind', '') = 'field_changed'
        and (
          ((p_trigger - 'when' - 'kind' - 'field') = '{}'::jsonb
           and coalesce(p_trigger ->> 'field', '') in ('amount', 'close_date'))
          or
          ((p_trigger - 'when' - 'kind' - 'field' - 'field_id') = '{}'::jsonb
           and coalesce(p_trigger ->> 'field', '') = 'custom'
           and jsonb_typeof(p_trigger -> 'field_id') = 'string'
           and (p_trigger ->> 'field_id') ~ '^[a-z0-9][a-z0-9_-]{0,39}$')))
       or
       -- 0472: a call ends with one of these outcomes — an Engage call step's outcome (flows.ts DEFAULT_OUTCOMES) or
       -- the outcome a rep records on a call on a deal (SALES_OUTCOMES). 1 to 20, each once, nothing else on the trigger.
       (coalesce(p_trigger ->> 'kind', '') = 'call_outcome'
        and (p_trigger - 'when' - 'kind' - 'outcomes') = '{}'::jsonb
        and case when jsonb_typeof(p_trigger -> 'outcomes') <> 'array' then false else
                 jsonb_array_length(p_trigger -> 'outcomes') between 1 and 20
             and (select count(distinct o #>> '{}') from jsonb_array_elements(p_trigger -> 'outcomes') o) = jsonb_array_length(p_trigger -> 'outcomes')
             and not exists (select 1 from jsonb_array_elements(p_trigger -> 'outcomes') o
                              where jsonb_typeof(o) <> 'string'
                                 or (o #>> '{}') not in ('no_voicemail', 'left_voicemail', 'not_in_service', 'busy', 'follow_up', 'meeting_booked',
                                                         'bad_timing', 'has_solution', 'wrong_person', 'wrong_number', 'referral', 'not_a_fit',
                                                         'opt_out', 'hung_up', 'gatekeeper', 'not_interested',
                                                         'sold', 'no_sale', 'no_contact', 'undecided'))
             end))
     and jsonb_typeof(p_actions) = 'array'
     and jsonb_array_length(p_actions) between 1 and 5
     and not exists (
       select 1 from jsonb_array_elements(p_actions) a
        where case when jsonb_typeof(a) <> 'object' then true else
              coalesce(a ->> 'kind', '') not in ('brief', 'notify', 'todo', 'webhook', 'playbook', 'add_to_flow', 'set_category', 'fields', 'on_demand')
           -- 0432: a flow by id, and optionally only the deal's contacts with one role.
           or (a ->> 'kind' = 'add_to_flow' and (coalesce(a ->> 'flow_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                                                 or (a ? 'role' and coalesce(a ->> 'role', '') not in ('decision_maker', 'champion', 'user'))))
           or (a ->> 'kind' = 'notify' and coalesce(a ->> 'to', '') not in ('rep', 'owner'))
           or (a ->> 'kind' = 'todo' and (length(btrim(coalesce(a ->> 'title', ''))) not between 1 and 200
                                          or coalesce(a ->> 'due_days', '0') !~ '^[0-9]{1,3}$'))
           -- 0507: run one of the company's on-demand agents by id; nothing else on the action. Whether it is live is the
           -- run's question (a retired one is said on the run), as for a flow.
           or (a ->> 'kind' = 'on_demand' and ((a - 'kind' - 'agent_id') <> '{}'::jsonb
                                               or coalesce(a ->> 'agent_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
           -- 0469: the fixed category and reason lists of 0412 (dealCategory.ts), nothing else on the action.
           or (a ->> 'kind' = 'set_category' and ((a - 'kind' - 'category' - 'reason') <> '{}'::jsonb
                                                  or coalesce(a ->> 'category', '') not in ('commit', 'best_case', 'pipeline', 'omitted')
                                                  or coalesce(a ->> 'reason', '') not in ('confirmed_timing', 'budget_approved', 'decision_maker_engaged', 'paperwork_started', 'slipped', 'lost_momentum', 'not_this_quarter', 'other')))
              end)
         end, false)
$$;
