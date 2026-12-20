-- 0558 — the agents list names a stage condition's stages as they are called today (review 2026-12-20; the condition's
-- twin of 0451). Re-runnable.
--
-- Since 2026-12-20 an agent limited to "Demo" keeps acting after "Demo" is renamed "Product Demo" (agents.ts compares
-- stage identity, rss_stage_key). The list still said "Only when the deal is at Demo". This computed field gives each
-- condition stage's name today (0446's rss_stage_label_now from the agent's created_at; the name as written when the
-- stage is gone), in the saved order. Null when the agent has no stage condition.

create or replace function public.when_stages_now(a public.agents) returns text[]
  language sql stable security invoker set search_path = public as $$
  select case when jsonb_typeof(a.trigger -> 'when' -> 'stages') = 'array' then array(
    select public.rss_stage_label_now(a.company_id, s.value, a.created_at)
    from jsonb_array_elements_text(a.trigger -> 'when' -> 'stages') with ordinality as s(value, n)
    order by s.n) end
$$;
revoke all on function public.when_stages_now(public.agents) from public, anon;
grant execute on function public.when_stages_now(public.agents) to authenticated, service_role;
