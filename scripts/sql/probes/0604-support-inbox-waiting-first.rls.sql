-- scripts/sql/probes/0604-support-inbox-waiting-first.rls.sql
--
-- 0604's inbox order, exercised as EloState support on a fresh database (cross-exam round 51). 501 requests, all
-- answered; the OLDEST one's sender then writes again. Before 0604 the inbox kept the newest 500 by when they were sent,
-- so that request was in neither the list nor the waiting count. Now it is listed, and first. A request never answered is
-- also listed ahead of the answered ones, and a customer admin is still refused (42501).
--
-- CI runs this automatically: scripts/migration-apply-audit.mjs PASS 3. If result 1 is 0, the FIXTURE is broken.
\set ON_ERROR_STOP 0
\pset tuples_only on

set session_replication_role = replica;
insert into companies(id, name) values ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co'), ('c3e7f389-3df6-48c8-876b-0cd4baf5c2a7', 'Vendor Co') on conflict (id) do nothing;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000f1') on conflict do nothing;
insert into profiles(id, company_id, role, status, full_name) values
  ('00000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', 'admin', 'active', 'Rita Rep'),
  ('00000000-0000-0000-0000-0000000000f1', 'c3e7f389-3df6-48c8-876b-0cd4baf5c2a7', 'admin', 'active', 'Vee Vendor')
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, status = 'active';
insert into feedback(id, company_id, author_id, kind, title)
  select ('fb000000-0000-0000-0000-' || lpad(to_hex(g), 12, '0'))::uuid, 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'bug', 'r' || g
  from generate_series(1, 502) g;
-- Request 1 is the oldest; 2..501 are newer and answered, like request 1; 502, the newest of all, is never answered.
insert into support_requests(id, company_id, feedback_id, sent_by, sent_at)
  select ('5e000000-0000-0000-0000-' || lpad(to_hex(g), 12, '0'))::uuid, 'c1c1c1c1-0000-0000-0000-000000000001', ('fb000000-0000-0000-0000-' || lpad(to_hex(g), 12, '0'))::uuid,
         '00000000-0000-0000-0000-0000000000a1', '2026-01-01'::timestamptz + make_interval(mins => g)
  from generate_series(1, 502) g;
insert into support_request_events(request_id, status, note, by_id, by_support, at)
  select ('5e000000-0000-0000-0000-' || lpad(to_hex(g), 12, '0'))::uuid, 'fixed', '', '00000000-0000-0000-0000-0000000000f1', true, '2026-06-01'
  from generate_series(1, 501) g;
-- Request 2 gets a later answer still, so an answered request has newer activity than any waiting one: the order
-- must come from waiting, not from what happened last.
insert into support_request_events(request_id, status, note, by_id, by_support, at)
  values ('5e000000-0000-0000-0000-000000000002', null, 'One more thing', '00000000-0000-0000-0000-0000000000f1', true, '2026-12-27');
-- The oldest request's sender writes again: it waits on support.
insert into support_request_events(request_id, status, note, by_id, by_support, at)
  values ('5e000000-0000-0000-0000-000000000001', null, 'Still broken', '00000000-0000-0000-0000-0000000000a1', false, '2026-12-26');
set session_replication_role = origin;
create temp table probe_reads (who text, n int);
grant all on probe_reads to authenticated;

set role authenticated;
\echo '--- 1. EloState support reads the inbox: both waiting requests are listed, first (expect: 2 waiting at the top) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
create temp table inbox as select row_number() over () as pos, i.* from support_inbox() i;
insert into probe_reads select 'rows', count(*) from inbox;
insert into probe_reads select 'replied_listed', count(*) from inbox where id = '5e000000-0000-0000-0000-000000000001' and last_reply_at > answered_at;
insert into probe_reads select 'new_listed', count(*) from inbox where id = '5e000000-0000-0000-0000-0000000001f6' and answered_at is null;
insert into probe_reads select 'waiting_on_top', count(*) from inbox where pos <= 2 and id in ('5e000000-0000-0000-0000-000000000001', '5e000000-0000-0000-0000-0000000001f6');
select 'result 1: ' || count(*) from inbox;

\echo '--- 2. a customer company admin is refused (expect: 42501) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
do $$ begin perform 1 from support_inbox(); insert into probe_reads values ('a_inbox_read', 1);
exception when insufficient_privilege then insert into probe_reads values ('a_inbox_refused', 1); end $$;
reset role;

\set ON_ERROR_STOP 1
do $assert$
declare
  v record; got jsonb := '{}'::jsonb;
begin
  for v in select who, n from probe_reads loop got := got || jsonb_build_object(v.who, v.n); end loop;
  if coalesce((got ->> 'rows')::int, 0) <> 500 then raise exception 'case 1: the inbox listed % rows, expected 500 (FIXTURE broken if 0)', got ->> 'rows'; end if;
  if coalesce((got ->> 'replied_listed')::int, 0) <> 1 then raise exception 'case 1: a request whose sender wrote again is outside the inbox'; end if;
  if coalesce((got ->> 'new_listed')::int, 0) <> 1 then raise exception 'case 1: a request never answered is outside the inbox'; end if;
  if coalesce((got ->> 'waiting_on_top')::int, 0) <> 2 then raise exception 'case 1: the waiting requests are not listed first'; end if;
  if coalesce((got ->> 'a_inbox_refused')::int, 0) <> 1 then raise exception 'case 2: the support inbox was not refused to a customer company admin'; end if;
  raise notice 'probe 0604: all assertions hold';
end
$assert$;
