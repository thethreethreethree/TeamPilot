-- 0498 — Online Sales competitions (founder "Online sales coach revision", 2026-12-13, last item: "a Competition section
-- in Action mode — team vs team or 1-on-1, a prize, your stats vs theirs, live results"). Re-runnable.
--
--   · remote_competitions — one row per competition a manager sets up: a title, what it counts (points from scored
--     calls, calls sold, or scored calls), an optional prize as plain text, a window, and two named sides of reps. A
--     1-on-1 is two sides of one rep each. Never edited (§3.1): a wrong one is cancelled and set up again.
--   · remote_competition_cancels — a cancel is its own row, at most one per competition.
--
-- Results are NOT stored: they are read live from pitch_scores for the window (the route), so they can never disagree
-- with the Leaderboard. Everyone in the company may read both tables (Online Sales reps see the team board, founder
-- ruling 2026-12-13); no client write policy — the routes write after their own manager check, with an audit row.
-- The prize is words only: the system holds no money, amount or payment.

create table if not exists public.remote_competitions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  created_by uuid not null references public.profiles(id),
  title text not null,
  measure text not null,
  prize text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  side_a_name text not null,
  side_b_name text not null,
  side_a uuid[] not null,
  side_b uuid[] not null,
  created_at timestamptz not null default now()
);
alter table public.remote_competitions drop constraint if exists remote_competitions_shape_check;
alter table public.remote_competitions add constraint remote_competitions_shape_check check (
  char_length(title) between 1 and 80
  and measure in ('points', 'sold', 'calls')
  and (prize is null or char_length(prize) between 1 and 200)
  and ends_at > starts_at
  and char_length(side_a_name) between 1 and 40
  and char_length(side_b_name) between 1 and 40
  and cardinality(side_a) between 1 and 50
  and cardinality(side_b) between 1 and 50
  and not (side_a && side_b)
);
create index if not exists remote_competitions_company_idx on public.remote_competitions (company_id, starts_at desc, id);
alter table public.remote_competitions enable row level security;
drop policy if exists remote_competitions_select on public.remote_competitions;
create policy remote_competitions_select on public.remote_competitions for select to authenticated
  using (company_id = auth_company_id());
create or replace rule remote_competitions_no_update as on update to public.remote_competitions do instead nothing;
create or replace rule remote_competitions_no_delete as on delete to public.remote_competitions do instead nothing;
drop policy if exists mfa_required on public.remote_competitions;
create policy mfa_required on public.remote_competitions as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));

create table if not exists public.remote_competition_cancels (
  id bigint generated always as identity primary key,
  competition_id uuid not null unique references public.remote_competitions(id),
  company_id uuid not null references public.companies(id),
  cancelled_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists remote_competition_cancels_company_idx on public.remote_competition_cancels (company_id, competition_id);
alter table public.remote_competition_cancels enable row level security;
drop policy if exists remote_competition_cancels_select on public.remote_competition_cancels;
create policy remote_competition_cancels_select on public.remote_competition_cancels for select to authenticated
  using (company_id = auth_company_id());
create or replace rule remote_competition_cancels_no_update as on update to public.remote_competition_cancels do instead nothing;
create or replace rule remote_competition_cancels_no_delete as on delete to public.remote_competition_cancels do instead nothing;
drop policy if exists mfa_required on public.remote_competition_cancels;
create policy mfa_required on public.remote_competition_cancels as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
