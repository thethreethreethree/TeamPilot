-- 0592 — a conversation start is made once per attempt (2026-12-25). Re-runnable.
--
-- The website chat and the embedded widget start a conversation before the customer's first message. When that start's
-- answer was lost, the widget had no conversation, so the customer's next press started a second one: the first stayed
-- behind empty, routed to an agent and counted against the site's monthly quota. The widgets now send a fresh id with
-- each start attempt and send the same id again after a lost answer; the route hands back the conversation that id
-- already made (for ten minutes after it was made) instead of making another.
--
-- The id is the widget's own random token (letters, digits and dashes), never a name or an address. It is unique per
-- company, so two attempts racing with the same id make one conversation.

alter table public.support_conversations add column if not exists start_request_id text;

alter table public.support_conversations drop constraint if exists support_conversations_start_request_id_shape;
alter table public.support_conversations
  add constraint support_conversations_start_request_id_shape
  check (start_request_id is null or start_request_id ~ '^[A-Za-z0-9-]{8,64}$');

create unique index if not exists support_conversations_start_request_uq
  on public.support_conversations (company_id, start_request_id)
  where start_request_id is not null;
