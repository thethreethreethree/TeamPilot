-- 0504 — one more Gong deal warning (gap C-DEAL-35 "no response after proposal sent"), from
-- docs/audits/2026-12-12-gong-screenshot-evidence/GAP-STATUS.md.
--
-- deal_warning_snapshots.reasons accepts `no_reply_after_sent`; without it the nightly job's insert for a deal carrying
-- it would be refused by the check (0499) and that night's snapshot lost. The rule itself (a contract marked sent on
-- the deal's log, 0485, and no call or logged reply since, after 7 days) is decided in dealRisk.ts, where it is tested.
--
-- Holds no customer words: a reason is one of a fixed list.

alter table public.deal_warning_snapshots drop constraint if exists deal_warning_snapshots_reasons_check;
alter table public.deal_warning_snapshots add constraint deal_warning_snapshots_reasons_check check (reasons <@ array[
  'no_next_call', 'missed_next_call', 'gone_quiet', 'overdue_todo', 'cooled', 'past_close_date',
  'ghosted', 'few_contacts', 'no_power', 'no_pricing', 'stalled', 'no_amount',
  'competitor_mentioned', 'close_before_next_call', 'no_todo', 'unhandled_objection', 'champion_quiet',
  'no_reply_after_sent']::text[]);
