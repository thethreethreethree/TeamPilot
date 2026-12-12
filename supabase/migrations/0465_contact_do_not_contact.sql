-- 0465 — a do-not-contact flag on the contact itself (Gong gap C-ENG-23 "Do Not Contact flags / opt-outs"; founder
-- picker 2026-12-12, Engage composer batch). Re-runnable.
--
-- Until now a person was "opted out" only through a flow step outcome (engage_activities 'opted_out', 0377). A rep who
-- hears "don't call me again" outside a flow had nowhere to record it. Now it is a fact on the contact's own append-only
-- log (§3.1): contact_events kind 'do_not_contact', value { on: true | false }, the latest one standing.
--
-- Who: anyone who can see the contact turns it ON (contact_events' insert policy, 0370). Turning it OFF is a manager's
-- or admin's call (is_sales_coach_manager) — a restrictive policy, so a rep can never quietly undo a customer's request.
-- The verdict "may we contact them" stays single-sourced in optOut.ts (§2.2): the latest flag OR an opt-out on any
-- enrolment. Clearing the flag never clears an opt-out a flow recorded.
-- §3.1.1: the flag is not personal data (a yes/no); erasure keeps it, so an erased customer is still not contacted.

alter table public.contact_events drop constraint if exists contact_events_kind_check;
alter table public.contact_events add constraint contact_events_kind_check
  check (kind in ('name', 'title', 'account', 'email', 'phone', 'do_not_contact'));
alter table public.contact_events drop constraint if exists contact_events_do_not_contact;
alter table public.contact_events add constraint contact_events_do_not_contact
  check (kind <> 'do_not_contact' or (jsonb_typeof(value -> 'on') = 'boolean' and (value - 'on') = '{}'::jsonb));

drop policy if exists contact_events_dnc_clear on public.contact_events;
create policy contact_events_dnc_clear on public.contact_events as restrictive for insert to authenticated
  with check (kind <> 'do_not_contact' or value -> 'on' = 'true'::jsonb or public.is_sales_coach_manager());

create index if not exists contact_events_dnc_idx on public.contact_events (contact_id, id desc) where kind = 'do_not_contact';
