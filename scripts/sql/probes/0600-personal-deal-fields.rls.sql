-- scripts/sql/probes/0600-personal-deal-fields.rls.sql
--
-- 0600's personal deal fields (C-DEAL-63) exercised AS EACH ROLE, under RLS, on a fresh database. Owner only: rep R
-- writes their own list and values and reads them back; their manager M (who can open R's deal) and the company admin A
-- read none of R's rows and can't write rows as R; another company's admin reads nothing. A value for a field that isn't
-- on the writer's own list, or with the wrong type, is refused. Two lists made from the same list can't both land, and
-- one press key can't land twice. Append-only: update and delete change nothing. Then erasure: outside erasure nothing
-- is blanked; an erased deal blanks its text values (the yes/no stays); erasure by name lists and blanks only the
-- matching text in that company.
--
-- CI runs this automatically: scripts/migration-apply-audit.mjs PASS 3. If result 1 is 0, the FIXTURE is broken.
\set ON_ERROR_STOP 0
\pset tuples_only on

set session_replication_role = replica;
insert into companies(id, name) values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co'),
  ('c2c2c2c2-0000-0000-0000-000000000002', 'Other Co');
insert into auth.users(id) values
  ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2'),
  ('00000000-0000-0000-0000-0000000000a3'), ('00000000-0000-0000-0000-0000000000b1');
insert into profiles(id, company_id, role, sales_coach_role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', 'admin', null, 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'admin', 'active'),
  ('00000000-0000-0000-0000-0000000000a3', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', null, 'active'),
  ('00000000-0000-0000-0000-0000000000b1', 'c2c2c2c2-0000-0000-0000-000000000002', 'admin', null, 'active')
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, sales_coach_role = excluded.sales_coach_role, status = 'active';
-- R's deals D1 and D2; the manager and admin can open them too (prospects' RLS lets a lead see the team's deals).
insert into remote_prospects(id, company_id, rep_id, created_by) values
  ('d0000000-0000-0000-0000-0000000000d1', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a3'),
  ('d0000000-0000-0000-0000-0000000000d2', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a3'),
  ('d0000000-0000-0000-0000-0000000000df', 'c2c2c2c2-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1');
insert into erasure_requests(id, company_id, requested_by, match_kind, match_hash, match_hint) values
  ('e0000000-0000-0000-0000-0000000000e1', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'client_label', repeat('a', 64), 'B…s');
set session_replication_role = origin;

grant usage on schema public to authenticated;
-- Supabase grants table privileges to authenticated by default; the shim does not. The policies read other tables, so
-- every table is granted: otherwise a refusal would be PERMISSION, not POLICY.
grant select, insert, update, delete on all tables in schema public to authenticated;
create temp table probe_reads (who text, n int);
grant all on probe_reads to authenticated;

set role authenticated;
\echo '--- 1. rep R adds two fields to their own list (expect: allowed) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
insert into personal_deal_field_sets(company_id, owner_id, prev_id, fields, client_key)
  values ('c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', null,
          '[{"id": "f1", "name": "Champion", "type": "text"}, {"id": "f2", "name": "Budget known", "type": "yes_no"}]', '11111111-0000-0000-0000-000000000001');
insert into probe_reads select 'r_lists', count(*) from personal_deal_field_sets;
select 'result 1: ' || count(*) from personal_deal_field_sets;

\echo '--- 2. R sets values on D1 (expect: allowed) ---'
insert into personal_deal_field_values(company_id, owner_id, prospect_id, field_id, field_type, action, value, client_key) values
  ('c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', 'd0000000-0000-0000-0000-0000000000d1', 'f1', 'text', 'write', '{"text": "Betty Ross runs it"}', '22222222-0000-0000-0000-000000000001'),
  ('c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', 'd0000000-0000-0000-0000-0000000000d1', 'f2', 'yes_no', 'write', '{"yes": true}', '22222222-0000-0000-0000-000000000002'),
  ('c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', 'd0000000-0000-0000-0000-0000000000d2', 'f1', 'text', 'write', '{"text": "Keep warm"}', '22222222-0000-0000-0000-000000000003');
insert into probe_reads select 'r_values', count(*) from personal_deal_field_values;

\echo '--- 3. R writes a field not on their list, and a known field with the wrong type (expect: refused by policy) ---'
insert into personal_deal_field_values(company_id, owner_id, prospect_id, field_id, field_type, action, value, client_key) values
  ('c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', 'd0000000-0000-0000-0000-0000000000d1', 'nope', 'text', 'write', '{"text": "x"}', '22222222-0000-0000-0000-0000000000f1');
insert into personal_deal_field_values(company_id, owner_id, prospect_id, field_id, field_type, action, value, client_key) values
  ('c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', 'd0000000-0000-0000-0000-0000000000d1', 'f2', 'text', 'write', '{"text": "x"}', '22222222-0000-0000-0000-0000000000f2');

\echo '--- 4. the same press key again (expect: refused, unique key) ---'
insert into personal_deal_field_values(company_id, owner_id, prospect_id, field_id, field_type, action, value, client_key) values
  ('c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', 'd0000000-0000-0000-0000-0000000000d1', 'f1', 'text', 'write', '{"text": "twice"}', '22222222-0000-0000-0000-000000000001');

\echo '--- 5. two new lists made from the same list (expect: the second refused) ---'
insert into personal_deal_field_sets(company_id, owner_id, prev_id, fields, client_key)
  select 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', id, '[{"id": "f1", "name": "Champion", "type": "text"}]', '11111111-0000-0000-0000-000000000002' from personal_deal_field_sets;
insert into personal_deal_field_sets(company_id, owner_id, prev_id, fields, client_key)
  select 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', min(id), '[]', '11111111-0000-0000-0000-000000000003' from personal_deal_field_sets;
insert into probe_reads select 'r_lists_after', count(*) from personal_deal_field_sets;

\echo '--- 6. R edits and deletes (expect: 0 rows) ---'
update personal_deal_field_values set value = '{"text": "edited"}';
delete from personal_deal_field_values;
delete from personal_deal_field_sets;

\echo '--- 7. manager M (sees R''s deal) reads R''s fields and writes as R (expect: none / refused) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
insert into probe_reads select 'm_deal', count(*) from remote_prospects where id = 'd0000000-0000-0000-0000-0000000000d1';
insert into probe_reads select 'm_lists', count(*) from personal_deal_field_sets;
insert into probe_reads select 'm_values', count(*) from personal_deal_field_values;
insert into probe_reads select 'm_live', count(*) from personal_deal_field_values_live;
insert into personal_deal_field_sets(company_id, owner_id, prev_id, fields, client_key)
  values ('c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', null, '[]', '11111111-0000-0000-0000-0000000000f3');
-- M gives their OWN list a field with R's field id and type, so only the owner check can refuse the forged value below.
insert into personal_deal_field_sets(company_id, owner_id, prev_id, fields, client_key)
  values ('c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', null, '[{"id": "f1", "name": "Champion", "type": "text"}]', '11111111-0000-0000-0000-0000000000f4');
insert into personal_deal_field_values(company_id, owner_id, prospect_id, field_id, field_type, action, value, client_key) values
  ('c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', 'd0000000-0000-0000-0000-0000000000d1', 'f1', 'text', 'write', '{"text": "forged"}', '22222222-0000-0000-0000-0000000000f3');

\echo '--- 8. company admin A and another company''s admin B read (expect: none) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into probe_reads select 'a_values', count(*) from personal_deal_field_values;
insert into probe_reads select 'a_lists', count(*) from personal_deal_fields_current;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
insert into probe_reads select 'b_values', count(*) from personal_deal_field_values;
reset role;

\echo '--- 9. outside erasure: a rename to "(erased on request)" blanks nothing ---'
insert into remote_prospect_events(prospect_id, company_id, kind, value, actor_id)
  values ('d0000000-0000-0000-0000-0000000000d1', 'c1c1c1c1-0000-0000-0000-000000000001', 'name', '{"text": "(erased on request)"}', '00000000-0000-0000-0000-0000000000a1');
insert into probe_reads select 'plain_blanked', count(*) from personal_deal_field_values where value ->> 'text' = '[erased]';

\echo '--- 10. erasure by name: listed, then blanked in C1 only ---'
insert into probe_reads select 'name_found', count(*) from rss_erasure_brief_matches('c1c1c1c1-0000-0000-0000-000000000001', 'client_label', 'betty ross') where entity = 'personal_field';
insert into probe_reads select 'name_erased', rss_erase_brief_mentions('c1c1c1c1-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-0000000000e1', 'client_label', 'betty ross', '00000000-0000-0000-0000-0000000000a1', true);
insert into probe_reads select 'betty_left', count(*) from personal_deal_field_values where value ->> 'text' ilike '%betty%';
insert into probe_reads select 'warm_left', count(*) from personal_deal_field_values where value ->> 'text' = 'Keep warm';

\echo '--- 11. an erased deal D2 inside erasure: its text value blanked, the yes/no on D1 kept ---'
begin;
select set_config('rss.erasure', 'on', true);
insert into remote_prospect_events(prospect_id, company_id, kind, value, actor_id)
  values ('d0000000-0000-0000-0000-0000000000d2', 'c1c1c1c1-0000-0000-0000-000000000001', 'name', '{"text": "(erased on request)"}', '00000000-0000-0000-0000-0000000000a1');
commit;
insert into probe_reads select 'd2_text', count(*) from personal_deal_field_values where prospect_id = 'd0000000-0000-0000-0000-0000000000d2' and value ->> 'text' <> '[erased]';
insert into probe_reads select 'yes_kept', count(*) from personal_deal_field_values where value = '{"yes": true}'::jsonb;

\set ON_ERROR_STOP 1
do $assert$
declare
  v record; got jsonb := '{}'::jsonb;
begin
  for v in select who, n from probe_reads loop got := got || jsonb_build_object(v.who, v.n); end loop;
  if coalesce((got ->> 'r_lists')::int, 0) <> 1 then raise exception 'case 1: R read % of their own lists, expected 1 (FIXTURE broken if 0)', got ->> 'r_lists'; end if;
  if (got ->> 'r_values')::int <> 3 then raise exception 'case 2: R read % of their own values, expected 3', got ->> 'r_values'; end if;
  if exists (select 1 from personal_deal_field_values where client_key in ('22222222-0000-0000-0000-0000000000f1', '22222222-0000-0000-0000-0000000000f2')) then raise exception 'case 3: a value off the owner''s list, or of the wrong type, was written'; end if;
  if exists (select 1 from personal_deal_field_values where value ->> 'text' = 'twice') then raise exception 'case 4: one press key landed twice'; end if;
  if (got ->> 'r_lists_after')::int <> 2 then raise exception 'case 5: % lists after two changes from one list, expected 2', got ->> 'r_lists_after'; end if;
  if exists (select 1 from personal_deal_field_values where value ->> 'text' = 'edited') or (select count(*) from personal_deal_field_values) <> 3 then raise exception 'case 6: a value was edited or deleted through RLS'; end if;
  if (got ->> 'm_deal')::int <> 1 then raise exception 'case 7: the manager can''t open R''s deal, so the probe proves nothing (FIXTURE)'; end if;
  if (got ->> 'm_lists')::int <> 0 or (got ->> 'm_values')::int <> 0 or (got ->> 'm_live')::int <> 0 then raise exception 'case 7: the manager read R''s own fields'; end if;
  if exists (select 1 from personal_deal_field_sets where client_key = '11111111-0000-0000-0000-0000000000f3') or exists (select 1 from personal_deal_field_values where value ->> 'text' = 'forged') then raise exception 'case 7: the manager wrote as R'; end if;
  if (got ->> 'a_values')::int <> 0 or (got ->> 'a_lists')::int <> 0 then raise exception 'case 8: the company admin read R''s own fields'; end if;
  if (got ->> 'b_values')::int <> 0 then raise exception 'case 8: another company read R''s fields'; end if;
  if (got ->> 'plain_blanked')::int <> 0 then raise exception 'case 9: a rename outside erasure blanked a value'; end if;
  if (got ->> 'name_found')::int <> 1 then raise exception 'case 10: erasure by name listed % personal fields, expected 1', got ->> 'name_found'; end if;
  if (got ->> 'name_erased')::int < 1 then raise exception 'case 10: erasure by name blanked nothing'; end if;
  if (got ->> 'betty_left')::int <> 0 then raise exception 'case 10: the value naming her was kept'; end if;
  if (got ->> 'warm_left')::int <> 1 then raise exception 'case 10: a value not naming her was blanked'; end if;
  if (got ->> 'd2_text')::int <> 0 then raise exception 'case 11: an erased deal kept its text value'; end if;
  if (got ->> 'yes_kept')::int <> 1 then raise exception 'case 11: a yes/no value was blanked'; end if;
  raise notice 'probe 0600: all assertions hold';
end
$assert$;
