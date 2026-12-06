-- 0437 — a flow is readable wherever one of its enrolments is (Engage E27, 2026-12-06; follows 0436). Re-runnable.
--
-- Found while building 0436: an enrolment's steps are read from its flow through the caller's RLS (the enrolments
-- route's step actions, the step list, stats). 0377 showed a flow only to its owner (or everyone, for a company flow),
-- so a manager looking at a rep's enrolment in the rep's personal flow couldn't read its steps, and with 0436 a
-- teammate whose share was stopped would lose the steps of people they had already put through it — the step buttons
-- would fail with "Couldn't load this flow" though the screen promises those people keep going.
--
-- Now a flow can also be read by whoever can see an enrolment in it (engage_enrolments_select: the deal's own RLS).
-- That makes it readable, not usable: putting someone new into a flow needs a company flow, your own, or one shared
-- with you now — engage_enrolments_insert says so itself instead of leaning on the flow being visible. The flows
-- route lists only those usable flows.
--
-- No recursion: Postgres refuses a policy chain that comes back to a table it started from (by table, whatever the
-- command), and engage_flows_select now reads engage_enrolments — so the enrolment insert check can't read
-- engage_flows through RLS any more. It asks rss_flow_usable_by_me (security definer) instead, which states 0377/0436's
-- rule in one place: a flow of the caller's company that is a company flow, theirs, or shared with them now.
-- (0377's trigger still requires the flow to be live.)

create or replace function public.rss_flow_usable_by_me(p_flow uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from engage_flows f where f.id = p_flow and f.company_id = auth_company_id()
                   and (f.is_company or f.owner_id = auth.uid() or public.rss_flow_shared_with_me(f.id)))
$$;
revoke all on function public.rss_flow_usable_by_me(uuid) from public;
grant execute on function public.rss_flow_usable_by_me(uuid) to authenticated, service_role;

drop policy if exists engage_flows_select on public.engage_flows;
create policy engage_flows_select on public.engage_flows for select to authenticated
  using (company_id = auth_company_id() and (
    is_company or owner_id = auth.uid() or public.rss_flow_shared_with_me(id)
    or exists (select 1 from engage_enrolments e where e.flow_id = engage_flows.id)));

drop policy if exists engage_enrolments_insert on public.engage_enrolments;
create policy engage_enrolments_insert on public.engage_enrolments for insert to authenticated
  with check (company_id = auth_company_id() and created_by = auth.uid()
              and exists (select 1 from remote_prospects p where p.id = engage_enrolments.prospect_id)
              and exists (select 1 from contacts c where c.id = engage_enrolments.contact_id)
              and public.rss_flow_usable_by_me(engage_enrolments.flow_id));
