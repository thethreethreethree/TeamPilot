-- 0408 — an index for the retention purge's library check (2026-11-30; review of the gap-scan fixes). Re-runnable.
-- The purge (recording-purge-cron) exempts calls with a library item, reading library_items by session_id for every
-- candidate (all companies, 90 days of unsaved calls). 0280 indexed only (folder_id, created_at), so each lookup scanned.
create index if not exists library_items_session_idx on public.library_items (session_id);
