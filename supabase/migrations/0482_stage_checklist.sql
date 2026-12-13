-- 0482 — stage checklists gated by trackers (Gong gap C-DEAL-77: "you have to get a check mark that says you asked Is
-- there anyone else? Without that checkbox, you can't go to the contract stage"; founder standing go-ahead 2026-12-13).
-- Re-runnable.
--
-- A stage in the company's list (0371/0446) may carry `requires`: up to 10 tracker ids (0276). A PERSON may move a deal
-- INTO that stage only once every required tracker that is still switched on has been heard on the current transcript
-- of at least one of the deal's linked calls. The database is the one place that decides (§2.2): a trigger refuses the
-- stage event with SQLSTATE 'RSG77', and rss_stage_missing says which items are open, for the words on screen.
--
-- What is NOT gated, on purpose:
--   · saving the stage a deal is already in (no move);
--   · a tracker switched off (or still a draft) since it was required (it can't be heard — the item drops, never a
--     dead end);
--   · writes with no signed-in person: the public API, CRM sync and agents record moves that happened elsewhere; a
--     checklist about what the rep asked can't be met by a sync, and refusing it would make the pipeline disagree with
--     the system of record. The board's own moves are a person's and are gated.
-- A manager unblocks a deal by changing the list (dropping the item), on the record like every list change — there is
-- no silent override.
-- The check counts calls a person may not open (hidden calls, 0339) too: it reveals only which tracker names are still
-- open, never a word of a call.

-- 1. The list validator (0448's text, unchanged) gains one term: `requires`, when present, is an array of at most 10
--    distinct tracker ids (uuid text).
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
                 and (select count(distinct r #>> '{}') from jsonb_array_elements(s -> 'requires') r) = jsonb_array_length(s -> 'requires'))))
     -- one name once (case and edge spaces ignored), and at least one open stage
     and (select count(distinct lower(btrim(s ->> 'name'))) from jsonb_array_elements(p) s) = jsonb_array_length(p)
     and exists (select 1 from jsonb_array_elements(p) s where s ->> 'kind' = 'open')
     -- 0446: one id once
     and (select count(distinct s ->> 'id') from jsonb_array_elements(p) s where s ? 'id')
       = (select count(*) from jsonb_array_elements(p) s where s ? 'id')
$$;

-- 2. Which required trackers are still open for moving this deal into the stage named p_label: the stage's `requires`
--    in the company's list now, kept to the company's trackers that are switched on, minus those heard on the current
--    transcript (newest stats version, as the board's Trackers column reads it) of any call linked to the deal.
--    Empty = may move. Service role and the trigger only (a person reads it through the route, which checks the deal
--    is theirs to see first).
create or replace function public.rss_stage_missing(p_prospect uuid, p_label text) returns uuid[]
  language sql stable security definer set search_path = public as $$
  with d as (select p.id, p.company_id from remote_prospects p where p.id = p_prospect),
  st as (
    select s from d, (select l.stages from deal_stage_lists l, d where l.company_id = d.company_id order by l.id desc limit 1) v,
         jsonb_array_elements(v.stages) s
    where coalesce(s ->> 'id', 'name:' || lower(btrim(s ->> 'name'))) = public.rss_stage_key(d.company_id, p_label, now())
    limit 1),
  req as (
    select (r #>> '{}')::uuid as tracker_id
    from st, jsonb_array_elements(case when jsonb_typeof(st.s -> 'requires') = 'array' then st.s -> 'requires' else '[]'::jsonb end) r),
  live as (
    select t.id from req join keyword_trackers t on t.id = req.tracker_id join d on t.company_id = d.company_id where t.active and not coalesce(t.draft, false)),
  heard as (
    select distinct h.tracker_id
    from remote_prospect_calls c
    join tracker_hits h on h.session_id = c.session_id
    where c.prospect_id = p_prospect
      and h.transcript_version = (select max(v.transcript_version) from session_interaction_stats v where v.session_id = h.session_id))
  select coalesce(array_agg(live.id order by live.id), '{}'::uuid[]) from live where live.id not in (select tracker_id from heard)
$$;
revoke all on function public.rss_stage_missing(uuid, text) from public, anon, authenticated;
grant execute on function public.rss_stage_missing(uuid, text) to service_role;

-- 3. The gate. Only a person's stage event that MOVES the deal (its stage key differs from the deal's current one).
create or replace function public.rss_stage_checklist_gate() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  v_label text := nullif(btrim(new.value ->> 'label'), '');
  v_now text;
  v_missing uuid[];
begin
  if new.kind <> 'stage' or v_label is null or auth.uid() is null then return new; end if;
  select public.rss_stage_key(new.company_id, e.value ->> 'label', e.created_at) into v_now
    from remote_prospect_events e where e.prospect_id = new.prospect_id and e.kind = 'stage' order by e.id desc limit 1;
  if v_now is not distinct from public.rss_stage_key(new.company_id, v_label, now()) then return new; end if;
  v_missing := public.rss_stage_missing(new.prospect_id, v_label);
  if cardinality(v_missing) > 0 then
    raise exception 'the stage checklist is not met' using errcode = 'RSG77', detail = array_to_string(v_missing, ',');
  end if;
  return new;
end $$;
revoke all on function public.rss_stage_checklist_gate() from public, anon, authenticated;
drop trigger if exists rss_stage_checklist_gate on public.remote_prospect_events;
create trigger rss_stage_checklist_gate before insert on public.remote_prospect_events
  for each row when (new.kind = 'stage') execute function public.rss_stage_checklist_gate();
