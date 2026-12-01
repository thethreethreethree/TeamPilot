-- 0423 — ready-made trackers (RSS Phase 19a, 2026-12-02; Gong ledger F11.7 "pre-built trackers": activate only, not
-- editable; founder picker "Trackers & themes"). Re-runnable.
--
-- A ready-made tracker is an ordinary keyword tracker whose name, words and side come from the code's pack
-- (src/lib/coach/remote/trackerPack.ts), switched on by a manager. `builtin_key` names which one. Trackers are already
-- immutable (0276: words never change; off stays off), so "not editable" holds by the same guard; this migration adds
-- builtin_key to it. At most one active copy of each per company (switching one off and on again creates a new row).

alter table public.keyword_trackers add column if not exists builtin_key text
  check (builtin_key is null or builtin_key ~ '^[a-z_]{1,40}$');

create unique index if not exists keyword_trackers_builtin_once
  on public.keyword_trackers (company_id, builtin_key) where active and builtin_key is not null;

-- The guard, as 0420 left it, plus builtin_key (a tracker's identity never changes).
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

-- The view expands * when it is made: recreate it so it carries builtin_key.
create or replace view public.keyword_trackers_live with (security_invoker = true) as
  select * from public.keyword_trackers where active and not draft;
grant select on public.keyword_trackers_live to authenticated, service_role;
