-- 0567 — a write that must happen once is claimed first (2026-12-21; review of the per-call Remote Sales routes).
-- Re-runnable. 0554's pattern.
--
-- Two routes create tasks and only afterwards record that they did, so two saves at once both created them:
--   * checklist_review — POST /api/coach/remote/:id/brief/review turns a call's Next Meeting checklist into tasks, then
--     writes the once-per-brief review row (0304's unique index). Two tabs, or a slow network and a second click, made
--     every task twice; the review table is append-only (0303), so it can't be written first and filled in after.
--   * callback_task — POST /api/coach/remote/:id/callbacks makes one task for a promised callback, then links it
--     (callback_tasks_once). The rep and a manager clicking together made two tasks, and the losing link was only logged.
-- A row here is claimed BEFORE the task is made; the primary key lets one request win each (scope, key). The route
-- releases its claim when it made nothing, so the person can try again.
--
-- `key` holds ids only (a brief id; a follow-through id and an item index), never a customer's words, and no foreign
-- key: legal erasure deletes briefs (0316/0369), and a reference here would stop it. Service role only (no policies,
-- so no mfa_required: 0309 applies to tables that grant access).

create table if not exists public.once_claims (
  scope text not null check (scope in ('checklist_review', 'callback_task')),
  key text not null check (length(key) between 1 and 200),
  company_id uuid not null references public.companies(id),
  created_at timestamptz not null default now(),
  primary key (scope, key)
);
create index if not exists once_claims_company_idx on public.once_claims (company_id, created_at desc);
drop rule if exists once_claims_no_update on public.once_claims;
create rule once_claims_no_update as on update to public.once_claims do instead nothing;
alter table public.once_claims enable row level security;
revoke all on public.once_claims from public, anon, authenticated;
grant select, insert, delete on public.once_claims to service_role;
