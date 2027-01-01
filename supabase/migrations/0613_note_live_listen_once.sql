-- 0613: a listener's start of live listening is put on the call's record once, even when two reads arrive together
-- (cross-exam round 67 F5, C-CI-34, 2027-01-02).
--
-- The live-audio route writes the listener's live_listens row when a page opened before the start request has none. It
-- read, then wrote, with nothing between: two reads from the same listener at the same moment (two tabs on the call, or
-- the count and a chunk read racing after a reload) both found no row and both wrote one, so the rep's page said this
-- person started listening twice at once.
--
--   · rss_note_live_listen_if_none — under a transaction lock on (call, listener), writes one row only when this listener
--     has none on this call yet. Returns true when it wrote one. Called by the service role only.
--
-- The explicit start request (POST) still writes a row every time it is pressed: each press is a start.
--
-- Safe to re-run: create or replace, grants restated.

create or replace function public.rss_note_live_listen_if_none(
  p_company uuid, p_session uuid, p_rep uuid, p_listener uuid
) returns boolean
  language plpgsql set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('live_listens:' || p_session::text || ':' || p_listener::text, 0));
  if exists (
    select 1 from live_listens
    where company_id = p_company and session_id = p_session and listener_id = p_listener
  ) then
    return false;
  end if;
  insert into live_listens (company_id, session_id, rep_id, listener_id) values (p_company, p_session, p_rep, p_listener);
  return true;
end $$;

revoke all on function public.rss_note_live_listen_if_none(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.rss_note_live_listen_if_none(uuid, uuid, uuid, uuid) to service_role;
