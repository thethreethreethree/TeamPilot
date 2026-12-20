-- 0568 — a customer reply wakes a snoozed C.A.R.E conversation (2026-12-21; review of the C.A.R.E inbox).
-- Re-runnable.
--
-- Snoozing hides a conversation from Mine and Unassigned until the time it was snoozed to. If the customer writes in
-- meanwhile, the conversation is owed an answer now; left snoozed, the reply sat out of every working view until the
-- timer ran out. Every path a customer message arrives by (the chat widget, voice, inbound email) inserts a
-- support_messages row with author_type = 'customer', so the wake lives on that insert rather than in each route.
--
-- Clearing snoozed_until fires 0039's emit_support_conversation_event, which records the 'unsnoozed' event, so the
-- timeline shows when and why the conversation came back. The function changes one column of the conversation the
-- message belongs to and nothing else.

create or replace function public.care_customer_reply_wakes_snooze()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.author_type = 'customer' then
    update public.support_conversations
       set snoozed_until = null
     where id = new.conversation_id
       and snoozed_until is not null;
  end if;
  return new;
end;
$$;

revoke all on function public.care_customer_reply_wakes_snooze() from public, anon, authenticated;

drop trigger if exists support_messages_customer_wakes_snooze on public.support_messages;
create trigger support_messages_customer_wakes_snooze
  after insert on public.support_messages
  for each row execute function public.care_customer_reply_wakes_snooze();
