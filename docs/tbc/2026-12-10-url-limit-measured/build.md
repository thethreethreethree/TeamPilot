# BUILD - The request-size limit measured on production; the dissect backfill, capture health, rep rating and call search read in chunks

### Dissect backfill
read-path: runDissectBackfill -> fetchAllPagedIn over subjects (events dissect_generated, dissect_attempted) and missing ids (segments); asserted in dissectBackfill.test.ts (376 calls, no request over 100, only the undissected call processed; fails on the old code).
write-path: unchanged (the recovery's own writes).
### Capture health
read-path: GET capture-health -> segments in IN_CHUNK batches; asserted in capture-health route.test.ts (450 calls, no request over IN_CHUNK; fails on the old code).
write-path: none, read only.
### Rep rating
read-path: getAgentEloGames -> sessions in IN_CHUNK batches; asserted in salesElo.getAgentEloGames.test.ts (450 sessions; fails on the old code).
write-path: none, read only.
### Call search
read-path: runCallSearch -> restricted calls via fetchAllPagedIn, sorted newest first then id, paged in memory; rubric pitch ids via fetchAllPagedIn; asserted in search.test.ts (450 matching calls: no call read over 100, newest first, no duplicates; fails on the old code).
write-path: none, read only.
