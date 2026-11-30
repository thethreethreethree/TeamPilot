-- 0421 — the objections customers raise on a call, and whether the rep handled each (2026-12-01; RSS plan Phase 18;
-- founder "Macro Mode Off.pdf" p.5 "Add a Objection Tracker … which ones are tripping the sales rep"; picker "AI read per
-- call"). Re-runnable.
--
-- After a phone/video sales call is transcribed, one AI read lists the customer's objections into a fixed set of types,
-- each with the transcript line it was said on and whether the rep handled it. Two append-only tables (§3.1):
--   call_objection_reads — that a call's transcript version WAS read: 'read' with how many objections, or 'unusable'
--                          (the answer couldn't be used). So "no objections" is never confused with "not read".
--   call_objections      — one row per objection: its type, the line (seq), handled or not.
-- No customer words are stored — the line number points into the transcript, which legal erasure (§3.1.1) handles; what
-- remains (a type and a yes/no) is a non-personal fact, like a score.
--
-- Written by the pipeline (service role) only: no insert policy. Read like the call itself: the row's call must be
-- readable by the caller (coaching_sessions' own RLS — the rep, managers over them, a hidden call hidden).
create table if not exists public.call_objection_reads (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  session_id uuid not null references public.coaching_sessions(id),
  rep_id uuid not null references public.profiles(id),
  transcript_version integer not null check (transcript_version >= 1),
  status text not null check (status in ('read', 'unusable')),
  objection_count integer not null default 0 check (objection_count between 0 and 30),
  created_at timestamptz not null default now(),
  constraint call_objection_reads_once unique (session_id, transcript_version)
);
create index if not exists call_objection_reads_company_idx on public.call_objection_reads (company_id, created_at);

create table if not exists public.call_objections (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  session_id uuid not null references public.coaching_sessions(id),
  rep_id uuid not null references public.profiles(id),
  transcript_version integer not null check (transcript_version >= 1),
  category text not null check (category in ('price', 'timing', 'has_provider', 'think_about_it', 'not_decision_maker', 'no_need', 'trust', 'other')),
  seq integer not null check (seq >= 0),
  handled boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists call_objections_session_idx on public.call_objections (session_id, transcript_version);
create index if not exists call_objections_company_idx on public.call_objections (company_id, category);

create or replace rule call_objection_reads_no_update as on update to public.call_objection_reads do instead nothing;
create or replace rule call_objection_reads_no_delete as on delete to public.call_objection_reads do instead nothing;
create or replace rule call_objections_no_update as on update to public.call_objections do instead nothing;
create or replace rule call_objections_no_delete as on delete to public.call_objections do instead nothing;

alter table public.call_objection_reads enable row level security;
alter table public.call_objections enable row level security;

drop policy if exists call_objection_reads_select on public.call_objection_reads;
create policy call_objection_reads_select on public.call_objection_reads for select to authenticated
  using (company_id = auth_company_id() and exists (select 1 from public.coaching_sessions s where s.id = call_objection_reads.session_id));
drop policy if exists call_objections_select on public.call_objections;
create policy call_objections_select on public.call_objections for select to authenticated
  using (company_id = auth_company_id() and exists (select 1 from public.coaching_sessions s where s.id = call_objections.session_id));

drop policy if exists mfa_required on public.call_objection_reads;
create policy mfa_required on public.call_objection_reads as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
drop policy if exists mfa_required on public.call_objections;
create policy mfa_required on public.call_objections as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));

drop policy if exists rss_not_hidden on public.call_objection_reads;
create policy rss_not_hidden on public.call_objection_reads as restrictive for select to authenticated
  using (session_id not in (select public.rss_hidden_calls_for_me()));
drop policy if exists rss_not_hidden on public.call_objections;
create policy rss_not_hidden on public.call_objections as restrictive for select to authenticated
  using (session_id not in (select public.rss_hidden_calls_for_me()));
