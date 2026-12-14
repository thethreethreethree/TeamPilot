-- 0536 — A durability notice is raised once even when two sweeps overlap (cron review 2026-12-14). Re-runnable.
--
-- What was wrong [OBSERVED in 0529]: emit_care_durability_due_event checks "no durability_due event exists for this
-- check" and then inserts one, with no lock. Two sweeps can run at once — the hourly Vercel cron and the POST route an
-- external scheduler calls — and both pass the check before either inserts, so the agent got the notice twice.
--
-- The function now takes the check row FOR UPDATE first: a second caller waits, then sees due_notified_at set by the
-- first and returns. Same body as 0529 otherwise.

create or replace function emit_care_durability_due_event(
  p_check_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_check support_durability_checks%rowtype;
  v_conv  support_conversations%rowtype;
  v_captured uuid;
begin
  select * into v_check from support_durability_checks where id = p_check_id for update;
  if v_check.id is null or v_check.checked_at is not null or v_check.due_notified_at is not null then
    return;
  end if;
  select * into v_conv from support_conversations where id = v_check.conversation_id;
  if v_conv.id is null then
    return;
  end if;

  select r.captured_by into v_captured from support_resolutions r where r.id = v_check.resolution_id;
  v_captured := coalesce(v_captured, v_conv.assigned_agent_id);

  if not exists (
    select 1 from events e
    where e.kind = 'care.conversation.durability_due'
      and e.subject = 'support_conversation:' || v_conv.id::text
      and (e.payload->>'check_id')::uuid = v_check.id
  ) then
    insert into events (
      company_id, actor, kind, subject, payload, occurred_at
    ) values (
      v_conv.company_id,
      null,
      'care.conversation.durability_due',
      'support_conversation:' || v_conv.id::text,
      jsonb_build_object(
        'check_id', v_check.id,
        'conversation_id', v_conv.id,
        'resolution_id', v_check.resolution_id,
        'scheduled_for', v_check.scheduled_for,
        'subject', v_conv.subject,
        'captured_by_agent_id', v_captured
      ),
      now()
    );
  end if;

  -- Raised (now or earlier): the sweep need not look at this check again.
  update support_durability_checks set due_notified_at = coalesce(due_notified_at, now()) where id = v_check.id;
end;
$$;
revoke all on function emit_care_durability_due_event(uuid) from public, anon, authenticated;
grant  execute on function emit_care_durability_due_event(uuid) to service_role;
