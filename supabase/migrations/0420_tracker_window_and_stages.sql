-- 0420 — a tracker can count only the LAST part of a call, a share of it, and only calls at chosen deal stages
-- (2026-11-30; RSS plan Phase 16c; Gong F11.3 "restrict to the first or last part of a call by minutes or percent",
-- "filters by deal stage"; founder picker "Search depth"). Re-runnable.
--
-- 0335 added the first N seconds. Now, one window per tracker, at most:
--   within_first_seconds (0335) — lines said in the first N seconds;
--   within_last_seconds         — lines said in the last N seconds (needs the call's length);
--   window_percent + window_from — lines said in the first or last P% of the call (needs the call's length).
-- E.g. "did they ask for the sale in the last 25%?". A line with no known time, or a call with no known length, can't
-- be placed in a window, so a windowed tracker leaves it out (trackers.ts windowAllows — the one rule).
--
-- stages: count only calls linked to a deal that was at one of these stages when the call started (its stage events,
-- 0303). NULL = every call. A call with no deal can't be placed, so a staged tracker leaves it out.
--
-- Like the words, side, window, dates and call types, all of these never change (the guard): a different scope is a
-- new tracker, so its past hits stay explainable. keyword_trackers_live (0352/0361) is `select *`, so it is re-made.
alter table public.keyword_trackers add column if not exists within_last_seconds integer;
alter table public.keyword_trackers add column if not exists window_percent smallint;
alter table public.keyword_trackers add column if not exists window_from text;
alter table public.keyword_trackers add column if not exists stages text[];

alter table public.keyword_trackers drop constraint if exists keyword_trackers_last_window;
alter table public.keyword_trackers add constraint keyword_trackers_last_window
  check (within_last_seconds is null or within_last_seconds between 30 and 3600);
alter table public.keyword_trackers drop constraint if exists keyword_trackers_percent_window;
alter table public.keyword_trackers add constraint keyword_trackers_percent_window
  -- coalesce: a CHECK passes on NULL, and `window_from in (...)` is NULL when window_from is (the 0412/0414 lesson).
  check (coalesce((window_percent is null and window_from is null)
      or (window_percent between 5 and 95 and window_from in ('first', 'last')), false));
alter table public.keyword_trackers drop constraint if exists keyword_trackers_one_window;
alter table public.keyword_trackers add constraint keyword_trackers_one_window
  check (num_nonnulls(within_first_seconds, within_last_seconds, window_percent) <= 1);
alter table public.keyword_trackers drop constraint if exists keyword_trackers_stages;
alter table public.keyword_trackers add constraint keyword_trackers_stages
  check (stages is null or (cardinality(stages) between 1 and 20 and array_position(stages, null) is null));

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
  return new;
end $$;

create or replace view public.keyword_trackers_live with (security_invoker = true) as
  select * from public.keyword_trackers where active and not draft;
grant select on public.keyword_trackers_live to authenticated, service_role;
