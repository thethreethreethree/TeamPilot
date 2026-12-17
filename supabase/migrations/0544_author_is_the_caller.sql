-- 0544 — A record names its author as the person who wrote it, never a colleague (review 2026-12-17). Re-runnable.
--
-- WHY. Four insert policies checked the company and nothing about the author column:
--   · task_messages.author_id   — and its trigger copies author_id into events.actor, the immutable record (§3.1);
--   · schedule_event.actor_id   — time-off and swap requests, the schedule's own event log;
--   · chat_topics.created_by    — who raised a topic;
--   · decision_dialogues.created_by — who brought a decision.
-- Any member could therefore insert straight through PostgREST with a colleague's id: a message, a time-off request or a
-- topic "by" someone who never wrote it, kept forever by the append-only rule. The app never does this — every app path
-- sets the author to the caller, append_schedule_event sets actor_id = auth.uid() itself, and the decision route leaves
-- created_by null — so the floor below changes nothing the app does.
--
-- SHAPE. Each policy keeps its existing condition and adds: the author is empty or the caller. Empty stays allowed
-- because decision_dialogues are written without one today and service-role system rows bypass RLS anyway. Same
-- policy names, same roles, same commands, so nothing else that names them moves.

drop policy if exists "task_messages - insert" on public.task_messages;
create policy "task_messages - insert" on public.task_messages
  for insert to public
  with check (company_id = auth_company_id() and (author_id is null or author_id = auth.uid()));

drop policy if exists "schedule_event insert" on public.schedule_event;
create policy "schedule_event insert" on public.schedule_event
  for insert to public
  with check (
    company_id = auth_company_id()
    and (actor_id is null or actor_id = auth.uid())
    and (
      type <> all (array[
        'SHIFT_DEFINED', 'SHIFT_PUBLISHED', 'SHIFT_UNPUBLISHED', 'SHIFT_CANCELLED',
        'EMPLOYEE_ASSIGNED', 'EMPLOYEE_UNASSIGNED', 'TIMEOFF_APPROVED', 'TIMEOFF_DENIED',
        'COVERAGE_REQ_DEFINED', 'COVERAGE_REQ_CHANGED', 'COVERAGE_REQ_REMOVED', 'SWAP_APPROVED'
      ]::text[])
      or auth_is_schedule_manager(company_id)
    )
  );

drop policy if exists "chat_topics - insert" on public.chat_topics;
create policy "chat_topics - insert" on public.chat_topics
  for insert to public
  with check (company_id = auth_company_id() and (created_by is null or created_by = auth.uid()));

-- decision_dialogues' one policy covers every command; reads and the (trigger-refused) update/delete keep the tenant
-- check alone, and a new row must also name its author as the caller or no one.
drop policy if exists "decision_dialogues - all" on public.decision_dialogues;
create policy "decision_dialogues - all" on public.decision_dialogues
  for all to public
  using (company_id = auth_company_id())
  with check (company_id = auth_company_id() and (created_by is null or created_by = auth.uid()));
