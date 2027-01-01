-- 0613: rss_note_live_listen_if_none writes a listener's start once per call; a second call writes nothing; another
-- listener, or the same listener on another call, still gets their own row; signed-in users cannot call it.
\set ON_ERROR_STOP 1
set session_replication_role = replica;
insert into companies(id, name) values ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co') on conflict (id) do nothing;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2'), ('00000000-0000-0000-0000-0000000000a3') on conflict do nothing;
insert into profiles(id, company_id, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'c1c1c1c1-0000-0000-0000-000000000001', 'admin', 'active'),
  ('00000000-0000-0000-0000-0000000000a3', 'c1c1c1c1-0000-0000-0000-000000000001', 'admin', 'active')
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, status = 'active';
insert into coaching_sessions(id, company_id, agent_id, context) values
  ('50000000-0000-0000-0000-000000000091', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone'),
  ('50000000-0000-0000-0000-000000000092', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone');
set session_replication_role = origin;

do $assert$
declare c1 constant uuid := 'c1c1c1c1-0000-0000-0000-000000000001';
  s1 constant uuid := '50000000-0000-0000-0000-000000000091'; s2 constant uuid := '50000000-0000-0000-0000-000000000092';
  rep constant uuid := '00000000-0000-0000-0000-0000000000a1';
  m1 constant uuid := '00000000-0000-0000-0000-0000000000a2'; m2 constant uuid := '00000000-0000-0000-0000-0000000000a3';
  n int; wrote boolean; can boolean;
begin
  wrote := rss_note_live_listen_if_none(c1, s1, rep, m1);
  if not wrote then raise exception 'note once: the first start was not written'; end if;
  wrote := rss_note_live_listen_if_none(c1, s1, rep, m1);
  if wrote then raise exception 'note once: a second start by the same listener was written'; end if;
  select count(*) into n from live_listens where session_id = s1 and listener_id = m1;
  if n <> 1 then raise exception 'note once: % rows for one listener on one call', n; end if;
  if not rss_note_live_listen_if_none(c1, s1, rep, m2) then raise exception 'note once: another listener was not written'; end if;
  if not rss_note_live_listen_if_none(c1, s2, rep, m1) then raise exception 'note once: the same listener on another call was not written'; end if;
  select has_function_privilege('authenticated', 'public.rss_note_live_listen_if_none(uuid, uuid, uuid, uuid)', 'execute') into can;
  if can then raise exception 'note once: signed-in users can call it'; end if;
  raise notice 'probe 0613 note live listen once: all assertions hold';
end
$assert$;
