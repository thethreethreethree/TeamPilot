-- Cross-exam round 52: 0604 orders by "waiting" and says its terms are supportWaiting()'s, term for term (CLAUDE.md §2.2).
-- supportWaiting() is strict: a reply at the same moment as support's latest answer does not wait
-- (src/lib/support/__tests__/supportWaiting.test.ts, "or at the same moment, does not"). The 0604 probe has no such tie,
-- so `>=` in the SQL (S21) passes it. Here X has a reply at exactly its answer's time and Y was answered later: neither
-- waits, so Y (newer activity) is listed before X. Passes on 357c2525e; fails under `>=`.
\set ON_ERROR_STOP 0
\pset tuples_only on
set session_replication_role = replica;
insert into companies(id, name) values ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co'), ('c3e7f389-3df6-48c8-876b-0cd4baf5c2a7', 'Vendor Co') on conflict (id) do nothing;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000f1') on conflict do nothing;
insert into profiles(id, company_id, role, status, full_name) values
  ('00000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', 'admin', 'active', 'Rita Rep'),
  ('00000000-0000-0000-0000-0000000000f1', 'c3e7f389-3df6-48c8-876b-0cd4baf5c2a7', 'admin', 'active', 'Vee Vendor')
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, status = 'active';
insert into feedback(id, company_id, author_id, kind, title) values
  ('fb000000-0000-0000-0000-00000000000a', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'bug', 'X'),
  ('fb000000-0000-0000-0000-00000000000b', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'bug', 'Y');
insert into support_requests(id, company_id, feedback_id, sent_by, sent_at) values
  ('5e000000-0000-0000-0000-00000000000a', 'c1c1c1c1-0000-0000-0000-000000000001', 'fb000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a1', '2026-01-01'),
  ('5e000000-0000-0000-0000-00000000000b', 'c1c1c1c1-0000-0000-0000-000000000001', 'fb000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000a1', '2026-01-01');
insert into support_request_events(request_id, status, note, by_id, by_support, at) values
  ('5e000000-0000-0000-0000-00000000000a', 'fixed', '', '00000000-0000-0000-0000-0000000000f1', true, '2026-06-01 10:00:00'),
  ('5e000000-0000-0000-0000-00000000000a', null, 'Thanks', '00000000-0000-0000-0000-0000000000a1', false, '2026-06-01 10:00:00'),
  ('5e000000-0000-0000-0000-00000000000b', 'fixed', '', '00000000-0000-0000-0000-0000000000f1', true, '2026-06-02 10:00:00');
set session_replication_role = origin;
create temp table probe_reads (who text, n int);
grant all on probe_reads to authenticated;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
create temp table inbox as select row_number() over () as pos, i.* from support_inbox() i;
insert into probe_reads select 'rows', count(*) from inbox;
insert into probe_reads select 'y_first', count(*) from inbox where pos = 1 and id = '5e000000-0000-0000-0000-00000000000b';
reset role;
\set ON_ERROR_STOP 1
do $assert$
declare v record; got jsonb := '{}'::jsonb;
begin
  for v in select who, n from probe_reads loop got := got || jsonb_build_object(v.who, v.n); end loop;
  if (got ->> 'rows')::int <> 2 then raise exception 'FIXTURE: % rows, expected 2', got ->> 'rows'; end if;
  if (got ->> 'y_first')::int <> 1 then raise exception 'tie: a reply at the same moment as the answer was listed as waiting (supportWaiting says it does not wait)'; end if;
  raise notice 'probe 0604 tie: all assertions hold';
end
$assert$;
