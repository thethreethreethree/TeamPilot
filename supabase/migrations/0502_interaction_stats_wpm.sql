-- 0502 — talking speed on the stored call stats (gap C-CI-64, Gong "talking speed (words per minute)"). Re-runnable.
--
--   · session_interaction_stats.rep_wpm — the rep's median speaking tempo on the call, in words per minute, by the one
--     rule the door-to-door pace skill already uses (medianSpeakingWpm: per-line pace, implausible lines dropped, the
--     median of at least three). Null when fewer than three of the rep's lines have a believable pace.
--   · 0277's comment says a null means "not measurable on this session". Rows stored before 0502 never had the column
--     computed, so for this one column a null on an older row means "not computed" — the comment below says so, and
--     every average skips nulls, so an older call never counts as a zero. Rows stay append-only (0277's rules); nothing
--     is back-filled.

alter table public.session_interaction_stats add column if not exists rep_wpm integer;
alter table public.session_interaction_stats drop constraint if exists session_interaction_stats_rep_wpm_check;
alter table public.session_interaction_stats add constraint session_interaction_stats_rep_wpm_check check (rep_wpm is null or rep_wpm between 60 and 320);
comment on column public.session_interaction_stats.rep_wpm is
  'C-CI-64 (0502): rep median speaking tempo, words per minute. Null: under three believable lines, or a row stored before 0502.';
