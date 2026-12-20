-- 0560 — which of a set of calls have a transcript the caller can read (tracker and search review 2026-12-20,
-- finding 4). Re-runnable.
--
-- The words-said trend divided each week's matches by every phone and video sales call that week, including calls
-- whose recording failed, had no audio or was still processing, so a week with more untranscribed calls showed a
-- falsely low share. PostgREST cannot ask "which of these calls have any line" without reading every line; this
-- answers it with one EXISTS per call over coaching_transcript_segments_current (the current version, minus trims).
-- Security invoker: the caller's RLS decides, so a hidden call they can't open is never reported.

create or replace function public.rss_calls_with_transcript(p_ids uuid[]) returns setof uuid
  language sql stable security invoker set search_path = public as $$
  select s.id
    from unnest(p_ids) as s(id)
   where cardinality(p_ids) <= 1000
     and exists (select 1 from coaching_transcript_segments_current c where c.session_id = s.id)
$$;
revoke all on function public.rss_calls_with_transcript(uuid[]) from public, anon;
grant execute on function public.rss_calls_with_transcript(uuid[]) to authenticated, service_role;
