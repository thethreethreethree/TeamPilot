-- 0622: erasing a call keeps the fact that a tracker fired on it, so the deal's stage checklist stays met; the words go.
-- A plain delete of hits writes no fact; a hit on an older transcript version leaves none; no person reads one (0623,
-- review round 76), even with the table granted; no client writes, edits or removes one; a fact counts only for the deal
-- whose call it is.
\set ON_ERROR_STOP 0
set session_replication_role = replica;
insert into companies(id, name) values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co'),
  ('c2c2c2c2-0000-0000-0000-000000000002', 'Other Co') on conflict (id) do nothing;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000b1') on conflict do nothing;
insert into profiles(id, company_id, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', 'admin', 'active'),
  ('00000000-0000-0000-0000-0000000000b1', 'c2c2c2c2-0000-0000-0000-000000000002', 'admin', 'active')
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, status = 'active';
insert into coaching_sessions(id, company_id, agent_id, context, status) values
  ('50000000-0000-0000-0000-000000000091', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone', 'ended'),
  ('50000000-0000-0000-0000-000000000092', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone', 'ended');
insert into keyword_trackers(id, company_id, name, phrases, active, draft, created_by) values
  ('6a000000-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', 'Ask for the budget', array['budget'], true, false, '00000000-0000-0000-0000-0000000000a1'),
  ('6a000000-0000-0000-0000-000000000002', 'c1c1c1c1-0000-0000-0000-000000000001', 'Old words', array['old'], true, false, '00000000-0000-0000-0000-0000000000a1');
insert into session_interaction_stats(session_id, company_id, rep_id, transcript_version, estimated, longest_rep_monologue_ms, longest_customer_story_ms) values
  ('50000000-0000-0000-0000-000000000091', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 2, false, 1000, 1000),
  ('50000000-0000-0000-0000-000000000092', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 1, false, 1000, 1000);
-- Call 91: the budget said twice on its current version (2), "old" only on version 1. Call 92: not erased.
insert into tracker_hits(tracker_id, session_id, company_id, rep_id, seq, speaker, matched, transcript_version) values
  ('6a000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000091', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 1, 'rep', 'budget', 2),
  ('6a000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000091', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 5, 'rep', 'budget', 2),
  ('6a000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000091', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 2, 'rep', 'old', 1),
  ('6a000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000092', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 1, 'rep', 'old', 1);
insert into remote_prospects(id, company_id, rep_id, created_by) values
  ('d0000000-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1');
insert into remote_prospects(id, company_id, rep_id, created_by) values
  ('d0000000-0000-0000-0000-000000000002', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1');
insert into remote_prospect_calls(prospect_id, session_id, company_id, linked_by) values
  ('d0000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000091', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1'),
  ('d0000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000092', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1');
insert into deal_stage_lists(company_id, stages, actor_id) values
  ('c1c1c1c1-0000-0000-0000-000000000001', '[{"id":"s-prop","name":"Proposal","kind":"open","requires":["6a000000-0000-0000-0000-000000000001"]}]', '00000000-0000-0000-0000-0000000000a1');
insert into erasure_requests(id, company_id, requested_by, match_kind, match_hash, match_hint) values
  ('e0000000-0000-0000-0000-0000000000f1', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'client_label', repeat('b', 64), 'B…s');
set session_replication_role = origin;
create temp table probe_reads (who text, n int);
grant all on probe_reads to authenticated;

-- A plain delete outside an erasure removes nothing and writes no fact.
delete from tracker_hits where session_id = '50000000-0000-0000-0000-000000000092';
insert into probe_reads select 'plain_facts', count(*) from erased_call_tracker_facts;
insert into probe_reads select 'met_before', cardinality(rss_stage_missing('d0000000-0000-0000-0000-000000000001', 'Proposal'));

select rss_erase_sessions('c1c1c1c1-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-0000000000f1',
  array['50000000-0000-0000-0000-000000000091']::uuid[], '00000000-0000-0000-0000-0000000000a1') is not null;
insert into probe_reads select 'hits_left', count(*) from tracker_hits where session_id = '50000000-0000-0000-0000-000000000091';
insert into probe_reads select 'facts', count(*) from erased_call_tracker_facts where session_id = '50000000-0000-0000-0000-000000000091';
insert into probe_reads select 'budget_fact', count(*) from erased_call_tracker_facts where tracker_id = '6a000000-0000-0000-0000-000000000001';
insert into probe_reads select 'met_after', cardinality(rss_stage_missing('d0000000-0000-0000-0000-000000000001', 'Proposal'));
-- Deal 2's only call never said the budget: call 91's fact is not deal 2's.
insert into probe_reads select 'other_deal_missing', cardinality(rss_stage_missing('d0000000-0000-0000-0000-000000000002', 'Proposal'));

-- 0623 took every client privilege away (cross-exam round 77: the grant below would otherwise hide a missing revoke).
insert into probe_reads select 'client_privs', count(*) from (values ('authenticated'), ('anon')) r(role), (values ('select'), ('insert'), ('update'), ('delete')) p(priv)
  where has_table_privilege(r.role, 'public.erased_call_tracker_facts', p.priv);
insert into probe_reads select 'service_writes', count(*) from (values ('insert'), ('update'), ('delete')) p(priv)
  where has_table_privilege('service_role', 'public.erased_call_tracker_facts', p.priv);
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into probe_reads select 'own_reads', count(*) from erased_call_tracker_facts;
insert into erased_call_tracker_facts(session_id, tracker_id, company_id, rep_id) values
  ('50000000-0000-0000-0000-000000000092', '6a000000-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1');
update erased_call_tracker_facts set rep_id = null;
delete from erased_call_tracker_facts;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
insert into probe_reads select 'other_reads', count(*) from erased_call_tracker_facts;
reset role;
insert into probe_reads select 'after_writes', count(*) from erased_call_tracker_facts where rep_id is not null;

\set ON_ERROR_STOP 1
do $assert$
declare r record; got jsonb := '{}'::jsonb;
begin
  for r in select who, n from probe_reads loop got := got || jsonb_build_object(r.who, r.n); end loop;
  if (got ->> 'plain_facts')::int <> 0 then raise exception 'erased_call_tracker_facts: a plain delete wrote a fact'; end if;
  if (got ->> 'met_before')::int <> 0 then raise exception 'rss_stage_missing: the checklist was open before the erasure'; end if;
  if (got ->> 'hits_left')::int <> 0 then raise exception 'erasure: % tracker hits left', got ->> 'hits_left'; end if;
  if (got ->> 'facts')::int <> 1 then raise exception 'erased_call_tracker_facts: % facts, expected 1 (the budget, once; not the old version''s)', got ->> 'facts'; end if;
  if (got ->> 'budget_fact')::int <> 1 then raise exception 'erased_call_tracker_facts: the budget fact is missing'; end if;
  if (got ->> 'met_after')::int <> 0 then raise exception 'rss_stage_missing: erasing the call reopened the checklist'; end if;
  if (got ->> 'other_deal_missing')::int <> 1 then raise exception 'rss_stage_missing: another deal''s erased call met this deal''s checklist'; end if;
  if (got ->> 'client_privs')::int <> 0 then raise exception 'erased_call_tracker_facts: a client role holds % privilege(s) (0623)', got ->> 'client_privs'; end if;
  if (got ->> 'service_writes')::int <> 0 then raise exception 'erased_call_tracker_facts: the service role can write (0623)'; end if;
  if (got ->> 'own_reads')::int <> 0 then raise exception 'erased_call_tracker_facts: the company admin read %, expected none (0623)', got ->> 'own_reads'; end if;
  if (got ->> 'other_reads')::int <> 0 then raise exception 'erased_call_tracker_facts: another company read %', got ->> 'other_reads'; end if;
  if (got ->> 'after_writes')::int <> 1 then raise exception 'erased_call_tracker_facts: a client write, edit or removal took'; end if;
  raise notice 'probe 0622 erased call tracker facts: all assertions hold';
end
$assert$;
