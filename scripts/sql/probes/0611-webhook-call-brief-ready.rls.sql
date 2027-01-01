-- 0611: storing a phone or video sales call's brief queues a call.brief_ready delivery for each active endpoint that
-- takes it, holding only the call's id and transcript version; a meeting's brief, and an endpoint that didn't opt in,
-- queue nothing; a delivery waits 10 minutes before rss_webhook_due offers it; a payload with any other key is refused.
\set ON_ERROR_STOP 1
set session_replication_role = replica;
insert into companies(id, name) values ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co') on conflict (id) do nothing;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a1') on conflict do nothing;
insert into profiles(id, company_id, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', 'admin', 'active')
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, status = 'active';
insert into coaching_sessions(id, company_id, agent_id, context, session_kind) values
  ('50000000-0000-0000-0000-000000000071', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone', 'sales'),
  ('50000000-0000-0000-0000-000000000072', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'video', 'meeting');
set session_replication_role = origin;
insert into webhook_endpoints(id, company_id, url, events, created_by) values
  ('e0000000-0000-0000-0000-000000000071', 'c1c1c1c1-0000-0000-0000-000000000001', 'https://crm.example.com/in', array['call.brief_ready'], '00000000-0000-0000-0000-0000000000a1'),
  ('e0000000-0000-0000-0000-000000000072', 'c1c1c1c1-0000-0000-0000-000000000001', 'https://other.example.com/in', array['session.closed'], '00000000-0000-0000-0000-0000000000a1');
insert into remote_call_briefs(session_id, company_id, rep_id, transcript_version) values
  ('50000000-0000-0000-0000-000000000071', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 1),
  ('50000000-0000-0000-0000-000000000071', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 2),
  ('50000000-0000-0000-0000-000000000072', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 1);

do $assert$
declare n int; other int; meeting int; keys_ok boolean; due_now int; due_later int; refused boolean := false;
begin
  select count(*) into n from webhook_deliveries where event = 'call.brief_ready' and endpoint_id = 'e0000000-0000-0000-0000-000000000071';
  select count(*) into other from webhook_deliveries where endpoint_id = 'e0000000-0000-0000-0000-000000000072';
  select count(*) into meeting from webhook_deliveries where event = 'call.brief_ready' and payload ->> 'sessionId' = '50000000-0000-0000-0000-000000000072';
  select bool_and(payload = jsonb_build_object('sessionId', '50000000-0000-0000-0000-000000000071'::uuid, 'transcriptVersion', (payload ->> 'transcriptVersion')::int))
    into keys_ok from webhook_deliveries where event = 'call.brief_ready';
  if n <> 2 then raise exception 'call.brief_ready: expected one delivery per brief version, got %', n; end if;
  if other <> 0 then raise exception 'call.brief_ready: an endpoint that did not opt in got % deliveries', other; end if;
  if meeting <> 0 then raise exception 'call.brief_ready: a meeting''s brief was queued'; end if;
  if not keys_ok then raise exception 'call.brief_ready: a payload held more than the call id and version'; end if;
  select count(*) into due_now from rss_webhook_due(200) where event = 'call.brief_ready';
  if due_now <> 0 then raise exception 'call.brief_ready: offered before its 10-minute wait (% due)', due_now; end if;
  -- Deliveries are append-only (no update), so an older one is written as older.
  insert into webhook_deliveries(company_id, endpoint_id, event, payload, created_at) values
    ('c1c1c1c1-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000071', 'call.brief_ready',
     jsonb_build_object('sessionId', '50000000-0000-0000-0000-000000000071'::uuid, 'transcriptVersion', 3), now() - interval '11 minutes');
  select count(*) into due_later from rss_webhook_due(200) where event = 'call.brief_ready';
  if due_later <> 1 then raise exception 'call.brief_ready: expected only the 11-minute-old delivery to be due, got %', due_later; end if;
  begin
    insert into webhook_deliveries(company_id, endpoint_id, event, payload) values
      ('c1c1c1c1-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000071', 'call.brief_ready', '{"sessionId": "x", "client": "Jane"}');
  exception when check_violation then refused := true;
  end;
  if not refused then raise exception 'call.brief_ready: a payload with a customer''s words was accepted'; end if;
  raise notice 'probe 0611 call brief ready: all assertions hold';
end
$assert$;
