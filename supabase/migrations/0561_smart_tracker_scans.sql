-- 0561 — whether each call's smart-tracker read worked (2026-12-20; review of trackers and search). Re-runnable.
--
-- A smart tracker is heard by one AI read per call (0329). When that read failed (the AI answer unreadable, a read or a
-- write failed) or did not run (the §3.4 control month), it wrote nothing, and a call with no hit reads as "didn't say
-- it": the adoption rate fell and "doesn't mention" listed calls nobody had read. A row here records each full read's
-- outcome; the newest row for a call wins, so a later read that worked clears an earlier failure. A call with no row
-- (every call before this) counts as before.
--
-- Written by scanSmartTrackers (service role). Read by the adoption and search readers through the caller's client:
-- the same rule as tracker_hits (0276) — your own calls, or a manager's tree. Append-only. No customer words: ids and
-- one boolean.

create table if not exists public.smart_tracker_scans (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  session_id uuid not null references public.coaching_sessions(id),
  rep_id uuid not null,
  ok boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists smart_tracker_scans_session_idx on public.smart_tracker_scans (session_id, id desc);
create index if not exists smart_tracker_scans_company_idx on public.smart_tracker_scans (company_id, created_at desc);
create or replace rule smart_tracker_scans_no_update as on update to public.smart_tracker_scans do instead nothing;
create or replace rule smart_tracker_scans_no_delete as on delete to public.smart_tracker_scans do instead nothing;
alter table public.smart_tracker_scans enable row level security;
revoke all on public.smart_tracker_scans from public, anon;
grant select on public.smart_tracker_scans to authenticated;
grant select, insert on public.smart_tracker_scans to service_role;

drop policy if exists smart_tracker_scans_select on public.smart_tracker_scans;
create policy smart_tracker_scans_select on public.smart_tracker_scans for select to authenticated
  using (company_id = auth_company_id() and (rep_id = auth.uid() or (is_sales_coach_manager() and rss_tree_allows(rep_id))));
drop policy if exists mfa_required on public.smart_tracker_scans;
create policy mfa_required on public.smart_tracker_scans as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
