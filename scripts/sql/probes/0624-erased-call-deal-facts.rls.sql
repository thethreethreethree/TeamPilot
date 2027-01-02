-- 0624: erasing a call keeps that the customer spoke on it and that pricing came up (no words), so a deal's warnings
-- don't turn on because of an erasure; the words go. Only the call's current version counts; a plain delete writes no
-- fact; a fact is read where its call is (its rep, a manager, not a manager it is hidden from, not another company);
-- no client writes, edits or removes one.
\set ON_ERROR_STOP 0
set session_replication_role = replica;
insert into companies(id, name) values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co'),
  ('c2c2c2c2-0000-0000-0000-000000000002', 'Other Co') on conflict (id) do nothing;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a4'), ('00000000-0000-0000-0000-0000000000b1') on conflict do nothing;
insert into profiles(id, company_id, role, status, sales_coach_role) values
  ('00000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'active', null),
  ('00000000-0000-0000-0000-0000000000a4', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'active', 'admin'),
  ('00000000-0000-0000-0000-0000000000b1', 'c2c2c2c2-0000-0000-0000-000000000002', 'admin', 'active', null)
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, status = 'active', sales_coach_role = excluded.sales_coach_role;
insert into coaching_sessions(id, company_id, agent_id, context, status, started_at) values
  ('50000000-0000-0000-0000-000000000091', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone', 'ended', '2026-12-20T10:00:00Z'),
  ('50000000-0000-0000-0000-000000000092', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone', 'ended', '2026-12-21T10:00:00Z'),
  ('50000000-0000-0000-0000-000000000093', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone', 'ended', '2026-12-22T10:00:00Z'),
  ('50000000-0000-0000-0000-000000000094', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone', 'ended', '2026-12-23T10:00:00Z');
-- Call 91: pricing only on version 1; the customer speaks on version 2 (current). Call 92: the rep names a quote, the
-- customer never speaks. Call 93: the customer speaks; a company hide phrase hid it (from the manager, not its rep). Call 94:
-- pricing and the customer, never erased.
insert into coaching_transcript_segments(session_id, speaker, text, seq, version) values
  ('50000000-0000-0000-0000-000000000091', 'customer', 'What is the price?', 1, 1),
  ('50000000-0000-0000-0000-000000000091', 'agent', 'Hello there', 1, 2),
  ('50000000-0000-0000-0000-000000000091', 'customer', 'Hi, thanks for calling', 2, 2),
  ('50000000-0000-0000-0000-000000000092', 'agent', 'I will send the quote', 1, 1),
  ('50000000-0000-0000-0000-000000000093', 'customer', 'Sounds good', 1, 1),
  ('50000000-0000-0000-0000-000000000094', 'customer', 'Our budget is set', 1, 1);
-- A company hide phrase hid call 93 (its phrase row is left out: replica mode, as it isn't what this reads).
insert into call_hides(company_id, session_id, phrase_id, phrase) values
  ('c1c1c1c1-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000093', '7a000000-0000-0000-0000-000000000001', 'probe phrase');
insert into remote_prospects(id, company_id, rep_id, created_by) values
  ('d0000000-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1'),
  ('d0000000-0000-0000-0000-000000000002', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1');
insert into remote_prospect_calls(prospect_id, session_id, company_id, linked_by) values
  ('d0000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000091', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1'),
  ('d0000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000092', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1');
insert into erasure_requests(id, company_id, requested_by, match_kind, match_hash, match_hint) values
  ('e0000000-0000-0000-0000-0000000000f2', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a4', 'client_label', repeat('c', 64), 'C…s');
set session_replication_role = origin;
create temp table probe_reads (who text, n int);
grant all on probe_reads to authenticated;

-- A plain delete outside an erasure removes nothing and writes no fact.
delete from coaching_transcript_segments where session_id = '50000000-0000-0000-0000-000000000094';
insert into probe_reads select 'plain_facts', count(*) from erased_call_deal_facts;

select rss_erase_sessions('c1c1c1c1-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-0000000000f2',
  array['50000000-0000-0000-0000-000000000091', '50000000-0000-0000-0000-000000000092', '50000000-0000-0000-0000-000000000093']::uuid[],
  '00000000-0000-0000-0000-0000000000a4') is not null;
insert into probe_reads select 'lines_left', count(*) from coaching_transcript_segments where session_id in ('50000000-0000-0000-0000-000000000091', '50000000-0000-0000-0000-000000000092', '50000000-0000-0000-0000-000000000093');
insert into probe_reads select 'facts', count(*) from erased_call_deal_facts;
insert into probe_reads select 'spoke_91', count(*) from erased_call_deal_facts where session_id = '50000000-0000-0000-0000-000000000091' and fact = 'customer_spoke';
insert into probe_reads select 'pricing_91', count(*) from erased_call_deal_facts where session_id = '50000000-0000-0000-0000-000000000091' and fact = 'pricing';
insert into probe_reads select 'pricing_92', count(*) from erased_call_deal_facts where session_id = '50000000-0000-0000-0000-000000000092' and fact = 'pricing';
insert into probe_reads select 'spoke_92', count(*) from erased_call_deal_facts where session_id = '50000000-0000-0000-0000-000000000092' and fact = 'customer_spoke';
-- The deal's facts as its warnings read them.
insert into probe_reads select 'd1_two_way', count(*) from rss_deal_signals(array['d0000000-0000-0000-0000-000000000001']::uuid[]) s where s.last_two_way_at = '2026-12-20T10:00:00Z';
insert into probe_reads select 'd1_pricing', count(*) from rss_deal_signals(array['d0000000-0000-0000-0000-000000000001']::uuid[]) s where s.pricing_mentioned;
insert into probe_reads select 'd2_two_way', count(*) from rss_deal_signals(array['d0000000-0000-0000-0000-000000000002']::uuid[]) s where s.last_two_way_at is not null;
insert into probe_reads select 'd2_pricing', count(*) from rss_deal_signals(array['d0000000-0000-0000-0000-000000000002']::uuid[]) s where s.pricing_mentioned;

-- Clients hold select only, and the service role reads only (the grant below would otherwise hide a missing revoke).
insert into probe_reads select 'client_writes', count(*) from (values ('authenticated'), ('anon'), ('service_role')) r(role), (values ('insert'), ('update'), ('delete')) p(priv)
  where has_table_privilege(r.role, 'public.erased_call_deal_facts', p.priv);
insert into probe_reads select 'anon_reads_priv', count(*) where has_table_privilege('anon', 'public.erased_call_deal_facts', 'select');
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into probe_reads select 'rep_reads', count(*) from erased_call_deal_facts;
insert into erased_call_deal_facts(session_id, fact, company_id) values
  ('50000000-0000-0000-0000-000000000094', 'pricing', 'c1c1c1c1-0000-0000-0000-000000000001');
update erased_call_deal_facts set fact = 'pricing';
delete from erased_call_deal_facts;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a4';
insert into probe_reads select 'manager_reads', count(*) from erased_call_deal_facts;
insert into probe_reads select 'manager_hidden', count(*) from erased_call_deal_facts where session_id = '50000000-0000-0000-0000-000000000093';
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
insert into probe_reads select 'other_reads', count(*) from erased_call_deal_facts;
reset role;
insert into probe_reads select 'after_writes', count(*) from erased_call_deal_facts;
insert into probe_reads select 'after_writes_spoke', count(*) from erased_call_deal_facts where fact = 'customer_spoke';

\set ON_ERROR_STOP 1
do $assert$
declare r record; got jsonb := '{}'::jsonb;
begin
  for r in select who, n from probe_reads loop got := got || jsonb_build_object(r.who, r.n); end loop;
  if (got ->> 'plain_facts')::int <> 0 then raise exception 'erased_call_deal_facts: a plain delete wrote a fact'; end if;
  if (got ->> 'lines_left')::int <> 0 then raise exception 'erasure: % transcript lines left', got ->> 'lines_left'; end if;
  if (got ->> 'facts')::int <> 3 then raise exception 'erased_call_deal_facts: % facts, expected 3 (91 spoke, 92 pricing, 93 spoke)', got ->> 'facts'; end if;
  if (got ->> 'spoke_91')::int <> 1 then raise exception 'erased_call_deal_facts: call 91 lost that the customer spoke'; end if;
  if (got ->> 'pricing_91')::int <> 0 then raise exception 'erased_call_deal_facts: call 91 kept pricing from an older version'; end if;
  if (got ->> 'pricing_92')::int <> 1 then raise exception 'erased_call_deal_facts: call 92 lost that pricing came up'; end if;
  if (got ->> 'spoke_92')::int <> 0 then raise exception 'erased_call_deal_facts: call 92 says the customer spoke; only the rep did'; end if;
  if (got ->> 'd1_two_way')::int <> 1 then raise exception 'rss_deal_signals: deal 1 lost its last two-way call to the erasure'; end if;
  if (got ->> 'd1_pricing')::int <> 0 then raise exception 'rss_deal_signals: deal 1 reads pricing it never had on a current version'; end if;
  if (got ->> 'd2_two_way')::int <> 0 then raise exception 'rss_deal_signals: deal 2 reads a two-way call it never had'; end if;
  if (got ->> 'd2_pricing')::int <> 1 then raise exception 'rss_deal_signals: deal 2 lost its pricing to the erasure'; end if;
  if (got ->> 'client_writes')::int <> 0 then raise exception 'erased_call_deal_facts: % write privilege(s) held by a client or the service role', got ->> 'client_writes'; end if;
  if (got ->> 'anon_reads_priv')::int <> 0 then raise exception 'erased_call_deal_facts: anon can select'; end if;
  if (got ->> 'rep_reads')::int <> 3 then raise exception 'erased_call_deal_facts: the call''s rep read %, expected 3', got ->> 'rep_reads'; end if;
  if (got ->> 'manager_reads')::int <> 2 then raise exception 'erased_call_deal_facts: the manager read %, expected 2 (not the hidden call)', got ->> 'manager_reads'; end if;
  if (got ->> 'manager_hidden')::int <> 0 then raise exception 'erased_call_deal_facts: the manager read a fact of a call hidden from them'; end if;
  if (got ->> 'other_reads')::int <> 0 then raise exception 'erased_call_deal_facts: another company read %', got ->> 'other_reads'; end if;
  if (got ->> 'after_writes')::int <> 3 or (got ->> 'after_writes_spoke')::int <> 2 then raise exception 'erased_call_deal_facts: a client write, edit or removal took'; end if;
  raise notice 'probe 0624 erased call deal facts: all assertions hold';
end
$assert$;
