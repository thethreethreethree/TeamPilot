-- 0402 — score visibility review fixes (2026-11-28; review of 0401 / 6e04836f). Re-runnable.
--
--   · A score's scorecard is its CALL'S CHANNEL (phone/video → 'remote', else 'door'), as pitch_scores_by_channel and
--     every module split decide it. 0401 named it from the rubric version, so a phone call scored on the door rubric
--     (before the phone rubric was approved) followed the in-person setting.
--   · The viewer guard no longer trusts a null auth.uid(): only the service role may ask about someone else. Through
--     PostgREST with the anon key auth.uid() is null too, and 0401's guard answered for any viewer (who is in which
--     company, who is an admin, who is below whom) — the 0298 lesson.
--   · The tree term reads the tree of the REP'S company (profiles), exactly as rss_tree_allows does (0273's rule).
--   · Patterns (built from a scorecard's grades) follow the same setting: a rep isn't told "you keep missing X" from
--     scores hidden from them. A pattern has no call, so its scorecard comes from its rubric version.
--   · rss_score_visibility is internal now (service role); the policies reach it through definer functions.

-- The one decision, by scorecard. Internal: not granted to anon or authenticated.
create or replace function public.rss_score_visible_on(p_viewer uuid, p_rep uuid, p_company uuid, p_scorecard text) returns boolean
  language sql stable security definer set search_path = public as $$
  with v as (select rss_score_visibility(p_company, p_scorecard) as vis),
  mgr as (
    select rss_is_manager(p_viewer)
       and (not rss_tree_active((select company_id from profiles where id = p_rep)) or rss_can_view_rep(p_viewer, p_rep)) as ok
  )
  -- Always true or false, never null: a null would tell an outside caller which other terms held (review probe).
  select coalesce(
    p_viewer is not null and p_rep is not null and p_company is not null
    -- Answers only for the caller; only the service role may ask about someone else.
    and (coalesce(p_viewer = auth.uid(), false) or (auth.uid() is null and coalesce(auth.role(), '') = 'service_role'))
    and (select company_id from profiles where id = p_viewer) = p_company
    and case (select vis from v)
      when 'everyone' then coalesce((select status from profiles where id = p_viewer), '') <> 'removed'
      when 'managers' then p_viewer <> p_rep and (select ok from mgr)
      when 'admins' then rss_is_company_admin(p_viewer)
      else p_viewer = p_rep or (select ok from mgr)
    end, false)
$$;

-- A scored call: its scorecard is its channel (pitch_scores_by_channel's rule: no session → in person).
create or replace function public.rss_pitch_visible(p_viewer uuid, p_rep uuid, p_company uuid, p_session uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select rss_score_visible_on(p_viewer, p_rep, p_company,
    case when (select s.context from coaching_sessions s where s.id = p_session) in ('phone', 'video') then 'remote' else 'door' end)
$$;

-- A pattern: no call, so its rubric version names the scorecard (rss_scorecard_of, 0401).
create or replace function public.rss_pattern_visible(p_viewer uuid, p_rep uuid, p_company uuid, p_version text) returns boolean
  language sql stable security definer set search_path = public as $$
  select rss_score_visible_on(p_viewer, p_rep, p_company, rss_scorecard_of(p_version))
$$;

create or replace function public.rss_visible_pitch_ids(p_viewer uuid, p_ids uuid[]) returns setof uuid
  language sql stable security definer set search_path = public as $$
  select p.id from pitch_scores p
  where p.id = any (p_ids) and rss_pitch_visible(p_viewer, p.rep_id, p.company_id, p.session_id)
  order by p.id
$$;

revoke all on function public.rss_score_visible_on(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.rss_score_visible_on(uuid, uuid, uuid, text) to service_role;
-- The policies call these two, so anon may execute them (0298): an anonymous read is false, not an error.
revoke all on function public.rss_pitch_visible(uuid, uuid, uuid, uuid) from public;
grant execute on function public.rss_pitch_visible(uuid, uuid, uuid, uuid) to anon, authenticated, service_role;
revoke all on function public.rss_pattern_visible(uuid, uuid, uuid, text) from public;
grant execute on function public.rss_pattern_visible(uuid, uuid, uuid, text) to anon, authenticated, service_role;
revoke all on function public.rss_visible_pitch_ids(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.rss_visible_pitch_ids(uuid, uuid[]) to service_role;

-- ─── the policies, on the new decision ─────────────────────────────────────────────────────────
drop policy if exists "pitch_scores - select" on pitch_scores;
create policy "pitch_scores - select" on pitch_scores
  for select using (company_id = auth_company_id() and rss_pitch_visible(auth.uid(), rep_id, company_id, session_id));

drop policy if exists "pitch_score_elements - select" on pitch_score_elements;
create policy "pitch_score_elements - select" on pitch_score_elements
  for select using (
    company_id = auth_company_id()
    and exists (select 1 from pitch_scores p where p.id = pitch_score_elements.pitch_id
                and rss_pitch_visible(auth.uid(), p.rep_id, p.company_id, p.session_id))
  );

drop policy if exists "pitch_score_events - select" on pitch_score_events;
create policy "pitch_score_events - select" on pitch_score_events
  for select using (
    company_id = auth_company_id()
    and exists (select 1 from pitch_scores p where p.id = pitch_score_events.pitch_id
                and rss_pitch_visible(auth.uid(), p.rep_id, p.company_id, p.session_id))
  );

drop policy if exists "pitch_score_overrides - select" on pitch_score_overrides;
create policy "pitch_score_overrides - select" on pitch_score_overrides
  for select using (
    exists (select 1 from pitch_scores p where p.id = pitch_score_overrides.pitch_id
            and p.company_id = auth_company_id()
            and rss_pitch_visible(auth.uid(), p.rep_id, p.company_id, p.session_id))
  );

drop policy if exists rss_provenance_select on public.pitch_score_provenance;
create policy rss_provenance_select on public.pitch_score_provenance for select to authenticated
  using (company_id = auth_company_id()
         and rss_pitch_visible(auth.uid(), rep_id, company_id,
                               (select p.session_id from pitch_scores p where p.id = pitch_score_provenance.pitch_score_id)));

drop policy if exists rss_archive_select on public.pitch_score_archive;
create policy rss_archive_select on public.pitch_score_archive for select to authenticated
  using (company_id = auth_company_id()
         and rss_pitch_visible(auth.uid(), rep_id, company_id,
                               (select p.session_id from pitch_scores p where p.id = pitch_score_archive.pitch_score_id)));

drop policy if exists "patterns - select" on patterns;
create policy "patterns - select" on patterns
  for select using (company_id = auth_company_id() and rss_pattern_visible(auth.uid(), rep_id, company_id, rubric_version));

drop policy if exists "pattern_events - select" on pattern_events;
create policy "pattern_events - select" on pattern_events
  for select using (
    company_id = auth_company_id()
    and exists (select 1 from patterns p where p.id = pattern_events.pattern_id
                and rss_pattern_visible(auth.uid(), p.rep_id, p.company_id, p.rubric_version))
  );

-- 0401's version-keyed decision is replaced; nothing calls it now.
drop function if exists public.rss_score_visible(uuid, uuid, uuid, text);

revoke all on function public.rss_score_visibility(uuid, text) from public, anon, authenticated;
grant execute on function public.rss_score_visibility(uuid, text) to service_role;
