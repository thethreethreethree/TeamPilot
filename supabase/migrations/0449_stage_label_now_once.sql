-- 0449 — rss_stage_label_now works out the stage key once per call (2026-12-06; performance follow-up to 0446). Re-runnable.
--
-- 0446 wrote the key lookup inside the WHERE over today's list, so rss_stage_key (itself a scan of a list) ran once per
-- stage in the list. Timed in a rolled-back transaction [OBSERVED]: 800 calls of rss_stage_key took 40 ms, of
-- rss_stage_label_now 605 ms — and moving the key into a FROM subquery changed nothing, because the planner flattens it
-- back into the per-element filter. PL/pgSQL holds the key in a variable: computed once, then matched against today's
-- list. Same answer.

create or replace function public.rss_stage_label_now(p_company uuid, p_label text, p_at timestamptz) returns text
  language plpgsql stable security invoker set search_path = public as $$
declare
  k text;
  n text;
begin
  if nullif(btrim(p_label), '') is null then
    return p_label;
  end if;
  k := public.rss_stage_key(p_company, p_label, p_at);
  select s ->> 'name' into n
    from (select l.stages from deal_stage_lists l where l.company_id = p_company order by l.id desc limit 1) v,
         jsonb_array_elements(v.stages) s
   where coalesce(s ->> 'id', 'name:' || lower(btrim(s ->> 'name'))) = k
   limit 1;
  return coalesce(n, p_label);
end $$;
