-- 0557 — one assigned practice is graded once (review 2026-12-20, Practice follow-up). Re-runnable.
--
--   · The grader is an AI, so the same practice can score differently each time it is sent. Resending one finished
--     practice until a run passed recorded a pass without practicing again.
--   · training_attempts.transcript_sha — the sha256 of the graded conversation (each line's side and text, in order).
--     The route refuses a practice whose fingerprint this assignment already has, before the billed grading call; the
--     unique index stops two sends that race past that read.
--   · Not personal data (§3.1.1): a one-way hash of a rep's practice with an AI buyer, never a customer's words.
--   · training_attempts stays append-only (0282); this adds a column to new rows only.

alter table public.training_attempts add column if not exists transcript_sha text;

alter table public.training_attempts drop constraint if exists training_attempts_transcript_sha;
alter table public.training_attempts add constraint training_attempts_transcript_sha
  check (transcript_sha is null or transcript_sha ~ '^[0-9a-f]{64}$');

create unique index if not exists training_attempts_once
  on public.training_attempts (assignment_id, transcript_sha)
  where transcript_sha is not null;
