-- 0431 — door session stats (RSS Phase 25, 2026-12-06; Gong ledger F10.14). Re-runnable.
--
-- WHY. Door pitches had no clock inside them: ElevenLabs returns each word's time, and the worker kept only the text, so
-- 0 of 1,533 scored elements carried a timestamp. Two columns, both written only by the pitch worker (service role; the
-- tables have no user write policy, 0215):
--   pitch_transcripts.lines — the transcript as timed lines [{startMs, endMs, text}], redacted exactly as `text` is
--     (D15 numbers + the company's health setting, 0404). Null for pitches transcribed before this, or when line-by-line
--     redaction could keep what whole-text redaction removes (pitchLines.redactLines).
--   pitch_analyses.field_stats — from the same per-pitch read (no extra AI call): time to the rep's first question, time
--     to the pitch, objections, close attempts, and the lines they sit on. Times are from the start of the recording.
-- Reads follow the tables' existing row policies (rep + manager tree, 0274). Both are cleared with their rows (cascade
-- from pitches). No new text about a customer is stored: `lines` holds the same redacted words as `text`.

alter table pitch_transcripts add column if not exists lines jsonb;
alter table pitch_analyses add column if not exists field_stats jsonb;

alter table pitch_transcripts drop constraint if exists pitch_transcripts_lines_shape;
alter table pitch_transcripts add constraint pitch_transcripts_lines_shape
  check (lines is null or (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) <= 400));

alter table pitch_analyses drop constraint if exists pitch_analyses_field_stats_shape;
alter table pitch_analyses add constraint pitch_analyses_field_stats_shape
  check (field_stats is null or (jsonb_typeof(field_stats) = 'object' and field_stats ->> 'v' = '1'));
