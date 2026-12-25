-- 0597 — a company's agent policy (Gong gap C-PLAT-03, "Gong Revenue Harness": a governance layer for agents that plan
-- and act, beyond each agent running as its creator). Re-runnable.
--
--   · company_agent_policies — what a company admin decides for every agent in the company: which action kinds agents
--     may not take at all (blocked_actions), and which always wait for the agent owner's approval before they act
--     (approval_actions), whatever the agent's own needs_approval says (0508). A kind is one of the agent actions
--     rss_valid_agent accepts (agentSchema.ts ActionZ; agentPolicy.ts holds the same list and a test holds the copies
--     together). A kind is never both blocked and waiting.
--   · Shape, as company_voice_practice_settings (0538): append-only, the latest row per company is the policy, a change
--     never overwrites one (§3.1). No row = no company limits: every agent acts as it did before this table existed.
--     A kind added to the agents later is allowed until an admin blocks it, so a new action never silently stops
--     agents the admin already allowed.
--   · Written through the admin's own client: the insert policy lets only an active company admin (admin_roles())
--     write their own company's row, as themselves. Read by the company's admins and Sales Coach managers (the people
--     who make agents, 0379's agents_select), so the agent editor can say what the policy refuses.
--   · Enforced in the one place actions run (agents.ts runAgent): a blocked action is skipped and recorded in words; a
--     waiting kind sends the run down 0508's approval path.
-- Erasure (§3.1.1): company configuration only — action kind names, who set them and when. No customer data, so no
-- erasure step reaches it.

create or replace function public.rss_agent_action_kinds_ok(p text[]) returns boolean
  language sql immutable set search_path = public as $$
  select p is not null
     and cardinality(p) <= 20
     and p <@ array['brief', 'notify', 'todo', 'webhook', 'playbook', 'fields', 'add_to_flow', 'set_category', 'on_demand']::text[]
     and cardinality(p) = (select count(distinct x) from unnest(p) x)
$$;

create table if not exists public.company_agent_policies (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  blocked_actions text[] not null default '{}'::text[],
  approval_actions text[] not null default '{}'::text[],
  set_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
-- The checks apart from the table (A12): a table left by an earlier partial run still gets them.
alter table public.company_agent_policies drop constraint if exists company_agent_policies_kinds;
alter table public.company_agent_policies add constraint company_agent_policies_kinds
  check (public.rss_agent_action_kinds_ok(blocked_actions) and public.rss_agent_action_kinds_ok(approval_actions));
alter table public.company_agent_policies drop constraint if exists company_agent_policies_apart;
alter table public.company_agent_policies add constraint company_agent_policies_apart
  check (not (blocked_actions && approval_actions));
create index if not exists company_agent_policies_company_idx on public.company_agent_policies (company_id, id desc);

alter table public.company_agent_policies enable row level security;
drop policy if exists company_agent_policies_select on public.company_agent_policies;
create policy company_agent_policies_select on public.company_agent_policies for select to authenticated
  using (company_id = auth_company_id() and is_sales_coach_manager());
drop policy if exists company_agent_policies_insert on public.company_agent_policies;
create policy company_agent_policies_insert on public.company_agent_policies for insert to authenticated
  with check (company_id = auth_company_id() and set_by = auth.uid()
              and exists (select 1 from profiles p where p.id = auth.uid() and p.role = any (admin_roles()) and p.status <> 'removed'));
-- Unverified sessions reach nothing (0309).
drop policy if exists mfa_required on public.company_agent_policies;
create policy mfa_required on public.company_agent_policies as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));

create or replace rule company_agent_policies_no_update as on update to public.company_agent_policies do instead nothing;
create or replace rule company_agent_policies_no_delete as on delete to public.company_agent_policies do instead nothing;
