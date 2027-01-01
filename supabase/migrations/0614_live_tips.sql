-- 0614: a short written tip from someone listening to a live call, shown to the call's rep on their call screen (C-CI-34
-- "listen to or join a live call", 2027-01-02).
--
-- Live listening (0609) lets a manager hear a rep's remote call about 15 seconds behind, with no way to reach the rep
-- until it ends. A tip is one line, up to 280 characters, that the rep sees on the call's page while it is live, and
-- that stays on the call afterwards for the rep (and the managers over them) to read.
--
--   · live_tips — one row per tip: which call, whose call (the rep), who sent it, the words, when (the server's clock),
--     and the key the sender's page gave that press (a resend of the same press writes nothing new).
--
-- Read by the call's rep, by the sender, and by managers who may see the rep (as live_listens). Written only by the
-- live-tips route (service role) after the caller's own client proves they can open the live call and they are on its
-- listen record. Append-only through RLS: no update or delete policy (no rule, so a removed person's set-null and a
-- removed call's cascade still work). The words are the sender's own, like a call comment, not the customer's: legal
-- erasure keeps them (erasureCoverage.test.ts lists why).
--
-- Safe to re-run: table and index if not exists, policies dropped first, function create or replace.

create table if not exists public.live_tips (
  id          bigint generated always as identity primary key,
  company_id  uuid not null references public.companies(id) on delete cascade,
  session_id  uuid not null references public.coaching_sessions(id) on delete cascade,
  rep_id      uuid references public.profiles(id) on delete set null,
  sender_id   uuid references public.profiles(id) on delete set null,
  body        text not null check (length(btrim(body)) between 1 and 280),
  client_key  uuid not null,
  created_at  timestamptz not null default now()
);
create index if not exists live_tips_session_idx on public.live_tips (session_id, id);
-- One tip per press: the sender's page sends the same key again when it couldn't tell whether a tip landed, and the
-- second write is then the first one, never a copy on the rep's screen.
create unique index if not exists live_tips_once on public.live_tips (session_id, sender_id, client_key);
alter table public.live_tips enable row level security;

drop policy if exists live_tips_select on public.live_tips;
create policy live_tips_select on public.live_tips for select to authenticated
  using (
    company_id = auth_company_id()
    and (rep_id = auth.uid() or sender_id = auth.uid() or (is_sales_coach_manager() and rss_tree_allows(rep_id)))
  );

-- When a tip was sent is the server's clock, never the writer's.
create or replace function public.rss_live_tip_stamp_now() returns trigger
  language plpgsql set search_path = public as $$
begin
  new.created_at := now();
  return new;
end $$;
drop trigger if exists live_tips_stamp on public.live_tips;
create trigger live_tips_stamp before insert on public.live_tips for each row execute function public.rss_live_tip_stamp_now();

drop policy if exists mfa_required on public.live_tips;
create policy mfa_required on public.live_tips as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));

-- A tip is about the call, so a call hidden by a company phrase hides its tips too (as its notes and comments, 0341).
drop policy if exists rss_not_hidden on public.live_tips;
create policy rss_not_hidden on public.live_tips as restrictive for select to authenticated
  using (session_id not in (select public.rss_hidden_calls_for_me()));
