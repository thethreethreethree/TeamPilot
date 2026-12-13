-- 0529 — the durability sweep moves past checks it has already raised (review 2026-12-14). Re-runnable.
--
-- sweepDurabilityChecks selects unchecked, due rows (checked_at is null) oldest-first, 500 a run, and calls
-- emit_care_durability_due_event for each. The function dedups on the event, but never marks the check, and a check
-- only leaves that set when an agent records a verdict. So once 500 due checks sit unanswered — one tenant can do
-- that alone — every run reprocesses the same 500 and newer checks for every tenant never raise their notice.
--
-- 1. support_durability_checks.due_notified_at: when the due notice went out.
-- 2. The emit function stamps it when it raises the event AND when the event already exists, so the standing backlog
--    is stamped by the sweep's own next runs (no backfill here).
-- 3. A partial index for the sweep's new filter (due, unchecked, not yet notified).
-- 4. FIX (found by the 0529 harness claim, confirmed live: 7 due checks, 0 due events ever): the function read
--    v_check.captured_by, a column support_durability_checks never had, so EVERY call raised and no durability notice
--    was ever sent — the sweep counted only successes and said nothing. The agent to notify is the one who captured the
--    resolution (support_resolutions.captured_by), else the conversation's assigned agent — the fallback the
--    notifications reader's own comment describes.
-- The sweep code filters on the column; this migration ships first (the old code ignores the column).

alter table public.support_durability_checks add column if not exists due_notified_at timestamptz;

create index if not exists support_durability_checks_due_unnotified_idx
  on public.support_durability_checks (scheduled_for)
  where checked_at is null and due_notified_at is null;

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
  select * into v_check from support_durability_checks where id = p_check_id;
  if v_check.id is null or v_check.checked_at is not null then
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
