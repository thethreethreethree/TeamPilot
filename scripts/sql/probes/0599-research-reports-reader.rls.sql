-- scripts/sql/probes/0599-research-reports-reader.rls.sql
--
-- 0599's reader rule on research reports, read AS A REP under RLS (review round 44: 0598's probe read only as admins).
-- Rep A owns deal D1, rep B owns deal D2; both are on account X, which rep A sees through D1. A report is readable by rep A
-- only when rep A can open every call and every deal it read:
--   ra  deal D1, read rep B's call                  → rep A: hidden
--   rb  account X, read deals D1 and D2              → rep A: hidden (D2 is rep B's)
--   rc  deal D1, read rep A's own call, deal D1      → rep A: shown
--   rd  account X, read rep A's own call, deal D1    → rep A: shown
-- The company admin reads all four. CI runs this automatically: scripts/migration-apply-audit.mjs PASS 3.
\set ON_ERROR_STOP 0
\pset tuples_only on

set session_replication_role = replica;
insert into companies(id, name) values ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co');
insert into auth.users(id) values
  ('00000000-0000-0000-0000-0000000000aa'), ('00000000-0000-0000-0000-0000000000bb'), ('00000000-0000-0000-0000-0000000000cc');
insert into profiles(id, company_id, role, status, sales_coach_role) values
  ('00000000-0000-0000-0000-0000000000aa', 'c1c1c1c1-0000-0000-0000-000000000001', 'Member', 'active', 'staff'),
  ('00000000-0000-0000-0000-0000000000bb', 'c1c1c1c1-0000-0000-0000-000000000001', 'Member', 'active', 'staff'),
  ('00000000-0000-0000-0000-0000000000cc', 'c1c1c1c1-0000-0000-0000-000000000001', 'admin', 'active', 'admin')
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, status = 'active', sales_coach_role = excluded.sales_coach_role;
insert into remote_prospects(id, company_id, rep_id, created_by) values
  ('d0000000-0000-0000-0000-0000000000d1', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000aa', '00000000-0000-0000-0000-0000000000aa'),
  ('d0000000-0000-0000-0000-0000000000d2', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000bb', '00000000-0000-0000-0000-0000000000bb');
-- Account X was made by the admin; rep A sees it through deal D1 on it, as a rep does (0381).
insert into accounts(id, company_id, created_by) values
  ('a0000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000cc');
insert into remote_prospect_events(prospect_id, company_id, kind, value, actor_id) values
  ('d0000000-0000-0000-0000-0000000000d1', 'c1c1c1c1-0000-0000-0000-000000000001', 'account', '{"account_id": "a0000000-0000-0000-0000-0000000000a1"}', '00000000-0000-0000-0000-0000000000cc'),
  ('d0000000-0000-0000-0000-0000000000d2', 'c1c1c1c1-0000-0000-0000-000000000001', 'account', '{"account_id": "a0000000-0000-0000-0000-0000000000a1"}', '00000000-0000-0000-0000-0000000000cc');
insert into coaching_sessions(id, company_id, agent_id, context) values
  ('50000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000aa', 'phone'),
  ('50000000-0000-0000-0000-0000000000b1', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000bb', 'phone');
insert into research_reports(company_id, subject, prospect_id, account_id, basis, session_ids, prospect_ids, report, created_by) values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'deal', 'd0000000-0000-0000-0000-0000000000d1', null, 'ra',
   array['50000000-0000-0000-0000-0000000000b1']::uuid[], array['d0000000-0000-0000-0000-0000000000d1']::uuid[], '{"summary": "ra"}', '00000000-0000-0000-0000-0000000000cc'),
  ('c1c1c1c1-0000-0000-0000-000000000001', 'account', null, 'a0000000-0000-0000-0000-0000000000a1', 'rb',
   '{}', array['d0000000-0000-0000-0000-0000000000d1', 'd0000000-0000-0000-0000-0000000000d2']::uuid[], '{"summary": "rb"}', '00000000-0000-0000-0000-0000000000cc'),
  ('c1c1c1c1-0000-0000-0000-000000000001', 'deal', 'd0000000-0000-0000-0000-0000000000d1', null, 'rc',
   array['50000000-0000-0000-0000-0000000000a1']::uuid[], array['d0000000-0000-0000-0000-0000000000d1']::uuid[], '{"summary": "rc"}', '00000000-0000-0000-0000-0000000000cc'),
  ('c1c1c1c1-0000-0000-0000-000000000001', 'account', null, 'a0000000-0000-0000-0000-0000000000a1', 'rd',
   array['50000000-0000-0000-0000-0000000000a1']::uuid[], array['d0000000-0000-0000-0000-0000000000d1']::uuid[], '{"summary": "rd"}', '00000000-0000-0000-0000-0000000000cc');
set session_replication_role = origin;

grant usage on schema public to authenticated;
grant select on all tables in schema public to authenticated;
create temp table probe_reads (who text, n int, seen text);
grant all on probe_reads to authenticated;

set role authenticated;
\echo '--- 1. rep A: the deal and their own call, not rep B''s call or deal (fixture) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000aa';
insert into probe_reads select 'a_deals', count(*), null from remote_prospects;
insert into probe_reads select 'a_calls', count(*), null from coaching_sessions;
insert into probe_reads select 'a_account', count(*), null from accounts;
\echo '--- 2. rep A reads reports (expect rc, rd) ---'
insert into probe_reads select 'a_reports', count(*), string_agg(basis, ',' order by basis) from research_reports;
\echo '--- 3. the admin reads reports (expect all four) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000cc';
insert into probe_reads select 'admin_reports', count(*), string_agg(basis, ',' order by basis) from research_reports;
reset role;

\set ON_ERROR_STOP 1
do $assert$
declare
  v record; cnt jsonb := '{}'::jsonb; s jsonb := '{}'::jsonb;
begin
  for v in select who, n as c, seen from probe_reads loop
    cnt := cnt || jsonb_build_object(v.who, v.c);
    s := s || jsonb_build_object(v.who, coalesce(v.seen, ''));
  end loop;
  if (cnt ->> 'a_deals')::int <> 1 or (cnt ->> 'a_calls')::int <> 1 or (cnt ->> 'a_account')::int <> 1 then
    raise exception 'fixture broken: rep A sees % deals, % calls, % accounts (expected 1, 1, 1)', cnt ->> 'a_deals', cnt ->> 'a_calls', cnt ->> 'a_account';
  end if;
  if (cnt ->> 'admin_reports')::int <> 4 then
    raise exception 'case 3: the admin read % reports (%), expected all 4 (FIXTURE broken if 0)', cnt ->> 'admin_reports', s ->> 'admin_reports';
  end if;
  if s ->> 'a_reports' <> 'rc,rd' then
    raise exception 'case 2: rep A read reports "%" — expected exactly rc,rd (ra read rep B''s call; rb read rep B''s deal)', s ->> 'a_reports';
  end if;
  raise notice 'probe 0599: all assertions hold';
end
$assert$;
