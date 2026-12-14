-- 0535 — The KPI job lists its agents in one query, per company (cron review 2026-12-14). Re-runnable.
--
-- What was wrong [OBSERVED in src/app/api/coach/kpi/compute-cron/route.ts]:
-- 1. To find the agents to compute, the job read EVERY in-person session ever recorded, paged 1000 at a time, only to
--    reduce them to distinct agents. That read grows without bound: past 200,000 sessions the pager refuses, and well
--    before that 200 pages do not fit the 60-second run — KPIs stop updating for every company. A failed read answered
--    200 "computed 0".
-- 2. It kept ONE company per agent (whichever row came last). A person who moved companies (accept_invitation allows
--    it) had both companies' sessions blended into one snapshot, written under one company_id.
--
-- This returns the distinct (company, agent) pairs that have a session in the given contexts, so the job reads the
-- agent list in one query and computes each company's sessions separately. Service role only.

create or replace function public.kpi_agent_pairs(p_contexts text[])
returns table (company_id uuid, agent_id uuid)
language sql
stable
security invoker
set search_path = public
as $$
  select distinct s.company_id, s.agent_id
  from coaching_sessions s
  where s.context = any (p_contexts)
    and s.company_id is not null
    and s.agent_id is not null
$$;

revoke all on function public.kpi_agent_pairs(text[]) from public, anon, authenticated;
grant execute on function public.kpi_agent_pairs(text[]) to service_role;
