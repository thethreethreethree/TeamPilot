-- 0552 — agent conditions can combine as "any of these" (Gong gap C-AI-18: condition groups). Re-runnable. Only
-- rss_valid_agent_when changes (rss_valid_agent and the CHECK on agents call it), and it accepts everything it accepted
-- before (a superset), so no saved agent turns invalid.
--
--   · "when"."match": "all" (every condition given must hold — the default, and what every saved agent means) or "any"
--     (at least one must). It is not a condition itself: a when holding only "match" is refused.
--   · Wrapped in coalesce(..., false), so a shape it refuses is false, never null (0551).

create or replace function public.rss_valid_agent_when(p_when jsonb) returns boolean
  language sql immutable as $$
  -- case, not and: jsonb "-" raises on a scalar, and SQL doesn't promise to test the type first.
  -- 0552: coalesce(..., false) — a CHECK lets null through, so the rule answers true or false only (0551's lesson).
  select coalesce(case when jsonb_typeof(p_when) <> 'object' then false else
         (p_when - 'match') <> '{}'::jsonb
     and (p_when - 'min_amount' - 'reps' - 'stages' - 'match') = '{}'::jsonb
     -- 0552: how the conditions combine — all of them (the default, as before) or any one of them.
     and (not p_when ? 'match' or (jsonb_typeof(p_when -> 'match') = 'string' and (p_when ->> 'match') in ('all', 'any')))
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
         end, false)
$$;
