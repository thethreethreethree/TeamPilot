-- 0444 — what was decided on a brief's suggested next steps (2026-12-06; Revenue R20a, docs/ELOSTATE-REVENUE-BUILD-PLAN
-- feature menu line 20; Gong F20.4 "AI-suggested deal updates, accepted or not"). Re-runnable.
--
--   · deal_step_decisions — one row per decision on one next step of one deal brief (0374): `added` (it became a to-do;
--     the to-do is named), `declined` (the person chose not to act on it) or `reopened` (a decline taken back). The
--     latest row for (brief_id, step) is the step's state (dealSteps.ts replaySteps); which decision may follow which is
--     that function's rule, checked by the route before it writes.
--     Before this, "Added" lived only in the browser: after a reload the same step offered "Add as to-do" again (a
--     duplicate to-do one click away), and a step the rep chose not to do left no trace for their manager.
--   · No text is stored — only the step's position in the brief. The step's words live in deal_briefs, which erasure
--     deletes (0374/0409); these rows then keep only that a decision was made, by whom and when (§3.1.1 point 3), so
--     erasure has nothing to remove here. That is also why brief_id has no foreign key: erasure deletes briefs, and a
--     key would block it. task_id has none either: a key's "on delete" action is an update, which the no-update rule
--     below would swallow; the insert policy instead proves the to-do is linked to this deal when the row is written.
--   · Seen by whoever can see the deal (prospects' RLS). Written through the caller's own client: their company, their
--     own id, a deal they can see, a brief of that deal they can see, and — for `added` — a to-do linked to that deal.
--   · Append-only: no update, no delete.

create table if not exists public.deal_step_decisions (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  prospect_id uuid not null references public.remote_prospects(id),
  brief_id bigint not null,
  step smallint not null check (step between 0 and 49),
  decision text not null check (decision in ('added', 'declined', 'reopened')),
  task_id uuid,
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  constraint deal_step_decisions_task check ((decision = 'added') = (task_id is not null))
);
create index if not exists deal_step_decisions_idx on public.deal_step_decisions (brief_id, step, id desc);
create index if not exists deal_step_decisions_deal_idx on public.deal_step_decisions (prospect_id, id desc);

alter table public.deal_step_decisions enable row level security;
drop policy if exists deal_step_decisions_select on public.deal_step_decisions;
create policy deal_step_decisions_select on public.deal_step_decisions for select to authenticated
  using (company_id = auth_company_id() and exists (select 1 from remote_prospects p where p.id = deal_step_decisions.prospect_id));
drop policy if exists deal_step_decisions_insert on public.deal_step_decisions;
create policy deal_step_decisions_insert on public.deal_step_decisions for insert to authenticated
  with check (
    company_id = auth_company_id()
    and actor_id = auth.uid()
    and exists (select 1 from remote_prospects p where p.id = deal_step_decisions.prospect_id and p.company_id = deal_step_decisions.company_id)
    and exists (select 1 from deal_briefs b where b.id = deal_step_decisions.brief_id and b.prospect_id = deal_step_decisions.prospect_id)
    and (decision <> 'added' or exists (
      select 1 from remote_prospect_tasks t where t.task_id = deal_step_decisions.task_id and t.prospect_id = deal_step_decisions.prospect_id))
  );
drop policy if exists mfa_required on public.deal_step_decisions;
create policy mfa_required on public.deal_step_decisions as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
create or replace rule deal_step_decisions_no_update as on update to public.deal_step_decisions do instead nothing;
create or replace rule deal_step_decisions_no_delete as on delete to public.deal_step_decisions do instead nothing;
