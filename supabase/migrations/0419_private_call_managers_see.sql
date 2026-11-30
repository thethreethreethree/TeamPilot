-- 0419 — a private call stays visible to the rep's managers (2026-11-30; founder picker "Managers keep seeing it").
-- Re-runnable.
--
-- 0418 made a private call visible only to its rep and the company's admins — so a rep could hide a badly scored call
-- from their own manager, and from the team's coaching and numbers. The founder's ruling: private hides a call from
-- colleagues, from people it was shared with, and from the library; the managers over the rep (the reporting tree, as
-- rss_tree_allows decides it) and admins keep seeing it.
--
-- So the one verdict, rss_call_hidden_for, now has two reasons with two audiences:
--   · a company phrase hide (0337): hidden from everyone but the rep and the company's admins — unchanged;
--   · a private mark (0418): hidden from everyone but the rep, the company's admins, and a Sales Coach manager the tree
--     lets see the rep (when the company has no tree, any of its managers — rss_tree_allows' own rule).
-- The sets (rss_hidden_calls_for_me, rss_hidden_calls_for) are 0418's and ask this verdict, so they follow unchanged.
create or replace function public.rss_call_hidden_for(p_session uuid, viewer uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select not exists (select 1 from coaching_sessions s where s.id = p_session and s.agent_id = viewer)
     and not (
           rss_is_company_admin(viewer)
           and exists (
             select 1 from coaching_sessions s join profiles p on p.id = viewer
             where s.id = p_session and p.company_id = s.company_id
           )
         )
     and (
           exists (
             select 1 from call_hides h
             where h.session_id = p_session
               and not exists (select 1 from call_unhides u where u.hide_id = h.id)
           )
           or (
             rss_call_private(p_session)
             and not exists (
               select 1 from coaching_sessions s join profiles v on v.id = viewer
               where s.id = p_session
                 and v.company_id = s.company_id
                 and rss_is_manager(viewer)
                 and (not rss_tree_active(s.company_id) or rss_can_view_rep(viewer, s.agent_id))
             )
           )
         )
$$;
revoke all on function public.rss_call_hidden_for(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rss_call_hidden_for(uuid, uuid) to service_role;

-- The managers who still see a private call can also read that it is private (the call page says so to them).
drop policy if exists call_private_marks_select on public.call_private_marks;
create policy call_private_marks_select on public.call_private_marks for select to authenticated
  using (company_id = auth_company_id() and (
    rep_id = auth.uid()
    or exists (select 1 from profiles p where p.id = auth.uid() and p.role = any (admin_roles()) and p.status <> 'removed')
    or (is_sales_coach_manager() and rss_tree_allows(rep_id))
  ));
