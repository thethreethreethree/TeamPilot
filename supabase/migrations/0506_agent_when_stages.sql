-- 0506 — an agent condition on the deal's stage (Gong gap C-DEAL-57: alerts that combine a conversation event with a
-- CRM event — e.g. "a competitor is mentioned AND the deal is at Proposal"). Re-runnable. Only rss_valid_agent_when
-- changes — rss_valid_agent (and through it the CHECK on agents, 0379) calls it — and it accepts everything it accepted
-- before (a superset), so no saved agent turns invalid.
--
--   · "when"."stages": 1 to 20 stage names; the deal must be at one of them when the trigger fires (names compared
--     ignoring case and surrounding spaces, by the runner). Each name is a string of 1 to 60 characters after trimming.
--     With min_amount and reps, every condition given must hold.

create or replace function public.rss_valid_agent_when(p_when jsonb) returns boolean
  language sql immutable as $$
  -- case, not and: jsonb "-" raises on a scalar, and SQL doesn't promise to test the type first.
  select case when jsonb_typeof(p_when) <> 'object' then false else
         p_when <> '{}'::jsonb
     and (p_when - 'min_amount' - 'reps' - 'stages') = '{}'::jsonb
     and (not p_when ? 'min_amount'
          or (jsonb_typeof(p_when -> 'min_amount') = 'number'
              and case when jsonb_typeof(p_when -> 'min_amount') = 'number' then (p_when ->> 'min_amount')::numeric between 0 and 1000000000000 else false end))
     and (not p_when ? 'reps'
          or (jsonb_typeof(p_when -> 'reps') = 'array'
              and jsonb_array_length(p_when -> 'reps') between 1 and 50
              and not exists (select 1 from jsonb_array_elements(p_when -> 'reps') r
                               where jsonb_typeof(r) <> 'string'
                                  or (r #>> '{}') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')))
     -- 0506: stage names.
     and (not p_when ? 'stages'
          or (jsonb_typeof(p_when -> 'stages') = 'array'
              and case when jsonb_typeof(p_when -> 'stages') = 'array' then
                    jsonb_array_length(p_when -> 'stages') between 1 and 20
                    and not exists (select 1 from jsonb_array_elements(p_when -> 'stages') s
                                     where jsonb_typeof(s) <> 'string'
                                        or length(btrim(s #>> '{}')) not between 1 and 60)
                  else false end))
         end
$$;
