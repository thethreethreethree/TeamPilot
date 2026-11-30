# BUILD - gap scan fixes

### Retention
write-path: the purge cron leaves out calls with a library item not removed (any folder); an unreadable library purges nothing.
read-path: library_items and library_item_removals, paged.

### Warning limits
write-path: POST /api/coach/remote/deal-warning-limits through the caller's client (0407 insert policy: managers and admins).
read-path: readRiskLimits (server: nightly, Ask) and useRiskLimits (screens: board, panel, forecast, drivers); dealRisk(p, today, limits).
