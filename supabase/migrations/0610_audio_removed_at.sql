-- ═════════════════════════════════════════════════════════════════════════════════════════════
-- 0610 — a call whose audio was removed takes no more audio chunks (cross-exam round 66)
-- ═════════════════════════════════════════════════════════════════════════════════════════════
--
-- The live recorder now sends a chunk again, with growing waits, for about ten minutes until it lands (supervisor
-- round 65; it used to try twice, 1.5 s apart). A chunk still being sent could land after a manager deleted the call's
-- recording, after the nightly retention purge, or after a legal erasure (CLAUDE.md §3.1.1), and put a piece of the
-- customer's audio back in storage where nothing refers to it or removes it. Nothing on the row said the audio had been
-- removed: a pointer of null reads the same as a recording not saved yet.
--
-- audio_removed_at: when the call's audio was removed. Set by the server (delete-recording, the purge cron, the
-- erasure route) BEFORE it removes anything, so a chunk arriving mid-removal is refused too; the audio-chunk route
-- answers 410 once it is set, and the recorder does not retry a 410.
--
-- TAMPER-PROOF, as 0300: the session's own rep may update their row, and a rep who could clear this would reopen the
-- call to uploads after an erasure. A direct (authenticated/anon) write is refused; only the service role sets it.
-- Idempotent.
-- ═════════════════════════════════════════════════════════════════════════════════════════════

alter table public.coaching_sessions add column if not exists audio_removed_at timestamptz;
comment on column public.coaching_sessions.audio_removed_at is
  'When the call''s audio was removed (manager delete, retention purge, erasure). Set before removal, service role only; the audio-chunk route refuses chunks once set (0610).';

create or replace function public.rss_guard_audio_removed_at() returns trigger
  language plpgsql as $$
begin
  if new.audio_removed_at is distinct from old.audio_removed_at then
    if current_user in ('authenticated', 'anon') then
      raise exception 'coaching_sessions.audio_removed_at is set by the server only';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists rss_guard_audio_removed_at on public.coaching_sessions;
create trigger rss_guard_audio_removed_at before update of audio_removed_at on public.coaching_sessions
  for each row execute function public.rss_guard_audio_removed_at();
