-- 0607: record_collateral_open_counted says whether THIS press counted an open. A buyer's (anon) first press counts and
-- returns the link; a press by someone signed in to the sending company returns the link and counts nothing; a press at
-- the hour's cap of 100 returns the link and counts nothing; an unknown token is null; anon may call it.
\set ON_ERROR_STOP 0
\pset tuples_only on
set session_replication_role = replica;
insert into companies(id, name) values ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co') on conflict (id) do nothing;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a3') on conflict do nothing;
insert into profiles(id, company_id, role, status) values ('00000000-0000-0000-0000-0000000000a3', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'active') on conflict (id) do nothing;
insert into remote_prospects(id, company_id, rep_id, created_by) values ('d0000000-0000-0000-0000-0000000000d1', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a3');
insert into email_templates(template_id, company_id, owner_id, actor_id, kind, is_company, name, body, link_url) values
  ('7e000000-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a3', 'collateral', true, 'Pricing deck', 'b', 'https://files.example.com/deck.pdf');
insert into collateral_links(id, token, company_id, prospect_id, template_id, name, link_url, created_by, client_key) values
  ('11111111-0000-0000-0000-000000000001', 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1', 'c1c1c1c1-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-0000000000d1', '7e000000-0000-0000-0000-000000000001', 'Pricing deck', 'https://files.example.com/deck.pdf', '00000000-0000-0000-0000-0000000000a3', 'eeeeeeee-0000-0000-0000-000000000001'),
  ('11111111-0000-0000-0000-000000000002', 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA2', 'c1c1c1c1-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-0000000000d1', '7e000000-0000-0000-0000-000000000001', 'Pricing deck', 'https://files.example.com/deck.pdf', '00000000-0000-0000-0000-0000000000a3', 'eeeeeeee-0000-0000-0000-000000000002');
insert into collateral_link_opens(link_id) select '11111111-0000-0000-0000-000000000002' from generate_series(1, 100);
set session_replication_role = origin;
grant usage on schema public to anon;
create temp table probe_reads (who text, v jsonb);
grant all on probe_reads to anon, authenticated;

set role anon;
set request.jwt.claim.sub = '';
insert into probe_reads select 'anon_first', public.record_collateral_open_counted('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1');
insert into probe_reads select 'anon_capped', public.record_collateral_open_counted('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA2');
insert into probe_reads select 'anon_unknown', coalesce(public.record_collateral_open_counted('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA9'), 'null'::jsonb);
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
insert into probe_reads select 'own_company', public.record_collateral_open_counted('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1');
reset role;
insert into probe_reads select 'link1_opens', to_jsonb(count(*)) from collateral_link_opens where link_id = '11111111-0000-0000-0000-000000000001';
insert into probe_reads select 'link2_opens', to_jsonb(count(*)) from collateral_link_opens where link_id = '11111111-0000-0000-0000-000000000002';

\set ON_ERROR_STOP 1
do $assert$
declare r record; got jsonb := '{}'::jsonb;
begin
  for r in select who, v from probe_reads loop got := got || jsonb_build_object(r.who, r.v); end loop;
  if got -> 'anon_first' is distinct from '{"url": "https://files.example.com/deck.pdf", "counted": true}'::jsonb then raise exception 'counted: a buyer''s first press read %', got -> 'anon_first'; end if;
  if got -> 'anon_capped' is distinct from '{"url": "https://files.example.com/deck.pdf", "counted": false}'::jsonb then raise exception 'counted: a press at the cap read %', got -> 'anon_capped'; end if;
  if got -> 'anon_unknown' is distinct from 'null'::jsonb then raise exception 'counted: an unknown token read %', got -> 'anon_unknown'; end if;
  if got -> 'own_company' is distinct from '{"url": "https://files.example.com/deck.pdf", "counted": false}'::jsonb then raise exception 'counted: the sending company''s own press read %', got -> 'own_company'; end if;
  if (got ->> 'link1_opens')::int <> 1 then raise exception 'counted: link 1 holds % opens, expected 1 (only the buyer''s press)', got ->> 'link1_opens'; end if;
  if (got ->> 'link2_opens')::int <> 100 then raise exception 'counted: link 2 holds % opens, expected the cap of 100', got ->> 'link2_opens'; end if;
  raise notice 'probe 0607 counted: all assertions hold';
end
$assert$;
