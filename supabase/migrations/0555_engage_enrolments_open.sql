-- 0555 — the Engage enrolments still running (review 2026-12-20).
--
-- Enrolments are never deleted, so the Today screens (a rep's steps, a manager's Team view) read every enrolment ever
-- made and replayed each one to find the few still running. Past 20,000 lifetime enrolments the Team view stopped
-- loading for good ("Couldn't load your steps"), and each load read every activity of every finished flow.
--
-- This view is the enrolments that have not ended, by the same rule the replay applies (engage/flows.ts applyAction):
--   · ended by a reply, a booked meeting, an opt-out or a removal — any such activity ends it;
--   · finished when every step has been completed or skipped. Each step's activity carries the step it was on, and a
--     flow never changes (0377), so the distinct steps completed or skipped, against the flow's step count, says whether
--     the last one is done. A double-click's second row names the same step, so it can't count twice.
-- A paused enrolment is still running (it can be resumed), so it stays in the view.
--
-- security_invoker: read as the caller, under engage_enrolments' own policies (0377/0437), like every *_current view.
-- The deal and contact pages keep reading engage_enrolments: they show a flow's whole history, ended ones included.
-- Safe to re-run: create or replace of a view with the same columns.

create or replace view public.engage_enrolments_open with (security_invoker = true) as
select e.*
from public.engage_enrolments e
join public.engage_flows f on f.id = e.flow_id
where not exists (
    select 1 from public.engage_activities a
    where a.enrolment_id = e.id and a.action in ('remove', 'replied', 'meeting_booked', 'opted_out')
  )
  and (
    select count(distinct a.step_index) from public.engage_activities a
    where a.enrolment_id = e.id and a.action in ('complete_step', 'skip_step')
  ) < jsonb_array_length(f.steps);

comment on view public.engage_enrolments_open is
  '0555: Engage enrolments not yet ended (no reply/meeting/opt-out/removal, steps left). Mirrors engage/flows.ts applyAction - change both together.';

grant select on public.engage_enrolments_open to authenticated, service_role;
