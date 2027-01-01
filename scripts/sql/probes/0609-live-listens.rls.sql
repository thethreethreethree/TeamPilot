-- 0609: who listened to a call live. The call's rep reads every start on their call, a manager reads them too, a peer
-- who listened reads only their own, another company reads none; nobody writes, edits or removes one through RLS; when
-- a listen started is the server's clock.
\set ON_ERROR_STOP 0
set session_replication_role = replica;
insert into companies(id, name) values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co'),
  ('c2c2c2c2-0000-0000-0000-000000000002', 'Other Co') on conflict (id) do nothing;
insert into auth.users(id) values
  ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2'),
  ('00000000-0000-0000-0000-0000000000a3'), ('00000000-0000-0000-0000-0000000000b1') on conflict do nothing;
insert into profiles(id, company_id, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'c1c1c1c1-0000-0000-0000-000000000001', 'admin', 'active'),
  ('00000000-0000-0000-0000-0000000000a3', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000b1', 'c2c2c2c2-0000-0000-0000-000000000002', 'admin', 'active')
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, status = 'active';
insert into coaching_sessions(id, company_id, agent_id, context) values
  ('50000000-0000-0000-0000-000000000051', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone');
insert into live_listens(company_id, session_id, rep_id, listener_id) values
  ('c1c1c1c1-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000051', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2'),
  ('c1c1c1c1-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000051', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a3');
set session_replication_role = origin;
-- The stamp: a row written with an old time keeps the server's.
insert into live_listens(company_id, session_id, rep_id, listener_id, started_at) values
  ('c1c1c1c1-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000051', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', '2000-01-01T00:00:00Z');
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
create temp table probe_reads (who text, n int);
grant all on probe_reads to authenticated;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into probe_reads select 'rep', count(*) from live_listens;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
insert into probe_reads select 'manager', count(*) from live_listens;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
insert into probe_reads select 'peer', count(*) from live_listens;
-- The peer tries to write one, and to change and remove theirs: no insert, update or delete policy.
insert into live_listens(company_id, session_id, rep_id, listener_id) values
  ('c1c1c1c1-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000051', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a3');
update live_listens set started_at = '2000-01-01T00:00:00Z';
delete from live_listens;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
update live_listens set listener_id = null;
delete from live_listens;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
insert into probe_reads select 'other_company', count(*) from live_listens;
reset role;
insert into probe_reads select 'total', count(*) from live_listens;
insert into probe_reads select 'named', count(*) from live_listens where listener_id is not null;
insert into probe_reads select 'old_stamp', count(*) from live_listens where started_at < now() - interval '1 day';

\set ON_ERROR_STOP 1
do $assert$
declare r record; got jsonb := '{}'::jsonb;
begin
  for r in select who, n from probe_reads loop got := got || jsonb_build_object(r.who, r.n); end loop;
  if (got ->> 'rep')::int <> 3 then raise exception 'live_listens: the rep read %, expected every start on their call (3)', got ->> 'rep'; end if;
  if (got ->> 'manager')::int <> 3 then raise exception 'live_listens: a manager read %, expected 3', got ->> 'manager'; end if;
  if (got ->> 'peer')::int <> 1 then raise exception 'live_listens: a peer read %, expected only their own (1)', got ->> 'peer'; end if;
  if (got ->> 'other_company')::int <> 0 then raise exception 'live_listens: another company read %, expected 0', got ->> 'other_company'; end if;
  if (got ->> 'total')::int <> 3 then raise exception 'live_listens: % rows after the writes and deletes through RLS, expected 3', got ->> 'total'; end if;
  if (got ->> 'named')::int <> 3 then raise exception 'live_listens: an edit through RLS blanked a listener (% named)', got ->> 'named'; end if;
  if (got ->> 'old_stamp')::int <> 0 then raise exception 'live_listens: a start kept the writer''s old time'; end if;
  raise notice 'probe 0609 live listens: all assertions hold';
end
$assert$;
