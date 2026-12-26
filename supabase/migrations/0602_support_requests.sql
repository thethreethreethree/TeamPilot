-- 0602: a report sent to EloState support, and what support says back (Gong C-COM-14, 2026-12-26).
--
-- In-product feedback lands in the filer's own company (feedback RLS: company_id = auth_company_id()), so a customer's
-- bug report reached that company's admins and never EloState. A person may now send one of their own reports to
-- EloState support. Only a report its author chose to send is readable by EloState (is_vendor_super_admin(), 0089): no
-- blanket access to any company's feedback, in keeping with 0214's founder constraint on cross-company access.
--
--   · support_requests — one row per report sent: which report, which company, who sent it, when. Unique per report, so
--     a second press (or a retry after a lost answer) changes nothing.
--   · support_request_events — what EloState support says (a status and a note), and the sender's replies (a note,
--     no status). Append-only; the latest status is the current one. The sender's company sees the whole thread: the
--     filer reads exactly what support reads and says about their report.
--
-- Append-only through RLS: no update or delete policy on either table (no rule, so a removed person's set-null and a
-- removed company's cascade still work). The company's own triage of the report (feedback.status) is untouched:
-- EloState's progress is its own record.
--
-- Safe to re-run: tables and indexes if not exists, policies dropped first, functions create or replace.

create table if not exists public.support_requests (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  feedback_id uuid not null references public.feedback(id) on delete cascade,
  sent_by     uuid references public.profiles(id) on delete set null,
  sent_at     timestamptz not null default now(),
  constraint support_requests_once unique (feedback_id)
);
create index if not exists support_requests_sent_idx on public.support_requests (sent_at desc);

create table if not exists public.support_request_events (
  id         bigint generated always as identity primary key,
  request_id uuid not null references public.support_requests(id) on delete cascade,
  status     text check (status in ('received', 'looking_into_it', 'need_more_info', 'fixed', 'wont_fix')),
  note       text not null default '' check (char_length(note) <= 4000),
  by_id      uuid references public.profiles(id) on delete set null,
  by_support boolean not null,
  at         timestamptz not null default now(),
  -- A status comes only from support; a reply from the sender is a note.
  constraint support_request_events_shape check ((by_support and (status is not null or note <> '')) or (not by_support and status is null and note <> ''))
);
create index if not exists support_request_events_request_idx on public.support_request_events (request_id, id);

alter table public.support_requests enable row level security;
alter table public.support_request_events enable row level security;

-- The report must be the sender's own, in the sender's current company.
drop policy if exists support_requests_insert on public.support_requests;
create policy support_requests_insert on public.support_requests for insert to authenticated
  with check (
    sent_by = auth.uid() and company_id = auth_company_id()
    and exists (select 1 from public.feedback f where f.id = support_requests.feedback_id and f.company_id = support_requests.company_id and f.author_id = auth.uid())
  );
drop policy if exists support_requests_select on public.support_requests;
create policy support_requests_select on public.support_requests for select to authenticated
  using (company_id = auth_company_id() or is_vendor_super_admin());

-- Whether a request is in the caller's company. Read as the definer so the events policy does not depend on the
-- requests table's own policy. It answers only about a request the caller could read anyway (their company's, or any for
-- EloState support), so it cannot be used to learn which company another request belongs to (cross-exam round 50).
create or replace function public.rss_support_request_company(p_id uuid) returns uuid
  language sql stable security definer set search_path = public as $$
  select s.company_id from support_requests s where s.id = p_id and (s.company_id = auth_company_id() or is_vendor_super_admin())
$$;
revoke all on function public.rss_support_request_company(uuid) from public, anon;
grant execute on function public.rss_support_request_company(uuid) to authenticated;

drop policy if exists support_request_events_select on public.support_request_events;
create policy support_request_events_select on public.support_request_events for select to authenticated
  using (is_vendor_super_admin() or public.rss_support_request_company(request_id) = auth_company_id());
drop policy if exists support_request_events_insert on public.support_request_events;
create policy support_request_events_insert on public.support_request_events for insert to authenticated
  with check (
    by_id = auth.uid()
    and (
      (by_support and is_vendor_super_admin())
      or (not by_support and status is null
          and exists (select 1 from public.support_requests s where s.id = support_request_events.request_id and s.sent_by = auth.uid() and s.company_id = auth_company_id()))
    )
  );

-- Whether a report was sent to support. Read as the definer: the send policy reads feedback, so a feedback policy that
-- read support_requests under RLS would recurse.
-- Only EloState support gets a true from it (the one policy that calls it is support's), so nobody else can ask whether
-- another company's report was sent (cross-exam round 50).
create or replace function public.rss_feedback_sent_to_support(p_feedback uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select is_vendor_super_admin() and exists (select 1 from support_requests s where s.feedback_id = p_feedback)
$$;
revoke all on function public.rss_feedback_sent_to_support(uuid) from public, anon;
grant execute on function public.rss_feedback_sent_to_support(uuid) to authenticated;

-- EloState support reads a report only once its author sent it.
drop policy if exists "feedback - support reads sent" on public.feedback;
create policy "feedback - support reads sent" on public.feedback for select to authenticated
  using (is_vendor_super_admin() and public.rss_feedback_sent_to_support(feedback.id));

-- When a request was sent and when an entry was written are the server's clock, never the sender's: a request dated in
-- the future would sit at the top of the inbox and push real ones past its 500 (cross-exam round 50).
create or replace function public.rss_support_stamp_now() returns trigger
  language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'support_requests' then new.sent_at := now(); else new.at := now(); end if;
  return new;
end $$;
drop trigger if exists support_requests_stamp on public.support_requests;
create trigger support_requests_stamp before insert on public.support_requests for each row execute function public.rss_support_stamp_now();
drop trigger if exists support_request_events_stamp on public.support_request_events;
create trigger support_request_events_stamp before insert on public.support_request_events for each row execute function public.rss_support_stamp_now();

do $$
declare t text;
begin
  foreach t in array array['support_requests', 'support_request_events'] loop
    execute format('drop policy if exists mfa_required on public.%I', t);
    execute format('create policy mfa_required on public.%I as restrictive for all to authenticated using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()))', t);
  end loop;
end $$;

-- The support inbox: every sent report with its company's and sender's names and the latest status. Names come from
-- tables support cannot read directly, so this reads as the definer. Anyone but EloState support is refused (42501),
-- never answered with an empty list: an empty inbox would read as "no requests" to someone the database doesn't count
-- as support (cross-exam round 50).
-- answered_at is support's latest entry of any kind (a note counts), so a request answered with a note only is not
-- shown as unanswered (review round 50). A changed result shape needs the old function dropped first.
drop function if exists public.support_inbox();
create or replace function public.support_inbox() returns table (
  id uuid, sent_at timestamptz, company_name text, sender_name text, feedback_id uuid, kind text, title text, body text,
  page_path text, filed_at timestamptz, status text, status_at timestamptz, replies bigint, answered_at timestamptz,
  last_reply_at timestamptz
) language plpgsql stable security definer set search_path = public as $$
begin
  if not is_vendor_super_admin() then
    raise exception 'support inbox is for EloState support only' using errcode = '42501';
  end if;
  return query
  select s.id, s.sent_at, c.name, p.full_name, f.id, f.kind, f.title, f.body, f.page_path, f.created_at,
         st.status, st.at, (select count(*) from support_request_events e where e.request_id = s.id and not e.by_support),
         (select max(e.at) from support_request_events e where e.request_id = s.id and e.by_support),
         (select max(e.at) from support_request_events e where e.request_id = s.id and not e.by_support)
  from support_requests s
  join feedback f on f.id = s.feedback_id
  join companies c on c.id = s.company_id
  left join profiles p on p.id = s.sent_by
  left join lateral (select e.status, e.at from support_request_events e where e.request_id = s.id and e.status is not null order by e.id desc limit 1) st on true
  order by s.sent_at desc, s.id
  limit 500;
end $$;
revoke all on function public.support_inbox() from public, anon;
grant execute on function public.support_inbox() to authenticated;
