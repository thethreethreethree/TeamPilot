-- 0399 — customer share links (2026-11-28; RSS plan Phase 10; Gong F9.11, F9.12; founder picker "Customer share links").
-- Re-runnable. SWITCHED OFF platform-wide (EXTERNAL_SHARING_ENABLED) until the recording-notice wording (D11) is settled:
-- the tables exist, nothing can be made or opened while it's off.
--
--   · call_share_links — a link to a whole call (start_ms/end_ms null) or a clip of it, made by the call's rep or a
--     company admin; the token is never stored, only its sha256; an expiry; revoking is the only change (guard). A
--     clip shares the transcript only (the audio file can't be cut, so signing it would hand over the whole call); a
--     whole call's audio is shared only when the call has no active trims.
--   · call_share_views — one row per open of a link: when, nothing about who (no address, no device). The rep sees
--     how many and the last.
-- Written and read by the server only, after its own checks (no policies). No customer words (ids, times, a hash).
-- Erasure (§3.1.1): a link points at a call; erasing the call's words leaves the link nothing to show.

create table if not exists public.call_share_links (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  session_id uuid not null references public.coaching_sessions(id),
  created_by uuid not null references public.profiles(id),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  start_ms integer check (start_ms is null or start_ms >= 0),
  end_ms integer check (end_ms is null or end_ms > 0),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint call_share_links_clip check ((start_ms is null) = (end_ms is null) and (start_ms is null or end_ms > start_ms)),
  constraint call_share_links_expiry check (expires_at > created_at and expires_at <= created_at + interval '90 days')
);
create index if not exists call_share_links_session_idx on public.call_share_links (session_id, created_at desc);

create table if not exists public.call_share_views (
  id bigint generated always as identity primary key,
  link_id uuid not null references public.call_share_links(id),
  company_id uuid not null references public.companies(id),
  viewed_at timestamptz not null default now()
);
create index if not exists call_share_views_link_idx on public.call_share_views (link_id, id desc);

create or replace function public.rss_guard_share_link_update() returns trigger
  language plpgsql set search_path = public as $$
begin
  if (to_jsonb(new) - 'revoked_at') is distinct from (to_jsonb(old) - 'revoked_at') or old.revoked_at is not null then
    raise exception 'a share link never changes — revoke it and make a new one';
  end if;
  return new;
end $$;
drop trigger if exists rss_guard_share_link_update on public.call_share_links;
create trigger rss_guard_share_link_update before update on public.call_share_links for each row execute function public.rss_guard_share_link_update();
create or replace rule call_share_links_no_delete as on delete to public.call_share_links do instead nothing;
create or replace rule call_share_views_no_update as on update to public.call_share_views do instead nothing;
create or replace rule call_share_views_no_delete as on delete to public.call_share_views do instead nothing;

alter table public.call_share_links enable row level security;
alter table public.call_share_views enable row level security;
