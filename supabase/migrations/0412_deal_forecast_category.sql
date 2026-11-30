-- 0412 — a deal's forecast category (2026-11-30; revenue plan Phase 13b; Gong F22.6; founder picker "Forecast depth").
-- Re-runnable. A new event kind on the deal's own append-only log: 'forecast_category' with { category, reason } —
-- the category one of commit / best_case / pipeline / omitted, the reason one of a fixed list (dealCategory.ts), never
-- free text (a typed reason could quote the customer, and erasure couldn't reach it). Written as every deal field is:
-- by whoever the deal's insert policy lets edit it (its rep; a manager the tree allows). No new table, no new policy.
alter table public.remote_prospect_events drop constraint if exists remote_prospect_events_kind_check;
alter table public.remote_prospect_events add constraint remote_prospect_events_kind_check
  check (kind in ('name', 'organization', 'stage', 'amount', 'next_call', 'source', 'close_date', 'account', 'forecast_category'));
alter table public.remote_prospect_events drop constraint if exists remote_prospect_events_forecast_category;
alter table public.remote_prospect_events add constraint remote_prospect_events_forecast_category
  check (kind <> 'forecast_category' or (
    value ->> 'category' in ('commit', 'best_case', 'pipeline', 'omitted')
    and value ->> 'reason' in ('confirmed_timing', 'budget_approved', 'decision_maker_engaged', 'paperwork_started', 'slipped', 'lost_momentum', 'not_this_quarter', 'other')
    and (value - 'category' - 'reason') = '{}'::jsonb
  ));
