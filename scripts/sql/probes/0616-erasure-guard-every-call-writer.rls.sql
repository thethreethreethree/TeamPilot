-- 0616: the erasure guard covers every writer of text about an erased call: an event of any kind not on the short
-- no-words list is refused (a debrief's feedback, the "why"), the listed kinds still go through, a call comment is
-- refused, and a summary reading many calls (an Ask-coach chat) is refused when one of them is erased, while the same
-- writes for calls not erased are stored.
\set ON_ERROR_STOP 1
set session_replication_role = replica;
insert into companies(id, name) values ('c1c1c1c1-0000-0000-0000-000000000001', 'Probe Co') on conflict (id) do nothing;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a1') on conflict do nothing;
insert into profiles(id, company_id, role, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'c1c1c1c1-0000-0000-0000-000000000001', 'member', 'active')
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, status = 'active';
insert into coaching_sessions(id, company_id, agent_id, context, status) values
  ('50000000-0000-0000-0000-000000000093', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone', 'ended'),
  ('50000000-0000-0000-0000-000000000094', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'phone', 'ended');
insert into erasure_requests(id, company_id, requested_by, match_kind, match_hash, match_hint) values
  ('e0000000-0000-0000-0000-0000000000f2', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'client_label', repeat('c', 64), 'C…s');
insert into pitch_scores(id, company_id, rep_id, session_id, recorded_at, rubric_version, qualifying, transcript) values
  ('70000000-0000-0000-0000-000000000093', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1',
   '50000000-0000-0000-0000-000000000093', now(), (select version from rubric_config order by 1 limit 1), true, 'Before the erasure.');
insert into ask_coach_chats(id, company_id, owner_id, session_ids, title) values
  ('71000000-0000-0000-0000-000000000093', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1',
   array['50000000-0000-0000-0000-000000000093']::uuid[], 'Before');
insert into remote_prospects(id, company_id, rep_id, created_by) values
  ('72000000-0000-0000-0000-000000000093', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1'),
  ('72000000-0000-0000-0000-000000000094', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1');
insert into remote_prospect_calls(prospect_id, session_id, company_id, linked_by) values
  ('72000000-0000-0000-0000-000000000093', '50000000-0000-0000-0000-000000000093', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1'),
  ('72000000-0000-0000-0000-000000000094', '50000000-0000-0000-0000-000000000094', 'c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1');
set session_replication_role = origin;
select rss_erase_sessions('c1c1c1c1-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-0000000000f2',
  array['50000000-0000-0000-0000-000000000093']::uuid[], '00000000-0000-0000-0000-0000000000a1');

do $assert$
declare refused boolean;
begin
  refused := false;
  begin
    insert into events(company_id, kind, subject, payload) values
      ('c1c1c1c1-0000-0000-0000-000000000001', 'coach.meeting_debrief_feedback', 'sales_session:50000000-0000-0000-0000-000000000093', '{"feedback":{"quote":"her words"}}');
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0616: a debrief feedback event was stored for an erased call'; end if;

  refused := false;
  begin
    insert into events(company_id, kind, subject, payload) values
      ('c1c1c1c1-0000-0000-0000-000000000001', 'coach.some_kind_added_later', 'sales_session:50000000-0000-0000-0000-000000000093', '{}');
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0616: a new event kind was stored for an erased call (the guard must refuse by default)'; end if;

  refused := false;
  begin
    insert into recording_comments(company_id, author_id, session_id, timestamp_s, body) values
      ('c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-000000000093', 3, 'She mentioned her husband');
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0616: a call comment was stored for an erased call'; end if;

  refused := false;
  begin
    insert into ask_coach_chats(company_id, owner_id, session_ids, title) values
      ('c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1',
       array['50000000-0000-0000-0000-000000000094', '50000000-0000-0000-0000-000000000093']::uuid[], 'Both calls');
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0616: a chat reading an erased call was stored'; end if;

  refused := false;
  begin
    insert into events(company_id, kind, subject, payload) values
      ('c1c1c1c1-0000-0000-0000-000000000001', 'coach.session_summary_generated', 'sales_session:50000000-0000-0000-0000-000000000093', '{}');
    insert into events(company_id, kind, subject, payload) values
      ('c1c1c1c1-0000-0000-0000-000000000001', 'coach.session_summary_generated', upper('sales_session:50000000-0000-0000-0000-000000000093'), '{}');
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0616: a summary event was stored for an erased call'; end if;
  refused := false;
  begin
    insert into events(company_id, kind, subject, payload) values
      ('c1c1c1c1-0000-0000-0000-000000000001', 'coach.session_summary_generated', 'SALES_SESSION:50000000-0000-0000-0000-000000000093', '{}');
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0616: an upper-case subject got past the guard'; end if;

  refused := false;
  begin
    update pitch_scores set transcript = 'Written again by a re-score.' where id = '70000000-0000-0000-0000-000000000093';
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0616: a pitch transcript was written again for an erased call'; end if;

  refused := false;
  begin
    insert into pitch_score_elements(company_id, pitch_id, element_id, evidence) values
      ('c1c1c1c1-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000093', 'opener', 'her words');
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0616: an evidence quote was stored for an erased call'; end if;

  refused := false;
  begin
    insert into ask_coach_turns(chat_id, company_id, role, content) values
      ('71000000-0000-0000-0000-000000000093', 'c1c1c1c1-0000-0000-0000-000000000001', 'coach', 'She said');
  -- The erasure deleted the chat, so a late turn fails on its chat (or on the guard if the chat were still there).
  exception when others then refused := sqlerrm like 'RSS: call erased%' or sqlstate = '23503';
  end;
  if not refused then raise exception '0616: a chat turn about an erased call was stored'; end if;

  refused := false;
  begin
    insert into deal_briefs(company_id, prospect_id, basis, brief, created_by) values
      ('c1c1c1c1-0000-0000-0000-000000000001', '72000000-0000-0000-0000-000000000093', 'b', '{"summary":"her words"}', '00000000-0000-0000-0000-0000000000a1');
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0616: a deal brief was stored minutes after one of its calls was erased'; end if;
  -- A deal whose calls weren't erased takes its brief.
  insert into deal_briefs(company_id, prospect_id, basis, brief, created_by) values
    ('c1c1c1c1-0000-0000-0000-000000000001', '72000000-0000-0000-0000-000000000094', 'b', '{"summary":"ok"}', '00000000-0000-0000-0000-0000000000a1');

  -- The no-words kinds, and everything for a call not erased, still go through.
  insert into events(company_id, kind, subject, payload) values
    ('c1c1c1c1-0000-0000-0000-000000000001', 'coach.session_outcome_recorded', 'sales_session:50000000-0000-0000-0000-000000000093', '{"outcome":"won"}');
  insert into events(company_id, kind, subject, payload) values
    ('c1c1c1c1-0000-0000-0000-000000000001', 'coach.meeting_debrief_feedback', 'sales_session:50000000-0000-0000-0000-000000000094', '{}');
  insert into recording_comments(company_id, author_id, session_id, timestamp_s, body) values
    ('c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-000000000094', 3, 'Fine');
  insert into ask_coach_chats(company_id, owner_id, session_ids, title) values
    ('c1c1c1c1-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', array['50000000-0000-0000-0000-000000000094']::uuid[], 'One call');
end $assert$;
