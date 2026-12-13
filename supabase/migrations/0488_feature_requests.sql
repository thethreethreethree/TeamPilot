-- 0488 — a feature request from a call's transcript line (Gong gap C-CI-81 "Add a feature request" from a transcript).
-- Re-runnable.
--
--   · feature_requests — append-only (§3.1): which call, which line (seq, and its time to play from), a short request in
--     the person's own words (1–120 characters), who and when. A request is never edited; a wrong one stays on record.
--   · Who: anyone who can open the call (coaching_sessions' own RLS — the tree, hidden calls) files one as themselves,
--     and reads the requests on calls they can open. Pinned to the caller's company; MFA like every revenue table.
--
-- §3.1.1 — the request is written about what a customer asked for, so it can carry their words. Erasure reaches it
-- without rewriting any erasure function: rss_erase_sessions deletes the call's transcript lines with rss.erasure on,
-- and a trigger on that delete blanks every request on the call to "[erased]". The rows stay, blanked: that a request
-- was filed, by whom and when is not personal data (§3.1.1 point 3). Only erasure may change a row.

create table if not exists public.feature_requests (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  session_id uuid not null references public.coaching_sessions(id),
  seq integer not null check (seq >= 0),
  at_ms integer check (at_ms >= 0),
  title text not null check (length(btrim(title)) between 1 and 120),
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists feature_requests_company_idx on public.feature_requests (company_id, created_at desc);
create index if not exists feature_requests_session_idx on public.feature_requests (session_id);
alter table public.feature_requests enable row level security;

drop policy if exists feature_requests_select on public.feature_requests;
create policy feature_requests_select on public.feature_requests for select to authenticated
  using (company_id = auth_company_id() and exists (select 1 from coaching_sessions s where s.id = feature_requests.session_id));
drop policy if exists feature_requests_insert on public.feature_requests;
create policy feature_requests_insert on public.feature_requests for insert to authenticated
  with check (company_id = auth_company_id() and actor_id = auth.uid()
              and exists (select 1 from coaching_sessions s where s.id = feature_requests.session_id and s.company_id = auth_company_id()));
-- A hidden call (0337/0341) hides its requests too, as plain SQL the hide-coverage test can read.
drop policy if exists rss_not_hidden on public.feature_requests;
create policy rss_not_hidden on public.feature_requests as restrictive for select to authenticated
  using (session_id not in (select public.rss_hidden_calls_for_me()));
drop policy if exists mfa_required on public.feature_requests;
create policy mfa_required on public.feature_requests as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));

-- Append-only; only erasure (rss.erasure on) may blank a request.
create or replace rule feature_requests_no_update as on update to public.feature_requests
  where coalesce(current_setting('rss.erasure', true), '') <> 'on' do instead nothing;
create or replace rule feature_requests_no_delete as on delete to public.feature_requests
  where coalesce(current_setting('rss.erasure', true), '') <> 'on' do instead nothing;

-- Erasure deletes a call's transcript lines → its requests are blanked. Fires only inside an erasure step; once per
-- delete statement (the deleted rows as a transition table), not once per line.
create or replace function public.rss_erase_feature_requests() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('rss.erasure', true), '') = 'on' then
    update feature_requests set title = '[erased]'
     where session_id in (select distinct g.session_id from gone g) and title <> '[erased]';
  end if;
  return null;
end $$;
revoke all on function public.rss_erase_feature_requests() from public, anon, authenticated;

drop trigger if exists feature_requests_erase on public.coaching_transcript_segments;
create trigger feature_requests_erase after delete on public.coaching_transcript_segments
  referencing old table as gone
  for each statement execute function public.rss_erase_feature_requests();
