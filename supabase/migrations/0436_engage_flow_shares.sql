-- 0436 — sharing a personal flow (Engage E27, 2026-12-06; Gong ledger F24.6 "Sharing a personal flow"). Re-runnable.
--
-- A personal flow (0377) is seen only by its owner. Its owner can now share it with a teammate in the same company:
-- the teammate sees it in their flow list and can put their own deals' contacts through it by hand (0377's enrolment
-- insert policy only asks that the flow be visible, and 0377's trigger that it be live and in the company). Only the
-- owner shares or stops sharing; the teammate can't retire it (0377's update policy is unchanged).
--
-- engage_flow_shares is append-only (§3.1): each row says "shared" or "stopped sharing" for one flow × teammate, the
-- latest row per pair wins (engage_flow_shares_current). Stopping sharing takes the flow off the teammate's list;
-- people they already put through it keep going (an enrolment never depends on who can see the flow later — the same
-- as retiring a flow).
--
-- Agents keep 0432's rule (canUseFlow: a company flow or the agent owner's own): an agent runs for a whole company,
-- and a share is one person's permission, so a shared flow is not offered to agents.
--
-- engage_flows_select reads shares through rss_flow_shared_with_me (security definer), so the two policies don't
-- recurse: the shares insert policy reads engage_flows, and engage_flows_select would otherwise read the shares.
-- No customer data here — flow and user ids only — so erasure (§3.1.1) has nothing to remove.

create table if not exists public.engage_flow_shares (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  flow_id uuid not null references public.engage_flows(id),
  user_id uuid not null references public.profiles(id),
  shared boolean not null,
  shared_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  constraint engage_flow_shares_not_self check (user_id <> shared_by)
);
create index if not exists engage_flow_shares_idx on public.engage_flow_shares (flow_id, user_id, id desc);
create index if not exists engage_flow_shares_user_idx on public.engage_flow_shares (user_id);

-- The flow is a live personal flow of the person sharing, and the teammate is in the same company.
create or replace function public.rss_flow_share_valid() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from engage_flows f where f.id = new.flow_id and f.company_id = new.company_id
                   and f.owner_id = new.shared_by and not f.is_company and f.retired_at is null)
     or not exists (select 1 from profiles p where p.id = new.user_id and p.company_id = new.company_id) then
    raise exception 'only a live personal flow''s owner can share it, and only with someone in the same company';
  end if;
  return new;
end $$;
drop trigger if exists rss_flow_share_valid on public.engage_flow_shares;
create trigger rss_flow_share_valid before insert on public.engage_flow_shares for each row execute function public.rss_flow_share_valid();

create or replace view public.engage_flow_shares_current with (security_invoker = true) as
select distinct on (s.flow_id, s.user_id) s.flow_id, s.user_id, s.company_id, s.shared, s.shared_by, s.created_at
from engage_flow_shares s order by s.flow_id, s.user_id, s.id desc;
grant select on public.engage_flow_shares_current to authenticated, service_role;

-- Whether the flow is shared with the caller right now (the latest row for the pair says shared).
create or replace function public.rss_flow_shared_with_me(p_flow uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce((select s.shared from engage_flow_shares s
                   where s.flow_id = p_flow and s.user_id = auth.uid() order by s.id desc limit 1), false)
$$;
revoke all on function public.rss_flow_shared_with_me(uuid) from public;
grant execute on function public.rss_flow_shared_with_me(uuid) to authenticated, service_role;

alter table public.engage_flow_shares enable row level security;
drop policy if exists engage_flow_shares_select on public.engage_flow_shares;
create policy engage_flow_shares_select on public.engage_flow_shares for select to authenticated
  using (company_id = auth_company_id() and (user_id = auth.uid() or shared_by = auth.uid()));
drop policy if exists engage_flow_shares_insert on public.engage_flow_shares;
create policy engage_flow_shares_insert on public.engage_flow_shares for insert to authenticated
  with check (company_id = auth_company_id() and shared_by = auth.uid()
              and exists (select 1 from engage_flows f where f.id = engage_flow_shares.flow_id
                            and f.owner_id = auth.uid() and not f.is_company and f.retired_at is null));
drop policy if exists mfa_required on public.engage_flow_shares;
create policy mfa_required on public.engage_flow_shares as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
create or replace rule engage_flow_shares_no_update as on update to public.engage_flow_shares do instead nothing;
create or replace rule engage_flow_shares_no_delete as on delete to public.engage_flow_shares do instead nothing;

-- 0377's select policy, plus: a personal flow shared with the caller.
drop policy if exists engage_flows_select on public.engage_flows;
create policy engage_flows_select on public.engage_flows for select to authenticated
  using (company_id = auth_company_id() and (is_company or owner_id = auth.uid() or public.rss_flow_shared_with_me(id)));
