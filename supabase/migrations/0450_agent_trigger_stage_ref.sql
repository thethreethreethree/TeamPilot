-- 0450 — an agent triggered by a stage follows that stage's rename (2026-12-06; follow-up to 0446, Revenue menu line 14;
-- Engage E5 agents 0379). Re-runnable.
--
-- An agent's trigger names a stage ("a deal reaches Proposal"), matched by name (agents.ts triggerMatches). Since 0446
-- a stage can be renamed and keep its deals; an agent watching "Proposal" then never fired again after "Proposal" became
-- "Offer", silently. Agents are never edited (0379), so created_at is when the trigger's name was written: the stage it
-- meant is rss_stage_key(company, label, created_at). Exposed as a computed field PostgREST can select
-- (agents.trigger_stage_ref); the runner compares it with the deal's stage key, read the same way.

create or replace function public.trigger_stage_ref(a public.agents) returns text
  language sql stable security invoker set search_path = public as $$
  select public.rss_stage_key(a.company_id, a.trigger ->> 'label', a.created_at)
$$;
revoke all on function public.trigger_stage_ref(public.agents) from public, anon;
grant execute on function public.trigger_stage_ref(public.agents) to authenticated, service_role;
