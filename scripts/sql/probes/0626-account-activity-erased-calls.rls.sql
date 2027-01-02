-- 0626 (cross-exam round 78): (1) an erased call still counts toward its account's activity (rss_account_activity_calls
-- and 0375's rss_account_activity read 0624's customer_spoke fact), for the rep and never for another company; (2) a
-- customer line the rep cut out (trim) was never "the customer spoke", and an erasure must not turn it into one or into
-- "pricing came up" (0624's trigger leaves trimmed lines out).
\set ON_ERROR_STOP 0
set session_replication_role = replica;
insert into companies(id, name) values ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co') on conflict (id) do nothing;
insert into companies(id, name) values ('c2c2c2c2-0000-0000-0000-000000000002', 'Other Co') on conflict (id) do nothing;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a4'), ('00000000-0000-0000-0000-0000000000b1') on conflict do nothing;
insert into profiles(id, company_id, role, status, sales_coach_role) values
  ('00000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'active', null),
  ('00000000-0000-0000-0000-0000000000a4', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'active', 'admin'),
  ('00000000-0000-0000-0000-0000000000b1', 'c2c2c2c2-0000-0000-0000-000000000002', 'admin', 'active', null)
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, status = 'active', sales_coach_role = excluded.sales_coach_role;
insert into coaching_sessions(id, company_id, agent_id, context, status, started_at) values
  ('50000000-0000-0000-0000-000000000095', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone', 'ended', '2026-12-24T10:00:00Z'),
  ('50000000-0000-0000-0000-000000000096', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone', 'ended', now() - interval '10 days');
-- Call 95: the only customer line (it names a price) sits 30-40 s in, inside a trim of 20-60 s.
insert into coaching_transcript_segments(session_id, speaker, text, seq, version, spoken_at, ended_at) values
  ('50000000-0000-0000-0000-000000000095', 'agent', 'Hello there', 1, 1, '2026-12-24T10:00:01Z', '2026-12-24T10:00:03Z'),
  ('50000000-0000-0000-0000-000000000095', 'customer', 'What does it cost?', 2, 1, '2026-12-24T10:00:30Z', '2026-12-24T10:00:40Z'),
  ('50000000-0000-0000-0000-000000000096', 'customer', 'Sounds good to me', 1, 1, now() - interval '10 days', now() - interval '10 days');
insert into recording_trims(id, company_id, session_id, start_ms, end_ms, trimmed_by) values
  (gen_random_uuid(), 'c1c1c1c1-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000095', 20000, 60000, '00000000-0000-0000-0000-0000000000a1');
insert into remote_prospects(id, company_id, rep_id, created_by) values
  ('d0000000-0000-0000-0000-000000000005', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1'),
  ('d0000000-0000-0000-0000-000000000006', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1');
insert into remote_prospect_calls(prospect_id, session_id, company_id, linked_by) values
  ('d0000000-0000-0000-0000-000000000005', '50000000-0000-0000-0000-000000000095', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1'),
  ('d0000000-0000-0000-0000-000000000006', '50000000-0000-0000-0000-000000000096', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1');
insert into accounts(id, company_id, created_by) values ('acc00000-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1');
insert into remote_prospect_events(prospect_id, company_id, kind, value, actor_id) values
  ('d0000000-0000-0000-0000-000000000006', 'c1c1c1c1-0000-0000-0000-000000000001', 'account', '{"account_id":"acc00000-0000-0000-0000-000000000001"}', '00000000-0000-0000-0000-0000000000a1');
insert into erasure_requests(id, company_id, requested_by, match_kind, match_hash, match_hint) values
  ('e0000000-0000-0000-0000-0000000000f7', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a4', 'client_label', repeat('d', 64), 'D…s');
set session_replication_role = origin;
create temp table probe_reads (who text, n int);
grant insert on probe_reads to authenticated;

insert into probe_reads select 'd5_two_way_before', count(*) from rss_deal_signals(array['d0000000-0000-0000-0000-000000000005']::uuid[]) s where s.last_two_way_at is not null;
insert into probe_reads select 'd5_pricing_before', count(*) from rss_deal_signals(array['d0000000-0000-0000-0000-000000000005']::uuid[]) s where s.pricing_mentioned;
insert into probe_reads select 'acct_calls_before', count(*) from rss_account_activity_calls(array['acc00000-0000-0000-0000-000000000001']::uuid[]);
-- As the app runs it: the service role (auth.uid() null).
set role service_role;
select rss_erase_sessions('c1c1c1c1-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-0000000000f7',
  array['50000000-0000-0000-0000-000000000095', '50000000-0000-0000-0000-000000000096']::uuid[], '00000000-0000-0000-0000-0000000000a4') is not null;
reset role;
insert into probe_reads select 'd5_two_way_after', count(*) from rss_deal_signals(array['d0000000-0000-0000-0000-000000000005']::uuid[]) s where s.last_two_way_at is not null;
insert into probe_reads select 'd5_pricing_after', count(*) from rss_deal_signals(array['d0000000-0000-0000-0000-000000000005']::uuid[]) s where s.pricing_mentioned;
insert into probe_reads select 'd6_two_way_after', count(*) from rss_deal_signals(array['d0000000-0000-0000-0000-000000000006']::uuid[]) s where s.last_two_way_at is not null;
insert into probe_reads select 'acct_calls_after', count(*) from rss_account_activity_calls(array['acc00000-0000-0000-0000-000000000001']::uuid[]);
insert into probe_reads select 'acct_old_after', count(*) from rss_account_activity(array['acc00000-0000-0000-0000-000000000001']::uuid[]);
grant usage on schema public to authenticated;
grant select on all tables in schema public to authenticated;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into probe_reads select 'rep_acct_after', count(*) from rss_account_activity_calls(array['acc00000-0000-0000-0000-000000000001']::uuid[]);
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
insert into probe_reads select 'other_acct_after', count(*) from rss_account_activity_calls(array['acc00000-0000-0000-0000-000000000001']::uuid[]);
reset role;

\set ON_ERROR_STOP 1
do $assert$
declare r record; got jsonb := '{}'::jsonb;
begin
  for r in select who, n from probe_reads loop got := got || jsonb_build_object(r.who, r.n); end loop;
  raise notice '0626 reads: %', got;
  if coalesce((got ->> 'd5_two_way_before')::int, -1) <> 0 or coalesce((got ->> 'd5_pricing_before')::int, -1) <> 0 then raise exception 'setup: the trimmed line was read before the erasure'; end if;
  if coalesce((got ->> 'd5_two_way_after')::int, -1) <> 0 then raise exception '0624: an erasure turned a trimmed customer line into "the customer spoke"'; end if;
  if coalesce((got ->> 'd5_pricing_after')::int, -1) <> 0 then raise exception '0624: an erasure turned a trimmed line into "pricing came up"'; end if;
  if coalesce((got ->> 'd6_two_way_after')::int, -1) <> 1 then raise exception '0624: deal 6 lost its two-way call to the erasure'; end if;
  if coalesce((got ->> 'acct_calls_before')::int, -1) <> 1 then raise exception 'setup: the account had no two-way call before the erasure'; end if;
  if coalesce((got ->> 'acct_calls_after')::int, -1) <> 1 then raise exception '0626: rss_account_activity_calls dropped the erased call (%)', got ->> 'acct_calls_after'; end if;
  if coalesce((got ->> 'acct_old_after')::int, -1) <> 1 then raise exception '0626: rss_account_activity dropped the erased call'; end if;
  if coalesce((got ->> 'rep_acct_after')::int, -1) <> 1 then raise exception '0626: the rep''s account activity lost the erased call (%)', got ->> 'rep_acct_after'; end if;
  if coalesce((got ->> 'other_acct_after')::int, -1) <> 0 then raise exception '0626: another company counts the erased call'; end if;
  raise notice '0626 probe: assertions hold';
end
$assert$;
