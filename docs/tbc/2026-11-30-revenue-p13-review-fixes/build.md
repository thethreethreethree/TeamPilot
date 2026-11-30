# BUILD - phase 13 review fixes

### Forecast category check (0414)
write-path: remote_prospect_events inserts of kind forecast_category must carry both keys from the fixed lists and nothing else.
read-path: unchanged.

### Nightly snapshot
write-path: snapshotRows clamps amount (finite, 0..1e12), stage_label (trimmed, 60) and close_date (real date) to 0413's limits; writeSnapshots retries a chunk row by row on 23505/23514/22008 and skips only the bad rows, logged.
read-path: unchanged.

### Co-owned categories
write-path: none.
read-path: GET /api/coach/remote/forecast adds the forecast_category events of the caller's co-owned deals (rss_co_owned_deals), read with the service role pinned to the company and to those ids, 150 per chunk.

### Smaller
write-path: eventValue accepts real calendar dates only for close_date and next_call.
read-path: latestCategories breaks a tie by the larger id; stageConversion orders by the earliest reach and trims list names; StageConversion refreshes on a stage or status change and says when it counted only 3,000; the CSV leaves the pace gap empty once the quarter is over.
