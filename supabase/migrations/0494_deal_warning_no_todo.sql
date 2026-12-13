-- 0494 — one more Gong deal warning (gap C-DEAL-29 "no or incomplete action items"), from
-- docs/audits/2026-12-12-gong-screenshot-evidence/GAP-STATUS.md.
--
-- dealRisk.ts now names an open deal with no open to-do (`no_todo`). Like `no_amount` it is a gap in the record, not
-- evidence the deal will slip, so it never changes a deal's level (DATA_GAPS in dealRisk.ts). The nightly job writes
-- every reason into deal_warning_snapshots, whose check (0461) would refuse the new word and lose that night's row for
-- the deal; the check gains it. Nothing else changes: deal_last_warning and the odds read the level only.

alter table public.deal_warning_snapshots drop constraint if exists deal_warning_snapshots_reasons_check;
alter table public.deal_warning_snapshots add constraint deal_warning_snapshots_reasons_check check (reasons <@ array[
  'no_next_call', 'missed_next_call', 'gone_quiet', 'overdue_todo', 'cooled', 'past_close_date',
  'ghosted', 'few_contacts', 'no_power', 'no_pricing', 'stalled', 'no_amount',
  'competitor_mentioned', 'close_before_next_call', 'no_todo']::text[]);
