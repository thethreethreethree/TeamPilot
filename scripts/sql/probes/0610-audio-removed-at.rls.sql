-- 0610: a call's "audio removed" mark is the server's alone. The call's own rep, who may update their row, can neither
-- set it nor clear it once the server set it (clearing it would reopen an erased call to uploads); the service role
-- can set it.
\set ON_ERROR_STOP 0
set session_replication_role = replica;
insert into companies(id, name) values ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co') on conflict (id) do nothing;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a1') on conflict do nothing;
insert into profiles(id, company_id, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'active')
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, status = 'active';
insert into coaching_sessions(id, company_id, agent_id, context) values
  ('50000000-0000-0000-0000-000000000061', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone'),
  ('50000000-0000-0000-0000-000000000062', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone');
set session_replication_role = origin;
-- The server marks call 62.
update coaching_sessions set audio_removed_at = now() where id = '50000000-0000-0000-0000-000000000062';
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
-- The rep tries to mark call 61 and to clear call 62's mark.
update coaching_sessions set audio_removed_at = now() where id = '50000000-0000-0000-0000-000000000061';
update coaching_sessions set audio_removed_at = null where id = '50000000-0000-0000-0000-000000000062';
reset role;

\set ON_ERROR_STOP 1
do $assert$
declare a timestamptz; b timestamptz;
begin
  select audio_removed_at into a from coaching_sessions where id = '50000000-0000-0000-0000-000000000061';
  select audio_removed_at into b from coaching_sessions where id = '50000000-0000-0000-0000-000000000062';
  if a is not null then raise exception 'audio_removed_at: the rep set the mark on their own call'; end if;
  if b is null then raise exception 'audio_removed_at: the rep cleared the server''s mark'; end if;
  raise notice 'probe 0610 audio removed at: all assertions hold';
end
$assert$;
