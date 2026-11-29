-- 0406 — "hidden by the setting", from the one decision (2026-11-30; ground-up audit; RSS Phase 11 residual). Re-runnable.
--
-- Under "admins only" a non-admin manager's Coach Assessment board counted their reps' hidden pitches as none — a
-- dashboard of zeros about a week the team worked. To say "N are hidden by the company's setting" without a second
-- copy of the rule (§2.2), the decision takes the level as an input:
--   · rss_score_visible_at(viewer, rep, company, level) — 0402's decision, with the level given (internal).
--   · rss_score_visible_on(…, scorecard)                — unchanged meaning: rss_score_visible_at at the setting.
--   · rss_pitches_hidden_by_setting(viewer, company, from, remote) — pitches the viewer would see at today's default
--     ('rep_and_managers') and doesn't at the setting: hidden by the setting, not by the tree or a company phrase.
--     Counts only; service role.

create or replace function public.rss_score_visible_at(p_viewer uuid, p_rep uuid, p_company uuid, p_level text) returns boolean
  language sql stable security definer set search_path = public as $$
  with mgr as (
    select rss_is_manager(p_viewer)
       and (not rss_tree_active((select company_id from profiles where id = p_rep)) or rss_can_view_rep(p_viewer, p_rep)) as ok
  )
  -- Always true or false, never null (0402).
  select coalesce(
    p_viewer is not null and p_rep is not null and p_company is not null
    and (coalesce(p_viewer = auth.uid(), false) or (auth.uid() is null and coalesce(auth.role(), '') = 'service_role'))
    and (select company_id from profiles where id = p_viewer) = p_company
    and case p_level
      when 'everyone' then coalesce((select status from profiles where id = p_viewer), '') <> 'removed'
      when 'managers' then p_viewer <> p_rep and (select ok from mgr)
      when 'admins' then rss_is_company_admin(p_viewer)
      else p_viewer = p_rep or (select ok from mgr)
    end, false)
$$;

create or replace function public.rss_score_visible_on(p_viewer uuid, p_rep uuid, p_company uuid, p_scorecard text) returns boolean
  language sql stable security definer set search_path = public as $$
  select rss_score_visible_at(p_viewer, p_rep, p_company, rss_score_visibility(p_company, p_scorecard))
$$;

create or replace function public.rss_pitches_hidden_by_setting(p_viewer uuid, p_company uuid, p_from timestamptz, p_remote boolean) returns integer
  language sql stable security definer set search_path = public as $$
  select count(*)::integer
  from pitch_scores p
  left join coaching_sessions s on s.id = p.session_id
  where p.company_id = p_company
    and (p_from is null or p.recorded_at >= p_from)
    and (coalesce(s.context, 'in_person') in ('phone', 'video')) = p_remote
    and rss_score_visible_at(p_viewer, p.rep_id, p.company_id, 'rep_and_managers')
    and not rss_pitch_visible(p_viewer, p.rep_id, p.company_id, p.session_id)
$$;

revoke all on function public.rss_score_visible_at(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.rss_score_visible_at(uuid, uuid, uuid, text) to service_role;
revoke all on function public.rss_score_visible_on(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.rss_score_visible_on(uuid, uuid, uuid, text) to service_role;
revoke all on function public.rss_pitches_hidden_by_setting(uuid, uuid, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.rss_pitches_hidden_by_setting(uuid, uuid, timestamptz, boolean) to service_role;
