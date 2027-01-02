-- 0619: sales plays. A manager launches a play of live trackers for some or all reps; a rep reads the company's plays and
-- can't launch or stop one; another company reads none; a play names only live trackers and people of its own company,
-- each message once; the same press twice is one play; a play stops once; nothing is edited or removed through RLS; who
-- launched or stopped it and when are the server's.
\set ON_ERROR_STOP 0
set session_replication_role = replica;
insert into companies(id, name) values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co'),
  ('c2c2c2c2-0000-0000-0000-000000000002', 'Other Co') on conflict (id) do nothing;
insert into auth.users(id) values
  ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2'), ('00000000-0000-0000-0000-0000000000b1') on conflict do nothing;
insert into profiles(id, company_id, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'c1c1c1c1-0000-0000-0000-000000000001', 'admin', 'active'),
  ('00000000-0000-0000-0000-0000000000b1', 'c2c2c2c2-0000-0000-0000-000000000002', 'admin', 'active')
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, status = 'active';
insert into keyword_trackers(id, company_id, name, phrases, active, draft, created_by) values
  ('6a000000-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', 'Ask for the budget', array['budget'], true, false, '00000000-0000-0000-0000-0000000000a2'),
  ('6a000000-0000-0000-0000-000000000002', 'c1c1c1c1-0000-0000-0000-000000000001', 'A draft', array['draft'], true, true, '00000000-0000-0000-0000-0000000000a2'),
  ('6a000000-0000-0000-0000-000000000003', 'c1c1c1c1-0000-0000-0000-000000000001', 'Switched off', array['off'], false, false, '00000000-0000-0000-0000-0000000000a2'),
  ('6a000000-0000-0000-0000-000000000004', 'c2c2c2c2-0000-0000-0000-000000000002', 'Theirs', array['theirs'], true, false, '00000000-0000-0000-0000-0000000000b1')
on conflict (id) do nothing;
set session_replication_role = origin;
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
create temp table probe_reads (who text, n int);
grant all on probe_reads to authenticated;

set role authenticated;
-- The manager launches one play for everyone, with an old time and someone else's name (the server's are kept).
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
insert into sales_plays(id, company_id, name, tracker_ids, starts_on, client_key, created_at, created_by) values
  ('6b000000-0000-0000-0000-000000000001', 'c1c1c1c1-0000-0000-0000-000000000001', 'Budget first', array['6a000000-0000-0000-0000-000000000001']::uuid[], current_date, '6c000000-0000-0000-0000-000000000001', '2000-01-01', '00000000-0000-0000-0000-0000000000a1');
-- Refused, each on its own: the same press again, a draft, a switched-off tracker, another company's tracker, one message
-- twice, a rep from another company.
insert into sales_plays(company_id, name, tracker_ids, starts_on, client_key) values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'Budget first', array['6a000000-0000-0000-0000-000000000001']::uuid[], current_date, '6c000000-0000-0000-0000-000000000001');
insert into sales_plays(company_id, name, tracker_ids, starts_on, client_key) values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'x', array['6a000000-0000-0000-0000-000000000002']::uuid[], current_date, gen_random_uuid());
insert into sales_plays(company_id, name, tracker_ids, starts_on, client_key) values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'x', array['6a000000-0000-0000-0000-000000000003']::uuid[], current_date, gen_random_uuid());
insert into sales_plays(company_id, name, tracker_ids, starts_on, client_key) values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'x', array['6a000000-0000-0000-0000-000000000004']::uuid[], current_date, gen_random_uuid());
insert into sales_plays(company_id, name, tracker_ids, starts_on, client_key) values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'x', array['6a000000-0000-0000-0000-000000000001', '6a000000-0000-0000-0000-000000000001']::uuid[], current_date, gen_random_uuid());
insert into sales_plays(company_id, name, tracker_ids, rep_ids, starts_on, client_key) values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'x', array['6a000000-0000-0000-0000-000000000001']::uuid[], array['00000000-0000-0000-0000-0000000000b1']::uuid[], current_date, gen_random_uuid());
-- A play for one rep of the company is fine.
insert into sales_plays(id, company_id, name, tracker_ids, rep_ids, starts_on, client_key) values
  ('6b000000-0000-0000-0000-000000000002', 'c1c1c1c1-0000-0000-0000-000000000001', 'Just Ana', array['6a000000-0000-0000-0000-000000000001']::uuid[], array['00000000-0000-0000-0000-0000000000a1']::uuid[], current_date, gen_random_uuid());

-- The rep reads both, and can't launch, stop, edit or remove one.
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into probe_reads select 'rep_reads', count(*) from sales_plays;
insert into sales_plays(company_id, name, tracker_ids, starts_on, client_key) values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'Rep play', array['6a000000-0000-0000-0000-000000000001']::uuid[], current_date, gen_random_uuid());
insert into sales_play_stops(company_id, play_id) values ('c1c1c1c1-0000-0000-0000-000000000001', '6b000000-0000-0000-0000-000000000001');
update sales_plays set name = 'changed';
delete from sales_plays;

-- Another company reads none and can't stop one (its own company id, or the play's).
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
insert into probe_reads select 'other_reads', count(*) from sales_plays;
insert into sales_play_stops(company_id, play_id) values ('c2c2c2c2-0000-0000-0000-000000000002', '6b000000-0000-0000-0000-000000000001');
insert into sales_play_stops(company_id, play_id) values ('c1c1c1c1-0000-0000-0000-000000000001', '6b000000-0000-0000-0000-000000000001');
-- Nor launch a play into this company with its tracker (cross-exam round 74: the insert policy's company check is the
-- only thing refusing it, since the tracker check runs with the definer's rights).
insert into sales_plays(company_id, name, tracker_ids, starts_on, client_key) values
  ('c1c1c1c1-0000-0000-0000-000000000001', 'x', array['6a000000-0000-0000-0000-000000000001']::uuid[], current_date, gen_random_uuid());

-- The manager stops the first play, with an old time; a second stop is refused; nothing is edited or removed.
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
insert into sales_play_stops(company_id, play_id, stopped_at, stopped_by) values ('c1c1c1c1-0000-0000-0000-000000000001', '6b000000-0000-0000-0000-000000000001', '2000-01-01', '00000000-0000-0000-0000-0000000000a1');
insert into sales_play_stops(company_id, play_id) values ('c1c1c1c1-0000-0000-0000-000000000001', '6b000000-0000-0000-0000-000000000001');
update sales_plays set name = 'changed';
delete from sales_plays;
update sales_play_stops set stopped_at = '2000-01-01';
delete from sales_play_stops;
reset role;
insert into probe_reads select 'plays', count(*) from sales_plays;
insert into probe_reads select 'stops', count(*) from sales_play_stops;
insert into probe_reads select 'changed', count(*) from sales_plays where name in ('changed', 'Rep play', 'x');
insert into probe_reads select 'stamped', count(*) from sales_plays where id = '6b000000-0000-0000-0000-000000000001' and created_by = '00000000-0000-0000-0000-0000000000a2' and created_at > now() - interval '1 hour';
insert into probe_reads select 'stop_stamped', count(*) from sales_play_stops where stopped_by = '00000000-0000-0000-0000-0000000000a2' and stopped_at > now() - interval '1 hour';

\set ON_ERROR_STOP 1
do $assert$
declare r record; got jsonb := '{}'::jsonb;
begin
  for r in select who, n from probe_reads loop got := got || jsonb_build_object(r.who, r.n); end loop;
  if (got ->> 'plays')::int <> 2 then raise exception 'sales_plays: % plays, expected 2 (the refused launches and the rep''s must not land)', got ->> 'plays'; end if;
  if (got ->> 'rep_reads')::int <> 2 then raise exception 'sales_plays: the rep read %, expected the company''s 2', got ->> 'rep_reads'; end if;
  if (got ->> 'other_reads')::int <> 0 then raise exception 'sales_plays: another company read %, expected 0', got ->> 'other_reads'; end if;
  if (got ->> 'changed')::int <> 0 then raise exception 'sales_plays: an edit or a refused launch took'; end if;
  if (got ->> 'stamped')::int <> 1 then raise exception 'sales_plays: the launch kept the writer''s time or name'; end if;
  if (got ->> 'stops')::int <> 1 then raise exception 'sales_play_stops: % stops, expected the manager''s one', got ->> 'stops'; end if;
  if (got ->> 'stop_stamped')::int <> 1 then raise exception 'sales_play_stops: the stop kept the writer''s time or name, or was removed'; end if;
  raise notice 'probe 0619 sales plays: all assertions hold';
end
$assert$;
