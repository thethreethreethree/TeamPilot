-- 0562 — when a draft tracker went live (2026-12-20; review of trackers and search). Re-runnable.
--
-- A draft (0352) is never matched against calls. Adoption, the adoption board and "doesn't mention" counted a tracker's
-- calls from created_at, so a tracker saved as a draft on the 1st and put live on the 20th counted every call in
-- between as "didn't say it", calls it never listened to. live_at records the moment it went live; readers count from
-- live_at when it is set, else from created_at (a tracker created live, or one that went live before this migration,
-- whose moment was not recorded).
--
-- live_at is set by the guard trigger, once, on the draft → live change, and never changes otherwise: a client cannot
-- backdate it.

alter table public.keyword_trackers add column if not exists live_at timestamptz;

create or replace function public.rss_guard_tracker_update() returns trigger
  language plpgsql set search_path = public as $$
begin
  if new.company_id is distinct from old.company_id or new.name is distinct from old.name
     or new.phrases is distinct from old.phrases or new.side is distinct from old.side
     or new.kind is distinct from old.kind or new.within_first_seconds is distinct from old.within_first_seconds
     or new.within_last_seconds is distinct from old.within_last_seconds
     or new.window_percent is distinct from old.window_percent or new.window_from is distinct from old.window_from
     or new.stages is distinct from old.stages
     or new.starts_on is distinct from old.starts_on or new.ends_on is distinct from old.ends_on
     or new.channels is distinct from old.channels
     or new.builtin_key is distinct from old.builtin_key
     or new.mode is distinct from old.mode
     or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at then
    raise exception 'RSS: a tracker''s words never change — deactivate it and create a new one';
  end if;
  if old.active = false and new.active = true then
    raise exception 'RSS: a deactivated tracker stays deactivated — create a new one';
  end if;
  -- 0352: a draft may go live, once; a live tracker never becomes a draft.
  if old.draft = false and new.draft = true then
    raise exception 'RSS: a live tracker can''t go back to draft — switch it off and create a new one';
  end if;
  -- 0562: the moment it went live is the database's own clock, set once; otherwise live_at never changes.
  if old.draft = true and new.draft = false then
    new.live_at := now();
  else
    new.live_at := old.live_at;
  end if;
  return new;
end $$;

-- The view lists its columns when it is made, so it is made again to carry live_at.
create or replace view public.keyword_trackers_live with (security_invoker = true) as
  select * from public.keyword_trackers where active and not draft;
grant select on public.keyword_trackers_live to authenticated, service_role;
