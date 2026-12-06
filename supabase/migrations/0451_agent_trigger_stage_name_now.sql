-- 0451 — the agents list names a trigger's stage as it is called today (2026-12-06; follow-up to 0450). Re-runnable.
--
-- Since 0450 an agent watching "Proposal" keeps firing after "Proposal" is renamed "Offer", but the agents list still
-- said "When a deal reaches “Proposal”" — a stage that no longer exists by that name. A computed field gives the stage's
-- name today (0446's rss_stage_label_now from the agent's created_at; the name as written when the stage is gone).

create or replace function public.trigger_stage_label_now(a public.agents) returns text
  language sql stable security invoker set search_path = public as $$
  select public.rss_stage_label_now(a.company_id, a.trigger ->> 'label', a.created_at)
$$;
revoke all on function public.trigger_stage_label_now(public.agents) from public, anon;
grant execute on function public.trigger_stage_label_now(public.agents) to authenticated, service_role;
