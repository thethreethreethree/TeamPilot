-- 0519 — a removed member can't read even their own coaching data through rss_can_view_rep (outside membership review
-- 2026-12-14). Re-runnable.
--
-- 0458 / 0459 made a removed member read nothing of their former company, not even their own profile. rss_can_view_rep
-- (0272) checks the viewer's company against the rep's — and a removed member keeps company_id — then lets
-- `viewer = rep` through with no status check (the admin and manager branches already refuse a removed viewer through
-- rss_is_company_admin / rss_is_manager). So the RSS tables whose read policy is rss_can_view_rep(auth.uid(), rep_id)
-- still showed a removed rep their own scores, provenance and the rest. The viewer must now not be removed — the same
-- `status <> 'removed'` test the admin and manager helpers use. The rep side is unchanged: a manager still sees a
-- removed rep's history. Every other line is 0272's.

create or replace function public.rss_can_view_rep(viewer uuid, rep uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select viewer is not null and rep is not null
    and (auth.uid() is null or viewer = auth.uid())
    and exists (select 1 from profiles v where v.id = viewer and v.status <> 'removed')
    and (select company_id from profiles where id = viewer) = (select company_id from profiles where id = rep)
    and (
      viewer = rep
      or rss_is_company_admin(viewer)
      or (rss_is_manager(viewer) and rss_is_below(viewer, rep))
    )
$$;
revoke all on function public.rss_can_view_rep(uuid, uuid) from public, anon;
grant execute on function public.rss_can_view_rep(uuid, uuid) to authenticated, service_role;
