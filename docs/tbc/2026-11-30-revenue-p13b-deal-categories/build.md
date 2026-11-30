# BUILD - deal forecast categories

### Category
write-path: POST prospects/[pid] { action: set, kind: forecast_category, value: { category, reason } } inserts a remote_prospect_events row through the caller's client (the deal's insert policy); 0412 checks both lists.
read-path: GET prospects/[pid] returns forecastCategory (the latest, read on its own); the field history shows each move with its reason; the forecast route returns each visible deal's latest category.
