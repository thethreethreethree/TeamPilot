-- 0476 — a deal's type (Gong gap C-DEAL-13 "deal type tags: New Business / Upsell"; founder standing go-ahead
-- 2026-12-13). Re-runnable.
--
-- One more fact on the deal's own append-only log (§3.1), shaped as 0463's region and product line: 'deal_type', whose
-- value is { type } — one of a fixed list (new_business, upsell, renewal) so the board can filter on it and the
-- forecast can add it up without two spellings of one thing — or null, a clear. Written as every deal field is, by
-- whoever the deal's insert policy lets edit it; the latest event is the current type, read by the pipeline list as
-- the region is. remote_prospects_current is NOT widened (the 0313 lesson). No new table, no new policy.
-- No customer words: the type is one of three fixed values.

alter table public.remote_prospect_events drop constraint if exists remote_prospect_events_kind_check;
alter table public.remote_prospect_events add constraint remote_prospect_events_kind_check
  check (kind in ('name', 'organization', 'stage', 'amount', 'next_call', 'source', 'close_date', 'account', 'forecast_category', 'region', 'product_line', 'deal_type'));
alter table public.remote_prospect_events drop constraint if exists remote_prospect_events_deal_type;
alter table public.remote_prospect_events add constraint remote_prospect_events_deal_type
  check (kind <> 'deal_type' or (
    jsonb_typeof(value) = 'object' and value ? 'type'
    and (value -> 'type' = 'null'::jsonb or (value ->> 'type') in ('new_business', 'upsell', 'renewal'))
    and (value - 'type') = '{}'::jsonb
  ));
