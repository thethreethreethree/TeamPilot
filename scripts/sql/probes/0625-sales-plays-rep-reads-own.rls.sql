-- 0625: a rep reads the plays for everyone and the ones naming them, never one aimed only at others; a sales-coach
-- manager reads every play of the company; another company reads none.
\set ON_ERROR_STOP 0
set session_replication_role = replica;
insert into companies(id, name) values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co'),
  ('c2c2c2c2-0000-0000-0000-000000000002', 'Other Co') on conflict (id) do nothing;
insert into auth.users(id) values
  ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2'), ('00000000-0000-0000-0000-0000000000a3'),
  ('00000000-0000-0000-0000-0000000000a4'), ('00000000-0000-0000-0000-0000000000b1') on conflict do nothing;
insert into profiles(id, company_id, role, status, sales_coach_role) values
  ('00000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'active', null),
  ('00000000-0000-0000-0000-0000000000a2', 'c1c1c1c1-0000-0000-0000-000000000001', 'admin', 'active', null),
  ('00000000-0000-0000-0000-0000000000a3', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'active', null),
  ('00000000-0000-0000-0000-0000000000a4', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'active', 'admin'),
  ('00000000-0000-0000-0000-0000000000b1', 'c2c2c2c2-0000-0000-0000-000000000002', 'admin', 'active', null)
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, status = 'active', sales_coach_role = excluded.sales_coach_role;
insert into sales_plays(id, company_id, name, tracker_ids, rep_ids, starts_on, client_key, created_by) values
  ('6b000000-0000-0000-0000-000000000011', 'c1c1c1c1-0000-0000-0000-000000000001', 'Everyone', array[gen_random_uuid()], null, current_date, gen_random_uuid(), '00000000-0000-0000-0000-0000000000a2'),
  ('6b000000-0000-0000-0000-000000000012', 'c1c1c1c1-0000-0000-0000-000000000001', 'Ana and Bo', array[gen_random_uuid()], array['00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a3']::uuid[], current_date, gen_random_uuid(), '00000000-0000-0000-0000-0000000000a2'),
  ('6b000000-0000-0000-0000-000000000013', 'c1c1c1c1-0000-0000-0000-000000000001', 'Just Bo', array[gen_random_uuid()], array['00000000-0000-0000-0000-0000000000a3']::uuid[], current_date, gen_random_uuid(), '00000000-0000-0000-0000-0000000000a2');
set session_replication_role = origin;
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
create temp table probe_reads (who text, n int);
grant all on probe_reads to authenticated;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into probe_reads select 'ana', count(*) from sales_plays;
insert into probe_reads select 'ana_just_bo', count(*) from sales_plays where id = '6b000000-0000-0000-0000-000000000013';
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
insert into probe_reads select 'bo', count(*) from sales_plays;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
insert into probe_reads select 'admin', count(*) from sales_plays;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a4';
insert into probe_reads select 'coach_manager', count(*) from sales_plays;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
insert into probe_reads select 'other', count(*) from sales_plays;
reset role;

\set ON_ERROR_STOP 1
do $assert$
declare r record; got jsonb := '{}'::jsonb;
begin
  for r in select who, n from probe_reads loop got := got || jsonb_build_object(r.who, r.n); end loop;
  if (got ->> 'ana')::int <> 2 then raise exception 'sales_plays: Ana read %, expected 2 (everyone, and the one naming her)', got ->> 'ana'; end if;
  if (got ->> 'ana_just_bo')::int <> 0 then raise exception 'sales_plays: Ana read a play aimed only at Bo'; end if;
  if (got ->> 'bo')::int <> 3 then raise exception 'sales_plays: Bo read %, expected 3', got ->> 'bo'; end if;
  if (got ->> 'admin')::int <> 3 then raise exception 'sales_plays: the admin read %, expected 3', got ->> 'admin'; end if;
  if (got ->> 'coach_manager')::int <> 3 then raise exception 'sales_plays: the sales-coach manager read %, expected 3', got ->> 'coach_manager'; end if;
  if (got ->> 'other')::int <> 0 then raise exception 'sales_plays: another company read %', got ->> 'other'; end if;
  raise notice 'probe 0625 sales plays rep reads own: all assertions hold';
end
$assert$;
