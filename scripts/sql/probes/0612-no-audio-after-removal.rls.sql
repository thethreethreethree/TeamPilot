-- 0612: once a call's recording is marked removed, no writer (the service role included) can give it a recording
-- again; clearing the pointer still works; an unmarked call takes a recording as before.
\set ON_ERROR_STOP 1
set session_replication_role = replica;
insert into companies(id, name) values ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co') on conflict (id) do nothing;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a1') on conflict do nothing;
insert into profiles(id, company_id, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'active')
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, status = 'active';
insert into coaching_sessions(id, company_id, agent_id, context, audio_asset_url) values
  ('50000000-0000-0000-0000-000000000081', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone', 'assets/co/old.webm'),
  ('50000000-0000-0000-0000-000000000082', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone', null);
set session_replication_role = origin;
update coaching_sessions set audio_removed_at = now() where id = '50000000-0000-0000-0000-000000000081';

do $assert$
declare refused boolean := false; v text;
begin
  -- Clearing the pointer of a marked call is how removal finishes: allowed.
  update coaching_sessions set audio_asset_url = null where id = '50000000-0000-0000-0000-000000000081';
  select audio_asset_url into v from coaching_sessions where id = '50000000-0000-0000-0000-000000000081';
  if v is not null then raise exception 'no audio after removal: clearing a marked call''s pointer did not take'; end if;
  -- Setting one again is refused, with the message the app recognises.
  begin
    update coaching_sessions set audio_asset_url = 'assets/co/late.webm' where id = '50000000-0000-0000-0000-000000000081';
  exception when others then
    refused := sqlerrm like 'RSS: audio removed%';
  end;
  if not refused then raise exception 'no audio after removal: a marked call was given a recording again'; end if;
  -- An unmarked call still takes one.
  update coaching_sessions set audio_asset_url = 'assets/co/new.webm' where id = '50000000-0000-0000-0000-000000000082';
  select audio_asset_url into v from coaching_sessions where id = '50000000-0000-0000-0000-000000000082';
  if v is distinct from 'assets/co/new.webm' then raise exception 'no audio after removal: an unmarked call was refused a recording'; end if;
  raise notice 'probe 0612 no audio after removal: all assertions hold';
end
$assert$;
