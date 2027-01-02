-- 0621 — when a tracker was switched off (2027-01-02; review round 75). Re-runnable.
--
-- A switched-off tracker is never matched again (trackerScan reads keyword_trackers_live), but nothing recorded WHEN
-- it went off (0276: active only goes true → false, with no time). Every reader that keeps a switched-off tracker
-- therefore counted every later call as "didn't say it": a sales play with a message switched off mid-run decayed on
-- each new call while the rep's live guide (which leaves the message out) showed the play complete, and per-tracker
-- adoption and coverage did the same. deactivated_at records the moment; readers stop counting a tracker's calls there.
--
-- Set by the database's own clock, never by a client: on the true → false change in the update guard, and on insert
-- (a tracker inserted off is off from that moment; one inserted on has none). It never changes otherwise.
-- A tracker switched off before this migration keeps deactivated_at null: its moment was not recorded, and readers say
-- so rather than guess it.

alter table public.keyword_trackers add column if not exists deactivated_at timestamptz;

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
  -- 0621: the moment it was switched off, the same way: set once, on true → false; otherwise it never changes.
  if old.active = true and new.active = false then
    new.deactivated_at := now();
  else
    new.deactivated_at := old.deactivated_at;
  end if;
  return new;
end $$;

create or replace function public.rss_stamp_tracker_insert() returns trigger
  language plpgsql set search_path = public as $$
begin
  new.deactivated_at := case when new.active = false then now() else null end;
  return new;
end $$;

drop trigger if exists rss_stamp_tracker_insert on public.keyword_trackers;
create trigger rss_stamp_tracker_insert before insert on public.keyword_trackers
  for each row execute function public.rss_stamp_tracker_insert();

-- The view lists its columns when it is made, so it is made again to carry deactivated_at.
create or replace view public.keyword_trackers_live with (security_invoker = true) as
  select * from public.keyword_trackers where active and not draft;
grant select on public.keyword_trackers_live to authenticated, service_role;
