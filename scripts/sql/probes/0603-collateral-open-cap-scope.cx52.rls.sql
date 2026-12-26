-- Cross-exam round 52: 0603's open cap is "at most 100 an hour PER LINK". The 0603 probe has one link and only recent
-- opens, so a cap counted across every link (S16) or over a day (S17) passes it. Two links: 100 recent opens on link 1
-- must not stop link 2's open; 100 opens on link 1 two hours ago must not stop link 1's open now.
-- Passes on 357c2525e; fails under either mutation.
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
insert into collateral_link_opens(link_id) select '11111111-0000-0000-0000-000000000001' from generate_series(1, 100);
set session_replication_role = origin;
grant usage on schema public to anon;
create temp table probe_reads (who text, n int);
grant all on probe_reads to anon;

set role anon;
select public.record_collateral_open('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA2');
reset role;
insert into probe_reads select 'link2_after_link1_full', count(*) from collateral_link_opens where link_id = '11111111-0000-0000-0000-000000000002';
-- Link 1's 100 opens move two hours back: the hour holds none, so the next open counts.
update collateral_link_opens set opened_at = now() - interval '2 hours' where link_id = '11111111-0000-0000-0000-000000000001';
set role anon;
select public.record_collateral_open('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1');
reset role;
insert into probe_reads select 'link1_next_hour', count(*) from collateral_link_opens where link_id = '11111111-0000-0000-0000-000000000001' and opened_at > now() - interval '1 hour';

\set ON_ERROR_STOP 1
do $assert$
declare v record; got jsonb := '{}'::jsonb;
begin
  for v in select who, n from probe_reads loop got := got || jsonb_build_object(v.who, v.n); end loop;
  if (got ->> 'link2_after_link1_full')::int <> 1 then raise exception 'cap: another link''s 100 opens stopped this link''s open (% counted, expected 1)', got ->> 'link2_after_link1_full'; end if;
  if (got ->> 'link1_next_hour')::int <> 1 then raise exception 'cap: opens older than an hour still counted against the cap (% counted, expected 1)', got ->> 'link1_next_hour'; end if;
  raise notice 'probe 0603 cap scope: all assertions hold';
end
$assert$;
