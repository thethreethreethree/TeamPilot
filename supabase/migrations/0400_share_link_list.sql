-- 0400 — a call's share links with their open counts, whole (2026-11-29; review of 0399).
-- Re-runnable. The share-links route read the newest 50 links and up to 1,000 opens, so past either an older link had
-- no Revoke button and counts went short. This returns every link of the call with its count and last open, links
-- still working first. Service role only (the route has already checked the caller is the call's rep or an admin).
-- RE-RUN GUARD (added 2026-12-06, A12; the 0149 pattern). Later migrations (0405) widen this function, and
-- `create or replace` cannot remove a returned column, so replaying this file after them failed ("cannot change return type of existing function")
-- and CI's migration audit was red from 23 November on. Dropping first makes the replay apply; the later migrations then
-- widen it again in order. Running THIS FILE ALONE by hand on a migrated database narrows public.rss_share_link_list until
-- those later files are re-run too. No cascade: if anything ever depends on it, the drop fails loudly instead.
drop function if exists public.rss_share_link_list(uuid, uuid);
create or replace function public.rss_share_link_list(p_company uuid, p_session uuid)
returns table (id uuid, start_ms integer, end_ms integer, expires_at timestamptz, revoked_at timestamptz, created_at timestamptz, views bigint, last_viewed_at timestamptz)
  language sql stable security definer set search_path = public as $$
  select l.id, l.start_ms, l.end_ms, l.expires_at, l.revoked_at, l.created_at, count(v.id), max(v.viewed_at)
  from call_share_links l
  left join call_share_views v on v.link_id = l.id and v.company_id = l.company_id
  where l.company_id = p_company and l.session_id = p_session
  group by l.id
  order by (l.revoked_at is null and l.expires_at > now()) desc, l.created_at desc, l.id
$$;
revoke all on function public.rss_share_link_list(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rss_share_link_list(uuid, uuid) to service_role;
