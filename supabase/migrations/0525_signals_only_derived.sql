-- 0525 — the Understanding Gate's evidence (§3.2) can only be derived, never hand-made (review 2026-12-14). Re-runnable.
--
-- The gate counts signals linked to a problem, but "signals - all" (0002) let any member INSERT a signal with any
-- kind, source and payload, and derive_signals_for_event (SECURITY INVOKER, EXECUTE granted to every role) could be
-- called by RPC on an event the member hand-made earlier. Either way a member could manufacture the evidence that
-- lets a problem surface.
--
-- 1. derive_signals_for_event, for a member session, only derives from an event created in the CURRENT transaction
--    (created_at = now(): created_at is the transaction start of the insert that made it). That is exactly how its 11
--    trigger callers and close_topic use it: they insert the event and derive in the same transaction. Server and
--    SECURITY DEFINER callers are not held to it. It sets a transaction-local flag around its own insert.
-- 2. A BEFORE INSERT trigger on signals refuses a member-session insert unless that flag is set, so the only member
--    path to a signal is the derivation above.
-- 3. problem_signals may only link a signal of the problem's own company (the FK check ignores RLS, so a foreign
--    signal id was accepted).
-- Kept: signals stay readable to the company; update/delete are already no-op rules (0002).

create or replace function derive_signals_for_event(p_event_id uuid)
returns setof uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_event   record;
  v_rule    record;
  v_source  text;
  v_signal  uuid;
  v_match   text[];
  v_key     text;
  v_value   text;
  v_member  boolean := current_user in ('authenticated', 'anon');
begin
  select * into v_event from events where id = p_event_id;
  if not found then return; end if;

  if v_member and v_event.created_at <> now() then
    raise exception 'signals derive only from an event written in this same step';
  end if;

  for v_rule in
    select * from signal_sources
    where event_kind = v_event.kind
      and enabled = true
      and (predicate is null or v_event.payload @> predicate)
  loop
    v_source := v_rule.source_template;
    for v_match in
      select regexp_matches(v_source, '\$\{payload\.([a-zA-Z0-9_]+)\}', 'g')
    loop
      v_key   := v_match[1];
      v_value := v_event.payload ->> v_key;
      v_source := replace(v_source, '${payload.' || v_key || '}', coalesce(v_value, 'unknown'));
    end loop;

    perform set_config('app.signal_derivation', 'on', true);
    insert into signals (company_id, kind, source, payload, observed_at)
      values (v_event.company_id, v_rule.signal_kind, v_source, v_event.payload, v_event.occurred_at)
      returning id into v_signal;
    perform set_config('app.signal_derivation', '', true);
    return next v_signal;
  end loop;
  return;
end;
$$;

create or replace function public.guard_signals_derived_only()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon')
     and coalesce(current_setting('app.signal_derivation', true), '') <> 'on' then
    raise exception 'signals are derived from events, not written directly';
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_guard_signals_derived_only on public.signals;
create trigger trg_guard_signals_derived_only
  before insert on public.signals
  for each row execute function public.guard_signals_derived_only();

drop policy if exists "problem_signals - all" on problem_signals;
create policy "problem_signals - all" on problem_signals
  for all
  using (
    exists (select 1 from problems p where p.id = problem_signals.problem_id and p.company_id = auth_company_id())
  )
  with check (
    exists (select 1 from problems p where p.id = problem_signals.problem_id and p.company_id = auth_company_id())
    and exists (select 1 from signals s where s.id = problem_signals.signal_id and s.company_id = auth_company_id())
  );
