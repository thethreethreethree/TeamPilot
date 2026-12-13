-- 0508 — an agent can wait for its owner's approval before it acts (Gong gap C-AI-26: "human approval of agent output
-- (refine or approve)"). Re-runnable.
--
--   · agents.needs_approval — set when the agent is made, never changed after (0379's guard: only enabled and
--     retired_at change). Default false: every saved agent acts as before.
--   · A run of such an agent acts on nothing: it is recorded (agent_runs, as now) with what it would do and
--     skipped = 'Waiting for approval', and its owner is told.
--   · agent_run_decisions — append-only (§3.1): the owner's decision on one waiting run, once ('approve' or 'decline'),
--     by the agent's owner. Approving runs the actions then, recorded as a new run that names the run it approves
--     (agent_runs.approves_run). Read by the company's managers, like agent_runs; written through the owner's own client.

alter table public.agents add column if not exists needs_approval boolean not null default false;
alter table public.agent_runs add column if not exists approves_run bigint references public.agent_runs(id);
create unique index if not exists agent_runs_approves_once on public.agent_runs (approves_run) where approves_run is not null;

create table if not exists public.agent_run_decisions (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  run_id bigint not null references public.agent_runs(id),
  decision text not null check (decision in ('approve', 'decline')),
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  constraint agent_run_decisions_once unique (run_id)
);
create index if not exists agent_run_decisions_company_idx on public.agent_run_decisions (company_id);
alter table public.agent_run_decisions enable row level security;

-- A decision is the waiting run's agent's owner's, on a run of their company that is waiting. Read as the definer: the
-- decider can't read agent_runs' owner through their own policy chain in one check; this answers only yes or no.
create or replace function public.rss_run_awaits_owner(p_run bigint) returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from agent_runs r join agents a on a.id = r.agent_id
                  where r.id = p_run and r.company_id = auth_company_id() and r.test = false
                    and r.skipped = 'Waiting for approval' and a.owner_id = auth.uid() and a.retired_at is null)
$$;
revoke all on function public.rss_run_awaits_owner(bigint) from public, anon;
grant execute on function public.rss_run_awaits_owner(bigint) to authenticated, service_role;

drop policy if exists agent_run_decisions_select on public.agent_run_decisions;
create policy agent_run_decisions_select on public.agent_run_decisions for select to authenticated
  using (company_id = auth_company_id() and is_sales_coach_manager());
drop policy if exists agent_run_decisions_insert on public.agent_run_decisions;
create policy agent_run_decisions_insert on public.agent_run_decisions for insert to authenticated
  with check (company_id = auth_company_id() and actor_id = auth.uid() and is_sales_coach_manager()
              and public.rss_run_awaits_owner(run_id));
drop policy if exists mfa_required on public.agent_run_decisions;
create policy mfa_required on public.agent_run_decisions as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));

create or replace rule agent_run_decisions_no_update as on update to public.agent_run_decisions do instead nothing;
create or replace rule agent_run_decisions_no_delete as on delete to public.agent_run_decisions do instead nothing;
