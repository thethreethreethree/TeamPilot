-- 0457 — an admin moves a deal to another rep (2026-12-08; Revenue plan R13, founder picker "Move whole deal";
-- Gong F26.3 admin reassign; design docs/audits/2026-12-08-deal-move-design.md). Re-runnable.
--
-- THE RULE. A deal's rep was fixed at creation (remote_prospects.rep_id, no-update rule), so a leaver's deals, steps
-- and to-dos stayed with them. Now a move is an EVENT (§3.1): deal_rep_moves is append-only, and a deal's current rep
-- is DERIVED — the latest move's to_rep, else the rep who opened it. remote_prospects.rep_id is never edited; it stays
-- the opener. One function (rss_deal_rep) gives the current rep to every rule and to the view (§2.2), so visibility,
-- boards, forecasts, risk, agents and the API all follow the move at once.
--
-- WHAT MOVES. Open to-dos linked to the deal and assigned to the old rep are reassigned to the new rep. A split naming
-- the old rep is re-recorded with the new rep in their place (a split must include the deal's rep, 0410). Flow
-- enrolments keep rep_id as "enrolled under"; who works a step is the deal's current rep (read in the app). Past calls
-- stay the old rep's: coaching_sessions.agent_id is untouched, and calls already linked stay linked.
--
-- WHAT DOESN'T. Past warning snapshots (deal_warning_snapshots.rep_id) belong to the rep of that night.
--
-- WHO. rss_move_deal runs as the signed-in caller and refuses anyone but a company admin whose tree allows both reps.

-- 1. The record of moves: ids only, so erasure has nothing to remove here (prospect erasure keeps the deal row).
create table if not exists public.deal_rep_moves (
  id          bigint generated always as identity primary key,
  company_id  uuid not null references public.companies(id),
  prospect_id uuid not null references public.remote_prospects(id),
  from_rep    uuid not null references public.profiles(id),
  to_rep      uuid not null references public.profiles(id),
  moved_by    uuid not null references public.profiles(id),
  todos_moved integer not null default 0 check (todos_moved >= 0),
  created_at  timestamptz not null default now(),
  constraint deal_rep_moves_changes check (from_rep <> to_rep)
);
create index if not exists deal_rep_moves_deal_idx on public.deal_rep_moves (prospect_id, id desc);
alter table public.deal_rep_moves enable row level security;

-- The deal's current rep: the latest move's to_rep, else the opener the caller passes (remote_prospects.rep_id of the
-- same row). Taking the opener as an argument means the function never reads remote_prospects: a policy evaluating a
-- row being inserted (not yet visible to a query) still gets its rep, and nothing recurses into remote_prospects' RLS.
-- SECURITY DEFINER so it reads moves past their own RLS (which itself asks whether the deal is visible).
create or replace function public.rss_deal_rep(p_id uuid, p_opener uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce((select m.to_rep from deal_rep_moves m where m.prospect_id = p_id order by m.id desc limit 1), p_opener);
$$;
revoke all on function public.rss_deal_rep(uuid, uuid) from public, anon;
grant execute on function public.rss_deal_rep(uuid, uuid) to authenticated, service_role;

-- Whoever can see the deal sees its moves.
drop policy if exists deal_rep_moves_select on public.deal_rep_moves;
create policy deal_rep_moves_select on public.deal_rep_moves for select to authenticated using (
  company_id = auth_company_id() and exists (select 1 from remote_prospects p where p.id = deal_rep_moves.prospect_id));
drop policy if exists mfa_required on public.deal_rep_moves;
create policy mfa_required on public.deal_rep_moves as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
create or replace rule deal_rep_moves_no_update as on update to public.deal_rep_moves do instead nothing;
create or replace rule deal_rep_moves_no_delete as on delete to public.deal_rep_moves do instead nothing;
revoke all on public.deal_rep_moves from anon;
grant select on public.deal_rep_moves to authenticated;
grant select, insert on public.deal_rep_moves to service_role;

-- 2. Every rule that read the deal's rep reads the current one.
drop policy if exists rmm_prospects_select on public.remote_prospects;
create policy rmm_prospects_select on public.remote_prospects for select to authenticated
  using (company_id = auth_company_id() and (public.rss_deal_rep(id, rep_id) = auth.uid() or (is_sales_coach_manager() and rss_tree_allows(public.rss_deal_rep(id, rep_id)))));

drop policy if exists rmm_pcalls_insert on public.remote_prospect_calls;
create policy rmm_pcalls_insert on public.remote_prospect_calls for insert to authenticated
  with check (company_id = auth_company_id() and linked_by = auth.uid() and exists (
    select 1 from remote_prospects p join coaching_sessions s on s.id = remote_prospect_calls.session_id
    where p.id = remote_prospect_calls.prospect_id and s.company_id = auth_company_id() and s.agent_id = public.rss_deal_rep(p.id, p.rep_id)));

drop policy if exists deal_splits_insert on public.deal_splits;
create policy deal_splits_insert on public.deal_splits for insert to authenticated
  with check (company_id = auth_company_id() and set_by = auth.uid() and exists (
    select 1 from remote_prospects p
    where p.id = deal_splits.prospect_id and p.company_id = auth_company_id()
      and (public.rss_deal_rep(p.id, p.rep_id) = auth.uid() or (is_sales_coach_manager() and rss_tree_allows(public.rss_deal_rep(p.id, p.rep_id))))));

drop policy if exists deal_element_notes_insert on public.deal_element_notes;
create policy deal_element_notes_insert on public.deal_element_notes for insert to authenticated
  with check (company_id = auth_company_id() and actor_id = auth.uid() and action = any (array['write', 'clear', 'validate'])
    and exists (select 1 from deal_playbooks b where b.id = deal_element_notes.playbook_id and b.company_id = auth_company_id())
    and exists (select 1 from remote_prospects p where p.id = deal_element_notes.prospect_id)
    and (action <> 'validate' or exists (
      select 1 from remote_prospects p where p.id = deal_element_notes.prospect_id
        and (public.rss_deal_rep(p.id, p.rep_id) = auth.uid() or (is_sales_coach_manager() and rss_tree_allows(public.rss_deal_rep(p.id, p.rep_id)))))));

-- The view every board, forecast and API reads: rep_id is the current rep (same column, same type).
create or replace view public.remote_prospects_current with (security_invoker = true) as
SELECT id,
    company_id,
    public.rss_deal_rep(p.id, p.rep_id) AS rep_id,
    created_at,
    ( SELECT e.value ->> 'text'::text
           FROM remote_prospect_events e
          WHERE e.prospect_id = p.id AND e.kind = 'name'::text
          ORDER BY e.id DESC
         LIMIT 1) AS name,
    ( SELECT e.value ->> 'text'::text
           FROM remote_prospect_events e
          WHERE e.prospect_id = p.id AND e.kind = 'organization'::text
          ORDER BY e.id DESC
         LIMIT 1) AS organization,
    COALESCE(( SELECT e.value ->> 'status'::text
           FROM remote_prospect_events e
          WHERE e.prospect_id = p.id AND e.kind = 'stage'::text
          ORDER BY e.id DESC
         LIMIT 1), 'open'::text) AS status,
    ( SELECT rss_stage_label_now(p.company_id, e.value ->> 'label'::text, e.created_at) AS rss_stage_label_now
           FROM remote_prospect_events e
          WHERE e.prospect_id = p.id AND e.kind = 'stage'::text
          ORDER BY e.id DESC
         LIMIT 1) AS stage_label,
    ( SELECT (e.value ->> 'amount'::text)::numeric AS "numeric"
           FROM remote_prospect_events e
          WHERE e.prospect_id = p.id AND e.kind = 'amount'::text
          ORDER BY e.id DESC
         LIMIT 1) AS amount,
    ( SELECT e.value ->> 'date'::text
           FROM remote_prospect_events e
          WHERE e.prospect_id = p.id AND e.kind = 'next_call'::text
          ORDER BY e.id DESC
         LIMIT 1) AS next_call_date,
    ( SELECT max(s.started_at) AS max
           FROM remote_prospect_calls c
             JOIN coaching_sessions s ON s.id = c.session_id
          WHERE c.prospect_id = p.id) AS last_call_at,
    ( SELECT count(*) AS count
           FROM remote_prospect_calls c
          WHERE c.prospect_id = p.id) AS call_count,
    ( SELECT e.value ->> 'text'::text
           FROM remote_prospect_events e
          WHERE e.prospect_id = p.id AND e.kind = 'source'::text
          ORDER BY e.id DESC
         LIMIT 1) AS source,
    ( SELECT e.value ->> 'date'::text
           FROM remote_prospect_events e
          WHERE e.prospect_id = p.id AND e.kind = 'close_date'::text
          ORDER BY e.id DESC
         LIMIT 1) AS close_date,
    ( SELECT e.value ->> 'time'::text
           FROM remote_prospect_events e
          WHERE e.prospect_id = p.id AND e.kind = 'next_call'::text
          ORDER BY e.id DESC
         LIMIT 1) AS next_call_time,
    ( SELECT NULLIF(e.value ->> 'account_id'::text, ''::text)::uuid AS "nullif"
           FROM remote_prospect_events e
          WHERE e.prospect_id = p.id AND e.kind = 'account'::text
          ORDER BY e.id DESC
         LIMIT 1) AS account_id,
    ( SELECT max(a.occurred_at) AS max
           FROM deal_activities a
          WHERE a.prospect_id = p.id AND (a.kind = ANY (ARRAY['email_received'::text, 'message_received'::text, 'meeting_held'::text]))) AS last_reply_at,
    ( SELECT max(a.occurred_at) AS max
           FROM deal_activities a
          WHERE a.prospect_id = p.id AND a.kind = 'meeting_held'::text) AS last_meeting_at
   FROM remote_prospects p;
grant select on public.remote_prospects_current to authenticated, service_role;

-- 3. The three triggers that read the deal's rep read the current one (each otherwise unchanged from its last migration).
CREATE OR REPLACE FUNCTION public.rss_enrolment_consistent()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not exists (select 1 from remote_prospects p where p.id = new.prospect_id and p.company_id = new.company_id and public.rss_deal_rep(p.id, p.rep_id) = new.rep_id)
     or not exists (select 1 from contacts c where c.id = new.contact_id and c.company_id = new.company_id)
     or not exists (select 1 from engage_flows f where f.id = new.flow_id and f.company_id = new.company_id and f.retired_at is null) then
    raise exception 'enrolment must be the deal''s rep, a live flow and a contact of the same company';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.rss_webhook_on_deal_stage()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  prev record;
  rep uuid;
begin
  if new.kind <> 'stage' then
    return new;
  end if;
  begin
    if not exists (select 1 from webhook_endpoints e where e.company_id = new.company_id and e.active and 'deal.stage_changed' = any (e.events)) then
      return new;
    end if;
    select ev.value, ev.created_at into prev from remote_prospect_events ev
      where ev.prospect_id = new.prospect_id and ev.kind = 'stage' and ev.id < new.id
      order by ev.id desc limit 1;
    -- Saved again unchanged is not a change: same status and the same stage (by key, so a renamed stage is the same one).
    if prev.value is not null and (prev.value ->> 'status') is not distinct from (new.value ->> 'status')
       and rss_stage_key(new.company_id, prev.value ->> 'label', prev.created_at)
           is not distinct from rss_stage_key(new.company_id, new.value ->> 'label', new.created_at) then
      return new;
    end if;
    select public.rss_deal_rep(p.id, p.rep_id) into rep from remote_prospects p where p.id = new.prospect_id;
    perform rss_webhook_enqueue(new.company_id, 'deal.stage_changed', jsonb_build_object(
      'dealId', new.prospect_id, 'repId', rep,
      'status', new.value ->> 'status', 'stage', nullif(new.value ->> 'label', ''),
      'fromStatus', prev.value ->> 'status',
      'fromStage', nullif(rss_stage_label_now(new.company_id, prev.value ->> 'label', prev.created_at), ''),
      'changedBy', new.actor_id, 'changedAt', new.created_at));
  exception when others then
    raise warning 'rss_webhook_on_deal_stage skipped for deal %: %', new.prospect_id, sqlerrm;
  end;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.rss_check_deal_split()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  rep uuid;
  total integer := 0;
  n integer := 0;
  users uuid[] := '{}';
  e jsonb;
  u uuid;
  pct integer;
begin
  -- A signed-in caller may only write their own company's split, refused BEFORE anything is read (review 2026-11-28:
  -- this trigger runs ahead of the insert policy with definer rights, so its messages must not describe another
  -- company's deals or people). The service role (current_user not authenticated/anon) passes.
  if current_user in ('authenticated', 'anon') and new.company_id is distinct from auth_company_id() then
    raise exception 'deal split: not your company' using errcode = '42501';
  end if;
  select public.rss_deal_rep(p.id, p.rep_id) into rep from remote_prospects p where p.id = new.prospect_id and p.company_id = new.company_id;
  if rep is null then
    raise exception 'deal split: the deal is not in this company' using errcode = '23514';
  end if;
  for e in select * from jsonb_array_elements(new.shares) loop
    if jsonb_typeof(e) <> 'object' or coalesce(e ->> 'user_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(e ->> 'pct', '') !~ '^[0-9]{1,3}$' then
      raise exception 'deal split: each share is {user_id, pct}' using errcode = '23514';
    end if;
    u := (e ->> 'user_id')::uuid;
    pct := (e ->> 'pct')::integer;
    if pct < 1 or pct > 100 then
      raise exception 'deal split: a share is 1 to 100 percent' using errcode = '23514';
    end if;
    if u = any (users) then
      raise exception 'deal split: a person appears twice' using errcode = '23514';
    end if;
    if not exists (select 1 from profiles pr where pr.id = u and pr.company_id = new.company_id and coalesce(pr.status, 'active') <> 'removed') then
      raise exception 'deal split: everyone must be a current member of the deal''s company' using errcode = '23514';
    end if;
    users := users || u;
    total := total + pct;
    n := n + 1;
  end loop;
  if total <> 100 then
    raise exception 'deal split: shares must add up to 100' using errcode = '23514';
  end if;
  if not (rep = any (users)) then
    raise exception 'deal split: the deal''s rep is always one of the owners' using errcode = '23514';
  end if;
  return new;
end $function$;

-- 4. The move, run AS the signed-in admin (so the to-dos it reassigns are recorded as their change, by tasks' own
-- event trigger, and the tree check is theirs). All or nothing.
drop function if exists public.rss_move_deal(uuid, uuid, uuid, uuid);
create or replace function public.rss_move_deal(p_prospect uuid, p_to uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_company uuid := auth_company_id();
  v_opener uuid;
  v_from uuid;
  v_name text;
  v_split jsonb;
  v_new jsonb := '[]'::jsonb;
  v_to_pct integer := 0;
  e jsonb;
  n integer := 0;
begin
  -- Who: a company admin (an admin role or Sales Coach admin), signed in with MFA where the company needs it.
  if v_me is null or v_company is null or not (select public.rss_mfa_ok()) or not exists (
       select 1 from profiles pr where pr.id = v_me and pr.company_id = v_company and coalesce(pr.status, 'active') <> 'removed'
         and (pr.role = any (public.admin_roles()) or pr.sales_coach_role = 'admin')) then
    raise exception 'move deal: only a company admin can move a deal' using errcode = '42501';
  end if;
  -- Serialise moves of one deal, so two admins can't both move it "from" the same rep.
  select p.rep_id into v_opener from remote_prospects p where p.id = p_prospect and p.company_id = v_company for update;
  if not found then
    raise exception 'move deal: the deal is not in this company' using errcode = '23514';
  end if;
  v_from := public.rss_deal_rep(p_prospect, v_opener);
  if not exists (select 1 from profiles pr where pr.id = p_to and pr.company_id = v_company and coalesce(pr.status, 'active') <> 'removed') then
    raise exception 'move deal: the new rep must be a current member of the company' using errcode = '23514';
  end if;
  if v_from = p_to then
    raise exception 'move deal: they are already the deal''s rep' using errcode = '23514';
  end if;
  -- Within the admin's reporting tree: both the rep it leaves and the rep it goes to.
  if not (rss_tree_allows(v_from) and rss_tree_allows(p_to)) then
    raise exception 'move deal: both reps must be in your team' using errcode = '42501';
  end if;

  -- Open to-dos on this deal that were the old rep's become the new rep's.
  select full_name into v_name from profiles where id = p_to;
  update tasks t set assignee_user_id = p_to, assignee = v_name
   where t.company_id = v_company and t.assignee_user_id = v_from and t.deleted_at is null
     and coalesce(t.status, 'To Do') not in ('Completed', 'Cancelled')
     and exists (select 1 from remote_prospect_tasks l where l.task_id = t.id and l.prospect_id = p_prospect);
  get diagnostics n = row_count;

  insert into deal_rep_moves (company_id, prospect_id, from_rep, to_rep, moved_by, todos_moved)
  values (v_company, p_prospect, v_from, p_to, v_me, n);

  -- A split naming the old rep is re-recorded with the new rep in their place (merged if already on it), so the
  -- split still includes the deal's rep and the old rep's share follows the deal.
  select s.shares into v_split from deal_splits s where s.prospect_id = p_prospect order by s.id desc limit 1;
  if v_split is not null and exists (select 1 from jsonb_array_elements(v_split) x where (x ->> 'user_id')::uuid = v_from) then
    for e in select * from jsonb_array_elements(v_split) loop
      if (e ->> 'user_id')::uuid in (v_from, p_to) then
        v_to_pct := v_to_pct + (e ->> 'pct')::integer;
      else
        v_new := v_new || jsonb_build_array(e);
      end if;
    end loop;
    v_new := jsonb_build_array(jsonb_build_object('user_id', p_to, 'pct', v_to_pct)) || v_new;
    insert into deal_splits (company_id, prospect_id, shares, set_by) values (v_company, p_prospect, v_new, v_me);
  end if;
  return n;
end $$;
revoke all on function public.rss_move_deal(uuid, uuid) from public, anon;
grant execute on function public.rss_move_deal(uuid, uuid) to authenticated;
