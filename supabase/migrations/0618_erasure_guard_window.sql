-- 0618: the erasure guards for text read from several calls or a whole deal wait out an erasure in progress and stop
-- after 15 minutes (supervisor round 72).
--
-- 0616 refused, for good, any row that lists an erased call among several (a saved Ask document, an Ask chat, a theme
-- result, a research report, an account brief). A deal's page passes every call linked to it, the erased one included,
-- so once one call of a deal was erased "Save as document" failed on every Ask about that deal, account or contact, for
-- ever. The guard exists for one case: a read that began before the erasure and stores its answer after it. Nothing
-- runs that long: an AI read ends within its route's limit (300 s at most). After 15 minutes the erased call has no
-- words left for any read to find, and a list of call ids is not the customer's words. So the many-call guard now
-- refuses only while a listed call was erased in the last 15 minutes, as the deal-brief guard already did.
--
-- The deal-brief guard read erased_at without a lock, so a brief saved while an erasure was still running (after the
-- erasure's own `delete from deal_briefs`, before its commit) did not see it and survived with the erased customer's
-- words (seen in local Postgres, supervisor round 72). It now locks the deal's calls for key share first, like
-- rss_erased_call: an erasure in progress holds them for update, so the guard waits for it and then sees the mark.
--
-- The same deal-level guard now covers the two other stores of an AI read of a deal's calls: the AI Deal Reviewer's
-- suggestions (deal_element_notes, action 'ai_suggest') and AI deal fields (deal_ai_field_values, action 'ai_suggest').
-- A person's own notes, writes, validations and clears on those tables are never refused.
--
-- Cross-exam round 72 added: new events filed under a call's or pitch's id in lower case; the call's name, a score
-- dispute's note, an override reason and a feedback request's message refused on an erased call; a manager notification
-- about an erased call stored without the client's name or a quote; and a fingerprint column on a CRM webhook's claim.
--
-- Guards only refuse a write or rewrite the row being written: none reads or sets the erasure's flag, deletes anything,
-- or changes the erasure function.
-- Safe to re-run: create or replace, triggers dropped first.

-- Whether a call was erased within the window; waits for an erasure in progress (it holds the row for update).
create or replace function public.rss_call_erased_within(p_session uuid, p_window interval) returns boolean
  language plpgsql security definer set search_path = public as $$
declare
  at timestamptz;
begin
  if p_session is null then
    return false;
  end if;
  select s.erased_at into at from coaching_sessions s where s.id = p_session for key share;
  return at is not null and at > now() - p_window;
end $$;
revoke all on function public.rss_call_erased_within(uuid, interval) from public, anon, authenticated;

-- Whether any of a deal's calls was erased within the window; locks them first, in id order (the erasure's order).
create or replace function public.rss_deal_call_erased_within(p_prospect uuid, p_window interval) returns boolean
  language plpgsql security definer set search_path = public as $$
begin
  if p_prospect is null then
    return false;
  end if;
  perform 1 from remote_prospect_calls pc join coaching_sessions s on s.id = pc.session_id
    where pc.prospect_id = p_prospect order by s.id for key share of s;
  -- A new statement: after waiting for an erasure, it reads the committed mark.
  return exists (select 1 from remote_prospect_calls pc join coaching_sessions s on s.id = pc.session_id
                  where pc.prospect_id = p_prospect and s.erased_at > now() - p_window);
end $$;
revoke all on function public.rss_deal_call_erased_within(uuid, interval) from public, anon, authenticated;

-- Many calls: refused while any of them was erased in the last 15 minutes.
create or replace function public.rss_refuse_many_after_erasure() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  ids uuid[];
  s uuid;
begin
  if tg_table_name = 'theme_analysis_results' then
    -- A result with no themes holds no words: it is stored, so a read the erasure interrupted ends as failed instead of
    -- staying "still reading" (review round 72).
    if jsonb_array_length(new.themes) = 0 then
      return new;
    end if;
    select a.call_ids into ids from theme_analyses a where a.id = new.analysis_id;
  elsif tg_table_name = 'ask_coach_turns' then
    select c.session_ids into ids from ask_coach_chats c where c.id = new.chat_id;
  elsif tg_table_name = 'coach_document_versions' then
    select d.session_ids into ids from coach_documents d where d.id = new.document_id;
  else
    ids := new.session_ids;
  end if;
  foreach s in array coalesce(ids, '{}'::uuid[]) loop
    if rss_call_erased_within(s, interval '15 minutes') then
      raise exception 'RSS: call erased — one of these calls was just erased on request; try again in a few minutes'
        using errcode = 'P0001';
    end if;
  end loop;
  return new;
end $$;
revoke all on function public.rss_refuse_many_after_erasure() from public, anon, authenticated;

-- A deal's brief, AI reviewer suggestion or AI field answer: refused while one of its calls was erased in the last
-- 15 minutes, waiting for an erasure in progress.
create or replace function public.rss_refuse_deal_brief_after_erasure() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  -- Nested: plpgsql does not short-circuit `and`, and a deal brief row has no action field.
  if tg_table_name in ('deal_element_notes', 'deal_ai_field_values') then
    if new.action <> 'ai_suggest' then
      return new;
    end if;
  end if;
  if rss_deal_call_erased_within(new.prospect_id, interval '15 minutes') then
    raise exception 'RSS: call erased — one of this deal''s calls was just erased on request; write it again in a few minutes'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.rss_refuse_deal_brief_after_erasure() from public, anon, authenticated;

drop trigger if exists rss_refuse_deal_brief_after_erasure on public.deal_element_notes;
create trigger rss_refuse_deal_brief_after_erasure before insert on public.deal_element_notes
  for each row execute function public.rss_refuse_deal_brief_after_erasure();
drop trigger if exists rss_refuse_deal_brief_after_erasure on public.deal_ai_field_values;
create trigger rss_refuse_deal_brief_after_erasure before insert on public.deal_ai_field_values
  for each row execute function public.rss_refuse_deal_brief_after_erasure();

-- ── cross-exam round 72 ─────────────────────────────────────────────────────────────────────────────────────────
-- A call's or a pitch's events are filed under its id in lower case. A route that took the id in capitals (the id
-- checks are case-blind, and Postgres finds the call either way) filed an event under an upper-case subject, and the
-- erasure's `subject = any (...)` delete missed it. New events are filed under the canonical lower-case subject, so
-- the erasure's delete and every reader find them. (None were filed otherwise before this: counted 2 January 2027.)
create or replace function public.rss_event_canonical_subject() returns trigger
  language plpgsql set search_path = public as $$
begin
  if new.subject is not null and new.subject <> lower(new.subject)
     and lower(new.subject) ~ '^(sales_session|pitch):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    new.subject := lower(new.subject);
  end if;
  return new;
end $$;
revoke all on function public.rss_event_canonical_subject() from public, anon, authenticated;
-- Named to sort before rss_refuse_write_after_erasure (triggers fire in name order).
drop trigger if exists rss_a_event_canonical_subject on public.events;
create trigger rss_a_event_canonical_subject before insert on public.events
  for each row execute function public.rss_event_canonical_subject();

-- The call's name for the customer, and its other blanked fields: the erasure sets them to null after marking the call,
-- so only a non-null value written onto an erased call is refused (a rename queued before the erasure, or a new one).
create or replace function public.rss_refuse_label_after_erasure() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if old.erased_at is not null and (
       (new.client_label is not null and new.client_label is distinct from old.client_label)
    or (new.territory is not null and new.territory is distinct from old.territory)
    or (new.approach is not null and new.approach is distinct from old.approach)
    or (new.offer is not null and new.offer is distinct from old.offer)) then
    raise exception 'RSS: call erased — this call''s words were erased on request, so nothing written from them is stored again'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.rss_refuse_label_after_erasure() from public, anon, authenticated;
drop trigger if exists rss_refuse_label_after_erasure on public.coaching_sessions;
create trigger rss_refuse_label_after_erasure before update of client_label, territory, approach, offer on public.coaching_sessions
  for each row execute function public.rss_refuse_label_after_erasure();

-- Words about an erased call's score, and a rep's feedback-request message: the erasure blanks them (0366, 0316);
-- new ones are refused. A dispute or answer with no note, a reason already '[erased]', and a request with no message
-- still record (that it happened stays, like the erasure keeps it).
create or replace function public.rss_refuse_score_words_after_erasure() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  sid uuid;
begin
  if tg_table_name = 'events' then
    if new.subject is null or lower(new.subject) !~ '^pitch:[0-9a-f-]{36}$' or nullif(btrim(coalesce(new.payload ->> 'note', '')), '') is null then
      return new;
    end if;
    select p.session_id into sid from pitch_scores p where p.id = substring(lower(new.subject) from 7)::uuid;
  elsif tg_table_name = 'pitch_score_overrides' then
    if new.reason is null or new.reason = '[erased]' then
      return new;
    end if;
    select p.session_id into sid from pitch_scores p where p.id = new.pitch_id;
  else -- feedback_requests
    if new.message is null then
      return new;
    end if;
    sid := new.session_id;
  end if;
  if rss_erased_call(sid) then
    raise exception 'RSS: call erased — this call''s words were erased on request, so nothing written from them is stored again'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.rss_refuse_score_words_after_erasure() from public, anon, authenticated;
drop trigger if exists rss_refuse_score_words_after_erasure on public.events;
create trigger rss_refuse_score_words_after_erasure before insert on public.events
  for each row execute function public.rss_refuse_score_words_after_erasure();
drop trigger if exists rss_refuse_score_words_after_erasure on public.pitch_score_overrides;
create trigger rss_refuse_score_words_after_erasure before insert on public.pitch_score_overrides
  for each row execute function public.rss_refuse_score_words_after_erasure();
drop trigger if exists rss_refuse_score_words_after_erasure on public.feedback_requests;
create trigger rss_refuse_score_words_after_erasure before insert or update of message on public.feedback_requests
  for each row execute function public.rss_refuse_score_words_after_erasure();

-- A manager's notification about an erased call is still sent (that a call scored well or a score was disputed is a
-- fact), without the client's name or a quote: the same keys the erasure scrubs (0316), scrubbed as it is written.
create or replace function public.rss_scrub_notification_after_erasure() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if new.session_id is not null and rss_erased_call(new.session_id) then
    new.payload := rss_scrub_keys(new.payload, array['client_label', 'excerpt']);
  end if;
  return new;
end $$;
revoke all on function public.rss_scrub_notification_after_erasure() from public, anon, authenticated;
drop trigger if exists rss_scrub_notification_after_erasure on public.manager_notifications;
create trigger rss_scrub_notification_after_erasure before insert on public.manager_notifications
  for each row execute function public.rss_scrub_notification_after_erasure();

-- A CRM webhook try's fingerprint, written on its claim BEFORE it is sent (cross-exam round 72): a try that was sent
-- but never recorded (the run stopped) left no fingerprint, so the next try sent changed content under the same id.
alter table public.webhook_send_claims add column if not exists content_sha text
  check (content_sha is null or content_sha ~ '^[0-9a-f]{64}$');
