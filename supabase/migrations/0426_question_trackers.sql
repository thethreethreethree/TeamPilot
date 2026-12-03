-- 0426 — question trackers (RSS Phase 21, 2026-12-03; Gong ledger F11.2 "AI trackers (question-based)": a
-- natural-language detection question, a side, a warning on a similar tracker; founder picker "Question trackers").
-- Re-runnable.
--
-- A smart tracker (0329) is found from example sentences. A QUESTION tracker is a smart tracker written as one plain
-- question instead — "Did the customer say they're tied to a contract?" — and the one AI read per call (smartTrackerScan)
-- reports the lines where the answer is yes. It stays kind 'smart', so the 10-tracker cap, the read, the hits
-- (`matched` = the question: the company's own words, never the customer's), carry-forward and every screen are
-- unchanged. `mode` says which it is; its one phrase is the question. The similar-tracker warning is a check on the
-- screen before saving (trackerSimilarity.ts), not a rule here.
--
-- The mode is part of a tracker's identity and never changes (the guard, as 0423 left it, plus mode).

alter table public.keyword_trackers add column if not exists mode text not null default 'examples';
alter table public.keyword_trackers drop constraint if exists keyword_trackers_mode;
alter table public.keyword_trackers add constraint keyword_trackers_mode
  check (mode in ('examples', 'question')
         and (mode <> 'question' or (kind = 'smart' and cardinality(phrases) = 1 and length(phrases[1]) between 10 and 200)));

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
  return new;
end $$;

-- The view expands * when it is made: recreate it so it carries mode.
create or replace view public.keyword_trackers_live with (security_invoker = true) as
  select * from public.keyword_trackers where active and not draft;
grant select on public.keyword_trackers_live to authenticated, service_role;
