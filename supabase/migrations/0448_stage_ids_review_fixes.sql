-- 0448 — review fixes to 0446/0447 (2026-12-06; Revenue feature menu line 14). Re-runnable.
--
--  1. rss_valid_stage_list: 0446 rebuilt it from 0371's text and dropped 0372's stall_days term (a whole number of days
--     1–365, or null). Restored, beside 0446's id term. Production has no stage list [OBSERVED 2026-12-06], so nothing
--     stored escaped the check.
--  2. A stage id may be up to 80 characters: a stage saved before 0446 is known by 'name:' + its name (up to 65), and the
--     editor sends that id back, so a 60 cap refused every later save of a list holding a long-named stage.
--  3. training_scenario_stages_current grouped a scenario's tag events by their NAME key (0310), so after "Discovery" was
--     renamed "Qualify" and a new "Discovery" stage was added, tagging the new one replaced the tag on Qualify. Grouped
--     now by the stage each event meant (0446's rss_stage_key at the event's time): one tag per scenario per stage. An
--     untag of "Qualify" resolves to the same stage as the old "Discovery" tag, so it switches that tag off by itself.
-- (The route-side fix for deals written before any list existed — a new stage takes 'name:' + its name as its id when no
--  other stage holds it, so those deals are in it — is in the deal-stages route; nothing to store here.)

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
           or (s ? 'id' and (jsonb_typeof(s -> 'id') <> 'string' or length(s ->> 'id') not between 1 and 80)))
     -- one name once (case and edge spaces ignored), and at least one open stage
     and (select count(distinct lower(btrim(s ->> 'name'))) from jsonb_array_elements(p) s) = jsonb_array_length(p)
     and exists (select 1 from jsonb_array_elements(p) s where s ->> 'kind' = 'open')
     -- 0446: one id once
     and (select count(distinct s ->> 'id') from jsonb_array_elements(p) s where s ? 'id')
       = (select count(*) from jsonb_array_elements(p) s where s ? 'id')
$$;

create or replace view public.training_scenario_stages_current with (security_invoker = true) as
select company_id, scenario_id, stage_key, stage_label, set_by, created_at,
       public.rss_stage_label_now(company_id, stage_label, created_at) as stage_label_now,
       public.rss_stage_key(public.rss_stage_label_now(company_id, stage_label, created_at)) as stage_key_now
from (
  select distinct on (t.scenario_id, t.stage_ref) t.company_id, t.scenario_id, t.stage_key, t.stage_label, t.is_on, t.set_by, t.created_at
  from (
    select x.*, public.rss_stage_key(x.company_id, x.stage_label, x.created_at) as stage_ref
    from public.training_scenario_stages x
  ) t
  order by t.scenario_id, t.stage_ref, t.id desc
) latest
where is_on;
grant select on public.training_scenario_stages_current to authenticated;
