-- 0422 — an objection is stored once per call, transcript version, type and line (2026-12-01; Phase 18 review).
-- Re-runnable. Two reads of the same call at once (the after-call pipeline and "Read recent calls", or two clicks) could
-- both pass the reader's checks and both insert, doubling every objection permanently in an append-only table. Postgres
-- refuses INSERT … ON CONFLICT on a table with rules (0421's no-update rule), so the guard is this unique index: the
-- second insert fails with 23505 and the reader treats that as "already written".
create unique index if not exists call_objections_once on public.call_objections (session_id, transcript_version, category, seq);
