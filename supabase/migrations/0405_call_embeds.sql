-- 0405 — call embeds (2026-11-30; RSS plan Phase 10b; Gong F9.14; founder picker "Call embeds, switched off").
-- Re-runnable. Switched off with share links (EXTERNAL_SHARING_ENABLED) until the recording-notice wording (D11).
--
--   · call_share_links.kind — 'link' (0399's page: lines, and the recording when allowed) or 'player' (the recording
--     only, to put in another site's page; never a clip — the file can't be cut). Existing links are 'link'.
--   · rss_share_link_list returns the kind (its row type changes, so it is re-created).
-- The internal embed (signed in, allowed to see the call) needs no table: it is the call, read through the viewer's
-- own access.
alter table public.call_share_links add column if not exists kind text not null default 'link';
alter table public.call_share_links drop constraint if exists call_share_links_kind;
alter table public.call_share_links add constraint call_share_links_kind
  check (kind in ('link', 'player') and (kind = 'link' or start_ms is null));

drop function if exists public.rss_share_link_list(uuid, uuid);
create function public.rss_share_link_list(p_company uuid, p_session uuid)
returns table (id uuid, kind text, start_ms integer, end_ms integer, expires_at timestamptz, revoked_at timestamptz, created_at timestamptz, views bigint, last_viewed_at timestamptz)
  language sql stable security definer set search_path = public as $$
  select l.id, l.kind, l.start_ms, l.end_ms, l.expires_at, l.revoked_at, l.created_at, count(v.id), max(v.viewed_at)
  from call_share_links l
  left join call_share_views v on v.link_id = l.id and v.company_id = l.company_id
  where l.company_id = p_company and l.session_id = p_session
  group by l.id
  order by (l.revoked_at is null and l.expires_at > now()) desc, l.created_at desc, l.id
$$;
revoke all on function public.rss_share_link_list(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rss_share_link_list(uuid, uuid) to service_role;
