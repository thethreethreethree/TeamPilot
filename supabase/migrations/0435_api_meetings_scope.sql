-- 0435 — a "meetings" scope for company API keys (2026-12-06; Engage plan E26; Gong F31.4 "Meetings API"). Re-runnable.
--
-- A key may now also hold 'meetings': POST /api/v1/meetings books (or clears) a deal's next call — the same
-- 'next_call' event the pipeline writes (0303/0325: a real date, optionally the rep's local HH:MM), appended, never
-- edited (§3.1), made by the key's maker. The value is checked by the app's own eventValue. A date and a time only: no
-- personal data, so erasure is unchanged. Keys are still made only by company admins; 'meetings' is off unless ticked.
alter table public.api_keys drop constraint if exists api_keys_scopes_check;
alter table public.api_keys add constraint api_keys_scopes_check
  check (scopes <@ array['read', 'mcp', 'upload', 'flows', 'meetings']::text[] and cardinality(scopes) >= 1);
