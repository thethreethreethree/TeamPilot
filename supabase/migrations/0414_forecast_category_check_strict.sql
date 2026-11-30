-- 0414 — tighten 0412's forecast-category check (2026-11-30; phase-13 review finding).
-- Re-runnable. In 0412, a value missing 'category' or 'reason' gave NULL for the `in (...)` test, and a CHECK passes on
-- NULL — so { "reason": "other" } alone (or {}) was accepted. Now both keys must be present, each `in` is coalesced to
-- false, and nothing else may sit in the value. Existing rows were all written through categoryValue (both keys, fixed
-- lists), so the constraint validates over them.
alter table public.remote_prospect_events drop constraint if exists remote_prospect_events_forecast_category;
alter table public.remote_prospect_events add constraint remote_prospect_events_forecast_category
  check (kind <> 'forecast_category' or (
    jsonb_typeof(value) = 'object'
    and value ? 'category' and value ? 'reason'
    and coalesce(value ->> 'category' in ('commit', 'best_case', 'pipeline', 'omitted'), false)
    and coalesce(value ->> 'reason' in ('confirmed_timing', 'budget_approved', 'decision_maker_engaged', 'paperwork_started', 'slipped', 'lost_momentum', 'not_this_quarter', 'other'), false)
    and coalesce((value - 'category' - 'reason') = '{}'::jsonb, false)
  ));
