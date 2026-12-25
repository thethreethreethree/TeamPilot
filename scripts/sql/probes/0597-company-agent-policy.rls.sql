-- scripts/sql/probes/0597-company-agent-policy.rls.sql
--
-- 0597's company agent policy exercised AS EACH ROLE, under RLS, on a fresh database (C-PLAT-03). Every term of the
-- insert policy both ways: a company admin writes their own company's row as themselves (allowed); a Sales Coach
-- manager who is not a company admin, an admin writing as someone else, and an admin writing another company's row are
-- refused. The checks: an unknown action kind and a kind both blocked and waiting are refused. Reads: a manager of the
-- company sees the row, a rep and another company's admin do not. Append-only: update and delete change nothing.
--
-- CI runs this automatically: scripts/migration-apply-audit.mjs PASS 3. If result 1 is 0, the FIXTURE is broken, not
-- the policy: when every case is refused the probe proves nothing.
\set ON_ERROR_STOP 0
\pset tuples_only on

-- Fixtures, as superuser. Company C1: admin A, manager M (Sales Coach admin, not a company admin), rep R.
-- Company C2: admin B.
insert into companies(id, name) values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co'),
  ('c2c2c2c2-0000-0000-0000-000000000002', 'Other Co');
insert into auth.users(id) values
  ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2'),
  ('00000000-0000-0000-0000-0000000000a3'), ('00000000-0000-0000-0000-0000000000b1');
insert into profiles(id, company_id, role, sales_coach_role) values
  ('00000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', 'admin', null),
  ('00000000-0000-0000-0000-0000000000a2', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'admin'),
  ('00000000-0000-0000-0000-0000000000a3', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', null),
  ('00000000-0000-0000-0000-0000000000b1', 'c2c2c2c2-0000-0000-0000-000000000002', 'admin', null)
-- The new-user trigger (0011 handle_new_user) already made the profiles with no company. Set them.
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, sales_coach_role = excluded.sales_coach_role, status = 'active';
select 'fixture: people = ' || count(*) from profiles where id in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000b1') and company_id is not null;
-- Supabase grants table privileges to `authenticated` by default; the shim does not, so grant here — otherwise every
-- statement below would fail on PERMISSION, not on POLICY, and the probe would prove nothing.
grant usage on schema public to authenticated;
grant select, insert, update, delete on company_agent_policies, profiles to authenticated;

set role authenticated;

\echo '--- 1. admin A writes C1''s policy as themselves (expect: allowed) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into company_agent_policies(company_id, blocked_actions, approval_actions, set_by)
  values ('c1c1c1c1-0000-0000-0000-000000000001', array['webhook'], array['set_category'], '00000000-0000-0000-0000-0000000000a1');
select 'result 1: rows A sees = ' || count(*) from company_agent_policies;

\echo '--- 2. manager M (not a company admin) writes C1''s policy (expect: refused by policy) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
insert into company_agent_policies(company_id, blocked_actions, approval_actions, set_by)
  values ('c1c1c1c1-0000-0000-0000-000000000001', array['brief'], '{}', '00000000-0000-0000-0000-0000000000a2');

\echo '--- 3. admin A writes as manager M (expect: refused by policy) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into company_agent_policies(company_id, blocked_actions, approval_actions, set_by)
  values ('c1c1c1c1-0000-0000-0000-000000000001', array['brief'], '{}', '00000000-0000-0000-0000-0000000000a2');

\echo '--- 4. admin A writes C2''s policy (expect: refused by policy) ---'
insert into company_agent_policies(company_id, blocked_actions, approval_actions, set_by)
  values ('c2c2c2c2-0000-0000-0000-000000000002', array['brief'], '{}', '00000000-0000-0000-0000-0000000000a1');

\echo '--- 5. an unknown action kind (expect: refused by check) ---'
insert into company_agent_policies(company_id, blocked_actions, approval_actions, set_by)
  values ('c1c1c1c1-0000-0000-0000-000000000001', array['delete_deal'], '{}', '00000000-0000-0000-0000-0000000000a1');

\echo '--- 6. a kind both blocked and waiting (expect: refused by check) ---'
insert into company_agent_policies(company_id, blocked_actions, approval_actions, set_by)
  values ('c1c1c1c1-0000-0000-0000-000000000001', array['todo'], array['todo'], '00000000-0000-0000-0000-0000000000a1');

\echo '--- 7. a kind named twice (expect: refused by check) ---'
insert into company_agent_policies(company_id, blocked_actions, approval_actions, set_by)
  values ('c1c1c1c1-0000-0000-0000-000000000001', array['todo', 'todo'], '{}', '00000000-0000-0000-0000-0000000000a1');

\echo '--- 8. admin A tries to EDIT and DELETE the row (expect: 0 rows each — DB rules) ---'
update company_agent_policies set blocked_actions = '{}';
delete from company_agent_policies;

\echo '--- 9. who reads it: manager M (expect 1), rep R (expect 0), C2''s admin B (expect 0) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
select 'result 9m: ' || count(*) from company_agent_policies;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select 'result 9r: ' || count(*) from company_agent_policies;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select 'result 9b: ' || count(*) from company_agent_policies;
-- Counted here, as each reader, and kept for the assertions below (a temp table outlives the role switch).
reset role;
create temp table probe_reads (who text, n int);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
insert into probe_reads select 'manager', count(*) from company_agent_policies;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
insert into probe_reads select 'rep', count(*) from company_agent_policies;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
insert into probe_reads select 'other_admin', count(*) from company_agent_policies;

reset role;
select 'final rows (superuser view) = ' || count(*) from company_agent_policies;

-- ASSERTIONS: from here any mismatch stops psql with a non-zero exit, and scripts/migration-apply-audit.mjs (PASS 3)
-- fails CI on it.
\set ON_ERROR_STOP 1
do $assert$
declare
  people int; total int; c1 int; c2 int; kept text[]; m int; r int; b int;
begin
  select count(*) into people from profiles where id in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000b1') and company_id is not null;
  if people <> 4 then raise exception 'FIXTURE BROKEN: % people with a company, expected 4 (every case below would prove nothing)', people; end if;
  select count(*) into total from company_agent_policies;
  select count(*) into c1 from company_agent_policies where company_id = 'c1c1c1c1-0000-0000-0000-000000000001';
  select count(*) into c2 from company_agent_policies where company_id = 'c2c2c2c2-0000-0000-0000-000000000002';
  if c1 < 1 then raise exception 'case 1: a company admin could not write their own company''s policy'; end if;
  if c2 <> 0 then raise exception 'case 4: an admin wrote another company''s policy'; end if;
  if total <> 1 then raise exception 'cases 2/3/5/6/7: expected exactly 1 row (only case 1), found % — a refused write landed', total; end if;
  select blocked_actions into kept from company_agent_policies limit 1;
  if kept <> array['webhook'] then raise exception 'case 8: the row was edited (blocked_actions = %)', kept; end if;
  select n into m from probe_reads where who = 'manager';
  select n into r from probe_reads where who = 'rep';
  select n into b from probe_reads where who = 'other_admin';
  if m <> 1 then raise exception 'case 9: a manager of the company could not read its policy (saw %)', m; end if;
  if r <> 0 then raise exception 'case 9: a rep read the agent policy (saw %)', r; end if;
  if b <> 0 then raise exception 'case 9: another company''s admin read this company''s policy (saw %)', b; end if;
  raise notice 'probe 0597: all assertions hold';
end
$assert$;
