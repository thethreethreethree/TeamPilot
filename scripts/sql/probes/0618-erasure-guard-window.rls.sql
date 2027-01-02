-- 0618: a saved list of several calls, or a deal brief, is refused only while a listed call was erased in the last
-- 15 minutes and stored after that; the AI Deal Reviewer's suggestions and AI deal fields follow the deal guard while a
-- person's own deal notes are never refused; an event filed under a call id in capitals is filed in lower case and the
-- erasure removes it; the call's name, a dispute note, an override reason and a feedback message are refused on an
-- erased call while the same writes with no words still record; a manager notification about an erased call is stored
-- without the client's name or a quote; and the guards lock the call rows they read (cross-exam round 72).
\set ON_ERROR_STOP 1
set session_replication_role = replica;
insert into companies(id, name) values ('c1c1c1c1-0000-0000-0000-000000000018', 'Probe 0618') on conflict (id) do nothing;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000018a1'), ('00000000-0000-0000-0000-0000000018a2') on conflict do nothing;
insert into profiles(id, company_id, role, status) values
  ('00000000-0000-0000-0000-0000000018a1', 'c1c1c1c1-0000-0000-0000-000000000018', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000018a2', 'c1c1c1c1-0000-0000-0000-000000000018', 'admin', 'active')
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, status = 'active';
insert into coaching_sessions(id, company_id, agent_id, context, status, client_label) values
  ('50000000-0000-0000-0000-000000000181', 'c1c1c1c1-0000-0000-0000-000000000018', '00000000-0000-0000-0000-0000000018a1', 'phone', 'ended', 'Jane Doe'),
  ('50000000-0000-0000-0000-000000000182', 'c1c1c1c1-0000-0000-0000-000000000018', '00000000-0000-0000-0000-0000000018a1', 'phone', 'ended', 'Other');
insert into erasure_requests(id, company_id, requested_by, match_kind, match_hash, match_hint) values
  ('e0000000-0000-0000-0000-000000000181', 'c1c1c1c1-0000-0000-0000-000000000018', '00000000-0000-0000-0000-0000000018a2', 'client_label', repeat('a', 64), 'J…e');
insert into pitch_scores(id, company_id, rep_id, session_id, recorded_at, rubric_version, qualifying, transcript) values
  ('70000000-0000-0000-0000-000000000181', 'c1c1c1c1-0000-0000-0000-000000000018', '00000000-0000-0000-0000-0000000018a1',
   '50000000-0000-0000-0000-000000000181', now(), (select version from rubric_config order by 1 limit 1), true, 'Before.'),
  ('70000000-0000-0000-0000-000000000182', 'c1c1c1c1-0000-0000-0000-000000000018', '00000000-0000-0000-0000-0000000018a1',
   '50000000-0000-0000-0000-000000000182', now(), (select version from rubric_config order by 1 limit 1), true, 'Kept.');
insert into remote_prospects(id, company_id, rep_id, created_by) values
  ('72000000-0000-0000-0000-000000000181', 'c1c1c1c1-0000-0000-0000-000000000018', '00000000-0000-0000-0000-0000000018a1', '00000000-0000-0000-0000-0000000018a1');
insert into remote_prospect_calls(prospect_id, session_id, company_id, linked_by) values
  ('72000000-0000-0000-0000-000000000181', '50000000-0000-0000-0000-000000000181', 'c1c1c1c1-0000-0000-0000-000000000018', '00000000-0000-0000-0000-0000000018a1');
set session_replication_role = origin;

-- Before the erasure, with every trigger on: a debrief filed under the call id in capitals.
insert into events(company_id, actor, kind, subject, payload) values
  ('c1c1c1c1-0000-0000-0000-000000000018', '00000000-0000-0000-0000-0000000018a1', 'coach.meeting_debrief_written',
   upper('sales_session:50000000-0000-0000-0000-000000000181'), '{"text":"Jane Doe said her husband was laid off"}');
do $a$ begin
  if (select count(*) from events where subject = 'sales_session:50000000-0000-0000-0000-000000000181') <> 1 then
    raise exception '0618: an event filed under a call id in capitals was not filed in lower case';
  end if;
end $a$;

select rss_erase_sessions('c1c1c1c1-0000-0000-0000-000000000018', 'e0000000-0000-0000-0000-000000000181',
  array['50000000-0000-0000-0000-000000000181']::uuid[], '00000000-0000-0000-0000-0000000018a2');

do $assert$
declare
  refused boolean;
  j jsonb;
begin
  if exists (select 1 from events where lower(subject) = 'sales_session:50000000-0000-0000-0000-000000000181' and payload::text like '%Jane Doe%') then
    raise exception '0618: an event with the customer''s words survived the erasure';
  end if;

  -- The call's name: refused on the erased call, still set on another call.
  refused := false;
  begin
    update coaching_sessions set client_label = 'Jane Doe' where id = '50000000-0000-0000-0000-000000000181';
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0618: the customer''s name was stored again on the erased call'; end if;
  refused := false;
  begin
    update coaching_sessions set offer = 'Fiber 1G' where id = '50000000-0000-0000-0000-000000000181';
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0618: the offer was stored again on the erased call'; end if;
  update coaching_sessions set client_label = 'Renamed' where id = '50000000-0000-0000-0000-000000000182';
  update coaching_sessions set status = 'ended' where id = '50000000-0000-0000-0000-000000000181'; -- other columns still update

  -- A dispute note: refused; a dispute with no note still records; a note on another call's pitch is stored.
  refused := false;
  begin
    insert into events(company_id, actor, kind, subject, payload) values
      ('c1c1c1c1-0000-0000-0000-000000000018', '00000000-0000-0000-0000-0000000018a1', 'coach.pitch_score_disputed',
       'pitch:70000000-0000-0000-0000-000000000181', '{"note":"Jane said she would sign Friday"}');
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0618: a dispute note about the erased call''s pitch was stored'; end if;
  refused := false;
  begin
    insert into events(company_id, actor, kind, subject, payload) values
      ('c1c1c1c1-0000-0000-0000-000000000018', '00000000-0000-0000-0000-0000000018a1', 'coach.pitch_score_disputed',
       upper('pitch:70000000-0000-0000-0000-000000000181'), '{"note":"Jane again"}');
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0618: a dispute note filed under the pitch id in capitals was stored'; end if;
  insert into events(company_id, actor, kind, subject, payload) values
    ('c1c1c1c1-0000-0000-0000-000000000018', '00000000-0000-0000-0000-0000000018a1', 'coach.pitch_score_disputed',
     'pitch:70000000-0000-0000-0000-000000000181', '{"note":"  "}'),
    ('c1c1c1c1-0000-0000-0000-000000000018', '00000000-0000-0000-0000-0000000018a1', 'coach.pitch_score_disputed',
     'pitch:70000000-0000-0000-0000-000000000182', '{"note":"The opener was there"}');

  -- An override reason: refused on the erased call's pitch, stored on another.
  refused := false;
  begin
    insert into pitch_score_overrides(company_id, pitch_id, item_type, item_id, old_value, new_value, old_points, new_points, reason, actor_id) values
      ('c1c1c1c1-0000-0000-0000-000000000018', '70000000-0000-0000-0000-000000000181', 'element', 'opener', 'false', 'true', 0, 5,
       'Jane clearly agreed at 2:05', '00000000-0000-0000-0000-0000000018a2');
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0618: an override reason about the erased call was stored'; end if;
  insert into pitch_score_overrides(company_id, pitch_id, item_type, item_id, old_value, new_value, old_points, new_points, reason, actor_id) values
    ('c1c1c1c1-0000-0000-0000-000000000018', '70000000-0000-0000-0000-000000000182', 'element', 'opener', 'false', 'true', 0, 5,
     'Opener heard at 0:10', '00000000-0000-0000-0000-0000000018a2');

  -- A feedback request: refused with a message, recorded without one.
  refused := false;
  begin
    insert into feedback_requests(company_id, session_id, requester_id, recipient_id, message) values
      ('c1c1c1c1-0000-0000-0000-000000000018', '50000000-0000-0000-0000-000000000181', '00000000-0000-0000-0000-0000000018a1',
       '00000000-0000-0000-0000-0000000018a2', 'Jane Doe pushed back on price');
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0618: a feedback request message about the erased call was stored'; end if;
  insert into feedback_requests(company_id, session_id, requester_id, recipient_id, message) values
    ('c1c1c1c1-0000-0000-0000-000000000018', '50000000-0000-0000-0000-000000000181', '00000000-0000-0000-0000-0000000018a1',
     '00000000-0000-0000-0000-0000000018a2', null);

  -- A manager notification: stored, without the client's name or a quote; another call's keeps them.
  insert into manager_notifications(company_id, recipient_id, agent_id, session_id, type, payload) values
    ('c1c1c1c1-0000-0000-0000-000000000018', '00000000-0000-0000-0000-0000000018a2', '00000000-0000-0000-0000-0000000018a1',
     '50000000-0000-0000-0000-000000000181', 'score_disputed', '{"excerpt":"Jane said Friday","client_label":"Jane Doe","score":7}'),
    ('c1c1c1c1-0000-0000-0000-000000000018', '00000000-0000-0000-0000-0000000018a2', '00000000-0000-0000-0000-0000000018a1',
     '50000000-0000-0000-0000-000000000182', 'score_disputed', '{"excerpt":"Kept","client_label":"Other"}');
  select payload into j from manager_notifications where session_id = '50000000-0000-0000-0000-000000000181' order by created_at desc limit 1;
  if j::text like '%Jane%' or (j ->> 'score') is distinct from '7' then
    raise exception '0618: a notification about the erased call kept the customer''s words (or lost its facts): %', j;
  end if;
  select payload into j from manager_notifications where session_id = '50000000-0000-0000-0000-000000000182' order by created_at desc limit 1;
  if j ->> 'excerpt' is distinct from 'Kept' then raise exception '0618: a notification about a call not erased lost its quote'; end if;

  -- The deal guard: an AI deal field is refused within the window; a person's own value is stored.
  refused := false;
  begin
    insert into deal_ai_field_values(company_id, prospect_id, field_id, field_type, action, value, actor_id) values
      ('c1c1c1c1-0000-0000-0000-000000000018', '72000000-0000-0000-0000-000000000181', 'pain', 'text', 'ai_suggest',
       '{"text":"Jane''s husband was laid off"}', '00000000-0000-0000-0000-0000000018a1');
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0618: an AI deal field was stored minutes after a deal call was erased'; end if;
  insert into deal_ai_field_values(company_id, prospect_id, field_id, field_type, action, value, actor_id) values
    ('c1c1c1c1-0000-0000-0000-000000000018', '72000000-0000-0000-0000-000000000181', 'pain', 'text', 'write',
     '{"text":"Budget set for Q2"}', '00000000-0000-0000-0000-0000000018a1');

  -- Within the window: a saved list naming the erased call is refused; a theme result with no themes is stored.
  refused := false;
  begin
    insert into ask_coach_chats(id, company_id, owner_id, session_ids, title) values
      ('71000000-0000-0000-0000-000000000182', 'c1c1c1c1-0000-0000-0000-000000000018', '00000000-0000-0000-0000-0000000018a1',
       array['50000000-0000-0000-0000-000000000181']::uuid[], 'Within the window');
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0618: an Ask chat naming a just-erased call was stored'; end if;
  -- The analysis was started before the erasure (inserted here with triggers off).
  set local session_replication_role = replica;
  insert into theme_analyses(id, company_id, created_by, question, days, call_ids) values
    ('73000000-0000-0000-0000-000000000181', 'c1c1c1c1-0000-0000-0000-000000000018', '00000000-0000-0000-0000-0000000018a2', 'Why do deals stall?', 30,
     array['50000000-0000-0000-0000-000000000181', '50000000-0000-0000-0000-000000000182']::uuid[]);
  set local session_replication_role = origin;
  refused := false;
  begin
    insert into theme_analysis_results(analysis_id, company_id, status, themes) values
      ('73000000-0000-0000-0000-000000000181', 'c1c1c1c1-0000-0000-0000-000000000018', 'done', '[{"name":"Jane''s price worry"}]');
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0618: themes read from a just-erased call were stored'; end if;
  insert into theme_analysis_results(analysis_id, company_id, status, themes) values
    ('73000000-0000-0000-0000-000000000181', 'c1c1c1c1-0000-0000-0000-000000000018', 'failed', '[]');

  -- The many-call guard and the deal guard stop after 15 minutes: move the erasure back 16 minutes.
  set local session_replication_role = replica;
  update coaching_sessions set erased_at = now() - interval '16 minutes' where id = '50000000-0000-0000-0000-000000000181';
  set local session_replication_role = origin;
  insert into ask_coach_chats(id, company_id, owner_id, session_ids, title) values
    ('71000000-0000-0000-0000-000000000181', 'c1c1c1c1-0000-0000-0000-000000000018', '00000000-0000-0000-0000-0000000018a1',
     array['50000000-0000-0000-0000-000000000181', '50000000-0000-0000-0000-000000000182']::uuid[], 'After the window');
  insert into deal_briefs(company_id, prospect_id, basis, brief, created_by) values
    ('c1c1c1c1-0000-0000-0000-000000000018', '72000000-0000-0000-0000-000000000181', 'b', '{"summary":"No words left"}', '00000000-0000-0000-0000-0000000018a1');
  -- The single-call guards never stop: the name is still refused after the window.
  refused := false;
  begin
    update coaching_sessions set client_label = 'Jane Doe' where id = '50000000-0000-0000-0000-000000000181';
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0618: the customer''s name was stored on the erased call after the window'; end if;
end $assert$;

-- The guards read the call rows with a lock, so a write waits for an erasure in progress and then sees its mark.
do $locks$
begin
  if pg_get_functiondef('public.rss_call_erased_within(uuid, interval)'::regprocedure) !~* 'for key share' then
    raise exception '0618: rss_call_erased_within reads the call without a lock';
  end if;
  if pg_get_functiondef('public.rss_deal_call_erased_within(uuid, interval)'::regprocedure) !~* 'for key share' then
    raise exception '0618: rss_deal_call_erased_within reads the calls without a lock';
  end if;
  if pg_get_functiondef('public.rss_erased_call(uuid)'::regprocedure) !~* 'for key share' then
    raise exception '0618: rss_erased_call reads the call without a lock';
  end if;
  if pg_get_functiondef('public.rss_erase_sessions(uuid, uuid, uuid[], uuid)'::regprocedure) !~* 'for update' then
    raise exception '0618: rss_erase_sessions does not lock the calls it erases';
  end if;
end $locks$;
