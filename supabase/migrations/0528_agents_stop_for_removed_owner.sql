-- 0528 — an agent stops acting when its owner is removed, on their own deals too (review 2026-12-14). Re-runnable.
--
-- rss_agent_can_see (0379) answered "may this owner see this rep's deal?" with `p_owner = p_rep or …`, and only the
-- second branch checked o.status <> 'removed'. So a removed rep's enabled agents kept running on the deals they still
-- owned: nightly runs and stage triggers notified, enrolled contacts in flows, wrote briefs and sent agent.ran webhooks
-- for someone no longer on the team. Both branches now require an active owner in the rep's company.

create or replace function public.rss_agent_can_see(p_owner uuid, p_rep uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles o join profiles r on r.id = p_rep
     where o.id = p_owner and o.company_id = r.company_id and o.status <> 'removed'
       and (
         p_owner = p_rep
         or ((o.role = any (admin_roles()) or o.sales_coach_role = 'admin')
             and (not rss_tree_active(o.company_id) or rss_can_view_rep(p_owner, p_rep)))
       ))
$$;
revoke all on function public.rss_agent_can_see(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rss_agent_can_see(uuid, uuid) to service_role;
