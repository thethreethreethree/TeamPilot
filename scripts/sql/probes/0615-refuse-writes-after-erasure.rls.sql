-- 0615: once a call is erased, nothing written from its words is stored again, by any writer (the service role
-- included): transcript lines, a brief and a summary event are refused; an event of another kind about the call and
-- writes for a call not erased go through; the mark can't be cleared.
\set ON_ERROR_STOP 1
set session_replication_role = replica;
insert into companies(id, name) values ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co') on conflict (id) do nothing;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a1') on conflict do nothing;
insert into profiles(id, company_id, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'active')
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, status = 'active';
insert into coaching_sessions(id, company_id, agent_id, context, status) values
  ('50000000-0000-0000-0000-000000000091', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone', 'ended'),
  ('50000000-0000-0000-0000-000000000092', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone', 'ended');
insert into erasure_requests(id, company_id, requested_by, match_kind, match_hash, match_hint) values
  ('e0000000-0000-0000-0000-0000000000f1', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'client_label', repeat('b', 64), 'B…s');
set session_replication_role = origin;
insert into coaching_transcript_segments(session_id, speaker, text, seq, version) values
  ('50000000-0000-0000-0000-000000000091', 'customer', 'Before the erasure.', 1, 1);
insert into live_tips(company_id, session_id, rep_id, sender_id, body, client_key) values
  ('c1c1c1c1-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000091', '00000000-0000-0000-0000-0000000000a1',
   '00000000-0000-0000-0000-0000000000a1', 'She said to call her husband', gen_random_uuid());
select rss_erase_sessions('c1c1c1c1-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-0000000000f1',
  array['50000000-0000-0000-0000-000000000091']::uuid[], '00000000-0000-0000-0000-0000000000a1');

do $assert$
declare refused boolean; n integer; e timestamptz;
begin
  select erased_at into e from coaching_sessions where id = '50000000-0000-0000-0000-000000000091';
  if e is null then raise exception 'write after erasure: the erasure did not mark the call'; end if;
  select count(*) into n from coaching_transcript_segments where session_id = '50000000-0000-0000-0000-000000000091';
  if n <> 0 then raise exception 'write after erasure: the erasure left % transcript lines', n; end if;
  select count(*) into n from live_tips where session_id = '50000000-0000-0000-0000-000000000091';
  if n <> 0 then raise exception 'write after erasure: the erasure left % live tips', n; end if;

  refused := false;
  begin
    insert into coaching_transcript_segments(session_id, speaker, text, seq, version) values
      ('50000000-0000-0000-0000-000000000091', 'customer', 'After the erasure.', 1, 2);
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception 'write after erasure: a transcript line was stored for an erased call'; end if;

  refused := false;
  begin
    insert into remote_call_briefs(session_id, company_id, rep_id, transcript_version) values
      ('50000000-0000-0000-0000-000000000091', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 2);
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception 'write after erasure: a brief was stored for an erased call'; end if;

  refused := false;
  begin
    insert into events(company_id, kind, subject, payload) values
      ('c1c1c1c1-0000-0000-0000-000000000001', 'coach.session_summary_generated', 'sales_session:50000000-0000-0000-0000-000000000091', '{"summary":"late"}');
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception 'write after erasure: a summary event was stored for an erased call'; end if;

  -- Not written from the call's words (a kind 0616 allows): still stored.
  insert into events(company_id, kind, subject, payload) values
    ('c1c1c1c1-0000-0000-0000-000000000001', 'coach.session_status_changed', 'sales_session:50000000-0000-0000-0000-000000000091', '{"status":"ended"}');
  -- A call not erased takes its lines and its summary as before.
  insert into coaching_transcript_segments(session_id, speaker, text, seq, version) values
    ('50000000-0000-0000-0000-000000000092', 'customer', 'Not erased.', 1, 1);
  insert into events(company_id, kind, subject, payload) values
    ('c1c1c1c1-0000-0000-0000-000000000001', 'coach.session_summary_generated', 'sales_session:50000000-0000-0000-0000-000000000092', '{"summary":"ok"}');

  refused := false;
  begin
    update coaching_sessions set erased_at = null where id = '50000000-0000-0000-0000-000000000091';
  exception when others then refused := true;
  end;
  if not refused then raise exception 'write after erasure: an erased call''s mark was cleared'; end if;
  raise notice 'probe 0615 write after erasure: all assertions hold';
end
$assert$;

-- A signed-in user can't set the mark themselves.
set role authenticated;
do $assert$
declare refused boolean := false;
begin
  begin
    update coaching_sessions set erased_at = now() where id = '50000000-0000-0000-0000-000000000092';
    refused := not found;
  exception when others then refused := true;
  end;
  if not refused then raise exception 'write after erasure: a signed-in user set erased_at'; end if;
end
$assert$;
reset role;
