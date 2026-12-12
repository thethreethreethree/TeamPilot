-- 0463 — a deal's region and product line (Gong gap C-FCST-05 "forecast roll-ups by team, region, product line";
-- founder picker 2026-12-12, Deals & forecast first). Re-runnable.
--
-- Two more facts on the deal's own append-only log (§3.1), shaped as lead source (0313): 'region' and 'product_line',
-- each { text } of 1–60 characters, the company's own words (e.g. "EMEA", "Fiber 1G"). Written as every deal field is,
-- by whoever the deal's insert policy lets edit it. The current value is the latest event, read by the pipeline list
-- (prospects.ts) as forecast_category is — remote_prospects_current is NOT widened: older migrations that redefine it
-- would then fail to re-run ("cannot drop columns from view", the 0313 lesson). No new table, no new policy.
-- No customer words: a region or product line names the company's own market and offer.

alter table public.remote_prospect_events drop constraint if exists remote_prospect_events_kind_check;
alter table public.remote_prospect_events add constraint remote_prospect_events_kind_check
  check (kind in ('name', 'organization', 'stage', 'amount', 'next_call', 'source', 'close_date', 'account', 'forecast_category', 'region', 'product_line'));
alter table public.remote_prospect_events drop constraint if exists remote_prospect_events_region_product;
alter table public.remote_prospect_events add constraint remote_prospect_events_region_product
  check (kind not in ('region', 'product_line') or (
    jsonb_typeof(value -> 'text') = 'string' and length(btrim(value ->> 'text')) between 1 and 60 and (value - 'text') = '{}'::jsonb
  ));
