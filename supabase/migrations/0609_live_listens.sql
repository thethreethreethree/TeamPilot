-- 0609: who listened to a call while it was live, for the call's rep to see (C-CI-34, review round 64, 2026-12-26).
--
-- Live listening (2026-12-26, no migration of its own) let someone who can open a rep's live remote call hear it about 15 seconds
-- behind, and nothing told the rep: a read of a person that the person cannot see. Each time someone
-- other than the rep starts listening, one row is written here first; the live-audio route serves audio to anyone but the
-- rep only once their row exists, so a listen that could not be noted is not played.
--
--   · live_listens — one row per start: which call, whose call (the rep), who listened, when (the server's clock).
--
-- Read by the call's rep, by the listener, and by managers who may see the rep. Written only by the live-audio route
-- (service role) after the caller's own client proves they can open the live call. Append-only through RLS: no update
-- or delete policy (no rule, so a removed person's set-null and a removed call's cascade still work). No customer data:
-- erasure keeps the call row, so these rows stay with it.
--
-- Safe to re-run: table and index if not exists, policies dropped first, function create or replace.

create table if not exists public.live_listens (
  id          bigint generated always as identity primary key,
  company_id  uuid not null references public.companies(id) on delete cascade,
  session_id  uuid not null references public.coaching_sessions(id) on delete cascade,
  rep_id      uuid references public.profiles(id) on delete set null,
  listener_id uuid references public.profiles(id) on delete set null,
  started_at  timestamptz not null default now()
);
create index if not exists live_listens_session_idx on public.live_listens (session_id, started_at);
alter table public.live_listens enable row level security;

drop policy if exists live_listens_select on public.live_listens;
create policy live_listens_select on public.live_listens for select to authenticated
  using (
    company_id = auth_company_id()
    and (rep_id = auth.uid() or listener_id = auth.uid() or (is_sales_coach_manager() and rss_tree_allows(rep_id)))
  );

-- When a listen started is the server's clock, never the writer's.
create or replace function public.rss_live_listen_stamp_now() returns trigger
  language plpgsql set search_path = public as $$
begin
  new.started_at := now();
  return new;
end $$;
drop trigger if exists live_listens_stamp on public.live_listens;
create trigger live_listens_stamp before insert on public.live_listens for each row execute function public.rss_live_listen_stamp_now();

drop policy if exists mfa_required on public.live_listens;
create policy mfa_required on public.live_listens as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
