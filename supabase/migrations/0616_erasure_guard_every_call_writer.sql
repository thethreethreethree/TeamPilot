-- 0616 — the erasure guard covers every writer of text about an erased call (2027-01-02; supervisor round 71).
-- Re-runnable.
--
-- 0615 refused inserts for an erased call into 15 tables and into events of five kinds. Supervisor round 71 found
-- events of other kinds written from the call's words still stored after an erasure (a debrief's feedback quotes the
-- transcript; topic titles; the AI's "why"), the rep's own debrief text (like call notes), call comments, and the
-- summaries that read many calls (account briefs, saved documents, Ask-coach chats, theme results, research reports),
-- which carry a list of calls, not one call, so a session_id trigger never saw them. The erasure deletes every one of
-- these, so a late writer could put back what it removed.
--
--   · events: the erasure deletes every event about the call (subject "sales_session:<id>"), so the guard now refuses
--     every such event once the call is erased, except the few kinds that hold no words and that ordinary screens write
--     after a call: its status, its outcome, the recording confirmation, and the engines' own bookkeeping. A new kind is
--     refused by default; allowing it is a decision written here.
--   · recording_comments (a call comment, 0468, session_id) joins the one-call tables.
--   · account_briefs, coach_documents, ask_coach_chats, research_reports (session_ids), theme_analysis_results (through
--     its analysis's call_ids), coach_document_versions (through its document) and ask_coach_turns (through its chat):
--     refused when any of their calls is erased.
--   · deal_briefs (keyed by deal, not call): refused for 15 minutes after any of the deal's calls is erased.
--   · A pitch's transcript and its evidence quotes, which a re-score writes by UPDATE: refused once its call is erased
--     (the erasure's own blanking to null goes through). An event subject is matched without regard to case.
--   · The lock on the call row is FOR KEY SHARE, not FOR SHARE: an ordinary update of the call (its status, its end)
--     no longer waits for a writer, and no writer waits for one (supervisor round 71 measured a 1.5 s wait and a deadlock
--     in SQL). The erasure takes FOR UPDATE on its calls before marking them, which still waits for every writer in
--     flight and makes every later writer wait for the mark.
-- The refusal's message still starts "RSS: call erased" (src/lib/coach/erasedRefusal.ts reads it).

create or replace function public.rss_erased_call(p_session uuid) returns boolean
  language plpgsql security definer set search_path = public as $$
declare
  erased timestamptz;
begin
  if p_session is null then
    return false;
  end if;
  select s.erased_at into erased from coaching_sessions s where s.id = p_session for key share;
  return erased is not null;
end $$;
revoke all on function public.rss_erased_call(uuid) from public, anon, authenticated;

create or replace function public.rss_refuse_write_after_erasure() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  sid uuid;
begin
  if tg_table_name = 'events' then
    -- lower(): a call id written in capitals is the same call (uuids compare without case; cross-exam round 71).
    if new.subject is null or lower(new.subject) !~ '^sales_session:[0-9a-f-]{36}$'
       or new.kind in ('coach.session_status_changed', 'coach.session_outcome_recorded', 'coach.recording_consent_confirmed',
                       'coach.dissect_attempted', 'coach.engines_empty', 'coach.engines_timed_out', 'coach.auto_recover_declined',
                       'coach.transcript_recovery_timing_lost', 'coach.transcript_recovery_retry') then
      return new;
    end if;
    sid := substring(lower(new.subject) from 15)::uuid;
  elsif tg_table_name = 'recording_comments' then
    -- A comment is keyed to the call, or to the call's scored pitch, or (a reply) to the comment it answers.
    sid := coalesce(new.session_id,
                    (select p.session_id from pitch_scores p where p.id = new.pitch_id),
                    (select coalesce(c.session_id, (select p.session_id from pitch_scores p where p.id = c.pitch_id))
                       from recording_comments c where c.id = new.parent_id));
  else
    sid := new.session_id;
  end if;
  if rss_erased_call(sid) then
    raise exception 'RSS: call erased — this call''s words were erased on request, so nothing written from them is stored again'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.rss_refuse_write_after_erasure() from public, anon, authenticated;

-- Many calls: refused when any of them is erased.
create or replace function public.rss_refuse_many_after_erasure() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  ids uuid[];
  s uuid;
begin
  if tg_table_name = 'theme_analysis_results' then
    select a.call_ids into ids from theme_analyses a where a.id = new.analysis_id;
  elsif tg_table_name = 'ask_coach_turns' then
    select c.session_ids into ids from ask_coach_chats c where c.id = new.chat_id;
  elsif tg_table_name = 'coach_document_versions' then
    select d.session_ids into ids from coach_documents d where d.id = new.document_id;
  else
    ids := new.session_ids;
  end if;
  foreach s in array coalesce(ids, '{}'::uuid[]) loop
    if rss_erased_call(s) then
      raise exception 'RSS: call erased — one of these calls was erased on request, so nothing written from it is stored again'
        using errcode = 'P0001';
    end if;
  end loop;
  return new;
end $$;
revoke all on function public.rss_refuse_many_after_erasure() from public, anon, authenticated;

-- A deal brief lists no calls, only its deal: it reads the deal's calls' words, and one that read them just before an
-- erasure could store them just after it (supervisor round 71). Refused for 15 minutes after any of the deal's calls is
-- erased (longer than any brief run); a brief written after that reads no erased words, because erased calls have none.
create or replace function public.rss_refuse_deal_brief_after_erasure() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from remote_prospect_calls pc join coaching_sessions s on s.id = pc.session_id
              where pc.prospect_id = new.prospect_id and s.erased_at > now() - interval '15 minutes') then
    raise exception 'RSS: call erased — one of this deal''s calls was just erased on request; write its brief again in a few minutes'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.rss_refuse_deal_brief_after_erasure() from public, anon, authenticated;
drop trigger if exists rss_refuse_deal_brief_after_erasure on public.deal_briefs;
create trigger rss_refuse_deal_brief_after_erasure before insert on public.deal_briefs
  for each row execute function public.rss_refuse_deal_brief_after_erasure();

-- A pitch's transcript and its elements' and events' evidence quotes: a re-score writes them again by UPDATE (0254
-- store_pitch_score), which a before-insert session_id guard never sees (cross-exam round 71). Refused when the pitch's
-- call is erased and the write puts words back; the erasure's own blanking (to null) goes through.
create or replace function public.rss_refuse_pitch_words_after_erasure() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  sid uuid;
begin
  if tg_table_name = 'pitch_scores' then
    if new.transcript is null or (tg_op = 'UPDATE' and new.transcript is not distinct from old.transcript) then
      return new;
    end if;
    sid := new.session_id;
  else
    if new.evidence is null or (tg_op = 'UPDATE' and new.evidence is not distinct from old.evidence) then
      return new;
    end if;
    select p.session_id into sid from pitch_scores p where p.id = new.pitch_id;
  end if;
  if rss_erased_call(sid) then
    raise exception 'RSS: call erased — this call''s words were erased on request, so nothing written from them is stored again'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.rss_refuse_pitch_words_after_erasure() from public, anon, authenticated;
drop trigger if exists rss_refuse_pitch_words_after_erasure on public.pitch_scores;
create trigger rss_refuse_pitch_words_after_erasure before insert or update of transcript on public.pitch_scores
  for each row execute function public.rss_refuse_pitch_words_after_erasure();
drop trigger if exists rss_refuse_pitch_words_after_erasure on public.pitch_score_elements;
create trigger rss_refuse_pitch_words_after_erasure before insert or update of evidence on public.pitch_score_elements
  for each row execute function public.rss_refuse_pitch_words_after_erasure();
drop trigger if exists rss_refuse_pitch_words_after_erasure on public.pitch_score_events;
create trigger rss_refuse_pitch_words_after_erasure before insert or update of evidence on public.pitch_score_events
  for each row execute function public.rss_refuse_pitch_words_after_erasure();

do $$
declare
  t text;
begin
  if exists (select 1 from information_schema.columns c
              where c.table_schema = 'public' and c.table_name = 'recording_comments' and c.column_name = 'session_id') then
    drop trigger if exists rss_refuse_write_after_erasure on public.recording_comments;
    create trigger rss_refuse_write_after_erasure before insert on public.recording_comments
      for each row execute function public.rss_refuse_write_after_erasure();
  else
    raise exception '0616: public.recording_comments has no session_id column';
  end if;
  foreach t in array array['account_briefs', 'coach_documents', 'ask_coach_chats', 'ask_coach_turns', 'research_reports', 'theme_analysis_results', 'coach_document_versions'] loop
    if to_regclass('public.' || t) is null then
      raise exception '0616: public.% does not exist', t;
    end if;
    execute format('drop trigger if exists rss_refuse_many_after_erasure on public.%I', t);
    execute format('create trigger rss_refuse_many_after_erasure before insert on public.%I '
                   'for each row execute function public.rss_refuse_many_after_erasure()', t);
  end loop;
end $$;

-- The erasure, as 0615 left it, with its calls locked FOR UPDATE before the mark: that waits for every writer holding
-- FOR KEY SHARE on one of them to commit (so the deletes below see what it wrote), and every later writer waits for this
-- erasure and then reads the mark. In id order, so two erasures lock in the same order.
create or replace function public.rss_erase_sessions(p_company uuid, p_request uuid, p_sessions uuid[], p_by uuid)
returns jsonb
  language plpgsql security definer set search_path = public as $$
declare
  n_sessions integer;
  pitch_ids uuid[];
  ft_ids uuid[];
  task_ids uuid[];
  item_ids uuid[];
  chat_ids uuid[];
  subjects text[];
  task_subjects text[];
  brief_ids uuid[];
  prospect_ids uuid[];
  mm_task_ids uuid[];
  contact_ids uuid[];
  account_ids uuid[];
  c jsonb := '{}'::jsonb;
  k integer;
begin
  if p_sessions is null or cardinality(p_sessions) = 0 then
    raise exception 'RSS erasure: no calls to erase';
  end if;
  if not exists (select 1 from erasure_requests r where r.id = p_request and r.company_id = p_company) then
    raise exception 'RSS erasure: request not found for this company';
  end if;
  -- 0369 (review 2026-11-26): take each call's transcript lock — the one copy_transcript_version (0284) and
  -- rss_transcript_version_with_texts (0368) take — so a re-apply or trim running at the same moment can't add a new
  -- version of the lines after they're deleted here. In a fixed order, so two erasures can't deadlock.
  perform pg_advisory_xact_lock(hashtextextended(s::text, 2690)) from (select distinct unnest(p_sessions) as s order by 1) x;
  if exists (select 1 from erasure_completions e where e.request_id = p_request) then
    raise exception 'RSS erasure: this request has already been carried out';
  end if;
  select count(*) into n_sessions from coaching_sessions s where s.id = any (p_sessions) and s.company_id = p_company;
  if n_sessions <> cardinality(p_sessions) then
    raise exception 'RSS erasure: every call must belong to the requesting company';
  end if;
  -- 0615: marked before anything is deleted, in this transaction: a writer that commits after this erasure is refused by
  -- rss_refuse_write_after_erasure; one that committed before it is deleted below.
  perform 1 from coaching_sessions where company_id = p_company and id = any (p_sessions) order by id for update;
  update coaching_sessions set erased_at = now() where company_id = p_company and id = any (p_sessions) and erased_at is null;

  perform set_config('rss.erasure', 'on', true);

  select coalesce(array_agg(id), '{}') into pitch_ids from pitch_scores where session_id = any (p_sessions);
  select coalesce(array_agg(id), '{}') into ft_ids from session_follow_through where session_id = any (p_sessions);
  select coalesce(array_agg(task_id), '{}') into task_ids from callback_tasks where follow_through_id = any (ft_ids);
  select coalesce(array_agg(id), '{}') into item_ids from library_items where session_id = any (p_sessions);
  select coalesce(array_agg(id), '{}') into chat_ids from ask_coach_chats where company_id = p_company and session_ids && p_sessions;
  select array_agg('sales_session:' || x::text) into subjects from unnest(p_sessions) x;
  select coalesce(array_agg('task:' || x::text), '{}') into task_subjects from unnest(task_ids) x;
  -- 0316: Macro Mode and call notes.
  select coalesce(array_agg(id), '{}') into brief_ids from remote_call_briefs where company_id = p_company and session_id = any (p_sessions);
  select coalesce(array_agg(distinct prospect_id), '{}') into prospect_ids from remote_prospect_calls where company_id = p_company and session_id = any (p_sessions);
  select coalesce(array_agg(distinct x), '{}') into mm_task_ids from (
    select (item ->> 'task_id')::uuid as x
      from remote_checklist_reviews r, jsonb_array_elements(r.kept) item
     where r.brief_id = any (brief_ids) and (item ->> 'task_id') ~ '^[0-9a-f-]{36}$'
    union
    select task_id from remote_prospect_tasks where prospect_id = any (prospect_ids)
  ) t where x is not null;
  -- 0370: the contacts on these calls; the accounts that exist only for the deals being renamed.
  -- 0442: only contacts currently linked to these calls; one taken off (linked=false) was not on them.
  select coalesce(array_agg(distinct contact_id), '{}') into contact_ids from call_contacts_current where company_id = p_company and session_id = any (p_sessions) and linked;
  select coalesce(array_agg(distinct acc), '{}') into account_ids from (
    select nullif(e.value ->> 'account_id', '')::uuid as acc
      from remote_prospect_events e
     where e.kind = 'account' and e.prospect_id = any (prospect_ids)
  ) a
  where acc is not null
    and not exists (select 1 from remote_prospect_events o
                     where o.kind = 'account' and o.value ->> 'account_id' = a.acc::text and o.prospect_id <> all (prospect_ids));

  -- DELETED: the customer's words.
  delete from coaching_transcript_segments where session_id = any (p_sessions);
  get diagnostics k = row_count; c := c || jsonb_build_object('transcript_lines', k);
  delete from coaching_cue_outcomes where session_id = any (p_sessions);
  delete from coaching_cues where session_id = any (p_sessions);
  delete from coaching_retranscribe_cache where session_id = any (p_sessions);
  delete from after_pitch_summaries where session_id = any (p_sessions);
  -- 0350: by subject alone. Every subject is one of THIS company's calls (checked above), so an event about it is erased
  -- even if it was filed under another company's id (233 such rows on production, OPEN.md 2026-11-26).
  delete from events where subject = any (subjects);
  get diagnostics k = row_count; c := c || jsonb_build_object('ai_reads', k);
  delete from callback_tasks where follow_through_id = any (ft_ids);
  delete from session_follow_through where id = any (ft_ids);
  delete from tracker_hits where session_id = any (p_sessions);
  -- 0428: a course lesson (0359) pointing at an erased call's library item would block its delete (foreign key). Every
  -- version of such a lesson loses the pointer and its must-listen flag; the manager's lesson text stays.
  update training_course_steps set library_item_id = null, must_watch = false where library_item_id = any (item_ids);
  get diagnostics k = row_count; c := c || jsonb_build_object('course_lessons_unlinked', k);
  -- 0500: teammates' comments on the erased calls' library items (free text that may quote the customer).
  -- 0501 (founder picker 2026-12-13, "Delete them"): manager comments on the erased calls (free text at a moment of the
  -- recording that may quote the customer), every revision of them, and who they mentioned. Replies go with their thread.
  delete from recording_comment_mentions where comment_id in (select id from recording_comments where company_id = p_company and (pitch_id = any (pitch_ids) or session_id = any (p_sessions)));
  delete from recording_comment_revisions where comment_id in (select id from recording_comments where company_id = p_company and (pitch_id = any (pitch_ids) or session_id = any (p_sessions)));
  delete from recording_comments where company_id = p_company and (pitch_id = any (pitch_ids) or session_id = any (p_sessions));
  get diagnostics k = row_count; c := c || jsonb_build_object('recording_comments', k);
  -- 0615 (cross-exam round 70): a listener's tips to the rep during the call are free text written while hearing the
  -- customer, the same shape as the manager comments 0501 deletes (founder picker 2026-12-13, "Delete them").
  delete from live_tips where company_id = p_company and session_id = any (p_sessions);
  get diagnostics k = row_count; c := c || jsonb_build_object('live_tips', k);
  delete from library_item_comments where item_id = any (item_ids);
  delete from library_item_removals where item_id = any (item_ids);
  delete from library_items where id = any (item_ids);
  delete from snippets where session_id = any (p_sessions);
  delete from ask_coach_turns where chat_id = any (chat_ids);
  delete from ask_coach_chats where id = any (chat_ids);
  c := c || jsonb_build_object('ask_coach_chats', cardinality(chat_ids));
  -- 0316
  delete from call_notes where company_id = p_company and session_id = any (p_sessions);
  get diagnostics k = row_count; c := c || jsonb_build_object('call_notes', k);
  delete from remote_checklist_reviews where brief_id = any (brief_ids);
  delete from remote_call_briefs where id = any (brief_ids);
  -- 0364: custom brief answers quote the customer.
  delete from custom_briefs where company_id = p_company and session_id = any (p_sessions);
  c := c || jsonb_build_object('call_briefs', cardinality(brief_ids));
  delete from remote_followup_drafts where company_id = p_company and session_id = any (p_sessions);
  get diagnostics k = row_count; c := c || jsonb_build_object('followup_drafts', k);
  -- 0343: names given to the call's speakers — a customer's name is personal data.
  delete from call_speaker_names where company_id = p_company and session_id = any (p_sessions);
  get diagnostics k = row_count; c := c || jsonb_build_object('speaker_names', k);

  -- BLANKED, ROW KEPT: the facts (that the call happened, its rep, its outcome, its grades and points) stay.
  update coaching_sessions
     set client_label = null, territory = null, approach = null, offer = null, audio_asset_url = null
   where id = any (p_sessions) and company_id = p_company;
  update pitch_scores set transcript = null, audio_url = null where id = any (pitch_ids);
  update pitch_score_elements set evidence = null where pitch_id = any (pitch_ids) and evidence is not null;
  update pitch_score_events set evidence = null where pitch_id = any (pitch_ids) and evidence is not null;
  -- 0366 (founder picker 2026-11-26, "Blank the text"): typed notes about these calls' scores can quote the customer.
  -- The words go; that a dispute or answer happened, who wrote it, when, and the score stay (the callback-task rule).
  update events set payload = rss_scrub_keys(payload, array['note'])
   where subject = any (array(select 'pitch:' || p::text from unnest(pitch_ids) p))
     and kind in ('coach.pitch_score_disputed', 'coach.pitch_score_answered');
  update pitch_score_overrides set reason = '[erased]' where pitch_id = any (pitch_ids) and reason <> '[erased]';
  update pitch_score_archive
     set archived_payload = rss_scrub_keys(archived_payload, array['evidence', 'transcript', 'audio_url', 'quote'])
   where pitch_score_id = any (pitch_ids);
  update tasks set title = 'Call back (details erased on request)', description = null where id = any (task_ids);
  update events set payload = rss_scrub_keys(payload, array['title', 'description'])
   where subject = any (task_subjects); -- 0350: task ids are this company's (from its calls), whatever the row's company
  update signals set payload = rss_scrub_keys(payload, array['title', 'description'])
   where source = any (task_subjects); -- 0351: as the task-event scrub above (0350), whatever the row's company
  c := c || jsonb_build_object('tasks_blanked', cardinality(task_ids));
  -- 0316: Tasks the call's checklist or the prospect's to-dos created; the prospect's name and organization.
  update tasks set title = 'To-do (details erased on request)', description = null where id = any (mm_task_ids);
  c := c || jsonb_build_object('prospect_tasks_blanked', cardinality(mm_task_ids));
  delete from remote_prospect_events where prospect_id = any (prospect_ids) and kind in ('name', 'organization');
  insert into remote_prospect_events (prospect_id, company_id, kind, value, actor_id)
    select p, p_company, 'name', jsonb_build_object('text', '(erased on request)'), p_by from unnest(prospect_ids) p;
  c := c || jsonb_build_object('prospects_renamed', cardinality(prospect_ids));
  -- 0370: the contacts on these calls (name and title) and the accounts only these deals were on (name).
  delete from contact_events where contact_id = any (contact_ids) and kind in ('name', 'title', 'email', 'phone');
  insert into contact_events (contact_id, company_id, kind, value, actor_id)
    select x, p_company, 'name', jsonb_build_object('text', '(erased on request)'), p_by from unnest(contact_ids) x;
  delete from account_events where account_id = any (account_ids) and kind = 'name';
  insert into account_events (account_id, company_id, kind, value, actor_id)
    select x, p_company, 'name', jsonb_build_object('text', '(erased on request)'), p_by from unnest(account_ids) x;
  c := c || jsonb_build_object('contacts_renamed', cardinality(contact_ids), 'accounts_renamed', cardinality(account_ids));
  -- 0373: a playbook note or the AI reviewer's read on these deals can quote the customer. The words go; that a note
  -- existed, its element, who and when, stay.
  update deal_element_notes set note = case when note is null then null else '[erased]' end,
         ai = case when ai is null then null else '{"answer": "[erased]", "cites": []}'::jsonb end
   where prospect_id = any (prospect_ids) and ((note is not null and note <> '[erased]') or (ai is not null and ai ->> 'answer' <> '[erased]'));
  get diagnostics k = row_count; c := c || jsonb_build_object('deal_notes_blanked', k);
  -- 0374: a deal brief quotes and summarises the customer's words: deleted for these deals.
  delete from deal_briefs where prospect_id = any (prospect_ids);
  get diagnostics k = row_count; c := c || jsonb_build_object('deal_briefs', k);
  -- 0377: notes on Engage steps for these deals can quote the customer: blanked, the rows kept.
  update engage_activities set note = '[erased]'
   where note is not null and note <> '[erased]'
     and enrolment_id in (select id from engage_enrolments where prospect_id = any (prospect_ids));
  get diagnostics k = row_count; c := c || jsonb_build_object('engage_notes_blanked', k);
  -- 0316: a rep's feedback-request message about the call, and notification text that quotes it or names the client.
  update feedback_requests set message = null where company_id = p_company and session_id = any (p_sessions) and message is not null;
  get diagnostics k = row_count; c := c || jsonb_build_object('feedback_messages_blanked', k);
  update manager_notifications set payload = rss_scrub_keys(payload, array['client_label', 'excerpt'])
   where company_id = p_company and session_id = any (p_sessions);
  get diagnostics k = row_count; c := c || jsonb_build_object('notifications_scrubbed', k);
  -- 0317 (founder picker 2026-11-23, "Retire them"): practice scenarios a manager built from an erased call may describe
  -- the customer. They are immutable by design (0282); retiring is the one change their guard allows. Retired scenarios
  -- leave Training and can't be assigned; past attempts keep their scores (non-personal facts, §3.1.1(3)).
  update training_scenarios set retired_at = now()
   where company_id = p_company and source_session_id = any (p_sessions) and retired_at is null;
  get diagnostics k = row_count; c := c || jsonb_build_object('scenarios_retired', k);

  -- 0409: an account brief quotes and summarises the calls it read: deleted when any of them is erased.
  delete from account_briefs where company_id = p_company and session_ids && p_sessions;
  get diagnostics k = row_count; c := c || jsonb_build_object('account_briefs', k);
  -- 0424: theme results drawn from an erased call (their titles and summaries were written from its words).
  delete from theme_analysis_results r using theme_analyses a
    where r.analysis_id = a.id and a.company_id = p_company and a.call_ids && p_sessions;
  get diagnostics k = row_count; c := c || jsonb_build_object('theme_results', k);
  -- 0427: a saved document is written from its calls' words (and its title may name the customer): the document and every
  -- version of it are deleted when any of its calls is erased.
  delete from coach_document_versions v using coach_documents d
    where v.document_id = d.id and d.company_id = p_company and d.session_ids && p_sessions;
  delete from coach_documents where company_id = p_company and session_ids && p_sessions;
  get diagnostics k = row_count; c := c || jsonb_build_object('coach_documents', k);

  insert into erasure_completions (request_id, company_id, sessions_erased, erased_by)
  values (p_request, p_company, n_sessions, p_by);
  perform set_config('rss.erasure', '', true);
  return c || jsonb_build_object('sessions', n_sessions);
end $$;

revoke all on function public.rss_erase_sessions(uuid, uuid, uuid[], uuid) from public, anon, authenticated;
grant execute on function public.rss_erase_sessions(uuid, uuid, uuid[], uuid) to service_role;
