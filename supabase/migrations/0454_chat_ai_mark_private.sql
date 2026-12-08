-- 0454 — the "written with the coach's help" mark reaches only the people allowed to see it (2026-12-08; OPEN.md
-- chat-ai-mark, phase A). Re-runnable.
--
-- THE RULE (unchanged, and a privacy rule, not a badge): the mark on a chat message is seen by its AUTHOR and by a
-- LEADER — a live admin of the topic, or a company admin (admin_roles(), 0265) who isn't removed — and never by a peer,
-- from a rep's own reason: they are "afraid that others might see them incapable of responding without AI guidance".
-- Both apps applied it on screen only: each read `chat_messages.ai_assisted` for every message, so a peer's browser or
-- phone received the flag in the data. And every message's event (0012) copied it into `events.payload`, which the whole
-- company can read (0103), so even people outside the topic could list who used the coach.
--
-- THIS MIGRATION (phase A):
--   1. chat_ai_marks(topic) — the one verdict (§2.2): the ids of messages in a topic whose mark THIS caller may see.
--      Both apps read the mark through it instead of the column.
--   2. New chat events no longer carry the flag. Nothing reads it from a payload (checked 2026-12-08: no signal_sources
--      row, view or other function mentions it).
--   3. The 8 events already written with the flag set (production 2026-12-08, all chat.message_posted, newest
--      2026-07-01) are append-only (§3.1) and can't be edited, so a restrictive read rule shows them only to the people
--      the mark is for. An event without the flag is untouched.
--
-- PHASE B (not here): revoking signed-in readers' access to the column itself. The phone app on people's phones still
-- selects it by name and would lose its chat until a new store build ships, so the revoke waits for that build.
--
-- Security definer, because in phase B a signed-in reader can't read the column. Definer skips the table's row rules,
-- so the function restates EVERY read rule on chat_messages, term for term: "chat_messages - select" (0010: same
-- company, live participant) and mfa_required (0309: rss_mfa_ok()). The SQL harness fails if chat_messages gains or
-- loses a read rule, so a new rule can't be skipped here.

create or replace function public.chat_ai_marks(p_topic_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select m.id
  from chat_messages m
  where m.topic_id = p_topic_id
    and m.ai_assisted
    -- "chat_messages - select" (0010), restated:
    and m.company_id = auth_company_id()
    and exists (
      select 1 from chat_participants p
      where p.topic_id = m.topic_id and p.user_id = auth.uid() and p.left_at is null
    )
    -- mfa_required (0309), restated:
    and (select rss_mfa_ok())
    -- Who the mark is for:
    and (
      m.author_id = auth.uid()
      or exists (
        select 1 from chat_participants p
        where p.topic_id = m.topic_id and p.user_id = auth.uid() and p.left_at is null and p.role = 'admin'
      )
      or exists (
        select 1 from profiles pr
        where pr.id = auth.uid() and pr.company_id = m.company_id and pr.status <> 'removed'
          and pr.role = any (admin_roles())
      )
    );
$$;

revoke all on function public.chat_ai_marks(uuid) from public;
revoke all on function public.chat_ai_marks(uuid) from anon;
grant execute on function public.chat_ai_marks(uuid) to authenticated;

-- 0012's trigger function, unchanged except that the payload no longer carries ai_assisted.
create or replace function chat_messages_emit_events()
returns trigger
language plpgsql
security invoker
as $$
declare
  v_event_id uuid;
  v_kind     text;
begin
  -- Skip system messages — close_topic etc. emit their own semantic event.
  if NEW.kind = 'system' then
    return NEW;
  end if;

  -- Pick a stable event kind per message kind so signal_sources can
  -- target each independently (e.g. only the AI summaries, only voice).
  v_kind := case NEW.kind
    when 'summary' then 'chat.summary_posted'
    when 'voice' then 'chat.voice_posted'
    when 'attachment' then 'chat.attachment_posted'
    else 'chat.message_posted'
  end;

  insert into events (company_id, kind, subject, actor, payload, occurred_at)
  values (
    NEW.company_id,
    v_kind,
    'chat_message:' || NEW.id::text,
    NEW.author_id,
    -- No ai_assisted (0454): events are company-readable, and the mark is private to its author and leaders.
    jsonb_build_object(
      'topic_id', NEW.topic_id,
      'message_id', NEW.id,
      'kind', NEW.kind
    ),
    NEW.created_at
  )
  returning id into v_event_id;

  perform derive_signals_for_event(v_event_id);
  return NEW;
end;
$$;

-- The events already written with the flag: shown only to the author and leaders, as the mark itself is. The topic is
-- compared as text so a malformed payload can't make the whole read fail.
drop policy if exists chat_ai_mark_private on public.events;
create policy chat_ai_mark_private on public.events as restrictive for select to authenticated
  using (
    not (kind like 'chat.%' and coalesce(payload->>'ai_assisted', '') = 'true')
    or actor = auth.uid()
    or exists (
      select 1 from public.chat_participants p
      where p.topic_id::text = payload->>'topic_id' and p.user_id = auth.uid() and p.left_at is null and p.role = 'admin'
    )
    or exists (
      select 1 from public.profiles pr
      where pr.id = auth.uid() and pr.company_id = events.company_id and pr.status <> 'removed'
        and pr.role = any (public.admin_roles())
    )
  );
