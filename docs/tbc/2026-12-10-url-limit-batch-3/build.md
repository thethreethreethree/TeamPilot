# BUILD - Care leadership readouts read conversations in chunks and fail loud; the auto-close cron closes 300 a run

### Care readouts
read-path: fetchRoutingReadout / fetchSlaWithDurabilityReadout / fetchPatternResolutionReadout / coach-rubric / voice / co-pilot readouts -> fetchAllPagedIn over conversation ids; asserted in care.routingReadout.test.ts (failed conversations read throws; 450 conversations no request over 100; both fail on the old code).
write-path: none, read only.
### Auto-close cron
read-path: GET auto-close-stale-cron -> stale read .limit(BATCH); asserted in its route.test.ts (limit at most 300; fails on the old code).
write-path: coaching_sessions status update over at most 300 ids, the existing write.
