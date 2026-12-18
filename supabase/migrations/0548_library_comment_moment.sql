-- 0548 — a Library comment can be pinned to a moment of the call (gap C-ENAB-41: time-stamped comments, "game film for
-- sales"). Re-runnable.
--
--   · library_item_comments.at_ms — where in the CALL the comment points, in milliseconds from the recording's start
--     (the same clock as a clip's start_ms / end_ms). Null for a comment on the item as a whole, which every comment
--     written before this was. Set once at insert, like the rest of the row (0500's no-update rule is unchanged).
--   · The route checks a clip's comment falls inside the clip; the check here is only the outer bound (0 to 6 hours).
--   · §3.1.1: a moment is a position, not words; the comment row it sits on is already deleted with an erased call (0500).

alter table public.library_item_comments add column if not exists at_ms integer;
alter table public.library_item_comments drop constraint if exists library_item_comments_at_ms_check;
alter table public.library_item_comments add constraint library_item_comments_at_ms_check
  check (at_ms is null or (at_ms >= 0 and at_ms <= 21600000));
