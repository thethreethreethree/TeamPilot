-- 0620: three more guards for a customer's erasure (review round 73).
--
-- 1. A save that lists several calls (an Ask, a saved document, a theme read) checks them in id order.
--
-- 0618's guard checked the calls in the order the save listed them, taking a key-share lock on each. A customer's
-- erasure locks its calls in id order. A save listing B then A, racing an erasure of A and B, could deadlock it, and the
-- erasure was the side that failed (supervisor round 73; reproduced on local Postgres). Checking in id order makes the
-- save wait instead. Nothing else about the guard changes.
-- 2. A practice scenario can't name an erased call as its source.
-- 3. A deal note an agent writes is refused while one of the deal's calls was erased in the last 15 minutes.
-- Re-runnable: create or replace, and drop trigger if exists before each create.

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
  -- In id order, each once: the same order a customer's erasure locks the calls in, so a save naming two calls in the
  -- other order waits for it instead of deadlocking it (supervisor round 73).
  select coalesce(array_agg(distinct x order by x), '{}'::uuid[]) into ids from unnest(coalesce(ids, '{}'::uuid[])) as x;
  foreach s in array ids loop
    if rss_call_erased_within(s, interval '15 minutes') then
      raise exception 'RSS: call erased — one of these calls was just erased on request; try again in a few minutes'
        using errcode = 'P0001';
    end if;
  end loop;
  return new;
end $$;
revoke all on function public.rss_refuse_many_after_erasure() from public, anon, authenticated;

-- A practice scenario built from an erased call (cross-exam round 73). A customer's erasure retires the scenarios built
-- from that call because they may describe the customer, but a manager who drafted one from the call and saved it after
-- the erasure stored a new, active one. A scenario can't name an erased call as its source: the save is refused.
create or replace function public.rss_refuse_scenario_from_erased_call() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if new.source_session_id is not null and rss_erased_call(new.source_session_id) then
    raise exception 'RSS: call erased — this call''s words were erased on request, so a scenario can''t be built from it'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.rss_refuse_scenario_from_erased_call() from public, anon, authenticated;
drop trigger if exists rss_refuse_scenario_from_erased_call on public.training_scenarios;
create trigger rss_refuse_scenario_from_erased_call before insert on public.training_scenarios
  for each row execute function public.rss_refuse_scenario_from_erased_call();

-- A deal note written by an agent from the deal's calls (cross-exam round 73). The on-demand agent asks about the
-- deal's calls and keeps the answer as a note on the deal, written by the server with no one signed in. A run that read
-- the calls before an erasure and saved after it kept the customer's words. Such a note is refused while one of the
-- deal's calls was erased in the last 15 minutes, as a deal's brief is. A person's own note (signed in) is not touched.
create or replace function public.rss_refuse_agent_deal_note_after_erasure() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if new.subject <> 'deal' or new.action <> 'write' then
    return new;
  end if;
  if auth.uid() is not null then
    return new;
  end if;
  if rss_deal_call_erased_within(new.subject_id, interval '15 minutes') then
    raise exception 'RSS: call erased — one of this deal''s calls was just erased on request; write it again in a few minutes'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.rss_refuse_agent_deal_note_after_erasure() from public, anon, authenticated;
drop trigger if exists rss_refuse_agent_deal_note_after_erasure on public.subject_notes;
create trigger rss_refuse_agent_deal_note_after_erasure before insert on public.subject_notes
  for each row execute function public.rss_refuse_agent_deal_note_after_erasure();
