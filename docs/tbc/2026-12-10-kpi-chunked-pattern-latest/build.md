# BUILD - KPI reliance figures survive a long call history, and the Pattern board keeps the team view

### Chunked child reads
read-path: /api/coach/kpi/me|team -> fetchAllPagedIn(sessionIds, (chunk, from, to) => ...in('session_id', chunk).order('id').range) -> 100 ids a request, each paged; asserted in paginate.test.ts (250 ids -> requests of <=100, 500 rows once each; one failing group throws; no ids no request) and paged-reads.test.ts (no whole-list .in remains).
write-path: none (read-only KPI routes).
### Pattern latest read
read-path: PatternInterrupt load -> request number -> a response that is not the latest is dropped; asserted in PatternInterrupt.render.test.tsx (late rep answer after team answer: team stays; fails with the fix stashed).
write-path: none.
