-- 0489 — a rep's own booking link for Engage emails (Gong gap C-ENG-52 "scheduling links in Engage flows"). Re-runnable.
--
--   · engage_booking_links — append-only (§3.1): each row is a rep setting (url) or clearing (url null) the link to
--     their own scheduling page, whatever tool they use (Calendly, Chili Piper, a calendar's booking page). The newest
--     row per person is the link. Nothing is integrated or paid for: the link is text a step fills as {my_booking_link}.
--   · Who: a person sets only their own; everyone in the company may read them, because a manager working a rep's
--     Engage steps fills the rep's link, as {my_name} reads the rep's name. Pinned to the caller's company; MFA as every
--     revenue table. Not customer data — nothing here for erasure (§3.1.1) to reach.
--   · Only https links, no spaces, at most 300 characters — the same check the route makes, held here too.

create table if not exists public.engage_booking_links (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  user_id uuid not null references public.profiles(id),
  url text check (url is null or (url ~ '^https://[^\s]+$' and length(url) <= 300)),
  created_at timestamptz not null default now()
);
create index if not exists engage_booking_links_user_idx on public.engage_booking_links (company_id, user_id, id desc);
alter table public.engage_booking_links enable row level security;

drop policy if exists engage_booking_links_select on public.engage_booking_links;
create policy engage_booking_links_select on public.engage_booking_links for select to authenticated
  using (company_id = auth_company_id());
drop policy if exists engage_booking_links_insert on public.engage_booking_links;
create policy engage_booking_links_insert on public.engage_booking_links for insert to authenticated
  with check (company_id = auth_company_id() and user_id = auth.uid());
drop policy if exists mfa_required on public.engage_booking_links;
create policy mfa_required on public.engage_booking_links as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));

create or replace rule engage_booking_links_no_update as on update to public.engage_booking_links do instead nothing;
create or replace rule engage_booking_links_no_delete as on delete to public.engage_booking_links do instead nothing;
