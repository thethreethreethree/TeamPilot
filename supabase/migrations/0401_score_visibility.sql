-- 0401 — score visibility per scorecard (2026-11-29; RSS plan Phase 11; Gong F15.12; founder picker "Score visibility").
-- Re-runnable.
--
-- A company admin sets, per scorecard, who sees its results:
--   · rep_and_managers — the scored rep, and the managers the reporting tree allows (TODAY'S RULE, the default: no
--     company's access changes until an admin chooses)
--   · everyone         — everyone in the company
--   · managers         — the managers the tree allows, not the scored rep
--   · admins           — company admins only (Gong's "scorer only": an AI score has no person who scored it)
-- The scorecards are the two rubrics in code (rubricRegistry.ts): 'door' (in person) and 'remote' (phone & video).
-- rss_scorecard_of mirrors rubricByVersion term for term (a drift test pins it, §2.2).
--
-- ONE decision: rss_score_visible(viewer, rep, company, rubric_version). The row policies on every score table call it
-- with auth.uid(); server reads (service role) ask rss_visible_pitch_ids for their viewer. Nothing re-derives it.
-- The default branch is today's policy (0273) exactly: rep_id = viewer, or a manager (rss_is_manager = the viewer
-- form of is_sales_coach_manager) whom the tree allows (not active, or rss_can_view_rep).
-- The setting is append-only (§3.1): the latest row is in force.

create table if not exists public.score_visibility_settings (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  scorecard text not null check (scorecard in ('door', 'remote')),
  visibility text not null check (visibility in ('rep_and_managers', 'everyone', 'managers', 'admins')),
  set_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists score_visibility_settings_idx on public.score_visibility_settings (company_id, scorecard, id desc);
create or replace rule score_visibility_settings_no_update as on update to public.score_visibility_settings do instead nothing;
create or replace rule score_visibility_settings_no_delete as on delete to public.score_visibility_settings do instead nothing;
alter table public.score_visibility_settings enable row level security;
-- Everyone in the company may read the setting (the score panel says who else can see a result). Written by the
-- settings route only (service role, after its admin check): no insert policy.
drop policy if exists score_visibility_settings_select on public.score_visibility_settings;
create policy score_visibility_settings_select on public.score_visibility_settings for select to authenticated
  using (company_id = auth_company_id());
drop policy if exists mfa_required on public.score_visibility_settings;
create policy mfa_required on public.score_visibility_settings as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));

create or replace function public.rss_scorecard_of(p_version text) returns text
  language sql immutable set search_path = public as $$
  select case when p_version = 'attfiber-remote-v1' then 'remote' else 'door' end
$$;

create or replace function public.rss_score_visibility(p_company uuid, p_scorecard text) returns text
  language sql stable security definer set search_path = public as $$
  select coalesce(
    (select s.visibility from score_visibility_settings s
      where s.company_id = p_company and s.scorecard = p_scorecard order by s.id desc limit 1),
    'rep_and_managers')
$$;

create or replace function public.rss_score_visible(p_viewer uuid, p_rep uuid, p_company uuid, p_version text) returns boolean
  language sql stable security definer set search_path = public as $$
  with v as (select rss_score_visibility(p_company, rss_scorecard_of(p_version)) as vis),
  mgr as (
    select rss_is_manager(p_viewer)
       and (not rss_tree_active(p_company) or rss_can_view_rep(p_viewer, p_rep)) as ok
  )
  select p_viewer is not null and p_rep is not null and p_company is not null
    -- Answers only for the caller (as rss_can_view_rep does): a signed-in client can't ask about someone else.
    and (auth.uid() is null or p_viewer = auth.uid())
    and (select company_id from profiles where id = p_viewer) = p_company
    and case (select vis from v)
      when 'everyone' then coalesce((select status from profiles where id = p_viewer), '') <> 'removed'
      when 'managers' then p_viewer <> p_rep and (select ok from mgr)
      when 'admins' then rss_is_company_admin(p_viewer)
      else p_viewer = p_rep or (select ok from mgr)
    end
$$;

-- The pitches of a list a viewer may see (server reads). Service role only.
create or replace function public.rss_visible_pitch_ids(p_viewer uuid, p_ids uuid[]) returns setof uuid
  language sql stable security definer set search_path = public as $$
  select p.id from pitch_scores p
  where p.id = any (p_ids) and rss_score_visible(p_viewer, p.rep_id, p.company_id, p.rubric_version)
  order by p.id
$$;

-- The policies call rss_score_visible, so anon may execute it (0298): an anonymous read gets nothing (a null viewer is
-- false), not an error.
revoke all on function public.rss_score_visibility(uuid, text) from public;
grant execute on function public.rss_score_visibility(uuid, text) to anon, authenticated, service_role;
revoke all on function public.rss_score_visible(uuid, uuid, uuid, text) from public;
grant execute on function public.rss_score_visible(uuid, uuid, uuid, text) to anon, authenticated, service_role;
revoke all on function public.rss_visible_pitch_ids(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.rss_visible_pitch_ids(uuid, uuid[]) to service_role;

-- ─── the score tables' row policies: the one decision (0273's rule is its default branch) ─────────
drop policy if exists "pitch_scores - select" on pitch_scores;
create policy "pitch_scores - select" on pitch_scores
  for select using (company_id = auth_company_id() and rss_score_visible(auth.uid(), rep_id, company_id, rubric_version));

drop policy if exists "pitch_score_elements - select" on pitch_score_elements;
create policy "pitch_score_elements - select" on pitch_score_elements
  for select using (
    company_id = auth_company_id()
    and exists (select 1 from pitch_scores p where p.id = pitch_score_elements.pitch_id
                and rss_score_visible(auth.uid(), p.rep_id, p.company_id, p.rubric_version))
  );

drop policy if exists "pitch_score_events - select" on pitch_score_events;
create policy "pitch_score_events - select" on pitch_score_events
  for select using (
    company_id = auth_company_id()
    and exists (select 1 from pitch_scores p where p.id = pitch_score_events.pitch_id
                and rss_score_visible(auth.uid(), p.rep_id, p.company_id, p.rubric_version))
  );

drop policy if exists "pitch_score_overrides - select" on pitch_score_overrides;
create policy "pitch_score_overrides - select" on pitch_score_overrides
  for select using (
    exists (select 1 from pitch_scores p where p.id = pitch_score_overrides.pitch_id
            and p.company_id = auth_company_id()
            and rss_score_visible(auth.uid(), p.rep_id, p.company_id, p.rubric_version))
  );

drop policy if exists rss_provenance_select on public.pitch_score_provenance;
create policy rss_provenance_select on public.pitch_score_provenance for select to authenticated
  using (company_id = auth_company_id() and rss_score_visible(auth.uid(), rep_id, company_id, rubric_version));

-- An archived score follows its live score's scorecard; one whose live row is gone falls back to the door card.
drop policy if exists rss_archive_select on public.pitch_score_archive;
create policy rss_archive_select on public.pitch_score_archive for select to authenticated
  using (company_id = auth_company_id()
         and rss_score_visible(auth.uid(), rep_id, company_id,
                               (select p.rubric_version from pitch_scores p where p.id = pitch_score_archive.pitch_score_id)));
