-- 0621: when a tracker was switched off. The database stamps it, once, on the on → off change and on an insert made off;
-- a writer's own time is never kept, a second update never moves it, and a tracker inserted on has none.
\set ON_ERROR_STOP 0
set session_replication_role = replica;
insert into companies(id, name) values ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co') on conflict (id) do nothing;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a2') on conflict do nothing;
insert into profiles(id, company_id, role, status) values ('00000000-0000-0000-0000-0000000000a2', 'c1c1c1c1-0000-0000-0000-000000000001', 'admin', 'active')
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, status = 'active';
set session_replication_role = origin;
create temp table probe_reads (who text, n int);

-- Inserted on, with a made-up switch-off time: none is kept.
insert into keyword_trackers(id, company_id, name, phrases, active, draft, created_by, deactivated_at) values
  ('6d000000-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', 'On', array['budget'], true, false, '00000000-0000-0000-0000-0000000000a2', '2000-01-01');
-- Inserted off, with an old time: the database's moment is kept.
insert into keyword_trackers(id, company_id, name, phrases, active, draft, created_by, deactivated_at) values
  ('6d000000-0000-0000-0000-000000000002', 'c1c1c1c1-0000-0000-0000-000000000001', 'Off', array['pain'], false, false, '00000000-0000-0000-0000-0000000000a2', '2000-01-01');
insert into probe_reads select 'on_unstamped', count(*) from keyword_trackers where id = '6d000000-0000-0000-0000-000000000001' and deactivated_at is null;
insert into probe_reads select 'off_stamped', count(*) from keyword_trackers where id = '6d000000-0000-0000-0000-000000000002' and deactivated_at > now() - interval '1 hour';
-- An update that leaves it on can't set one.
update keyword_trackers set deactivated_at = '2000-01-01' where id = '6d000000-0000-0000-0000-000000000001';
insert into probe_reads select 'still_unstamped', count(*) from keyword_trackers where id = '6d000000-0000-0000-0000-000000000001' and deactivated_at is null;
-- Switched off with an old time: the database's moment is kept.
update keyword_trackers set active = false, deactivated_at = '2000-01-01' where id = '6d000000-0000-0000-0000-000000000001';
insert into probe_reads select 'switched_stamped', count(*) from keyword_trackers where id = '6d000000-0000-0000-0000-000000000001' and deactivated_at > now() - interval '1 hour';
-- A later update can't move it.
update keyword_trackers set deactivated_at = '2000-01-01' where id = '6d000000-0000-0000-0000-000000000001';
insert into probe_reads select 'kept', count(*) from keyword_trackers where id = '6d000000-0000-0000-0000-000000000001' and deactivated_at > now() - interval '1 hour';
-- An update of a tracker already off keeps its old time (review round 76: a restamp on every update of an off tracker
-- passed the checks above, which run in one transaction where now() doesn't move).
set session_replication_role = replica;
update keyword_trackers set deactivated_at = '2026-01-01T00:00:00Z' where id = '6d000000-0000-0000-0000-000000000002';
set session_replication_role = origin;
update keyword_trackers set active = false where id = '6d000000-0000-0000-0000-000000000002';
insert into probe_reads select 'old_kept', count(*) from keyword_trackers where id = '6d000000-0000-0000-0000-000000000002' and deactivated_at = '2026-01-01T00:00:00Z';
-- The live view carries the column.
insert into probe_reads select 'view_has_column', count(*) from information_schema.columns where table_name = 'keyword_trackers_live' and column_name = 'deactivated_at';

\set ON_ERROR_STOP 1
do $assert$
declare r record; got jsonb := '{}'::jsonb;
begin
  for r in select who, n from probe_reads loop got := got || jsonb_build_object(r.who, r.n); end loop;
  if (got ->> 'on_unstamped')::int <> 1 then raise exception 'keyword_trackers: a tracker inserted on kept a switch-off time'; end if;
  if (got ->> 'off_stamped')::int <> 1 then raise exception 'keyword_trackers: a tracker inserted off kept the writer''s time'; end if;
  if (got ->> 'still_unstamped')::int <> 1 then raise exception 'keyword_trackers: an update of an on tracker set a switch-off time'; end if;
  if (got ->> 'switched_stamped')::int <> 1 then raise exception 'keyword_trackers: switching off kept the writer''s time'; end if;
  if (got ->> 'kept')::int <> 1 then raise exception 'keyword_trackers: a later update moved the switch-off time'; end if;
  if (got ->> 'old_kept')::int <> 1 then raise exception 'keyword_trackers: an update of a tracker already off moved its switch-off time'; end if;
  if (got ->> 'view_has_column')::int <> 1 then raise exception 'keyword_trackers_live: no deactivated_at'; end if;
  raise notice 'probe 0621 tracker deactivated_at: all assertions hold';
end
$assert$;
