-- 0415 — feedback given in person, marked on a call (2026-11-30; RSS plan Phase 14a; Gong F16.3; founder picker
-- "Coaching gaps").
-- Re-runnable.
--
-- A manager who coached a rep face to face (a 1:1, a ride-along) says so on the call, so that coaching counts like a
-- comment does. call_feedback_marks is append-only (§3.1): a mark, or taking it back, is a new row (withdrawn = true);
-- the latest row per call and manager decides. It holds no text — no call words, no customer details — so legal
-- erasure (§3.1.1) has nothing to reach here, like the points ledger.
--
-- Who may write: a Sales Coach manager the reporting tree allows over the call's rep, never on their own call, as
-- themselves (the insert policy checks each). Who may read: the rep, the manager who marked, and managers over the rep.
-- A call hidden by a company phrase (0337) hides its marks too.
create table if not exists public.call_feedback_marks (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  session_id uuid not null references public.coaching_sessions(id),
  rep_id uuid not null references public.profiles(id),
  manager_id uuid not null references public.profiles(id),
  withdrawn boolean not null default false,
  created_at timestamptz not null default now(),
  constraint call_feedback_marks_not_own check (rep_id <> manager_id)
);
create index if not exists call_feedback_marks_session_idx on public.call_feedback_marks (company_id, session_id, id);
create index if not exists call_feedback_marks_manager_idx on public.call_feedback_marks (company_id, manager_id, created_at);
create or replace rule call_feedback_marks_no_update as on update to public.call_feedback_marks do instead nothing;
create or replace rule call_feedback_marks_no_delete as on delete to public.call_feedback_marks do instead nothing;
alter table public.call_feedback_marks enable row level security;

drop policy if exists call_feedback_marks_select on public.call_feedback_marks;
create policy call_feedback_marks_select on public.call_feedback_marks for select to authenticated
  using (
    company_id = auth_company_id()
    and (rep_id = auth.uid() or manager_id = auth.uid() or (is_sales_coach_manager() and rss_tree_allows(rep_id)))
  );

drop policy if exists call_feedback_marks_insert on public.call_feedback_marks;
create policy call_feedback_marks_insert on public.call_feedback_marks for insert to authenticated
  with check (
    company_id = auth_company_id()
    and manager_id = auth.uid()
    and rep_id <> auth.uid()
    and is_sales_coach_manager()
    and rss_tree_allows(rep_id)
    and exists (
      select 1 from public.coaching_sessions s
      where s.id = session_id and s.company_id = auth_company_id() and s.agent_id = rep_id
    )
  );

drop policy if exists mfa_required on public.call_feedback_marks;
create policy mfa_required on public.call_feedback_marks as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));

drop policy if exists rss_not_hidden on public.call_feedback_marks;
create policy rss_not_hidden on public.call_feedback_marks as restrictive for select to authenticated
  using (not public.rss_call_hidden_from_me(session_id));
