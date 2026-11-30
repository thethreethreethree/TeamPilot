-- 0413 — the nightly record keeps each open deal's amount, stage and close date (2026-11-30; revenue plan Phase 13c;
-- Gong F22.5 weekly snapshot of the pipeline). Re-runnable. deal_warning_snapshots (0382) already holds one row per
-- open deal per day with its warnings; it now also holds what the deal was worth, where it stood and when it was
-- expected to close that day, so a past day's pipeline can be read back as it was. Rows before 0413 have none (null,
-- never guessed). Append-only as before; no customer words (a stage name is the company's own list or a rep's label).
alter table public.deal_warning_snapshots add column if not exists amount numeric check (amount is null or (amount >= 0 and amount <= 1e12));
alter table public.deal_warning_snapshots add column if not exists stage_label text check (stage_label is null or length(stage_label) <= 60);
alter table public.deal_warning_snapshots add column if not exists close_date date;
