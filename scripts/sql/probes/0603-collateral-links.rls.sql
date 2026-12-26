-- scripts/sql/probes/0603-collateral-links.rls.sql
--
-- 0603's tracked collateral links (C-DEAL-69, 2026-12-26) exercised AS EACH ROLE, under RLS, on a fresh database. Rep R
-- adds a link for the company's collateral on their own deal and reads it back. A link whose name or address differs
-- from the library item, on a colleague's deal R can't open, on another company's deal, or made as someone else, or for
-- the rep's own personal collateral is refused. Anyone holding the token (anon) first reads who sent it, what it is and
-- where it leads, which counts nothing, then gets the address with one open counted; a token that isn't one gets nothing.
-- Once the library item's link changes, the token leads nowhere and counts nothing (review round 51). R's manager reads the link and its open; R's colleague and another company read neither. Opens stop being
-- counted at 100 an hour per link. Append-only: update and delete through RLS change nothing.
--
-- CI runs this automatically: scripts/migration-apply-audit.mjs PASS 3. If result 1 is 0, the FIXTURE is broken.
\set ON_ERROR_STOP 0
\pset tuples_only on

set session_replication_role = replica;
insert into companies(id, name) values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co'),
  ('c2c2c2c2-0000-0000-0000-000000000002', 'Other Co')
on conflict (id) do nothing;
insert into auth.users(id) values
  ('00000000-0000-0000-0000-0000000000a2'), ('00000000-0000-0000-0000-0000000000a3'),
  ('00000000-0000-0000-0000-0000000000a4'), ('00000000-0000-0000-0000-0000000000b1');
insert into profiles(id, company_id, role, sales_coach_role, status) values
  ('00000000-0000-0000-0000-0000000000a2', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'admin', 'active'),
  ('00000000-0000-0000-0000-0000000000a3', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', null, 'active'),
  ('00000000-0000-0000-0000-0000000000a4', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', null, 'active'),
  ('00000000-0000-0000-0000-0000000000b1', 'c2c2c2c2-0000-0000-0000-000000000002', 'admin', null, 'active')
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, sales_coach_role = excluded.sales_coach_role, status = 'active';
-- R's deal D1, colleague R2's deal D2, and another company's deal DF.
insert into remote_prospects(id, company_id, rep_id, created_by) values
  ('d0000000-0000-0000-0000-0000000000d1', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a3'),
  ('d0000000-0000-0000-0000-0000000000d2', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-0000000000a4'),
  ('d0000000-0000-0000-0000-0000000000df', 'c2c2c2c2-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1');
-- The company's collateral, made by the manager.
insert into email_templates(template_id, company_id, owner_id, actor_id, kind, is_company, name, body, link_url) values
  ('7e000000-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a2', 'collateral', true, 'Pricing deck', 'Send after a pricing question.', 'https://files.example.com/deck.pdf'),
  ('7e000000-0000-0000-0000-000000000002', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a3', 'collateral', false, 'My deck', 'Mine.', 'https://evil.example.com/mine');
set session_replication_role = origin;

grant usage on schema public to authenticated, anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
create temp table probe_reads (who text, n int);
grant all on probe_reads to authenticated, anon;

set role authenticated;
\echo '--- 1. R adds a link for the company collateral on their own deal (expect: allowed) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
-- Sent with a date of its own: the server's clock is stored instead (cross-exam round 51).
insert into collateral_links(token, company_id, prospect_id, template_id, name, link_url, created_by, client_key, created_at) values
  ('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1', 'c1c1c1c1-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-0000000000d1', '7e000000-0000-0000-0000-000000000001', 'Pricing deck', 'https://files.example.com/deck.pdf', '00000000-0000-0000-0000-0000000000a3', 'eeeeeeee-0000-0000-0000-000000000001', '2020-01-01');
-- The same press sent again after no answer adds no second send.
insert into collateral_links(token, company_id, prospect_id, template_id, name, link_url, created_by, client_key) values
  ('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA8', 'c1c1c1c1-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-0000000000d1', '7e000000-0000-0000-0000-000000000001', 'Pricing deck', 'https://files.example.com/deck.pdf', '00000000-0000-0000-0000-0000000000a3', 'eeeeeeee-0000-0000-0000-000000000001');
insert into probe_reads select 'r_links', count(*) from collateral_links;
select 'result 1: ' || count(*) from collateral_links;

\echo '--- 2. another address, another name, a colleague''s deal, another company''s deal, made as someone else (expect: refused) ---'
insert into collateral_links(token, company_id, prospect_id, template_id, name, link_url, created_by, client_key) values
  ('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA2', 'c1c1c1c1-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-0000000000d1', '7e000000-0000-0000-0000-000000000001', 'Pricing deck', 'https://evil.example.com/x', '00000000-0000-0000-0000-0000000000a3', 'eeeeeeee-0000-0000-0000-000000000002');
insert into collateral_links(token, company_id, prospect_id, template_id, name, link_url, created_by, client_key) values
  ('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA3', 'c1c1c1c1-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-0000000000d1', '7e000000-0000-0000-0000-000000000001', 'Free money', 'https://files.example.com/deck.pdf', '00000000-0000-0000-0000-0000000000a3', 'eeeeeeee-0000-0000-0000-000000000003');
insert into collateral_links(token, company_id, prospect_id, template_id, name, link_url, created_by, client_key) values
  ('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA4', 'c1c1c1c1-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-0000000000d2', '7e000000-0000-0000-0000-000000000001', 'Pricing deck', 'https://files.example.com/deck.pdf', '00000000-0000-0000-0000-0000000000a3', 'eeeeeeee-0000-0000-0000-000000000004');
insert into collateral_links(token, company_id, prospect_id, template_id, name, link_url, created_by, client_key) values
  ('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA5', 'c2c2c2c2-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-0000000000df', '7e000000-0000-0000-0000-000000000001', 'Pricing deck', 'https://files.example.com/deck.pdf', '00000000-0000-0000-0000-0000000000a3', 'eeeeeeee-0000-0000-0000-000000000005');
insert into collateral_links(token, company_id, prospect_id, template_id, name, link_url, created_by, client_key) values
  ('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA6', 'c1c1c1c1-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-0000000000d1', '7e000000-0000-0000-0000-000000000001', 'Pricing deck', 'https://files.example.com/deck.pdf', '00000000-0000-0000-0000-0000000000a2', 'eeeeeeee-0000-0000-0000-000000000006');
-- R's own personal collateral (not the company's) is refused: a rep cannot make an elostate.com link lead anywhere.
insert into collateral_links(token, company_id, prospect_id, template_id, name, link_url, created_by, client_key) values
  ('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA7', 'c1c1c1c1-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-0000000000d1', '7e000000-0000-0000-0000-000000000002', 'My deck', 'https://evil.example.com/mine', '00000000-0000-0000-0000-0000000000a3', 'eeeeeeee-0000-0000-0000-000000000007');

\echo '--- 3. anyone with the token gets the address, and one open is counted; a bad token gets nothing ---'
reset role;
set role anon;
set request.jwt.claim.sub = '';
insert into probe_reads select 'anon_info', count(*) from public.collateral_link_info('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1') where name = 'Pricing deck' and company_name = 'Probe Co' and link_url = 'https://files.example.com/deck.pdf';
insert into probe_reads select 'anon_info_bad', count(*) from public.collateral_link_info('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA9');
reset role;
insert into probe_reads select 'opens_after_info', count(*) from collateral_link_opens;
set role anon;
set request.jwt.claim.sub = '';
insert into probe_reads select 'anon_url', count(*) from (select public.record_collateral_open('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1') u) x where u = 'https://files.example.com/deck.pdf';
insert into probe_reads select 'anon_bad', count(*) from (select public.record_collateral_open('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA9') u) x where u is not null;
insert into probe_reads select 'anon_short', count(*) from (select public.record_collateral_open('short') u) x where u is not null;
reset role;
-- R's manager, signed in, presses Continue on the link: it goes on, and counts nothing (cross-exam round 51).
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
insert into probe_reads select 'team_url', count(*) from (select public.record_collateral_open('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1') u) x where u = 'https://files.example.com/deck.pdf';
reset role;
insert into probe_reads select 'team_opens', count(*) from collateral_link_opens;
-- Someone signed in to ANOTHER company is not the sender's team: their press counts (then taken back here, so the
-- counts below are unchanged).
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select public.record_collateral_open('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1');
reset role;
insert into probe_reads select 'other_opens', count(*) from collateral_link_opens;
delete from collateral_link_opens where id = (select max(id) from collateral_link_opens);
insert into probe_reads select 'stamped', count(*) from collateral_links where created_at > now() - interval '1 hour';
set role authenticated;

\echo '--- 4. R''s manager reads the link and its open; R''s colleague and another company read neither ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
insert into probe_reads select 'm_links', count(*) from collateral_links;
insert into probe_reads select 'm_opens', count(*) from collateral_link_opens;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a4';
insert into probe_reads select 'r2_links', count(*) from collateral_links;
insert into probe_reads select 'r2_opens', count(*) from collateral_link_opens;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
insert into probe_reads select 'b_links', count(*) from collateral_links;
insert into probe_reads select 'b_opens', count(*) from collateral_link_opens;

\echo '--- 5. nobody adds an open directly, edits or deletes (expect: nothing changes) ---'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
insert into collateral_link_opens(link_id) select id from collateral_links;
update collateral_links set link_url = 'https://evil.example.com/x';
delete from collateral_link_opens;
delete from collateral_links;
reset role;
insert into probe_reads select 'all_links', count(*) from collateral_links where link_url = 'https://files.example.com/deck.pdf';
insert into probe_reads select 'all_opens', count(*) from collateral_link_opens;

\echo '--- 6. at most 100 opens an hour per link ---'
insert into collateral_link_opens(link_id) select id from collateral_links, generate_series(1, 98);
set role anon;
set request.jwt.claim.sub = '';
select public.record_collateral_open('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1');
select public.record_collateral_open('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1');
reset role;
insert into probe_reads select 'capped', count(*) from collateral_link_opens;

\echo '--- 7. the manager changes the library item's link: the old token leads nowhere and counts nothing ---'
delete from collateral_link_opens where opened_at > now() - interval '2 hours' and id > (select min(id) from collateral_link_opens);
insert into email_templates(template_id, company_id, owner_id, actor_id, kind, is_company, name, body, link_url) values
  ('7e000000-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a2', 'collateral', true, 'Pricing deck', 'Send after a pricing question.', 'https://files.example.com/deck-v2.pdf');
set role anon;
set request.jwt.claim.sub = '';
insert into probe_reads select 'moved_info', count(*) from public.collateral_link_info('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1');
insert into probe_reads select 'moved_url', count(*) from (select public.record_collateral_open('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1') u) x where u is not null;
reset role;
insert into probe_reads select 'moved_opens', count(*) from collateral_link_opens;

\set ON_ERROR_STOP 1
do $assert$
declare
  v record; got jsonb := '{}'::jsonb;
begin
  for v in select who, n from probe_reads loop got := got || jsonb_build_object(v.who, v.n); end loop;
  if coalesce((got ->> 'r_links')::int, 0) <> 1 then raise exception 'case 1: R read % links, expected 1 (FIXTURE broken if 0)', got ->> 'r_links'; end if;
  if (got ->> 'all_links')::int <> 1 then raise exception 'case 2/5: % links on record with the library address, expected 1 (a refused link landed, or one was edited or deleted)', got ->> 'all_links'; end if;
  if exists (select 1 from collateral_links where token <> 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1') then raise exception 'case 2: a link that should be refused landed'; end if;
  if coalesce((got ->> 'anon_info')::int, 0) <> 1 or (got ->> 'anon_info_bad')::int <> 0 then raise exception 'case 3: the page did not read who sent it, what it is and where it leads, or read a token that is not one'; end if;
  if (got ->> 'opens_after_info')::int <> 0 then raise exception 'case 3: reading the page counted an open'; end if;
  if (got ->> 'anon_url')::int <> 1 then raise exception 'case 3: the token did not lead to the library address'; end if;
  if coalesce((got ->> 'team_url')::int, 0) <> 1 then raise exception 'case 3: a signed-in teammate''s press did not go on to the library address'; end if;
  if coalesce((got ->> 'team_opens')::int, -1) <> 1 then raise exception 'case 3: a signed-in teammate''s press counted an open (% opens, expected 1)', got ->> 'team_opens'; end if;
  if coalesce((got ->> 'other_opens')::int, -1) <> 2 then raise exception 'case 3: a press by someone signed in to another company was not counted (% opens, expected 2)', got ->> 'other_opens'; end if;
  if coalesce((got ->> 'stamped')::int, 0) <> 1 then raise exception 'case 1: the browser''s date was stored for when the link was added'; end if;
  if (got ->> 'anon_bad')::int <> 0 or (got ->> 'anon_short')::int <> 0 then raise exception 'case 3: a token that is not one led somewhere'; end if;
  if (got ->> 'm_links')::int <> 1 or (got ->> 'm_opens')::int <> 1 then raise exception 'case 4: the manager read % links and % opens, expected 1 and 1', got ->> 'm_links', got ->> 'm_opens'; end if;
  if (got ->> 'r2_links')::int <> 0 or (got ->> 'r2_opens')::int <> 0 then raise exception 'case 4: a colleague read another rep''s deal links'; end if;
  if (got ->> 'b_links')::int <> 0 or (got ->> 'b_opens')::int <> 0 then raise exception 'case 4: another company read the links'; end if;
  if (got ->> 'all_opens')::int <> 1 then raise exception 'case 5: % opens on record, expected 1 (an open was added or deleted through RLS)', got ->> 'all_opens'; end if;
  if (got ->> 'capped')::int <> 100 then raise exception 'case 6: % opens after the cap, expected 100', got ->> 'capped'; end if;
  if (got ->> 'moved_info')::int <> 0 or (got ->> 'moved_url')::int <> 0 then raise exception 'case 7: a token still led on after its library item''s link changed'; end if;
  if (got ->> 'moved_opens')::int <> 1 then raise exception 'case 7: % opens after the link changed, expected 1 (an open was counted for a link that leads nowhere)', got ->> 'moved_opens'; end if;
  if (select count(*) from pg_policies where schemaname = 'public' and policyname = 'mfa_required' and tablename in ('collateral_links', 'collateral_link_opens')) <> 2 then raise exception 'mfa_required is missing on a collateral table'; end if;
  raise notice 'probe 0603: all assertions hold';
end
$assert$;
