-- 0520 — a call's recording pointer is server-set only, and members can't write into the assets bucket directly
-- (outside storage review 2026-12-14). Re-runnable.
--
-- 1. coaching_sessions.audio_asset_url. The "coaching_sessions - update" policy (0265) lets a rep update their own
--    call row, and nothing guarded this column: a rep could point their call's audio at a colleague's recording
--    ({co}/{session}/recording.webm), play it back through any route that signs the pointer, and — when their own
--    call was erased or purged — have the colleague's file deleted. Every legitimate writer (upload-recording, the
--    chunk stitcher, the public API upload, delete-recording, the purge cron) runs as the service role. So a direct
--    'authenticated' / 'anon' write may not set or change it: an insert must leave it null, an update must leave it
--    as it was. Service role and definer functions pass, as for guard_profile_privileged_columns (0090).
-- 2. storage.objects. 0062's "authenticated INSERT into own company path" let any member create any object under
--    their company folder in 'assets-v1' — including a chunk of a colleague's call ({co}/{session}/chunks/N.webm)
--    before the rep's own chunk N arrived, which the chunk route then treats as already uploaded and stitches in.
--    Every browser and phone upload uses a signed upload URL, which needs no policy (0493 removed the matching
--    SELECT policy on the same finding); the policy is dropped.

create or replace function public.rss_guard_session_audio_pointer() returns trigger
  language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.audio_asset_url is not null then
      raise exception 'coaching_sessions.audio_asset_url is set by the server after an upload, not on insert';
    end if;
  elsif new.audio_asset_url is distinct from old.audio_asset_url then
    raise exception 'coaching_sessions.audio_asset_url is set by the server after an upload, not directly';
  end if;
  return new;
end $$;
revoke all on function public.rss_guard_session_audio_pointer() from public, anon, authenticated;

drop trigger if exists rss_guard_session_audio_pointer on public.coaching_sessions;
create trigger rss_guard_session_audio_pointer before insert or update on public.coaching_sessions
  for each row execute function public.rss_guard_session_audio_pointer();

do $$
begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists "assets-v1: authenticated INSERT into own company path" on storage.objects';
  end if;
end $$;
