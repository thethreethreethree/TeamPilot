# BUILD - The rep's progress chart follows their latest calls, and the cue totals count every cue

### Latest calls, paged cues
read-path: /progress and /dashboard -> getCueRelianceSeries -> sessions newest first limit 30 -> reversed -> fetchAllPagedIn coaching_cues ordered by id; asserted in salesCoach.cueReliance.test.ts (order started_at descending; 1,300 cues over pages counted 900 and 400).
write-path: none (read-only).
### Chunked cue total
read-path: /dashboard -> count exact per 100 ids -> summed; asserted in dashboard route.test.ts (250 sessions: requests of <=100, total 500).
write-path: none (read-only).
### Audit guard
read-path: scripts/invariant-audit.mjs falseLimitValues -> literal and named limits over 1000; self-tests for a constant, a 5_000 constant, a <=1000 constant, an unresolved name; with HEAD's salesCoach.ts the audit reports .limit(CUE_ROW_CAP) (5000).
write-path: none (static audit).
