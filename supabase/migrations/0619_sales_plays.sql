-- 0619: sales plays (gap C-AI-48, Gong Orchestrate "define, create, and launch consistent sales plays for adoption
-- across the organization", 2027-01-02).
--
-- A tracked message (keyword_trackers, 0276) is one thing the team should say. A play is a named set of them — up to
-- six — launched to everyone or to chosen reps for a run of days, with a line on why. The rep sees the play's messages
-- on their live call screen; the manager sees how often reps ran the play (said every message) and what happened to the
-- deals where they did, against the deals where they didn't.
--
--   · sales_plays      — one row per launch: name, why, the messages, who it's for (null = everyone), start and end
--                         day (the company's calendar days, as a tracker's dates), who launched it. Never edited: a
--                         change is a new play, so every report reads the play as it was launched (§3.1).
--   · sales_play_stops — one row when a manager stops a play early. A play with a stop row is over from that moment.
--
-- Read by everyone in the company (a play is guidance, not data about a person). Launched and stopped only by an admin
-- or Sales Coach manager, through their own client (the insert policies are the gate, as deal_playbooks, 0373). A
-- trigger checks every message is a live tracker of the company and every rep is in the company, so a play can never
-- point at another company's tracker or person. Neither table holds anything said on a call: erasure and hiding have
-- nothing to remove here (erasureCoverage/hideCoverage list why).
--
-- Safe to re-run: tables and indexes if not exists, policies dropped first, functions create or replace.

create table if not exists public.sales_plays (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies(id) on delete cascade,
  name         text not null check (length(btrim(name)) between 1 and 80),
  why          text check (why is null or length(why) <= 500),
  tracker_ids  uuid[] not null check (cardinality(tracker_ids) between 1 and 6),
  rep_ids      uuid[] check (rep_ids is null or cardinality(rep_ids) between 1 and 500),
  starts_on    date not null,
  ends_on      date check (ends_on is null or ends_on >= starts_on),
  created_by   uuid references public.profiles(id) on delete set null,
  client_key   uuid not null,
  created_at   timestamptz not null default now()
);
create index if not exists sales_plays_company_idx on public.sales_plays (company_id, starts_on desc);
-- One play per press: the manager's page sends the same key again when it couldn't tell whether a launch landed, and the
-- second write is then the first one, never a second copy of the play.
create unique index if not exists sales_plays_once on public.sales_plays (company_id, client_key);
alter table public.sales_plays enable row level security;

create table if not exists public.sales_play_stops (
  id          bigint generated always as identity primary key,
  company_id  uuid not null references public.companies(id) on delete cascade,
  play_id     uuid not null references public.sales_plays(id) on delete cascade,
  stopped_by  uuid references public.profiles(id) on delete set null,
  stopped_at  timestamptz not null default now()
);
-- A play stops once: a second press is the first stop, never a later end time.
create unique index if not exists sales_play_stops_once on public.sales_play_stops (play_id);
alter table public.sales_play_stops enable row level security;

-- The server's clock and the caller's own id, never the writer's; and every message and rep inside the company.
create or replace function public.rss_sales_play_check() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  n_trackers int;
  n_reps int;
begin
  new.created_at := now();
  new.created_by := auth.uid();
  if (select count(distinct t) from unnest(new.tracker_ids) t) <> cardinality(new.tracker_ids) then
    raise exception 'RSS: a play lists each message once' using errcode = '23514';
  end if;
  select count(*) into n_trackers from keyword_trackers k
   where k.id = any (new.tracker_ids) and k.company_id = new.company_id and k.active and not coalesce(k.draft, false);
  if n_trackers <> cardinality(new.tracker_ids) then
    raise exception 'RSS: every message in a play must be a live tracker of the company' using errcode = '23514';
  end if;
  if new.rep_ids is not null then
    select count(distinct p.id) into n_reps from profiles p where p.id = any (new.rep_ids) and p.company_id = new.company_id;
    if n_reps <> (select count(distinct r) from unnest(new.rep_ids) r) then
      raise exception 'RSS: every rep in a play must be in the company' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists sales_plays_check on public.sales_plays;
create trigger sales_plays_check before insert on public.sales_plays for each row execute function public.rss_sales_play_check();

create or replace function public.rss_sales_play_stop_stamp() returns trigger
  language plpgsql set search_path = public as $$
begin
  new.stopped_at := now();
  new.stopped_by := auth.uid();
  return new;
end $$;
drop trigger if exists sales_play_stops_stamp on public.sales_play_stops;
create trigger sales_play_stops_stamp before insert on public.sales_play_stops for each row execute function public.rss_sales_play_stop_stamp();

drop policy if exists sales_plays_select on public.sales_plays;
create policy sales_plays_select on public.sales_plays for select to authenticated
  using (company_id = auth_company_id());
drop policy if exists sales_plays_insert on public.sales_plays;
create policy sales_plays_insert on public.sales_plays for insert to authenticated
  with check (company_id = auth_company_id() and is_sales_coach_manager() and created_by = auth.uid());

drop policy if exists sales_play_stops_select on public.sales_play_stops;
create policy sales_play_stops_select on public.sales_play_stops for select to authenticated
  using (company_id = auth_company_id());
drop policy if exists sales_play_stops_insert on public.sales_play_stops;
create policy sales_play_stops_insert on public.sales_play_stops for insert to authenticated
  with check (
    company_id = auth_company_id() and is_sales_coach_manager() and stopped_by = auth.uid()
    and exists (select 1 from sales_plays p where p.id = sales_play_stops.play_id and p.company_id = auth_company_id())
  );

drop policy if exists mfa_required on public.sales_plays;
create policy mfa_required on public.sales_plays as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
drop policy if exists mfa_required on public.sales_play_stops;
create policy mfa_required on public.sales_play_stops as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));

grant select, insert on public.sales_plays to authenticated;
grant select, insert on public.sales_play_stops to authenticated;
