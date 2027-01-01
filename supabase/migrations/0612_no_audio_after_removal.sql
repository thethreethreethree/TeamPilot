-- 0612 — a call whose recording was removed can't be given a recording again (2027-01-02; supervisor round 67).
-- Re-runnable.
--
-- 0610 marks a call (coaching_sessions.audio_removed_at) before delete-recording, the retention purge or erasure
-- removes its audio, and the chunk route refuses new pieces once the mark is set. But other writers put a recording on
-- a call without reading the mark: the rep's Stop-save (upload-recording), the chunk stitcher, the phone-provider
-- webhook and the public API upload. One still running when an erasure lands would store the erased customer's whole
-- recording again.
--
-- So the database decides, for every writer at once and with no check-then-write gap: once a call is marked, its
-- audio_asset_url may be cleared but never set to a recording. The refusal's message starts "RSS: audio removed" so
-- the app can tell it from other failures (audioRemovedMark.ts isAudioRemovedRefusal) and delete the file it had just
-- uploaded.

create or replace function public.rss_refuse_audio_after_removal() returns trigger
  language plpgsql set search_path = public as $$
begin
  if new.audio_removed_at is not null and new.audio_asset_url is not null
     and new.audio_asset_url is distinct from old.audio_asset_url then
    raise exception 'RSS: audio removed — this call''s recording was deleted, so no recording is stored for it again'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.rss_refuse_audio_after_removal() from public, anon, authenticated;
drop trigger if exists rss_refuse_audio_after_removal on public.coaching_sessions;
create trigger rss_refuse_audio_after_removal before update of audio_asset_url on public.coaching_sessions
  for each row execute function public.rss_refuse_audio_after_removal();
