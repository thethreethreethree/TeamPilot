-- 0496 — one more Gong deal warning (gap C-DEAL-24 "unaddressed objections"), from
-- docs/audits/2026-12-12-gong-screenshot-evidence/GAP-STATUS.md.
--
-- dealRisk.ts now raises `unhandled_objection` when an objection the rep didn't handle was read on one of the deal's
-- calls in the last 30 days. The facts are the objection tracker's own counted rows (0421; currentObjections in
-- objections.ts), read in prospects.ts through the caller's client; nothing new is stored. The nightly job writes every
-- reason into deal_warning_snapshots, whose check (0494) would refuse the new word and lose that night's row for the
-- deal; the check gains it.

alter table public.deal_warning_snapshots drop constraint if exists deal_warning_snapshots_reasons_check;
alter table public.deal_warning_snapshots add constraint deal_warning_snapshots_reasons_check check (reasons <@ array[
  'no_next_call', 'missed_next_call', 'gone_quiet', 'overdue_todo', 'cooled', 'past_close_date',
  'ghosted', 'few_contacts', 'no_power', 'no_pricing', 'stalled', 'no_amount',
  'competitor_mentioned', 'close_before_next_call', 'no_todo', 'unhandled_objection']::text[]);
