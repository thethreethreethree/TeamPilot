-- scripts/sql/probes/0601-personal-deal-fields-per-company.rls.sql
--
-- 0601: a person's own deal fields are a list per company (review round 47). Person U makes a list in company A, then
-- joins company B (profiles.company_id moves, as accept_invitation does). In B, U reads no list, their first add lands,
-- a second first add in B is still refused (one list chain per company), and a new row naming A's list is refused.
-- Back in A, the old list is U's current list again.
--
-- CI runs this automatically: scripts/migration-apply-audit.mjs PASS 3. If result 1 is 0, the FIXTURE is broken.
\set ON_ERROR_STOP 0
\pset tuples_only on

set session_replication_role = replica;
insert into companies(id, name) values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co'),
  ('c2c2c2c2-0000-0000-0000-000000000002', 'Next Co');
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a3');
insert into profiles(id, company_id, role, sales_coach_role, status) values
  ('00000000-0000-0000-0000-0000000000a3', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', null, 'active')
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, sales_coach_role = excluded.sales_coach_role, status = 'active';
set session_replication_role = origin;

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
create temp table probe_reads (who text, n int);
grant all on probe_reads to authenticated;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
\echo '--- 1. U makes a list in A (expect: allowed) ---'
insert into personal_deal_field_sets(company_id, owner_id, prev_id, fields, client_key)
  values ('c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', null,
          '[{"id": "f1", "name": "Champion", "type": "text"}]', '11111111-0000-0000-0000-000000000001');
insert into probe_reads select 'a_lists', count(*) from personal_deal_fields_current;
select 'result 1: ' || count(*) from personal_deal_field_sets;

reset role;
update profiles set company_id = 'c2c2c2c2-0000-0000-0000-000000000002' where id = '00000000-0000-0000-0000-0000000000a3';
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';

\echo '--- 2. in B, U reads no list (expect: 0) ---'
insert into probe_reads select 'b_before', count(*) from personal_deal_fields_current;

\echo '--- 3. U''s first add in B (expect: allowed; 0600 refused it on the old company''s key) ---'
insert into personal_deal_field_sets(company_id, owner_id, prev_id, fields, client_key)
  values ('c2c2c2c2-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a3', null,
          '[{"id": "g1", "name": "Next step", "type": "text"}]', '11111111-0000-0000-0000-000000000002');

\echo '--- 4. a second first add in B (expect: refused, unique per company) ---'
insert into personal_deal_field_sets(company_id, owner_id, prev_id, fields, client_key)
  values ('c2c2c2c2-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a3', null,
          '[{"id": "g2", "name": "Twice", "type": "text"}]', '11111111-0000-0000-0000-000000000003');

\echo '--- 5. a new row in B naming A''s list (expect: refused by policy) ---'
reset role;
create temp table a_list as select id from personal_deal_field_sets where company_id = 'c1c1c1c1-0000-0000-0000-000000000001';
grant all on a_list to authenticated;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
insert into personal_deal_field_sets(company_id, owner_id, prev_id, fields, client_key)
  select 'c2c2c2c2-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a3', id,
         '[{"id": "g3", "name": "Chained", "type": "text"}]', '11111111-0000-0000-0000-000000000004' from a_list;
insert into probe_reads select 'b_lists', count(*) from personal_deal_fields_current;
insert into probe_reads select 'b_fields_g1', count(*) from personal_deal_fields_current where fields @> '[{"id": "g1"}]'::jsonb;

reset role;
update profiles set company_id = 'c1c1c1c1-0000-0000-0000-000000000001' where id = '00000000-0000-0000-0000-0000000000a3';
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
\echo '--- 6. back in A, the old list is current (expect: 1, with f1) ---'
insert into probe_reads select 'a_after', count(*) from personal_deal_fields_current where fields @> '[{"id": "f1"}]'::jsonb;
reset role;

\set ON_ERROR_STOP 1
do $assert$
declare
  v record; got jsonb := '{}'::jsonb;
begin
  for v in select who, n from probe_reads loop got := got || jsonb_build_object(v.who, v.n); end loop;
  if coalesce((got ->> 'a_lists')::int, 0) <> 1 then raise exception 'case 1: U read % lists in A, expected 1 (FIXTURE broken if 0)', got ->> 'a_lists'; end if;
  if (got ->> 'b_before')::int <> 0 then raise exception 'case 2: U read % lists in B before adding, expected 0', got ->> 'b_before'; end if;
  if not exists (select 1 from personal_deal_field_sets where client_key = '11111111-0000-0000-0000-000000000002') then raise exception 'case 3: U''s first add in B was refused'; end if;
  if exists (select 1 from personal_deal_field_sets where client_key = '11111111-0000-0000-0000-000000000003') then raise exception 'case 4: two first lists landed in B'; end if;
  if exists (select 1 from personal_deal_field_sets where client_key = '11111111-0000-0000-0000-000000000004') then raise exception 'case 5: a row in B chained off A''s list'; end if;
  if (got ->> 'b_lists')::int <> 1 or (got ->> 'b_fields_g1')::int <> 1 then raise exception 'case 3: B''s current list is not U''s B list'; end if;
  if (got ->> 'a_after')::int <> 1 then raise exception 'case 6: back in A, the A list is not current'; end if;
  raise notice 'probe 0601: all assertions hold';
end
$assert$;
