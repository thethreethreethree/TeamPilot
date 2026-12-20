-- 0556 — a step of a flow is finished once (review 2026-12-20, Engage finding 3). Re-runnable.
--
--   · The step route replays the enrolment, then inserts the action. Two clicks (or two tabs) that arrive together both
--     replay the same step and both insert, so one email counted as two sends in the flow and template stats.
--   · Each of these actions ends the step it names: a step done, a step skipped, a call that booked a meeting, a call
--     that opted out. After one of them the replay has moved past that step (or the flow has ended), so a second one at
--     the same step of the same enrolment is always a duplicate. The index refuses it; the route answers that the step
--     was already recorded.
--   · Pause, resume, snooze, reply and remove are not covered: they can repeat at one step, and a reply or remove
--     already ends the enrolment.
--   · engage_activities stays append-only (§3.1); this refuses a duplicate row, it changes no row.
--   · Production held no Engage activity when this was written (read-only probe, 2026-12-20), so there is no old
--     duplicate for the index to trip on.

create unique index if not exists engage_activities_step_once
  on public.engage_activities (enrolment_id, step_index)
  where action in ('complete_step', 'skip_step', 'meeting_booked', 'opted_out');
