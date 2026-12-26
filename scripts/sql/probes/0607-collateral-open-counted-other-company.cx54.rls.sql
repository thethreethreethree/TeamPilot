-- cx54 (survivor S1): 0607 counts no open only for someone signed in to the SENDING company. The shipped probe never
-- presses as a signed-in user of ANOTHER company, so dropping "and p.company_id = c.company_id" (every signed-in
-- EloState user counts none, so a buyer who is themselves an EloState customer never fires the agent) passed it.
-- Run on a migrated copy: a buyer signed in to another company counts the open.
\set ON_ERROR_STOP 0
\pset tuples_only on
set session_replication_role = replica;
insert into companies(id, name) values ('c1c1c1c1-0000-0000-0000-000000000001', 'Sender'), ('c2c2c2c2-0000-0000-0000-000000000002', 'Buyer Co') on conflict (id) do nothing;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a3'), ('00000000-0000-0000-0000-0000000000b7') on conflict do nothing;
insert into profiles(id, company_id, role, status) values
  ('00000000-0000-0000-0000-0000000000a3', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000b7', 'c2c2c2c2-0000-0000-0000-000000000002', 'member', 'active') on conflict (id) do nothing;
insert into remote_prospects(id, company_id, rep_id, created_by) values ('d0000000-0000-0000-0000-0000000000d1', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a3');
insert into email_templates(template_id, company_id, owner_id, actor_id, kind, is_company, name, body, link_url) values
  ('7e000000-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a3', 'collateral', true, 'Pricing deck', 'b', 'https://files.example.com/deck.pdf');
insert into collateral_links(id, token, company_id, prospect_id, template_id, name, link_url, created_by, client_key) values
  ('11111111-0000-0000-0000-000000000001', 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1', 'c1c1c1c1-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-0000000000d1', '7e000000-0000-0000-0000-000000000001', 'Pricing deck', 'https://files.example.com/deck.pdf', '00000000-0000-0000-0000-0000000000a3', 'eeeeeeee-0000-0000-0000-000000000001');
set session_replication_role = origin;
create temp table probe_reads (who text, v jsonb);
grant all on probe_reads to anon, authenticated;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b7';
insert into probe_reads select 'other_company', public.record_collateral_open_counted('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1');
reset role;
insert into probe_reads select 'opens', to_jsonb(count(*)) from collateral_link_opens where link_id = '11111111-0000-0000-0000-000000000001';
\set ON_ERROR_STOP 1
do $assert$
declare got jsonb := (select jsonb_object_agg(who, v) from probe_reads);
begin
  if got -> 'other_company' is distinct from '{"url": "https://files.example.com/deck.pdf", "counted": true}'::jsonb then raise exception 'cx54: a buyer signed in to another company read %', got -> 'other_company'; end if;
  if (got ->> 'opens')::int <> 1 then raise exception 'cx54: % opens, expected 1', got ->> 'opens'; end if;
  raise notice 'probe cx54 other-company: holds';
end
$assert$;
