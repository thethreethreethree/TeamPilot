-- 0620 (review round 73): a practice scenario can't name an erased call as its source, while one from another call or
-- from none still saves; a deal note written with no one signed in (an agent's) is refused for 15 minutes after one of
-- the deal's calls is erased, while a person's own note and an agent's note on another deal still save; the many-call
-- guard checks its calls in id order. Also pins what the cross-exam showed probe 0618 let slip: the deal reviewer's
-- guard on deal_element_notes, a pitch id in capitals, the feedback guard on an edited message, and every label column.
\set ON_ERROR_STOP 1
set session_replication_role = replica;
insert into companies(id, name) values ('c1c1c1c1-0000-0000-0000-000000000020', 'Probe 0620') on conflict (id) do nothing;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000020a1'), ('00000000-0000-0000-0000-0000000020a2') on conflict do nothing;
insert into profiles(id, company_id, role, status) values
  ('00000000-0000-0000-0000-0000000020a1', 'c1c1c1c1-0000-0000-0000-000000000020', 'member', 'active'),
  ('00000000-0000-0000-0000-0000000020a2', 'c1c1c1c1-0000-0000-0000-000000000020', 'admin', 'active')
on conflict (id) do update set company_id = excluded.company_id, role = excluded.role, status = 'active';
insert into coaching_sessions(id, company_id, agent_id, context, status, client_label) values
  ('50000000-0000-0000-0000-000000000201', 'c1c1c1c1-0000-0000-0000-000000000020', '00000000-0000-0000-0000-0000000020a1', 'phone', 'ended', 'Jane Doe'),
  ('50000000-0000-0000-0000-000000000202', 'c1c1c1c1-0000-0000-0000-000000000020', '00000000-0000-0000-0000-0000000020a1', 'phone', 'ended', 'Other');
insert into erasure_requests(id, company_id, requested_by, match_kind, match_hash, match_hint) values
  ('e0000000-0000-0000-0000-000000000201', 'c1c1c1c1-0000-0000-0000-000000000020', '00000000-0000-0000-0000-0000000020a2', 'client_label', repeat('b', 64), 'J…e');
insert into remote_prospects(id, company_id, rep_id, created_by) values
  ('72000000-0000-0000-0000-000000000201', 'c1c1c1c1-0000-0000-0000-000000000020', '00000000-0000-0000-0000-0000000020a1', '00000000-0000-0000-0000-0000000020a1'),
  ('72000000-0000-0000-0000-000000000202', 'c1c1c1c1-0000-0000-0000-000000000020', '00000000-0000-0000-0000-0000000020a1', '00000000-0000-0000-0000-0000000020a1');
insert into remote_prospect_calls(prospect_id, session_id, company_id, linked_by) values
  ('72000000-0000-0000-0000-000000000201', '50000000-0000-0000-0000-000000000201', 'c1c1c1c1-0000-0000-0000-000000000020', '00000000-0000-0000-0000-0000000020a1'),
  ('72000000-0000-0000-0000-000000000202', '50000000-0000-0000-0000-000000000202', 'c1c1c1c1-0000-0000-0000-000000000020', '00000000-0000-0000-0000-0000000020a1');
set session_replication_role = origin;

-- A pitch id in capitals is filed in lower case (0618's canonical subject covers pitch:, not only sales_session:).
insert into events(company_id, actor, kind, subject, payload) values
  ('c1c1c1c1-0000-0000-0000-000000000020', '00000000-0000-0000-0000-0000000020a1', 'coach.meeting_debrief_written',
   upper('pitch:70000000-0000-0000-0000-000000000201'), '{}');
do $a$ begin
  if not exists (select 1 from events where subject = 'pitch:70000000-0000-0000-0000-000000000201') then
    raise exception '0620 probe: a pitch id in capitals was not filed in lower case';
  end if;
end $a$;

select rss_erase_sessions('c1c1c1c1-0000-0000-0000-000000000020', 'e0000000-0000-0000-0000-000000000201',
  array['50000000-0000-0000-0000-000000000201']::uuid[], '00000000-0000-0000-0000-0000000020a2');

do $assert$
declare
  refused boolean;
  def text;
begin
  -- A scenario from the erased call: refused. From another call, or from none: saved.
  refused := false;
  begin
    insert into training_scenarios(company_id, title, persona, situation, focus, channel, difficulty, length_min, source_session_id, created_by) values
      ('c1c1c1c1-0000-0000-0000-000000000020', 'Price', 'Jane Doe, 52', 'Husband laid off', 'Empathy', 'phone', 'easy', 5,
       '50000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-0000000020a2');
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0620 probe: a scenario was built from the erased call'; end if;
  insert into training_scenarios(company_id, title, persona, situation, focus, channel, difficulty, length_min, source_session_id, created_by) values
    ('c1c1c1c1-0000-0000-0000-000000000020', 'Price', 'Busy owner', 'Two quotes', 'Isolate', 'phone', 'easy', 5,
     '50000000-0000-0000-0000-000000000202', '00000000-0000-0000-0000-0000000020a2'),
    ('c1c1c1c1-0000-0000-0000-000000000020', 'Price', 'Busy owner', 'Two quotes', 'Isolate', 'phone', 'easy', 5,
     null, '00000000-0000-0000-0000-0000000020a2');

  -- A deal note with no one signed in (an agent's), on the erased call's deal: refused inside the window.
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  refused := false;
  begin
    insert into subject_notes(company_id, subject, subject_id, action, body, actor_id) values
      ('c1c1c1c1-0000-0000-0000-000000000020', 'deal', '72000000-0000-0000-0000-000000000201', 'write',
       'Objection finder: Jane Doe said her husband was laid off', '00000000-0000-0000-0000-0000000020a2');
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0620 probe: an agent''s deal note was stored inside the window'; end if;
  -- The same on another deal: saved.
  insert into subject_notes(company_id, subject, subject_id, action, body, actor_id) values
    ('c1c1c1c1-0000-0000-0000-000000000020', 'deal', '72000000-0000-0000-0000-000000000202', 'write', 'Agent note', '00000000-0000-0000-0000-0000000020a2');
  -- A person's own note (signed in) on the erased call's deal: saved.
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000020a1', true);
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000020a1"}', true);
  insert into subject_notes(company_id, subject, subject_id, action, body, actor_id) values
    ('c1c1c1c1-0000-0000-0000-000000000020', 'deal', '72000000-0000-0000-0000-000000000201', 'write', 'Call them Tuesday', '00000000-0000-0000-0000-0000000020a1');
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- Every label column is refused on the erased call.
  refused := false;
  begin
    update coaching_sessions set territory = 'Elm Street' where id = '50000000-0000-0000-0000-000000000201';
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0620 probe: a territory was stored on the erased call'; end if;
  refused := false;
  begin
    update coaching_sessions set approach = 'Jane Doe' where id = '50000000-0000-0000-0000-000000000201';
  exception when others then refused := sqlerrm like 'RSS: call erased%';
  end;
  if not refused then raise exception '0620 probe: an approach was stored on the erased call'; end if;

  -- The many-call guard checks in id order, each once, inside its window.
  def := pg_get_functiondef('public.rss_refuse_many_after_erasure()'::regprocedure);
  if def !~* 'array_agg\(distinct x order by x\)' or def !~* 'foreach s in array ids loop' or def !~* 'interval ''15 minutes''' then
    raise exception '0620 probe: the many-call guard does not check its calls in id order inside the window';
  end if;

  -- Triggers the cross-exam could drop with probe 0618 still passing.
  if not exists (select 1 from pg_trigger where tgrelid = 'public.deal_element_notes'::regclass and tgname = 'rss_refuse_deal_brief_after_erasure' and not tgisinternal) then
    raise exception '0620 probe: the deal reviewer''s suggestions are not guarded';
  end if;
  if (select pg_get_triggerdef(oid) from pg_trigger where tgrelid = 'public.feedback_requests'::regclass and tgname = 'rss_refuse_score_words_after_erasure') !~* 'INSERT OR UPDATE OF message' then
    raise exception '0620 probe: an edited feedback message is not guarded';
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.training_scenarios'::regclass and tgname = 'rss_refuse_scenario_from_erased_call' and not tgisinternal) then
    raise exception '0620 probe: scenarios are not guarded';
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.subject_notes'::regclass and tgname = 'rss_refuse_agent_deal_note_after_erasure' and not tgisinternal) then
    raise exception '0620 probe: agents'' deal notes are not guarded';
  end if;
end $assert$;

-- After the window: the agent's deal note saves again.
set session_replication_role = replica;
update coaching_sessions set erased_at = now() - interval '16 minutes' where id = '50000000-0000-0000-0000-000000000201';
set session_replication_role = origin;
insert into subject_notes(company_id, subject, subject_id, action, body, actor_id) values
  ('c1c1c1c1-0000-0000-0000-000000000020', 'deal', '72000000-0000-0000-0000-000000000201', 'write', 'Agent note later', '00000000-0000-0000-0000-0000000020a2');
do $b$ begin raise notice 'probe 0620: all assertions hold'; end $b$;
