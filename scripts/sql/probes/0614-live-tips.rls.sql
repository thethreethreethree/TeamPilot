-- 0614: tips sent to a rep during a live call. The rep reads every tip on their call, a manager reads them too, a peer
-- who sent one reads only their own, another company reads none; nobody writes, edits or removes one through RLS; when
-- a tip was sent is the server's clock; an empty or over-long tip, or the same press sent twice, is refused.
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
  ('50000000-0000-0000-0000-000000000061', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone');
insert into live_tips(company_id, session_id, rep_id, sender_id, body, client_key) values
  ('c1c1c1c1-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000061', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', 'Ask about their timeline', '71000000-0000-0000-0000-000000000001'),
  ('c1c1c1c1-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000061', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a3', 'Slow down a little', '71000000-0000-0000-0000-000000000002');
set session_replication_role = origin;
-- The stamp: a row written with an old time keeps the server's.
insert into live_tips(company_id, session_id, rep_id, sender_id, body, created_at, client_key) values
  ('c1c1c1c1-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000061', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', 'Name the next step', '2000-01-01T00:00:00Z', '71000000-0000-0000-0000-000000000003');
-- Empty and over-long tips are refused (these two inserts fail; the count below proves it).
insert into live_tips(company_id, session_id, rep_id, sender_id, body, client_key) values
  ('c1c1c1c1-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000061', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', '   ', gen_random_uuid());
insert into live_tips(company_id, session_id, rep_id, sender_id, body, client_key) values
  ('c1c1c1c1-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000061', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', repeat('x', 281), gen_random_uuid());
-- The same press sent again (same sender, call and key) is refused, so the rep never sees a copy.
insert into live_tips(company_id, session_id, rep_id, sender_id, body, client_key) values
  ('c1c1c1c1-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000061', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', 'Ask about their timeline', '71000000-0000-0000-0000-000000000001');
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
create temp table probe_reads (who text, n int);
grant all on probe_reads to authenticated;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into probe_reads select 'rep', count(*) from live_tips;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
insert into probe_reads select 'manager', count(*) from live_tips;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
insert into probe_reads select 'peer', count(*) from live_tips;
-- The peer tries to write one, and to change and remove theirs: no insert, update or delete policy.
insert into live_tips(company_id, session_id, rep_id, sender_id, body, client_key) values
  ('c1c1c1c1-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000061', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a3', 'forged', gen_random_uuid());
update live_tips set body = 'changed';
delete from live_tips;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
update live_tips set body = 'changed';
delete from live_tips;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
insert into probe_reads select 'other_company', count(*) from live_tips;
reset role;
insert into probe_reads select 'total', count(*) from live_tips;
insert into probe_reads select 'changed', count(*) from live_tips where body in ('changed', 'forged', gen_random_uuid());
insert into probe_reads select 'old_stamp', count(*) from live_tips where created_at < now() - interval '1 day';

\set ON_ERROR_STOP 1
do $assert$
declare r record; got jsonb := '{}'::jsonb;
begin
  for r in select who, n from probe_reads loop got := got || jsonb_build_object(r.who, r.n); end loop;
  if (got ->> 'rep')::int <> 3 then raise exception 'live_tips: the rep read %, expected every tip on their call (3)', got ->> 'rep'; end if;
  if (got ->> 'manager')::int <> 3 then raise exception 'live_tips: a manager read %, expected 3', got ->> 'manager'; end if;
  if (got ->> 'peer')::int <> 1 then raise exception 'live_tips: a peer read %, expected only their own (1)', got ->> 'peer'; end if;
  if (got ->> 'other_company')::int <> 0 then raise exception 'live_tips: another company read %, expected 0', got ->> 'other_company'; end if;
  if (got ->> 'total')::int <> 3 then raise exception 'live_tips: % rows after the refused and RLS writes, expected 3', got ->> 'total'; end if;
  if (got ->> 'changed')::int <> 0 then raise exception 'live_tips: a write or edit through RLS took'; end if;
  if (got ->> 'old_stamp')::int <> 0 then raise exception 'live_tips: a tip kept the writer''s old time'; end if;
  raise notice 'probe 0614 live tips: all assertions hold';
end
$assert$;
