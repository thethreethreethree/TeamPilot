# BUILD - The rollup cost gate reads every summary and fails safe; the library's consent read never drops a revoke

### Rollup cost gate
read-path: rollupDueReps -> fetchAllPagedIn(rep_pattern_summaries by rep, by id); asserted in rollupDueReps.test.ts (a summary past row 1000 still skips the rep; a failed read makes no LLM call; both fail on the old code).
write-path: rep_pattern_summaries upsert, unchanged, now never reached on a failed gate read.
### Library consent
read-path: shareBySession -> fetchAllPagedIn(pitch_scores), fetchAllPagedIn(recording_share_events, by id); asserted in library.test.ts (granted, 1100 requests, revoked: not playable; fails on the old code).
write-path: none, read only.
