-- scripts/sql/probes/0598-research-reports.rls.sql
--
-- 0598's research reports (C-AI-31 / C-AI-11) exercised on a fresh database. Reads AS EACH ROLE under RLS: a company
-- admin reads their company's reports, another company's admin reads none; nobody writes or edits one through RLS
-- (written only by the route with the service role). Then every erasure path (§3.1.1), as the erase functions run:
-- outside erasure nothing is removed; an erased call's lines, an erased deal, account or contact, and erasure by name
-- each delete exactly the reports that read them, and only in that company. A rename to "(erased on request)" outside an
-- erasure deletes nothing.
--
-- CI runs this automatically: scripts/migration-apply-audit.mjs PASS 3. If result 1 is 0, the FIXTURE is broken.
\set ON_ERROR_STOP 0
\pset tuples_only on

-- Fixtures, as superuser, with triggers off while they're made (FKs and the revenue triggers are not under test here).
set session_replication_role = replica;
insert into companies(id, name) values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co'),
  ('c2c2c2c2-0000-0000-0000-000000000002', 'Other Co');
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000b1');
insert into profiles(id, company_id, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', 'admin', 'active'),
  ('00000000-0000-0000-0000-0000000000b1', 'c2c2c2c2-0000-0000-0000-000000000002', 'admin', 'active')
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, status = 'active';
insert into remote_prospects(id, company_id, rep_id, created_by) values
  ('d0000000-0000-0000-0000-0000000000d1', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1'),
  ('d0000000-0000-0000-0000-0000000000d2', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1'),
  ('d0000000-0000-0000-0000-0000000000d3', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1'),
  ('d0000000-0000-0000-0000-0000000000df', 'c2c2c2c2-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1');
insert into accounts(id, company_id, created_by) values
  ('a0000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1'),
  ('a0000000-0000-0000-0000-0000000000a2', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1');
insert into contacts(id, company_id, created_by) values
  ('c0000000-0000-0000-0000-0000000000c1', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1');
insert into coaching_sessions(id, company_id, agent_id, context) values
  ('50000000-0000-0000-0000-000000000051', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone');
insert into coaching_transcript_segments(session_id, speaker, text, seq, version) values
  ('50000000-0000-0000-0000-000000000051', 'customer', 'We need it by March.', 1, 1);
insert into research_reports(company_id, subject, prospect_id, account_id, basis, session_ids, prospect_ids, contact_ids, report, created_by) values
  -- r1: read call S1 (an erased call removes it)
  ('c1c1c1c1-0000-0000-0000-000000000001', 'deal', 'd0000000-0000-0000-0000-0000000000d1', null, 'r1', array['50000000-0000-0000-0000-000000000051']::uuid[], array['d0000000-0000-0000-0000-0000000000d1']::uuid[], '{}', '{"summary": "They need it by March."}', '00000000-0000-0000-0000-0000000000a1'),
  -- r2: names Betty Ross (erasure by name removes it)
  ('c1c1c1c1-0000-0000-0000-000000000001', 'deal', 'd0000000-0000-0000-0000-0000000000d1', null, 'r2', '{}', array['d0000000-0000-0000-0000-0000000000d1']::uuid[], '{}', '{"summary": "Betty Ross asked for a discount."}', '00000000-0000-0000-0000-0000000000a1'),
  -- r3: about deal P2 (an erased deal removes it)
  ('c1c1c1c1-0000-0000-0000-000000000001', 'deal', 'd0000000-0000-0000-0000-0000000000d2', null, 'r3', '{}', array['d0000000-0000-0000-0000-0000000000d2']::uuid[], '{}', '{"summary": "p2"}', '00000000-0000-0000-0000-0000000000a1'),
  -- r4: about account A1 (an erased account removes it)
  ('c1c1c1c1-0000-0000-0000-000000000001', 'account', null, 'a0000000-0000-0000-0000-0000000000a1', 'r4', '{}', array['d0000000-0000-0000-0000-0000000000d3']::uuid[], '{}', '{"summary": "a1"}', '00000000-0000-0000-0000-0000000000a1'),
  -- r5: account A2, read deal P2's record (an erased deal P2 removes it too)
  ('c1c1c1c1-0000-0000-0000-000000000001', 'account', null, 'a0000000-0000-0000-0000-0000000000a2', 'r5', '{}', array['d0000000-0000-0000-0000-0000000000d2']::uuid[], '{}', '{"summary": "a2"}', '00000000-0000-0000-0000-0000000000a1'),
  -- r6: listed contact K1 (an erased contact removes it)
  ('c1c1c1c1-0000-0000-0000-000000000001', 'deal', 'd0000000-0000-0000-0000-0000000000d1', null, 'r6', '{}', array['d0000000-0000-0000-0000-0000000000d1']::uuid[], array['c0000000-0000-0000-0000-0000000000c1']::uuid[], '{"summary": "k1"}', '00000000-0000-0000-0000-0000000000a1'),
  -- r7: touched by nothing below; stays throughout
  ('c1c1c1c1-0000-0000-0000-000000000001', 'deal', 'd0000000-0000-0000-0000-0000000000d3', null, 'r7', '{}', array['d0000000-0000-0000-0000-0000000000d3']::uuid[], '{}', '{"summary": "keeper"}', '00000000-0000-0000-0000-0000000000a1'),
  -- r8: another company's report naming Betty Ross; stays
  ('c2c2c2c2-0000-0000-0000-000000000002', 'deal', 'd0000000-0000-0000-0000-0000000000df', null, 'r8', '{}', array['d0000000-0000-0000-0000-0000000000df']::uuid[], '{}', '{"summary": "Betty Ross again."}', '00000000-0000-0000-0000-0000000000b1');
insert into erasure_requests(id, company_id, requested_by, match_kind, match_hash, match_hint) values
  ('e0000000-0000-0000-0000-0000000000e1', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'client_label', repeat('a', 64), 'B…s');
set session_replication_role = origin;
select 'fixture: reports = ' || count(*) from research_reports;

grant usage on schema public to authenticated;
-- Supabase grants table privileges to authenticated by default; the shim does not. The deal and account policies the
-- read rests on read other tables, so every table is granted here: otherwise a refusal would be PERMISSION, not POLICY.
grant select, insert, update, delete on all tables in schema public to authenticated;
create temp table probe_reads (who text, n int);
grant all on probe_reads to authenticated;

set role authenticated;
\echo '--- 1. admin A reads C1''s reports (expect 7) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into probe_reads select 'a', count(*) from research_reports;
select 'result 1: ' || count(*) from research_reports;
\echo '--- 2. C2''s admin B reads (expect only their own 1) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
insert into probe_reads select 'b', count(*) from research_reports;
\echo '--- 3. admin A writes a report through RLS (expect: refused, no insert policy) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into research_reports(company_id, subject, prospect_id, basis, report, created_by)
  values ('c1c1c1c1-0000-0000-0000-000000000001', 'deal', 'd0000000-0000-0000-0000-0000000000d3', 'forged', '{}', '00000000-0000-0000-0000-0000000000a1');
\echo '--- 4. admin A edits and deletes (expect: 0 rows) ---'
update research_reports set report = '{"summary": "edited"}';
delete from research_reports;
reset role;

\echo '--- 5. outside erasure: a plain delete and a rename to "(erased on request)" remove nothing ---'
delete from research_reports;
insert into remote_prospect_events(prospect_id, company_id, kind, value, actor_id)
  values ('d0000000-0000-0000-0000-0000000000d3', 'c1c1c1c1-0000-0000-0000-000000000001', 'name', '{"text": "(erased on request)"}', '00000000-0000-0000-0000-0000000000a1');
insert into probe_reads select 'after_plain', count(*) from research_reports;

\echo '--- 6. an erased call: its lines deleted inside erasure → r1 goes ---'
begin;
select set_config('rss.erasure', 'on', true);
delete from coaching_transcript_segments where session_id = '50000000-0000-0000-0000-000000000051';
commit;
insert into probe_reads select 'r1_left', count(*) from research_reports where basis = 'r1';

\echo '--- 7. an erased deal P2 → r3 and r5 go ---'
begin;
select set_config('rss.erasure', 'on', true);
insert into remote_prospect_events(prospect_id, company_id, kind, value, actor_id)
  values ('d0000000-0000-0000-0000-0000000000d2', 'c1c1c1c1-0000-0000-0000-000000000001', 'name', '{"text": "(erased on request)"}', '00000000-0000-0000-0000-0000000000a1');
commit;
insert into probe_reads select 'p2_left', count(*) from research_reports where basis in ('r3', 'r5');

\echo '--- 8. an erased contact K1 → r6 goes ---'
begin;
select set_config('rss.erasure', 'on', true);
insert into contact_events(contact_id, company_id, kind, value, actor_id)
  values ('c0000000-0000-0000-0000-0000000000c1', 'c1c1c1c1-0000-0000-0000-000000000001', 'name', '{"text": "(erased on request)"}', '00000000-0000-0000-0000-0000000000a1');
commit;
insert into probe_reads select 'k1_left', count(*) from research_reports where basis = 'r6';

\echo '--- 9. an erased account A1 → r4 goes ---'
begin;
select set_config('rss.erasure', 'on', true);
insert into account_events(account_id, company_id, kind, value, actor_id)
  values ('a0000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', 'name', '{"text": "(erased on request)"}', '00000000-0000-0000-0000-0000000000a1');
commit;
insert into probe_reads select 'a1_left', count(*) from research_reports where basis = 'r4';

\echo '--- 10. erasure by name: listed, then deleted in C1 only ---'
insert into probe_reads select 'name_found', count(*) from rss_erasure_brief_matches('c1c1c1c1-0000-0000-0000-000000000001', 'client_label', 'betty ross') where entity = 'research_report';
insert into probe_reads select 'name_erased', rss_erase_brief_mentions('c1c1c1c1-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-0000000000e1', 'client_label', 'betty ross', '00000000-0000-0000-0000-0000000000a1', true);
insert into probe_reads select 'r2_left', count(*) from research_reports where basis = 'r2';
insert into probe_reads select 'r8_left', count(*) from research_reports where basis = 'r8';
insert into probe_reads select 'r7_left', count(*) from research_reports where basis = 'r7';

\set ON_ERROR_STOP 1
do $assert$
declare
  v record; got jsonb := '{}'::jsonb;
begin
  for v in select who, n from probe_reads loop got := got || jsonb_build_object(v.who, v.n); end loop;
  if coalesce((got ->> 'a')::int, 0) <> 7 then raise exception 'case 1: admin A read % reports of their company, expected 7 (FIXTURE broken if 0)', got ->> 'a'; end if;
  if (got ->> 'b')::int <> 1 then raise exception 'case 2: another company''s admin read % reports, expected only their own 1', got ->> 'b'; end if;
  if exists (select 1 from research_reports where basis = 'forged') then raise exception 'case 3: a report was written through RLS'; end if;
  if exists (select 1 from research_reports where report ->> 'summary' = 'edited') then raise exception 'case 4: a report was edited through RLS'; end if;
  if (got ->> 'after_plain')::int <> 8 then raise exception 'case 4/5: outside erasure % of 8 reports are left', got ->> 'after_plain'; end if;
  if (got ->> 'r1_left')::int <> 0 then raise exception 'case 6: the report that read an erased call was kept'; end if;
  if (got ->> 'p2_left')::int <> 0 then raise exception 'case 7: a report about or reading an erased deal was kept'; end if;
  if (got ->> 'k1_left')::int <> 0 then raise exception 'case 8: the report listing an erased contact was kept'; end if;
  if (got ->> 'a1_left')::int <> 0 then raise exception 'case 9: the report about an erased account was kept'; end if;
  if (got ->> 'name_found')::int <> 1 then raise exception 'case 10: erasure by name listed % research reports, expected 1', got ->> 'name_found'; end if;
  if (got ->> 'name_erased')::int < 1 then raise exception 'case 10: erasure by name deleted nothing'; end if;
  if (got ->> 'r2_left')::int <> 0 then raise exception 'case 10: the report naming her was kept'; end if;
  if (got ->> 'r8_left')::int <> 1 then raise exception 'case 10: another company''s report was deleted'; end if;
  if (got ->> 'r7_left')::int <> 1 then raise exception 'cases 6-10: the report no erasure reached was deleted'; end if;
  raise notice 'probe 0598: all assertions hold';
end
$assert$;
